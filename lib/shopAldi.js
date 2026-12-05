'use strict';

/**
 * Reads the offers of ALDI. ALDI SÜD and ALDI Nord are two companies with two different sources, ShelfMate shows
 * them together as "ALDI":
 *
 * - ALDI SÜD: the public product search of api.aldi-sued.de for the chosen store, one request series per day of
 *   the week (the day is the start of the offers). ALDI SÜD names the start, not the end: the end is Saturday of
 *   that week, which is an assumption ("zeitraumAbgeleitet").
 * - ALDI Nord: the data of the public offer page aldi-nord.de/angebote.html (the Next.js data of the page). Every
 *   offer has its own start and end there. The offers are the same in all stores, the chosen store only says that
 *   ALDI Nord is present in your region.
 *
 * Both are no official interfaces and can change. The result has the format of the offer scripts ("produkte" with
 * name, beschreibung, preisEuro, gueltigVon, gueltigBis, bild ...), so ShelfMate reads it like any other saved
 * offers. Nothing is guessed: the SKU or product number is no EAN, a weight price is shown as the price that
 * ALDI calculates for the pack, the deposit stays separate.
 */

const { httpGet } = require('./shopHttp');
const { mergeArchive, DAY_RE } = require('./shopArchive');
const { berlinDay } = require('./shopKaufland');
const { sortWeeks } = require('./shopLidl');
const { addMarkets } = require('./shopMarkets');

const SUED_HOST = 'api.aldi-sued.de';
const NORD_HOST = 'www.aldi-nord.de';
const NORD_OFFERS_PATH = '/angebote.html';
const SUED_STORE_RE = /^[A-Z][A-Z0-9]{2,7}$/;
const NORD_STORE_RE = /^[A-Z]{2}\d{5,8}$/;
const MAX_STORES = 3;
const MIN_NORD_OFFERS = 20;
const PAGE_SIZE = 60;
const MAX_PAGES = 12;
const DELAY_MS = 1300;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
// ALDI SÜD answered with Node's own fetch (user agent "node") in the live test of 22.11.2026
const SUED_HEADERS = { Accept: 'application/json', 'Accept-Encoding': 'identity', 'User-Agent': 'node' };
const NORD_HEADERS = {
    Accept: 'text/html,application/xhtml+xml',
    'Accept-Language': 'de-DE,de;q=0.9',
    'Accept-Encoding': 'identity',
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36',
};

/**
 * @param {unknown} value one store: "S-B714" (ALDI SÜD) or "N-DE024085" (ALDI Nord)
 * @returns {string} the store in this form, empty when it is not valid
 */
function cleanStore(value) {
    const s = String(value || '')
        .trim()
        .toUpperCase();
    const m = s.match(/^([SN])-(.+)$/);
    if (!m) {
        return '';
    }
    return (m[1] === 'S' ? SUED_STORE_RE : NORD_STORE_RE).test(m[2]) ? s : '';
}

/**
 * @param {unknown} value one or more stores separated by comma, semicolon or space
 * @returns {string[]} the stores (at most three, each once); empty when one of them is not valid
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
 * @param {string} day YYYY-MM-DD
 * @param {number} n days to add
 * @returns {string} the day n days later
 */
function addDays(day, n) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/**
 * @param {string} day YYYY-MM-DD
 * @returns {number} weekday, 0 = Monday ... 6 = Sunday
 */
function weekdayOf(day) {
    return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/**
 * @param {string} day YYYY-MM-DD
 * @returns {string} Saturday of the week of the day (Sunday counts to the week before)
 */
function saturdayOf(day) {
    return addDays(day, 5 - weekdayOf(day));
}

/**
 * The days at which offers can start: Monday to Saturday of this week and of the next one. On Sunday the week is
 * over, so only the next week is asked.
 *
 * @param {string} today YYYY-MM-DD
 * @returns {string[]} the days
 */
function offerDays(today) {
    const monday = addDays(today, -weekdayOf(today));
    const days = [];
    for (const week of weekdayOf(today) === 6 ? [1] : [0, 1]) {
        for (let i = 0; i < 6; i++) {
            days.push(addDays(monday, week * 7 + i));
        }
    }
    return days;
}

/**
 * @param {unknown} v text with a price such as "statt 2,49 €" or "10.99 EUR"
 * @returns {number | null} the price in euro, null when there is none
 */
function euroOf(v) {
    if (typeof v !== 'string') {
        return null;
    }
    const m = v.match(/(\d{1,5}(?:\.\d{3})*,\d{2}|\d{1,5}\.\d{2})/);
    if (!m) {
        return null;
    }
    const n = Number(m[1].replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * @param {unknown} v a number in cent
 * @returns {number | null} the amount in euro, null when it is not a number in cent
 */
function centsOf(v) {
    return Number.isInteger(v) && v >= 0 ? Math.round(v) / 100 : null;
}

/**
 * @param {unknown} v amount in euro
 * @returns {number | null} the amount rounded to cent, null when it is not a number of at least 0
 */
function roundEuro(v) {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : null;
}

/**
 * @param {unknown} s text
 * @returns {string} plain text in one line
 */
function tidy(s) {
    return String(s === undefined || s === null ? '' : s)
        .replace(/[\u00ad\u200b-\u200f\ufeff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {number} euro amount
 * @returns {string} the amount as text, for example "0,25 €"
 */
function euroText(euro) {
    return `${euro.toFixed(2).replace('.', ',')} €`;
}

/**
 * @param {unknown} v percent in a text such as "-48 %"
 * @returns {number} the percent, 0 when there is none
 */
function percentOf(v) {
    const m = String(v || '').match(/(\d{1,2})\s*%/);
    return m ? Number(m[1]) : 0;
}

/**
 * @param {object} p product of the product search
 * @returns {string} picture link of ALDI SÜD, empty when there is none
 */
function suedPicture(p) {
    const assets = Array.isArray(p.assets) ? p.assets : [];
    const a = assets.find(x => x && x.assetType === 'FR01' && x.url) || assets.find(x => x && x.url);
    if (!a) {
        return '';
    }
    let width = 600;
    if (Number.isFinite(a.maxWidth) && a.maxWidth > 0) {
        width = Math.min(width, a.maxWidth);
    }
    const link = String(a.url).replaceAll('{width}', String(width)).replaceAll('{slug}', '').replace(/\/$/, '');
    try {
        const u = new URL(link);
        return u.protocol === 'https:' && u.hostname === 'dm.emea.cms.aldi.cx' ? u.href : '';
    } catch {
        return '';
    }
}

/**
 * One product of the product search of ALDI SÜD as an offer. The price is the "relevant" amount, which for goods
 * sold by weight is the price of the pack, the price per kilogram stays in the description.
 *
 * @param {object} p product
 * @param {string} day the day at which the offer starts
 * @returns {object | null} the offer, null when the product has no name or no price
 */
function normalizeSued(p, day) {
    if (!p || typeof p !== 'object') {
        return null;
    }
    const sku = tidy(p.sku);
    const name = tidy([p.brandName, p.name].filter(Boolean).join(' '));
    const pr = p.price && typeof p.price === 'object' ? p.price : {};
    const relevant = centsOf(pr.amountRelevant);
    const base = centsOf(pr.amount);
    const price = relevant !== null && (relevant > 0 || base === null) ? relevant : base;
    if (!sku || !name || price === null || price <= 0 || !DAY_RE.test(day)) {
        return null;
    }
    const deposit = centsOf(pr.bottleDeposit) || 0;
    const categories = [
        ...new Set((Array.isArray(p.categories) ? p.categories : []).map(c => tidy(c && c.name)).filter(Boolean)),
    ];
    const compare = tidy(pr.comparisonDisplay);
    return {
        id: sku,
        artikelNr: '',
        name,
        marke: tidy(p.brandName),
        // "Einheit: pac" and the like are codes of ALDI, not text for people
        beschreibung: compare ? `(${compare})` : '',
        einheit: tidy(p.sellingSize),
        kategorie: categories[categories.length - 1] || 'Unbekannt',
        kategorien: categories.length ? categories : ['Unbekannt'],
        preisEuro: price,
        xtraPreisEuro: null,
        preisNurMitXtra: false,
        normalpreisEuro: euroOf(pr.wasPriceDisplay),
        rabattProzent: percentOf(pr.savingsDisplay),
        grundpreis: compare,
        pfandEuro: deposit,
        pfandHinweis: deposit > 0 ? `Pfand ${euroText(deposit)}` : '',
        bild: suedPicture(p),
        gueltigVon: day,
        gueltigBis: saturdayOf(day),
        zeitraumAbgeleitet: true,
        filiale: '',
        quelle: 'aldi-sued',
        aktionsphase: 'ungeprueft',
    };
}

/**
 * @param {unknown} text answer of the product search
 * @returns {{ data: object[], total: number }} the page
 */
function parseSuedPage(text) {
    if (/^\s*</.test(String(text))) {
        throw new Error('ALDI SÜD sends a web page instead of data');
    }
    let json;
    try {
        json = JSON.parse(String(text));
    } catch {
        throw new Error('ALDI SÜD answer is not JSON');
    }
    if (Array.isArray(json && json.errors) && json.errors.length) {
        throw new Error(`ALDI SÜD error: ${JSON.stringify(json.errors).slice(0, 120)}`);
    }
    const total = json && json.meta && json.meta.pagination && json.meta.pagination.totalCount;
    if (!json || !Array.isArray(json.data) || !Number.isInteger(total) || total < 0) {
        throw new Error('The answer of ALDI SÜD has an unexpected format');
    }
    return { data: json.data, total };
}

/**
 * @param {string} store ALDI SÜD store (without the "S-")
 * @param {string} day day of the offers
 * @param {number} offset first product of the page
 * @returns {string} path of the request
 */
function suedPath(store, day, offset) {
    const q = new URLSearchParams({
        servicePoint: store,
        serviceType: 'walk-in',
        currency: 'EUR',
        limit: String(PAGE_SIZE),
        offset: String(offset),
        sort: 'relevance',
        promotionKey: day,
    });
    return `/v3/product-search?${q.toString()}`;
}

/**
 * Reads all offers that start on one day in one store (all pages).
 *
 * @param {object} o options of the read
 * @param {string} store ALDI SÜD store
 * @param {string} day day
 * @returns {Promise<{ offers: object[], total: number }>} the offers, only when every page was read completely
 */
async function readSuedDay(o, store, day) {
    const raw = [];
    let total = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
        await o.gap();
        const r = parseSuedPage(
            await httpGet({
                host: SUED_HOST,
                path: suedPath(store, day, raw.length),
                headers: SUED_HEADERS,
                timeoutMs: o.timeoutMs || 30000,
                request: o.request,
            }),
        );
        total = page === 0 ? r.total : total;
        raw.push(...r.data);
        if (!r.data.length || raw.length >= r.total) {
            if (raw.length < total) {
                throw new Error(`${day}: only ${raw.length} of ${total} offers were read`);
            }
            break;
        }
        if (page === MAX_PAGES - 1) {
            throw new Error(`${day}: more than ${MAX_PAGES} pages`);
        }
    }
    const offers = raw.map(p => normalizeSued(p, day)).filter(Boolean);
    return { offers, total };
}

/**
 * @param {object[]} offers offers of one store
 * @returns {Map<string, object>} the offers by SKU and start day (an offer in several categories counts once)
 */
function bySkuAndDay(offers) {
    const map = new Map();
    for (const p of offers) {
        const key = `${p.id}|${p.gueltigVon}`;
        const saved = map.get(key);
        if (!saved) {
            map.set(key, p);
            continue;
        }
        for (const c of p.kategorien) {
            if (!saved.kategorien.includes(c)) {
                saved.kategorien.push(c);
            }
        }
        if (!saved.bild && p.bild) {
            saved.bild = p.bild;
        }
    }
    return map;
}

/**
 * Reads the offers of one ALDI SÜD store.
 *
 * @param {object} o options of the read
 * @param {string} store ALDI SÜD store
 * @param {string} today YYYY-MM-DD
 * @returns {Promise<object[]>} the offers
 */
async function readSuedStore(o, store, today) {
    const found = [];
    let total = 0;
    for (const day of offerDays(today)) {
        const r = await readSuedDay(o, store, day);
        total += r.total;
        found.push(...r.offers.map(p => ({ ...p, filiale: `S-${store}` })));
    }
    if (!total) {
        throw new Error('Protection stop: ALDI SÜD names no offers at all');
    }
    return [...bySkuAndDay(found).values()];
}

/**
 * @param {unknown} html page of ALDI Nord
 * @returns {Map<string, unknown>} the data blocks of the page by name
 */
function nordBlocks(html) {
    const m = String(html).match(/<script\b(?=[^>]*\bid\s*=\s*["']__NEXT_DATA__["'])[^>]*>([\s\S]*?)<\/script\s*>/i);
    if (!m) {
        throw new Error('The page of ALDI Nord has no data block');
    }
    let next;
    try {
        next = JSON.parse(m[1]);
        const raw = next && next.props && next.props.pageProps && next.props.pageProps.apiData;
        const tuples = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!Array.isArray(tuples)) {
            throw new Error('no list');
        }
        return new Map(tuples.filter(x => Array.isArray(x) && x.length >= 2));
    } catch {
        throw new Error('The data of the page of ALDI Nord has an unexpected format');
    }
}

/**
 * @param {unknown} html page with the stores of ALDI Nord
 * @returns {{ id: string, name: string, street: string, zip: string, city: string, lat: number, lng: number }[]} the stores
 */
function nordStoreList(html) {
    const slot = nordBlocks(html).get('STORE_UBERALL_LOCATIONS_GET');
    const list = slot && slot.res && slot.res.status === 'SUCCESS' && slot.res.response && slot.res.response.locations;
    if (!Array.isArray(list) || !list.length) {
        throw new Error('The store list of ALDI Nord has an unexpected format');
    }
    const stores = [];
    for (const x of list) {
        const id = String((x && (x.identifier || x.id)) || '');
        if (
            !x ||
            !NORD_STORE_RE.test(id) ||
            !/^\d{5}$/.test(String(x.zip || '')) ||
            !Number.isFinite(x.lat) ||
            !Number.isFinite(x.lng)
        ) {
            continue;
        }
        stores.push({
            id,
            name: 'ALDI Nord',
            street: tidy(x.streetAndNumber),
            zip: String(x.zip),
            city: tidy(x.city),
            lat: x.lat,
            lng: x.lng,
        });
    }
    return stores;
}

/**
 * @param {unknown} json answer of the store search of ALDI SÜD
 * @returns {{ id: string, name: string, street: string, zip: string, city: string, lat: number, lng: number }[]} the stores
 */
function suedStoreList(json) {
    const list = json && typeof json === 'object' && Array.isArray(json.data) ? json.data : null;
    if (!list) {
        throw new Error('The store list of ALDI SÜD has an unexpected format');
    }
    const stores = [];
    for (const s of list) {
        const a = (s && s.address) || {};
        const lat = Number(a.latitude);
        const lng = Number(a.longitude);
        const id = String((s && s.id) || '');
        if (!SUED_STORE_RE.test(id) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
            continue;
        }
        stores.push({
            id,
            name: 'ALDI SÜD',
            street: tidy(a.address1),
            zip: tidy(a.zipCode),
            city: tidy(a.city),
            lat,
            lng,
        });
    }
    return stores;
}

/**
 * @param {number} lat1 latitude
 * @param {number} lng1 longitude
 * @param {number} lat2 latitude
 * @param {number} lng2 longitude
 * @returns {number} distance in km (as the crow flies)
 */
function distanceKm(lat1, lng1, lat2, lng2) {
    const rad = Math.PI / 180;
    const h =
        Math.sin(((lat2 - lat1) * rad) / 2) ** 2 +
        Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * @param {object} p product of ALDI Nord
 * @returns {string} picture link of ALDI Nord, empty when there is none
 */
function nordPicture(p) {
    const assets = Array.isArray(p.assets) ? p.assets : [];
    const a = assets.find(x => x && x.type === 'primary' && x.url) || assets.find(x => x && x.url);
    if (!a) {
        return '';
    }
    try {
        const u = new URL(String(a.url));
        return u.protocol === 'https:' &&
            u.hostname === 's7g10.scene7.com' &&
            u.pathname.startsWith('/is/image/aldinord/')
            ? u.href
            : '';
    } catch {
        return '';
    }
}

/**
 * Reads the offers of the page of ALDI Nord. Every price window of a product is an offer with its own start and
 * end; windows that are over are left out.
 *
 * @param {unknown} html the page
 * @param {string} today YYYY-MM-DD
 * @returns {{ offers: object[], references: number, missing: string[] }} the offers, how many product numbers the page names and which of them have no data
 */
function parseNordOffers(html, today) {
    const slot = nordBlocks(html).get('OFFER_GET');
    const res = slot && slot.res;
    if (!res || typeof res.algoliaDataMap !== 'object' || !res.algoliaDataMap || !Array.isArray(res.categories)) {
        throw new Error('The offers of ALDI Nord have an unexpected format');
    }
    const sections = new Map();
    let references = 0;
    for (const group of res.categories) {
        for (const sub of Array.isArray(group && group.content) ? group.content : []) {
            const title = tidy(sub && sub.title) || tidy(group && group.title);
            for (const id of Array.isArray(sub && sub.productIds) ? sub.productIds : []) {
                references++;
                const key = String(id);
                if (!sections.has(key)) {
                    sections.set(key, new Set());
                }
                if (title) {
                    sections.get(key).add(title);
                }
            }
        }
    }
    const offers = [];
    const missing = [];
    for (const [id, titles] of sections) {
        const p = res.algoliaDataMap[id];
        if (!p || typeof p !== 'object') {
            missing.push(id);
            continue;
        }
        const name = tidy([p.brandName, p.name].filter(Boolean).join(' '));
        const seen = new Set();
        for (const promo of Array.isArray(p.promotionPrices) ? p.promotionPrices : []) {
            const from = promo && promo.validFromLocalDate;
            const to = promo && promo.validUntilLocalDate;
            const price = roundEuro(promo && promo.priceValue);
            const key = `${from}|${to}`;
            if (
                !name ||
                !DAY_RE.test(String(from)) ||
                !DAY_RE.test(String(to)) ||
                from > to ||
                to < today ||
                !price ||
                seen.has(key)
            ) {
                continue;
            }
            seen.add(key);
            const strike = roundEuro(promo.strikePrice && promo.strikePrice.strikePriceValue);
            const label = tidy(promo.strikePrice && promo.strikePrice.strikePriceLabel);
            const base = Array.isArray(promo.basePrice) ? promo.basePrice[0] : null;
            const baseValue = roundEuro(base && base.basePriceValue);
            const compare = baseValue ? `(${euroText(baseValue)}/${tidy(base.basePriceScale) || 'kg'})` : '';
            const deposit = roundEuro(p.depositValue) || 0;
            const cats = [...titles];
            offers.push({
                id: `${id}`,
                artikelNr: '',
                name,
                marke: tidy(p.brandName),
                beschreibung: [tidy(p.shortDescription), compare].filter(Boolean).join(' '),
                einheit: tidy(p.salesUnit),
                kategorie: cats[0] || 'Unbekannt',
                kategorien: cats.length ? cats : ['Unbekannt'],
                preisEuro: price,
                xtraPreisEuro: null,
                preisNurMitXtra: false,
                // "UVP" is the price recommended by the maker, not an earlier price of ALDI
                normalpreisEuro: label === 'UVP' ? null : strike,
                uvpEuro: label === 'UVP' ? strike : null,
                rabattProzent: percentOf(promo.priceTagLabels && promo.priceTagLabels.promoText1),
                grundpreis: compare,
                pfandEuro: deposit,
                pfandHinweis: deposit > 0 ? `Pfand ${euroText(deposit)}` : '',
                bild: nordPicture(p),
                gueltigVon: from,
                gueltigBis: to,
                zeitraumAbgeleitet: false,
                filiale: '',
                quelle: 'aldi-nord',
                aktionsphase: 'ungeprueft',
            });
        }
    }
    return { offers, references, missing };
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
        kategorien: p.kategorien || [],
        preisEuro: p.preisEuro || null,
        gueltigVon: p.gueltigVon,
        gueltigBis: p.gueltigBis,
        einheit: p.einheit || '',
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
        // the ids of ALDI SÜD (18 digits) and of ALDI Nord (up to 11 digits) cannot be the same
        key: p => `${p.id || p.name}|${p.gueltigVon}|${p.gueltigBis}`,
        entry: archiveEntry,
        today,
        days: ARCHIVE_DAYS,
        max: ARCHIVE_MAX,
    });
}

/**
 * Reads the offers of the chosen ALDI stores.
 *
 * @param {object} o options
 * @param {unknown} o.stores one or more stores, see cleanStores
 * @param {Date} [o.now] time, for tests
 * @param {number} [o.timeoutMs] time limit of a request
 * @param {number} [o.delayMs] pause between two requests to ALDI SÜD
 * @param {(ms: number) => Promise<void>} [o.pause] pause function, for tests
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], errors: string[], stores: string[] }>} the offers
 */
async function fetchAldi(o) {
    const stores = cleanStores(o.stores);
    if (!stores.length) {
        throw new Error('The ALDI store is not valid (choose it in the settings)');
    }
    const today = berlinDay(o.now);
    // the adapter passes its own pause (ends when the adapter stops), without one there is no pause
    const pause = o.pause || (async () => {});
    const delay = o.delayMs === undefined ? DELAY_MS : o.delayMs;
    let last = 0;
    const read = {
        ...o,
        // ALDI SÜD limits the requests: a pause before every request
        gap: async () => {
            const rest = last + delay - Date.now();
            if (last && rest > 0) {
                await pause(rest);
            }
            last = Date.now();
        },
    };
    const found = [];
    const errors = [];
    const done = [];
    let stop = false;
    const sued = stores.filter(s => s.startsWith('S-')).map(s => s.slice(2));
    for (const store of sued) {
        if (stop) {
            break;
        }
        try {
            found.push(...(await readSuedStore(read, store, today)));
            done.push(`S-${store}`);
        } catch (e) {
            errors.push(`ALDI SÜD ${store}: ${e.message}`);
            stop = /HTTP (?:403|429)/.test(e.message);
        }
    }
    if (stores.some(s => s.startsWith('N-'))) {
        try {
            const page = await httpGet({
                host: NORD_HOST,
                path: NORD_OFFERS_PATH,
                headers: NORD_HEADERS,
                timeoutMs: o.timeoutMs || 30000,
                request: o.request,
            });
            const r = parseNordOffers(page, today);
            if (r.offers.length < MIN_NORD_OFFERS) {
                throw new Error(`Protection stop: only ${r.offers.length} offers, the page is incomplete`);
            }
            // the offers of ALDI Nord are the same in every store
            const nord = stores.filter(s => s.startsWith('N-'));
            found.push(...r.offers.map(p => ({ ...p, filiale: nord.join(',') })));
            done.push(...nord);
            if (r.missing.length) {
                errors.push(`ALDI Nord: ${r.missing.length} product numbers without data`);
            }
        } catch (e) {
            errors.push(`ALDI Nord: ${e.message}`);
        }
    }
    if (!done.length) {
        throw new Error(errors.join('; '));
    }
    const merged = new Map();
    for (const p of found) {
        const key = `${p.quelle}|${p.id}|${p.gueltigVon}|${p.gueltigBis}`;
        const before = merged.get(key);
        if (!before) {
            merged.set(key, p);
        } else {
            addMarkets(before, p);
        }
    }
    const all = [...merged.values()].filter(p => DAY_RE.test(p.gueltigBis));
    const { current, next } = sortWeeks(all, today);
    return { today, current, next, all, errors, stores: done };
}

module.exports = {
    cleanStore,
    cleanStores,
    offerDays,
    saturdayOf,
    normalizeSued,
    parseSuedPage,
    suedStoreList,
    nordStoreList,
    parseNordOffers,
    distanceKm,
    updateArchive,
    fetchAldi,
};
