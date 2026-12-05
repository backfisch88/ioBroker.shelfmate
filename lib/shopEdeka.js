'use strict';

/**
 * Reads the offers of EDEKA markets from the offer page of the market on edeka.de (no login, no certificate). The page
 * is made for people, not for programs, and can change. The market number is the one in the address of the market
 * page: edeka.de/maerkte/<number>/angebote/. The result has the format of the offer scripts ("produkte" with name,
 * beschreibung, preisEuro, gueltigBis, bild ...), so ShelfMate reads it like any other saved offers.
 *
 * EDEKA gives only the end of an offer, no start. The start stays empty, it is never guessed: an offer counts as
 * current until its end. Offers without a price (percent promotions) are not taken over, and a page that does not
 * belong to the market is refused.
 */

const { mergeArchive, DAY_RE } = require('./shopArchive');
const { berlinDay, plain, amount } = require('./shopKaufland');
const { sortWeeks } = require('./shopLidl');
const { addMarkets } = require('./shopMarkets');

const HOST = 'www.edeka.de';
const MARKET_RE = /^\d{4,12}$/;
const MAX_MARKETS = 3;
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
/**
 * Reads one page of edeka.de with the global fetch and without own headers, the way the working diagnosis did. Only
 * https addresses of www.edeka.de are asked, also after a redirect.
 *
 * @param {string} path path with query
 * @param {number} timeoutMs time limit
 * @param {typeof fetch} [fetchImpl] fetch function, for tests
 * @returns {Promise<string>} the answer as text
 */
async function getText(path, timeoutMs, fetchImpl) {
    const run = fetchImpl || globalThis.fetch;
    if (typeof run !== 'function') {
        throw new Error('This Node.js has no fetch');
    }
    const signal = AbortSignal.timeout(timeoutMs);
    let url = new URL(`https://${HOST}${path}`);
    let res;
    for (let hop = 0; ; hop++) {
        try {
            res = await run(url.href, { method: 'GET', redirect: 'manual', signal });
        } catch (e) {
            // fetch only says "fetch failed", the reason (DNS, reset ...) is in the cause
            const why = e && e.cause && (e.cause.code || e.cause.message);
            throw new Error(
                e && e.name === 'TimeoutError'
                    ? 'Timeout'
                    : `Request failed: ${e && e.message}${why ? ` (${why})` : ''}`,
            );
        }
        if (![301, 302, 303, 307, 308].includes(res.status)) {
            break;
        }
        const location = res.headers && res.headers.get && res.headers.get('location');
        const next = location ? new URL(location, url) : null;
        if (!next || next.protocol !== 'https:' || next.host !== HOST || hop >= MAX_REDIRECTS) {
            throw new Error(`Redirect refused (HTTP ${res.status})`);
        }
        url = next;
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    const length = Number(res.headers && res.headers.get && res.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_BYTES) {
        throw new Error('Answer is too large');
    }
    const body = await res.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) {
        throw new Error('Answer is too large');
    }
    return body;
}

/**
 * @param {unknown} value one market number
 * @returns {string} the market number, empty when it is not valid
 */
function cleanMarket(value) {
    const s = String(value || '').trim();
    return MARKET_RE.test(s) ? s : '';
}

/**
 * @param {unknown} value one or more market numbers separated by comma, semicolon or space
 * @returns {string[]} the market numbers (at most three, each once); empty when one of them is not valid
 */
function cleanMarkets(value) {
    const parts = String(value || '')
        .split(/[\s,;]+/)
        .filter(Boolean);
    const markets = parts.map(cleanMarket);
    if (!markets.length || markets.some(m => !m)) {
        return [];
    }
    return [...new Set(markets)].slice(0, MAX_MARKETS);
}

/**
 * @param {unknown} value date text (YYYY-MM-DD...) or timestamp in milliseconds or seconds
 * @returns {string} the day in Germany, empty when there is none
 */
function dayOf(value) {
    if (value === null || value === undefined || value === '') {
        return '';
    }
    if (typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value)) {
        const d = value.slice(0, 10);
        return DAY_RE.test(d) ? d : '';
    }
    const n = Number(value);
    if (!Number.isFinite(n) || n < 1e9) {
        return '';
    }
    const date = new Date(n < 1e11 ? n * 1000 : n);
    return Number.isNaN(date.getTime()) ? '' : berlinDay(date);
}

/**
 * @param {unknown} value picture link
 * @returns {string} https link, empty for everything else
 */
function pictureOf(value) {
    if (typeof value !== 'string' || value.length > 4096) {
        return '';
    }
    try {
        const u = new URL(value.trim());
        return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    } catch {
        return '';
    }
}

/**
 * @param {string} value attribute value of the page
 * @returns {string} the value with its character references resolved, each only once
 */
function decode(value) {
    const named = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>' };
    return value.replace(/&(#x[0-9a-f]+|#\d+|quot|amp|apos|lt|gt);/gi, (all, ref) => {
        if (ref[0] !== '#') {
            return named[ref.toLowerCase()];
        }
        const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
}

/**
 * Turns one offer card of the page into the format of the offer scripts. The card carries the data of the offer for
 * the statistics of EDEKA (name, price, end, category), the text and the picture are read from the card itself.
 *
 * @param {string} card HTML of one card
 * @param {string} market market number
 * @returns {{ key: string, offer: object | null } | null} null when the card holds no offer; offer is null when it has
 * no name, no price (percent promotion) or no end
 */
function parseCard(card, market) {
    const m = card.match(/data-tracking-event="\[&quot;show_promotion&quot;,([^"]*)\]"/);
    if (!m) {
        return null;
    }
    let data;
    try {
        data = JSON.parse(decode(m[1]));
    } catch {
        return null;
    }
    if (!data || (data.promotion_type && data.promotion_type !== 'OFFER')) {
        return null;
    }
    const name = plain(data.promotion_item_name);
    const price = amount(data.promotion_item_price);
    const until = dayOf(data.promotion_item_expiration_date);
    const id = String(data.promotion_id || '');
    const key = id || `${name}|${price}|${until}`;
    if (!name || price === null || !until) {
        return { key, offer: null };
    }
    const text = card.match(/<p class="line-clamp-2">([\s\S]*?)<\/p>/);
    const picture = card.match(/<img\b[^>]*?\ssrc="(https:\/\/offer-images\.api\.edeka\/[^"]*)"/);
    const category = plain(data.promotion_item_category);
    return {
        key,
        offer: {
            id,
            name,
            beschreibung: plain(text ? text[1] : '').slice(0, 200),
            einheit: '',
            kategorie: category === 'Sonstiges' ? '' : category,
            preisEuro: Math.round(price * 100) / 100,
            grundpreis: '',
            rabattText: '',
            bild: picture ? pictureOf(decode(picture[1])) : '',
            gueltigVon: '',
            gueltigBis: until,
            filiale: market,
            quelle: 'edeka.de / Marktseite',
        },
    };
}

/**
 * @param {string} html offer page of a market
 * @param {string} market market number
 * @returns {{ total: number, offers: object[], skipped: number }} the offers with price and end
 */
function parsePage(html, market) {
    // the page names its own address, also in JSON with escaped slashes
    if (!html.replace(/\\\//g, '/').includes(`/maerkte/${market}/`)) {
        throw new Error('The page does not belong to the market');
    }
    const byKey = new Map();
    for (const part of html.split(/<article\b/).slice(1)) {
        const card = parseCard(part.split('</article>')[0], market);
        if (!card) {
            continue;
        }
        const before = byKey.get(card.key);
        if (!before) {
            byKey.set(card.key, card.offer);
        } else if (card.offer) {
            // highlights are shown a second time in their group: keep what only one of the cards has
            before.kategorie ||= card.offer.kategorie;
            before.beschreibung ||= card.offer.beschreibung;
            before.bild ||= card.offer.bild;
        }
    }
    if (!byKey.size) {
        throw new Error('Unexpected page: no offers in it');
    }
    const offers = [...byKey.values()].filter(Boolean);
    if (!offers.length) {
        throw new Error('No offer with price and end on the page');
    }
    return { total: byKey.size, offers, skipped: byKey.size - offers.length };
}

/**
 * @param {object} p offer
 * @returns {object} compact form for the archive, with the picture
 */
function archiveEntry(p) {
    return {
        id: p.id || '',
        name: p.name,
        beschreibung: String(p.beschreibung || '').slice(0, 120),
        kategorien: p.kategorie ? [p.kategorie] : [],
        preisEuro: p.preisEuro || null,
        gueltigVon: p.gueltigVon || '',
        gueltigBis: p.gueltigBis,
        einheit: '',
        rabattProzent: 0,
        bild: p.bild || '',
    };
}

/**
 * @param {object[]} old offers of the archive so far
 * @param {object[]} offers offers that were read
 * @param {string} today YYYY-MM-DD
 * @returns {object[]} the new archive
 */
function updateArchive(old, offers, today) {
    return mergeArchive(old, offers, {
        key: p => `${p.id || p.name}|${p.gueltigBis}`,
        entry: archiveEntry,
        today,
        days: ARCHIVE_DAYS,
        max: ARCHIVE_MAX,
    });
}

/**
 * Reads the markets. A market that fails does not stop the others; after an HTTP 403 or 429 no further market is
 * asked, so the interface is not hammered.
 *
 * @param {object} o options
 * @param {unknown} o.markets one or more market numbers
 * @param {number} [o.timeoutMs] time limit per request
 * @param {typeof fetch} [o.fetchImpl] fetch function, for tests
 * @param {Date} [o.now] time, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number, skipped: number, errors: string[], markets: string[] }>} the offers
 */
async function fetchEdeka(o) {
    const markets = cleanMarkets(o.markets);
    if (!markets.length) {
        throw new Error('The EDEKA market number is not valid (digits only, for example 54321)');
    }
    const today = berlinDay(o.now);
    const byKey = new Map();
    const errors = [];
    const done = [];
    let total = 0;
    let skipped = 0;
    for (const market of markets) {
        try {
            const html = await getText(
                `/maerkte/${encodeURIComponent(market)}/angebote/`,
                o.timeoutMs || 25000,
                o.fetchImpl,
            );
            const r = parsePage(html, market);
            total += r.total;
            skipped += r.skipped;
            done.push(market);
            for (const item of r.offers) {
                // the same offer in several markets counts once, a picture that only one market has is kept
                const key = `${item.name}|${item.beschreibung}|${item.preisEuro}|${item.gueltigBis}`;
                const before = byKey.get(key);
                if (!before) {
                    byKey.set(key, item);
                } else {
                    addMarkets(before, item);
                    if (!before.bild && item.bild) {
                        before.bild = item.bild;
                    }
                }
            }
        } catch (e) {
            const hint = e.message === 'HTTP 404' ? ' (use the number from edeka.de/maerkte/<number>/angebote/)' : '';
            errors.push(`${market}: ${e.message}${hint}`);
            if (/HTTP (?:403|429)/.test(e.message)) {
                break;
            }
        }
    }
    if (!done.length) {
        throw new Error(errors.join('; '));
    }
    const all = [...byKey.values()];
    const { current, next } = sortWeeks(all, today);
    return { today, current, next, all, total, skipped, errors, markets: done };
}

module.exports = { cleanMarket, cleanMarkets, dayOf, parseCard, parsePage, updateArchive, fetchEdeka };
