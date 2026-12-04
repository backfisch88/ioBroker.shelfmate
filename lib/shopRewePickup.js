'use strict';

/**
 * Reads the offers of the REWE pickup shop (www.rewe.de, no login, no certificate). The interface is not official
 * and can change. It is an alternative to the offers with certificate (shopRewe.js) or an addition to them.
 *
 * What the shop gives is not the same as the leaflet of the store:
 * - the price is the price of the pickup shop and can differ from the price in the store
 * - the shop names the end of an offer, never its start (the start stays empty, it is not guessed)
 * - the whole pickup shop is read (two filters, every page), so there are more offers than in the leaflet
 *
 * Offers with the certificate always win: in the combined mode every offer of the certificate stays as it is and an
 * offer of the shop is only added when it is surely no double of it. When in doubt it is left out.
 */

const { httpGet } = require('./shopHttp');
const { berlinDay } = require('./shopKaufland');
const { cleanMarket } = require('./shopRewe');

const HOST = 'www.rewe.de';
const SOURCE = 'rewe-pickup';
const PER_PAGE = 40;
const MAX_PAGES_PER_FILTER = 70;
const MAX_REQUESTS = 120;
const MIN_COOLDOWN_MS = 15 * 60 * 1000;
const MAX_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const CATEGORY = 'Pickup-Shop';
const FILTERS = [
    { attribute: 'discounted', facet: 'DISCOUNTED' },
    { attribute: 'hasLoyaltyBonus', facet: 'HAS_LOYALTY_BONUS' },
];
const HEADERS = {
    Accept: 'application/json',
    'Accept-Language': 'de-DE,de;q=0.9',
    'Accept-Encoding': 'identity',
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
};

/**
 * @param {unknown} v value
 * @returns {boolean} true for a finite number
 */
const isNumber = v => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {unknown} v amount in cent
 * @returns {number | null} amount in euro
 */
function euros(v) {
    return isNumber(v) ? Math.round(v) / 100 : null;
}

/**
 * @param {unknown} value postcode
 * @returns {string} the postcode, empty when it is not five digits
 */
function cleanPostcode(value) {
    const s = String(value || '').trim();
    return /^\d{5}$/.test(s) ? s : '';
}

/**
 * @param {{ market: string, postcode: string }} o market and postcode
 * @param {string} attribute filter
 * @param {number} page page, starting with 1
 * @returns {string} path with query (serviceTypes is a plain text, an array form is refused by the shop)
 */
function buildPath(o, attribute, page) {
    const q = new URLSearchParams();
    q.set('market', o.market);
    q.set('postcode', o.postcode);
    q.set('serviceTypes', 'PICKUP');
    q.set('attribute', attribute);
    q.set('page', String(page));
    q.set('objectsPerPage', String(PER_PAGE));
    return `/shop/api/products?${q.toString()}`;
}

/**
 * Checks that the answer is the page that was asked for. Anything else is an error, nothing is taken over.
 *
 * @param {object} raw answer of the shop
 * @param {string} attribute filter that was asked
 * @param {string} market market that was asked
 * @param {number} page page that was asked
 * @returns {true} when the answer is right
 */
function verifyPage(raw, attribute, market, page) {
    if (!raw || !Array.isArray(raw._embedded && raw._embedded.products)) {
        throw new Error('Unexpected answer: _embedded.products is missing');
    }
    const facet = FILTERS.find(f => f.attribute === attribute);
    const selected = raw.search && raw.search.selectedFacets && raw.search.selectedFacets.attribute;
    const constraints =
        raw.quickFacets && Array.isArray(raw.quickFacets.constraints) ? raw.quickFacets.constraints : [];
    const applied =
        (Array.isArray(selected) && selected.includes(attribute)) ||
        constraints.some(x => x && facet && x.id === facet.facet && x.applied === true);
    if (!applied) {
        throw new Error(`The filter was not applied: ${attribute}`);
    }
    if (raw.search && raw.search.marketCode !== undefined && String(raw.search.marketCode) !== String(market)) {
        throw new Error(`Wrong market in the answer: ${raw.search.marketCode} instead of ${market}`);
    }
    const types = raw.search && raw.search.serviceTypes;
    if (types && !(Array.isArray(types) ? types : [types]).includes('PICKUP')) {
        throw new Error('The answer is not for PICKUP');
    }
    if (raw.pagination && raw.pagination.page !== undefined && Number(raw.pagination.page) !== page) {
        throw new Error(`Wrong page in the answer: ${raw.pagination.page} instead of ${page}`);
    }
    return true;
}

/**
 * @param {unknown} url picture link
 * @returns {string} https link, empty for everything else
 */
function pictureOf(url) {
    if (typeof url !== 'string' || url.length > 4096) {
        return '';
    }
    try {
        const u = new URL(url.trim());
        return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    } catch {
        return '';
    }
}

/**
 * The number in the path of a picture, like 483303 in .../0483303/2456_digital-image.png. The leaflet and the shop
 * use the same number for the same product in many cases (not in all).
 *
 * @param {unknown} url picture link
 * @returns {string} the number without leading zeros, empty when there is none
 */
function imageId(url) {
    const m = String(url || '').match(/\/(\d{4,10})\/[^/?#]+$/);
    return m ? String(Number(m[1])) : '';
}

/**
 * @param {unknown} text name
 * @returns {string} name in a form that can be compared
 */
function norm(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * Turns one product of the shop into an offer in the format of the offer scripts.
 *
 * @param {object} p product of the shop
 * @returns {object | null} offer, null when it has no name, no price or no end
 */
function normalizeProduct(p) {
    if (!p || typeof p !== 'object') {
        return null;
    }
    const articles = Array.isArray(p._embedded && p._embedded.articles) ? p._embedded.articles : [];
    const listing = a => (a && a._embedded && a._embedded.listing && a._embedded.listing.pricing) || null;
    const pricing =
        articles.map(listing).find(x => x && isNumber(x.currentRetailPrice)) || articles.map(listing).find(Boolean);
    const shopId = String(p.id === undefined || p.id === null ? '' : p.id);
    const name = String(p.productName || p.name || '')
        .replace(/\s+/g, ' ')
        .trim();
    const price = pricing ? euros(pricing.currentRetailPrice) : null;
    const until =
        pricing && pricing.discount && typeof pricing.discount.validTo === 'string'
            ? pricing.discount.validTo.slice(0, 10)
            : '';
    // without an end the offer cannot be placed in a week, without a price it is no offer
    if (!shopId || !name || price === null || !/^\d{4}-\d\d-\d\d$/.test(until)) {
        return null;
    }
    const bonus = p.loyaltyBonus && typeof p.loyaltyBonus === 'object' ? p.loyaltyBonus : null;
    const bonusTyp = bonus && bonus.bonusType ? String(bonus.bonusType).toUpperCase() : null;
    const bonusWert = bonus && isNumber(bonus.bonusValue) ? bonus.bonusValue : null;
    const bonusEuro = bonusTyp === 'CENT' ? euros(bonusWert) : null;
    const bonusProzent = ['PCT', 'PERCENT'].includes(bonusTyp) && bonusWert !== null ? bonusWert : null;
    const bonusRechnerisch =
        bonusEuro !== null ? bonusEuro : bonusProzent !== null ? Math.round(price * bonusProzent) / 100 : null;
    const detail = p._links && p._links.detail && p._links.detail.href;
    let link = '';
    if (typeof detail === 'string' && detail.startsWith('/') && !detail.startsWith('//')) {
        link = `https://${HOST}${detail}`;
    }
    const image = p.media && Array.isArray(p.media.images) ? p.media.images[0] : null;
    return {
        id: shopId,
        name,
        beschreibung: String((pricing && pricing.grammage) || '').slice(0, 120),
        kategorien: [CATEGORY],
        preisEuro: price,
        normalPreisEuro: pricing && pricing.discount ? euros(pricing.discount.regularPrice) : null,
        gueltigVon: '',
        gueltigBis: until,
        bonusEuro,
        bonusProzent,
        bonusTyp,
        bonusWert,
        bonusEuroRechnerisch: bonusRechnerisch,
        preisNachBonusRechnerisch:
            bonusRechnerisch !== null ? Math.round((price - bonusRechnerisch) * 100) / 100 : null,
        hatBonus: bonus !== null,
        bild: pictureOf(image && image._links && image._links.self && image._links.self.href),
        quelle: SOURCE,
        preisQuelle: 'rewe-pickup-shop',
        istFilialpreisBestaetigt: false,
        shopId,
        gtins: [...new Set(articles.map(a => String((a && a.gtin) || '')).filter(Boolean))],
        pfandEuro: pricing ? euros(pricing.totalRefund) : null,
        marke: String((p.brand && p.brand.name) || ''),
        produktUrl: link,
    };
}

/**
 * @param {unknown} message error text
 * @returns {number} milliseconds the shop is left alone, 0 when the error does not ask for it
 */
function cooldownFor(message) {
    return /HTTP (?:403|429)/.test(String(message)) ? MIN_COOLDOWN_MS : 0;
}

/**
 * Reads the pickup shop of one market: the filters "discounted" and "hasLoyaltyBonus", every page, one after the
 * other with a pause. An error on any page stops everything (nothing partial is returned), after HTTP 403/429 the
 * error carries the time (cooldownMs) in which the shop must not be asked again.
 *
 * @param {object} o options
 * @param {string} o.market market number
 * @param {string} o.postcode postcode of the market
 * @param {number} [o.timeoutMs] time limit per request
 * @param {() => number} [o.delayMs] pause between two requests in ms (default 1 to 2.5 seconds)
 * @param {(ms: number) => Promise<void>} [o.sleep] wait function, for tests
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @param {Date} [o.now] time, for tests
 * @returns {Promise<{ today: string, offers: object[], meta: object }>} the offers and how the read went
 */
async function fetchPickup(o) {
    const market = cleanMarket(o.market);
    const postcode = cleanPostcode(o.postcode);
    if (!market || !postcode) {
        throw new Error('The REWE pickup shop needs a valid market number and a postcode (five digits)');
    }
    // the adapter passes its own sleep (ends when the adapter stops), without one there is no pause
    const sleep = o.sleep || (async () => {});
    const delay = o.delayMs || (() => 1000 + Math.floor(Math.random() * 1500));
    const today = berlinDay(o.now);
    const byId = new Map();
    const stats = [];
    let requests = 0;
    for (const filter of FILTERS) {
        let totalPages = null;
        let counted = 0;
        let fetched = 0;
        let totalMin = null;
        let totalMax = null;
        let finished = false;
        for (let page = 1; page <= MAX_PAGES_PER_FILTER; page++) {
            if (requests >= MAX_REQUESTS) {
                throw new Error('Protection stop: too many pages');
            }
            if (requests) {
                await sleep(delay());
            }
            if (!o.now && berlinDay() !== today) {
                throw new Error('The day changed while reading, the pages do not belong together');
            }
            let raw;
            requests++;
            try {
                const text = await httpGet({
                    host: HOST,
                    path: buildPath({ market, postcode }, filter.attribute, page),
                    headers: HEADERS,
                    timeoutMs: o.timeoutMs || 30000,
                    maxBytes: 8 * 1024 * 1024,
                    request: o.request,
                });
                raw = JSON.parse(text);
            } catch (e) {
                const err = new Error(`${filter.attribute} page ${page}: ${e.message}`);
                err.cooldownMs = cooldownFor(e.message);
                throw err;
            }
            verifyPage(raw, filter.attribute, market, page);
            const paging = raw.pagination || {};
            if (Number.isInteger(paging.totalResultCount)) {
                totalMin = Math.min(totalMin === null ? Infinity : totalMin, paging.totalResultCount);
                totalMax = Math.max(totalMax === null ? -Infinity : totalMax, paging.totalResultCount);
                counted = paging.totalResultCount;
            }
            if (Number.isInteger(paging.totalPages)) {
                totalPages = Math.max(totalPages || 0, paging.totalPages);
            }
            const list = raw._embedded.products;
            fetched += list.length;
            for (const product of list) {
                const offer = normalizeProduct(product);
                if (!offer) {
                    continue;
                }
                const before = byId.get(offer.shopId);
                // both filters use the same product record; a bonus that only one of them has is kept
                if (!before) {
                    byId.set(offer.shopId, offer);
                } else if (!before.hatBonus && offer.hatBonus) {
                    Object.assign(before, {
                        bonusEuro: offer.bonusEuro,
                        bonusProzent: offer.bonusProzent,
                        bonusTyp: offer.bonusTyp,
                        bonusWert: offer.bonusWert,
                        bonusEuroRechnerisch: offer.bonusEuroRechnerisch,
                        preisNachBonusRechnerisch: offer.preisNachBonusRechnerisch,
                        hatBonus: true,
                    });
                }
            }
            if (totalPages === null || !list.length || page >= totalPages) {
                finished = totalPages !== null;
                break;
            }
        }
        if (!finished) {
            throw new Error(`${filter.attribute}: the last page was not reached`);
        }
        stats.push({
            filter: filter.attribute,
            fetched,
            counted,
            stable: totalMin === totalMax && fetched === counted,
        });
    }
    const offers = [...byId.values()];
    if (!offers.length) {
        throw new Error('The pickup shop gave no offers, the data is incomplete');
    }
    return {
        today,
        offers,
        meta: {
            stand: today,
            markt: market,
            plz: postcode,
            anzahl: offers.length,
            seitenVollstaendig: true,
            gesamtzahlStabil: stats.every(s => s.stable),
            anfragen: requests,
        },
    };
}

/**
 * @param {object[]} offers offers of the shop
 * @param {string} today YYYY-MM-DD
 * @param {object} meta how the read went
 * @returns {object} the offers as a week of the offer scripts: only what runs today or later; the shop gives no
 * start, so there is no next week and no start of the week
 */
function pickupWeek(offers, today, meta) {
    const cutoff =
        new Date(`${today}T12:00:00Z`).getUTCDay() === 0
            ? new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
            : today;
    const produkte = offers.filter(p => p.gueltigBis >= cutoff);
    const ends = new Map();
    for (const p of produkte) {
        ends.set(p.gueltigBis, (ends.get(p.gueltigBis) || 0) + 1);
    }
    const bis = [...ends.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    return {
        von: null,
        bis: bis ? bis[0] : null,
        kalenderwoche: null,
        verfuegbar: produkte.length > 0,
        kategorienAnzahl: 1,
        eintraegeOriginal: produkte.length,
        anzahlDubletten: 0,
        anzahlOhnePreis: 0,
        produkte,
        pickup: meta,
    };
}

/**
 * @param {object | null | undefined} week saved week
 * @returns {object[]} the offers of the pickup shop in it
 */
function pickupOffersOf(week) {
    return week && Array.isArray(week.produkte) ? week.produkte.filter(p => p && p.quelle === SOURCE) : [];
}

/**
 * @param {object | null | undefined} week saved week
 * @returns {object | null} the week without the offers of the pickup shop (what the certificate gave), null when
 * there is nothing
 */
function withoutPickup(week) {
    if (!week || !Array.isArray(week.produkte)) {
        return null;
    }
    const { pickup, ...rest } = week;
    void pickup;
    return { ...rest, produkte: week.produkte.filter(p => !p || p.quelle !== SOURCE) };
}

/**
 * Adds the offers of the pickup shop to a week of the certificate. Every offer of the certificate stays exactly as
 * it is. An offer of the shop is left out when it is perhaps the same product: same picture number, the same name or a name that holds the other one completely. A product that is in both gets the price of the shop as an extra (pickupPreisEuro).
 *
 * @param {object} week week of the certificate
 * @param {object[]} offers offers of the shop that run in this week
 * @param {object} [meta] how the read of the shop went
 * @returns {object} the week with the added offers
 */
function addToCertificate(week, offers, meta) {
    const have = Array.isArray(week.produkte) ? week.produkte : [];
    const byImage = new Map();
    const byName = new Map();
    for (const p of have) {
        const id = imageId(p.bild);
        if (id && !byImage.has(id)) {
            byImage.set(id, p);
        }
        const n = norm(p.name);
        if (n && !byName.has(n)) {
            byName.set(n, p);
        }
    }
    const certNames = [...byName.keys()].map(n => ({ n, words: new Set(n.split(' ')) }));
    const added = [];
    let double = 0;
    for (const o of offers) {
        const n = norm(o.name);
        const exact = byImage.get(imageId(o.bild)) || byName.get(n);
        // the shop names the amount in the name ("Salatgurke 1 Stück"), the leaflet does not: a name that holds the
        // other one completely counts as the same offer, because in doubt the certificate is right
        const words = new Set(n.split(' '));
        const near =
            exact ||
            certNames.find(
                c =>
                    (c.n.length >= 6 && [...c.words].every(w => words.has(w))) ||
                    (n.length >= 6 && [...words].every(w => c.words.has(w))),
            );
        const match = exact || (near && byName.get(near.n));
        if (match) {
            double++;
            if (match.preisEuro !== o.preisEuro && match.pickupPreisEuro === undefined && exact) {
                match.pickupPreisEuro = o.preisEuro;
            }
            continue;
        }
        added.push(o);
    }
    return {
        ...week,
        verfuegbar: Boolean(week.verfuegbar) || added.length > 0,
        produkte: [...have, ...added],
        ...(meta ? { pickup: { ...meta, ergaenzt: added.length, doppelt: double } } : {}),
    };
}

module.exports = {
    SOURCE,
    cleanPostcode,
    buildPath,
    verifyPage,
    normalizeProduct,
    imageId,
    fetchPickup,
    pickupWeek,
    pickupOffersOf,
    withoutPickup,
    addToCertificate,
    cooldownFor,
    MAX_COOLDOWN_MS,
};
