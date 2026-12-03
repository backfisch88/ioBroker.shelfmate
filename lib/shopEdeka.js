'use strict';

/**
 * Reads the offers of EDEKA markets from the web interface of edeka.de (no login, no certificate). The interface is
 * not official and can change. The result has the format of the offer scripts ("produkte" with name, beschreibung,
 * preisEuro, gueltigBis, bild ...), so ShelfMate reads it like any other saved offers.
 *
 * EDEKA gives only the end of an offer, no start. The start stays empty, it is never guessed: an offer counts as
 * current until its end. Offers without a price (percent promotions) are not taken over, and an answer that holds
 * the offers of all of Germany instead of the market is refused.
 */

const { mergeArchive, DAY_RE } = require('./shopArchive');
const { berlinDay, plain, amount } = require('./shopKaufland');
const { sortWeeks } = require('./shopLidl');

const HOST = 'www.edeka.de';
const MARKET_RE = /^\d{4,12}$/;
const MAX_MARKETS = 3;
const MAX_BYTES = 16 * 1024 * 1024;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
const HEADERS = {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
    'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    Referer: 'https://www.edeka.de/',
};

/**
 * Reads one page of edeka.de with the global fetch, the way the working diagnosis did: EDEKA answered the same
 * request with HTTP 403 when it was sent in another way. Only edeka.de is asked and redirects are refused.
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
    let res;
    try {
        res = await run(`https://${HOST}${path}`, {
            method: 'GET',
            headers: HEADERS,
            redirect: 'error',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (e) {
        throw new Error(e && e.name === 'TimeoutError' ? 'Timeout' : `Request failed: ${e && e.message}`);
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
 * Turns one offer of EDEKA into the format of the offer scripts.
 *
 * @param {unknown} raw offer of the interface
 * @param {string} market market number
 * @returns {object | null} offer, null when it has no name, no price (percent promotion) or no end
 */
function normalizeOffer(raw, market) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }
    const r = raw;
    const name = plain(r.titel);
    const price = typeof r.preis === 'string' || typeof r.preis === 'number' ? amount(r.preis) : null;
    const until = dayOf(r.gueltig_bis);
    const from = dayOf(r.gueltig_von);
    // 0,00 € is a percent promotion ("15 % Rabatt auf ..."), not a price; without an end the offer cannot be placed
    if (!name || price === null || !until || (from && until < from)) {
        return null;
    }
    const id = r.angebotid ?? r.externeid;
    return {
        id: id === null || id === undefined ? '' : String(id),
        name,
        beschreibung: [plain(r.beschreibung), plain(r.zusatztext)].filter(Boolean).join(', ').slice(0, 200),
        einheit: '',
        kategorie: plain(r.warengruppe),
        preisEuro: Math.round(price * 100) / 100,
        grundpreis: plain(r.basicPrice),
        rabattText: plain(r.nachlass),
        bild: pictureOf(r.bild_app) || pictureOf(r.bild_web130) || pictureOf(r.bild_web90),
        gueltigVon: from,
        gueltigBis: until,
        filiale: market,
        quelle: 'edeka.de / offers',
    };
}

/**
 * @param {unknown} data answer of the interface
 * @param {string} market market number
 * @returns {{ total: number, offers: object[], skipped: number }} the offers with price and end
 */
function parseOffers(data, market) {
    const d = data && typeof data === 'object' ? data : null;
    if (!d || !Array.isArray(d.docs)) {
        throw new Error('Unexpected answer: no offers in it');
    }
    if (d.national === true) {
        throw new Error('The answer holds the offers of all of Germany, not of the market');
    }
    if (!d.docs.length) {
        throw new Error('The market has no offers, the data is incomplete');
    }
    const byId = new Map();
    for (const raw of d.docs) {
        const o = normalizeOffer(raw, market);
        if (o) {
            byId.set(o.id || `${o.name}|${o.preisEuro}|${o.gueltigBis}`, o);
        }
    }
    if (!byId.size) {
        throw new Error('No offer with price and end in the answer');
    }
    return { total: d.docs.length, offers: [...byId.values()], skipped: d.docs.length - byId.size };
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
            const body = await getText(
                `/eh/service/eh/offers?marketId=${encodeURIComponent(market)}&limit=99999`,
                o.timeoutMs || 25000,
                o.fetchImpl,
            );
            let data;
            try {
                data = JSON.parse(body);
            } catch {
                throw new Error('The answer is not JSON');
            }
            const r = parseOffers(data, market);
            total += r.total;
            skipped += r.skipped;
            done.push(market);
            for (const item of r.offers) {
                // the same offer in several markets counts once, a picture that only one market has is kept
                const key = `${item.name}|${item.beschreibung}|${item.preisEuro}|${item.gueltigBis}`;
                const before = byKey.get(key);
                if (!before) {
                    byKey.set(key, item);
                } else if (!before.bild && item.bild) {
                    before.bild = item.bild;
                }
            }
        } catch (e) {
            errors.push(`${market}: ${e.message}`);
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

module.exports = { cleanMarket, cleanMarkets, dayOf, normalizeOffer, parseOffers, updateArchive, fetchEdeka };
