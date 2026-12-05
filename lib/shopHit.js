'use strict';

/**
 * Reads the offers of HIT markets from the public offer page of the market (hit.de/maerkte/<market>/angebote).
 * Every offer card of the page carries its data as JSON in the attribute "data-leaflet" (price, app price, validity,
 * picture, category), so nothing is guessed from the visible text. The page is not an official interface and can
 * change. The result has the format of the offer scripts ("produkte" with name, beschreibung, preisEuro,
 * gueltigVon, gueltigBis, bild ...), so ShelfMate reads it like any other saved offers. Every offer keeps its own
 * validity, no week is invented. Permanent low prices ("Dauer Discount") are not taken over.
 */

const { httpGet } = require('./shopHttp');
const { mergeArchive, DAY_RE } = require('./shopArchive');
const { berlinDay } = require('./shopKaufland');
const { sortWeeks } = require('./shopLidl');
const { addMarkets } = require('./shopMarkets');

const HOST = 'www.hit.de';
const MARKET_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const MAX_MARKETS = 3;
const MIN_OFFERS = 20;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
const FEATURED = 'Unsere Wochenangebote';
const HEADERS = {
    Accept: 'text/html,application/xhtml+xml',
    'Accept-Language': 'de-DE,de;q=0.9',
    'Accept-Encoding': 'identity',
    'User-Agent': 'Mozilla/5.0 (ShelfMate HIT Import 0.2)',
};
const ENTITIES = {
    quot: '"',
    apos: "'",
    amp: '&',
    lt: '<',
    gt: '>',
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    euro: '€',
    auml: 'ä',
    ouml: 'ö',
    uuml: 'ü',
    Auml: 'Ä',
    Ouml: 'Ö',
    Uuml: 'Ü',
    szlig: 'ß',
};

/**
 * @param {unknown} value one market, the name from the address of the market page (for example "langen") or the whole address
 * @returns {string} the name of the market, empty when it is not valid
 */
function cleanMarket(value) {
    let s = String(value || '')
        .trim()
        .toLowerCase();
    const m = s.match(/hit\.de\/maerkte\/([^/?#\s]+)/);
    if (m) {
        s = m[1];
    }
    return MARKET_RE.test(s) ? s : '';
}

/**
 * @param {unknown} value one or more markets separated by comma, semicolon or space
 * @returns {string[]} the markets (at most three, each once); empty when one of them is not valid
 */
function cleanMarkets(value) {
    const parts = String(value || '')
        .split(/[\s,;]+/)
        .filter(Boolean);
    const markets = parts.map(cleanMarket);
    if (!markets.length || markets.some(s => !s)) {
        return [];
    }
    return [...new Set(markets)].slice(0, MAX_MARKETS);
}

/**
 * @param {unknown} s text with HTML entities
 * @returns {string} the plain text
 */
function entities(s) {
    return String(s === undefined || s === null ? '' : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
        if (e[0] === '#') {
            const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
            return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
        }
        return Object.prototype.hasOwnProperty.call(ENTITIES, e) ? ENTITIES[e] : all;
    });
}

/**
 * @param {unknown} s text
 * @returns {string} plain text in one line
 */
function tidy(s) {
    return entities(s)
        .replace(/[\u00ad\u200b-\u200f\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {unknown} v price as number or text
 * @returns {number | null} the price in euro, null when there is none
 */
function money(v) {
    if (v === null || v === undefined || String(v).trim() === '') {
        return null;
    }
    const s = String(v).trim().replace(/[€\s]/g, '').replace(',', '.');
    if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(s)) {
        return null;
    }
    return Math.round(Number(s) * 100) / 100;
}

/**
 * @param {unknown} stamp time stamp such as 2026-11-23T00:00:00+01:00
 * @returns {string} the day YYYY-MM-DD, empty when there is none
 */
function dayOf(stamp) {
    const m = String(stamp || '').match(/^(\d{4}-\d\d-\d\d)T/);
    if (!m) {
        return '';
    }
    const t = new Date(`${m[1]}T12:00:00Z`);
    return Number.isFinite(t.getTime()) && t.toISOString().startsWith(m[1]) ? m[1] : '';
}

/**
 * @param {object} o offer card
 * @returns {string} link of the picture on a HIT server, empty when there is none
 */
function pictureOf(o) {
    for (const raw of [o.image && o.image.mobile, o.image && o.image.tablet, o.image && o.image.desktop]) {
        try {
            const u = new URL(String(raw));
            if (u.protocol === 'https:' && /(^|\.)hit\.(de|com)$/.test(u.hostname)) {
                return u.href;
            }
        } catch {
            // next one
        }
    }
    return '';
}

/**
 * Turns one offer card into the format of the offer scripts.
 *
 * @param {object} o data of the card (data-leaflet)
 * @param {string} market name of the market
 * @returns {object} the offer
 */
function normalizeOffer(o, market) {
    const name = tidy(o.headline);
    const from = dayOf(o.validFrom);
    const to = dayOf(o.validTo);
    const price = money(o.price);
    if (
        !/^\d{1,16}$/.test(String(o.id === undefined ? '' : o.id)) ||
        !name ||
        !from ||
        !to ||
        from > to ||
        price === null
    ) {
        throw new Error(`Required data missing: ${o.id}`);
    }
    const app = money(o.appPrice);
    const category = tidy((o.category && o.category.name) || '') || 'Unbekannt';
    const before = String((o.priceTag && o.priceTag.badgeBelowText) || o.stringBelowPrice || '').match(
        /Preis\s+Vorwoche\s+(\d+[.,]\d{2})/i,
    );
    const percent = String((o.priceTag && o.priceTag.badgeText) || o.badgeText || '').match(/(?:-\s*)?(\d{1,2})\s*%/);
    const ean = String(o.ean || '').trim();
    const deposit = tidy(o.deposit || '');
    return {
        id: String(o.id),
        artikelNr: ean,
        name,
        marke: '',
        beschreibung: tidy(o.text || o.overview),
        einheit: '',
        kategorie: category,
        kategorien: o.is_featured ? [FEATURED, category] : [category],
        preisEuro: price,
        xtraPreisEuro: app,
        preisNurMitXtra: false,
        normalpreisEuro: before ? money(before[1]) : null,
        rabattProzent: percent ? Number(percent[1]) : 0,
        bild: pictureOf(o),
        gueltigVon: from,
        gueltigBis: to,
        pfandHinweis: deposit,
        filiale: market,
        quelle: 'hit.de / data-leaflet',
        aktionsphase: 'ungeprueft',
    };
}

/**
 * @param {string} html offer page of a market
 * @returns {{ count: number, rows: object[], errors: string[] }} the data of all cards
 */
function readLeaflets(html) {
    const rows = [];
    const errors = [];
    let count = 0;
    for (const m of String(html).matchAll(/\bdata-leaflet\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
        count++;
        try {
            rows.push(JSON.parse(entities(m[1] === undefined ? m[2] : m[1])));
        } catch (e) {
            errors.push(`Card ${count}: ${e.message}`);
        }
    }
    return { count, rows, errors };
}

/**
 * @param {string} html offer page of a market
 * @param {string} market name of the market
 * @returns {{ count: number, offers: object[], permanent: number, duplicates: number, bad: number }} the offers of the week
 */
function parseOffers(html, market) {
    const { count, rows, errors } = readLeaflets(html);
    const found = new Map();
    let permanent = 0;
    let duplicates = 0;
    let bad = errors.length;
    for (const entry of rows) {
        if (!entry || typeof entry !== 'object') {
            bad++;
            continue;
        }
        if (entry.priceTag && entry.priceTag.type === 'discount') {
            permanent++;
            continue;
        }
        try {
            const item = normalizeOffer(entry, market);
            const saved = found.get(item.id);
            if (!saved) {
                found.set(item.id, item);
                continue;
            }
            // the same offer in several categories counts once
            duplicates++;
            for (const c of item.kategorien) {
                if (!saved.kategorien.includes(c)) {
                    saved.kategorien.push(c);
                }
            }
            if (item.xtraPreisEuro && !saved.xtraPreisEuro) {
                saved.xtraPreisEuro = item.xtraPreisEuro;
            }
        } catch {
            bad++;
        }
    }
    return { count, offers: [...found.values()], permanent, duplicates, bad };
}

/**
 * @param {unknown} url address of a market page
 * @returns {string} the market name of the address, empty when it is not a market page of hit.de
 */
function marketOfUrl(url) {
    let u;
    try {
        u = new URL(String(url || ''), `https://${HOST}/`);
    } catch {
        return '';
    }
    const m = u.hostname === HOST && u.pathname.match(/^\/maerkte\/([^/]+)\/?$/);
    if (!m) {
        return '';
    }
    try {
        return cleanMarket(decodeURIComponent(m[1]));
    } catch {
        return '';
    }
}

/**
 * The markets of the market finder page (hit.de/maerkte): the page carries the list as JSON in the attribute
 * "data-stores".
 *
 * @param {string} html page of the market finder
 * @returns {{ id: string, name: string, street: string, zip: string, city: string, lat: number, lng: number }[]} the markets, empty when the page has no list
 */
function marketList(html) {
    const m = String(html).match(/\bdata-stores\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (!m) {
        return [];
    }
    let list;
    try {
        list = JSON.parse(entities(m[1] === undefined ? m[2] : m[1]));
    } catch {
        return [];
    }
    const out = [];
    for (const x of Array.isArray(list) ? list : []) {
        const id = marketOfUrl(x && x.url);
        const lat = Number(x && x.location && x.location.latitude);
        const lng = Number(x && x.location && x.location.longitude);
        if (id && Number.isFinite(lat) && Number.isFinite(lng) && !out.some(o => o.id === id)) {
            out.push({
                id,
                name: tidy(x.name),
                street: tidy(x.street),
                zip: String(x.zip || '').trim(),
                city: tidy(x.city),
                lat,
                lng,
            });
        }
    }
    return out;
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
        xtraPreisEuro: p.xtraPreisEuro || null,
        gueltigVon: p.gueltigVon,
        gueltigBis: p.gueltigBis,
        einheit: '',
        rabattProzent: Number(p.rabattProzent) || 0,
        bild: p.bild || '',
    };
}

/**
 * @param {object[]} old archive so far
 * @param {object[]} offers offers that were read
 * @param {string} today YYYY-MM-DD
 * @returns {object[]} the new archive
 */
function updateArchive(old, offers, today) {
    return mergeArchive(old, offers, {
        key: p => `${p.id || p.name}|${p.gueltigVon}|${p.gueltigBis}`,
        entry: archiveEntry,
        today,
        days: ARCHIVE_DAYS,
        max: ARCHIVE_MAX,
    });
}

/**
 * Reads the offer pages of the markets.
 *
 * @param {object} o options
 * @param {unknown} o.markets one or more markets, see cleanMarkets
 * @param {Date} [o.now] time, for tests
 * @param {number} [o.timeoutMs] time limit of a request
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number, errors: string[], markets: string[] }>} the offers
 */
async function fetchHit(o) {
    const markets = cleanMarkets(o.markets);
    if (!markets.length) {
        throw new Error('The HIT market is not valid (the name from the address, for example langen)');
    }
    const today = berlinDay(o.now);
    const byKey = new Map();
    const errors = [];
    const done = [];
    let total = 0;
    for (const market of markets) {
        try {
            const html = await httpGet({
                host: HOST,
                path: `/maerkte/${encodeURIComponent(market)}/angebote`,
                headers: HEADERS,
                timeoutMs: o.timeoutMs || 30000,
                request: o.request,
            });
            const r = parseOffers(html, market);
            total += r.count;
            if (r.offers.length < MIN_OFFERS) {
                throw new Error(`Protection stop: only ${r.offers.length} offers, the page is incomplete`);
            }
            done.push(market);
            for (const item of r.offers) {
                // the same offer in several markets counts once, a picture that only one market has is kept
                const key = `${item.name}|${item.beschreibung}|${item.preisEuro}|${item.gueltigVon}|${item.gueltigBis}`;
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
            errors.push(`${market}: ${e.message}`);
            if (/HTTP (?:403|429)/.test(e.message)) {
                break;
            }
        }
    }
    if (!done.length) {
        throw new Error(errors.join('; '));
    }
    const all = [...byKey.values()].filter(p => DAY_RE.test(p.gueltigBis));
    const { current, next } = sortWeeks(all, today);
    return { today, current, next, all, total, errors, markets: done };
}

module.exports = {
    cleanMarket,
    cleanMarkets,
    normalizeOffer,
    readLeaflets,
    marketList,
    parseOffers,
    updateArchive,
    fetchHit,
};
