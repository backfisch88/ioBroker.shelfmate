'use strict';

/**
 * Reads the offers of Lidl stores from the offer interface of the Lidl Plus app (no login, no certificate). The
 * interface is not official and can change. The result has the format of the offer scripts ("produkte" with name,
 * beschreibung, einheit, preisEuro, gueltigVon, gueltigBis, bild ...), so ShelfMate reads it like any other saved
 * offers. Every offer keeps its own validity, no week is invented.
 */

const { httpGet } = require('./shopHttp');
const { mergeArchive, DAY_RE } = require('./shopArchive');
const { berlinDay, addDays } = require('./shopKaufland');
const { addMarkets } = require('./shopMarkets');

const HOST = 'offers.lidlplus.com';
const STORE_RE = /^DE\d{3,5}$/;
const MAX_STORES = 3;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
const HEADERS = {
    Accept: 'application/json',
    'Accept-Language': 'de-DE',
    'Accept-Encoding': 'identity',
    'User-Agent': 'LidlPlus/17.0.5 Android okhttp/4.12.0',
    'X-Client-Version': '17.0.5',
    'X-Client-Platform': 'android',
};

/**
 * @param {unknown} value one store number such as DE1234
 * @returns {string} the store number, empty when it is not valid
 */
function cleanStore(value) {
    const s = String(value || '')
        .trim()
        .toUpperCase();
    return STORE_RE.test(s) ? s : '';
}

/**
 * @param {unknown} value one or more store numbers separated by comma, semicolon or space
 * @returns {string[]} the store numbers (at most three, each once); empty when one of them is not valid
 */
function cleanStores(value) {
    const parts = String(value || '')
        .split(/[\s,;]+/)
        .filter(Boolean);
    const stores = parts.map(cleanStore);
    if (!stores.length || stores.some(s => !s)) {
        return [];
    }
    return [...new Set(stores)].slice(0, MAX_STORES);
}

/**
 * @param {unknown} value value of the interface
 * @returns {string} the day YYYY-MM-DD, empty when there is none
 */
function dayOf(value) {
    const s = typeof value === 'string' ? value.slice(0, 10) : '';
    return DAY_RE.test(s) ? s : '';
}

/**
 * @param {unknown} value number or text such as "1,29" or "1.29 €"
 * @returns {number | null} price, null when there is no price
 */
function priceOf(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
    }
    if (typeof value !== 'string') {
        return null;
    }
    const s = value
        .trim()
        .replace(/\s*(?:€|EUR)\s*$/i, '')
        .replace(',', '.');
    const n = /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN;
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * @param {unknown} value text of the interface
 * @returns {string} trimmed text, empty for everything else
 */
function text(value) {
    return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/**
 * @param {unknown} value picture link
 * @returns {string} https link, empty for everything else
 */
function pictureOf(value) {
    return typeof value === 'string' && /^https:\/\/[^\s]+$/i.test(value.trim()) ? value.trim() : '';
}

/**
 * Turns one offer of the interface into the format of the offer scripts.
 *
 * @param {unknown} raw offer of the interface
 * @param {string} store store number
 * @returns {object | null} offer, null when it has no price or no clear validity
 */
function normalizeOffer(raw, store) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return null;
    }
    const r = raw;
    const brand = text(r.brand);
    const title = text(r.title);
    const box = r.priceBox && typeof r.priceBox === 'object' ? r.priceBox : {};
    const price = priceOf(box.largePartNumeric ?? box.largePartString);
    const before = priceOf(box.smallPartNumeric ?? box.smallPartString);
    const from = dayOf(r.startValidityDate);
    const to = dayOf(r.endValidityDate);
    // an offer without a price ("Spare 20 %") cannot be compared, one without a clear validity cannot be placed
    if (!title || price === null || !from || !to || to < from) {
        return null;
    }
    const name = brand && !title.toLowerCase().startsWith(brand.toLowerCase()) ? `${brand} ${title}` : title;
    const message = text(box.discountMessage);
    const percent = Number((message.match(/(\d{1,2})\s*%/) || [])[1]);
    return {
        id: r.id === null || r.id === undefined ? '' : String(r.id),
        name,
        marke: brand,
        beschreibung: '',
        einheit: text(r.packaging),
        kategorie: text(r.category),
        preisEuro: price,
        normalpreisEuro: before !== null && before > price ? before : null,
        grundpreis: text(r.pricePerUnit),
        rabattProzent: Number.isFinite(percent) && percent > 0 ? percent : 0,
        rabattText: message,
        angebotsart: text(r.offerType),
        bild: pictureOf(r.imageUrl),
        gueltigVon: from,
        gueltigBis: to,
        filiale: store,
        quelle: 'lidl plus / offers',
    };
}

/**
 * @param {unknown} data answer of the interface
 * @param {string} store store number
 * @returns {{ total: number, offers: object[], skipped: number }} the offers with price and validity
 */
function parseOffers(data, store) {
    const list = data && typeof data === 'object' && Array.isArray(data.offers) ? data.offers : null;
    if (!list) {
        throw new Error('Unexpected answer: no offers in it');
    }
    if (!list.length) {
        throw new Error('The store has no offers, the data is incomplete');
    }
    const offers = [];
    for (const raw of list) {
        const o = normalizeOffer(raw, store);
        if (o) {
            offers.push(o);
        }
    }
    if (!offers.length) {
        throw new Error('No offer with price and validity in the answer');
    }
    return { total: list.length, offers, skipped: list.length - offers.length };
}

/**
 * @param {string} today YYYY-MM-DD
 * @returns {string} the Sunday of this week (today when it is Sunday)
 */
function weekEnd(today) {
    return addDays(today, (7 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7);
}

/**
 * Sorts the offers: current = valid today or starting later this week, next = starting after this week.
 * Offers that are over are not in either list (the archive keeps them).
 *
 * @param {object[]} offers all offers that were read
 * @param {string} today YYYY-MM-DD
 * @returns {{ current: object[], next: object[] }} offers by time
 */
function sortWeeks(offers, today) {
    const end = weekEnd(today);
    const current = [];
    const next = [];
    for (const item of offers) {
        if (item.gueltigBis < today) {
            item.aktionsphase = 'abgelaufen';
        } else if (item.gueltigVon > end) {
            item.aktionsphase = 'naechsteWoche';
            next.push(item);
        } else {
            item.aktionsphase = item.gueltigVon > today ? 'inKuerze' : 'aktuell';
            current.push(item);
        }
    }
    return { current, next };
}

/**
 * @param {object} p offer
 * @returns {object} compact form for the archive, with the picture
 */
function archiveEntry(p) {
    return {
        id: p.id || '',
        name: p.name,
        beschreibung: '',
        kategorien: p.kategorie ? [p.kategorie] : [],
        preisEuro: p.preisEuro || null,
        gueltigVon: p.gueltigVon,
        gueltigBis: p.gueltigBis,
        einheit: p.einheit || '',
        rabattProzent: Number(p.rabattProzent) || 0,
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
        key: p => `${p.id || p.name}|${p.gueltigVon}|${p.gueltigBis}`,
        entry: archiveEntry,
        today,
        days: ARCHIVE_DAYS,
        max: ARCHIVE_MAX,
    });
}

/**
 * Reads the stores. A store that fails does not stop the others; after an HTTP 403 or 429 no further store is
 * asked, so the interface is not hammered.
 *
 * @param {object} o options
 * @param {unknown} o.stores one or more store numbers such as DE1234
 * @param {number} [o.timeoutMs] time limit per request
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @param {Date} [o.now] time, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number, skipped: number, errors: string[], stores: string[] }>} the offers
 */
async function fetchLidl(o) {
    const stores = cleanStores(o.stores);
    if (!stores.length) {
        throw new Error('The Lidl store number is not valid (for example DE1234)');
    }
    const today = berlinDay(o.now);
    const byKey = new Map();
    const errors = [];
    const done = [];
    let total = 0;
    let skipped = 0;
    for (const store of stores) {
        try {
            const body = await httpGet({
                host: HOST,
                path: `/app/api/v4/DE/${encodeURIComponent(store)}/offers`,
                headers: HEADERS,
                timeoutMs: o.timeoutMs || 20000,
                request: o.request,
            });
            let data;
            try {
                data = JSON.parse(body);
            } catch {
                throw new Error('The answer is not JSON');
            }
            const r = parseOffers(data, store);
            total += r.total;
            skipped += r.skipped;
            done.push(store);
            for (const item of r.offers) {
                // the same offer in several stores counts once, a picture that only one store has is kept
                const key = `${item.name}|${item.einheit}|${item.preisEuro}|${item.gueltigVon}|${item.gueltigBis}`;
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
            errors.push(`${store}: ${e.message}`);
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
    return { today, current, next, all, total, skipped, errors, stores: done };
}

module.exports = {
    cleanStore,
    cleanStores,
    normalizeOffer,
    parseOffers,
    sortWeeks,
    weekEnd,
    updateArchive,
    fetchLidl,
};
