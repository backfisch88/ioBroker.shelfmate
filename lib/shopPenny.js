'use strict';

/**
 * Reads the offers of PENNY markets from the public pages of penny.de (no login, no certificate). The pages are not
 * an official interface and can change. The result has the format of the offer scripts ("produkte" with name,
 * beschreibung, einheit, preisEuro, gueltigVon, gueltigBis, bild ...), so ShelfMate reads it like any other saved
 * offers.
 *
 * PENNY names no start or end for a single offer. The days come from the part of the offer page the offer is on
 * (Monday, Thursday or Friday to Saturday) and are marked as derived (zeitraumAbgeleitet). Permanent price cuts
 * ("Dauerhaft im Preis gesenkt") are no offers of a week and are left out.
 */

const { mergeArchive } = require('./shopArchive');
const { berlinDay, addDays } = require('./shopKaufland');
const { addMarkets } = require('./shopMarkets');

const BASE = 'https://www.penny.de';
const HOST = 'www.penny.de';
const MARKET_RE = /^\d{4,10}$/;
const MAX_MARKETS = 3;
const MAX_BYTES = 8 * 1024 * 1024;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;
const PERMANENT = 'dauerhaft-im-preis-gesenkt';
const HEADERS = {
    'Accept-Language': 'de-DE,de;q=0.9',
    'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Referer: `${BASE}/angebote`,
};

const CATEGORY_NAMES = {
    'top-angebote': 'Top Angebote',
    'obst-und-gemuese': 'Obst & Gemüse',
    kuehlregal: 'Kühlregal',
    'suessigkeiten-und-snacks': 'Süßigkeiten & Snacks',
    douceur: 'DOUCEUR',
    'fleisch-und-wurst': 'Fleisch & Wurst',
    landmark: 'LANDMARK',
    'weitere-angebote': 'Weitere Angebote',
    'drogerie-und-haushalt': 'Drogerie & Haushalt',
    getraenke: 'Getränke',
    pflanzen: 'Pflanzen',
    'haushalt-und-wohnen': 'Haushalt & Wohnen',
    'kochen-und-backen': 'Kochen & Backen',
    'sport-und-freizeit': 'Sport & Freizeit',
    'garten-und-baumarkt': 'Garten & Baumarkt',
    'food-highlights-fuer-alle': 'Food-Highlights für alle',
    puda: 'PUDA',
    almtaler: 'ALMTALER',
    'sparen-auf-top-marken': 'Sparen auf Top-Marken',
    framstag: 'Framstag',
    'best-moments': 'BEST MOMENTS',
    'black-week': 'Black Week',
    kinderwelt: 'Kinderwelt',
    weihnachten: 'Weihnachten',
    'pflanzen-mo-sa': 'Pflanzen (Mo–Sa)',
};
// categories of a week whose offer page is not the page that was read (the page lists only its own week)
const FALLBACK_CATEGORIES = [
    'top-angebote',
    'obst-und-gemuese',
    'kuehlregal',
    'suessigkeiten-und-snacks',
    'douceur',
    'fleisch-und-wurst',
    'best-moments',
    'black-week',
    'weitere-angebote',
    'drogerie-und-haushalt',
    'getraenke',
    'pflanzen-mo-sa',
    'haushalt-und-wohnen',
    'kochen-und-backen',
    'pflanzen',
    'sport-und-freizeit',
    'kinderwelt',
    'weihnachten',
    'food-highlights-fuer-alle',
    'sparen-auf-top-marken',
    'framstag',
    'obst-und-gemuese1',
    'suessigkeiten-und-snacks1',
    'drogerie-und-haushalt1',
    'getraenke1',
];
const THURSDAY = new Set([
    'haushalt-und-wohnen',
    'kochen-und-backen',
    'pflanzen',
    'kinderwelt',
    'weihnachten',
    'food-highlights-fuer-alle',
    'douceur',
    'sparen-auf-top-marken',
    'obst-und-gemuese1',
    'suessigkeiten-und-snacks1',
    'drogerie-und-haushalt1',
    'getraenke1',
]);

/**
 * @param {unknown} value market number
 * @returns {string} the number, empty when it is not valid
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
    const markets = String(value || '')
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(cleanMarket);
    if (!markets.length || markets.some(m => !m)) {
        return [];
    }
    return [...new Set(markets)].slice(0, MAX_MARKETS);
}

/**
 * @param {unknown} v any value
 * @returns {boolean} true for an object that is not a list
 */
function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @param {unknown} v any value
 * @returns {string} trimmed text, empty for nothing
 */
function str(v) {
    return v === null || v === undefined ? '' : String(v).trim();
}

/**
 * @param {unknown} v any value
 * @returns {string} text without soft hyphens, line separators and double blanks
 */
function cleanText(v) {
    return str(v)
        .replace(/\u00ad/g, '')
        .replace(/[\u2028\u2029\u00a0]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {unknown} s text
 * @returns {string} lower case text without accents
 */
function deaccent(s) {
    return String(s || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/ß/g, 'ss');
}

/**
 * @param {object} o object
 * @param {string} p path such as "a.b"
 * @returns {unknown} the value at the path
 */
function get(o, p) {
    return p.split('.').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
}

/**
 * @param {object} o object
 * @param {string[]} keys paths
 * @returns {unknown} the first value that is not empty, null when there is none
 */
function first(o, keys) {
    for (const k of keys) {
        const v = get(o, k);
        if (v !== undefined && v !== null && v !== '') {
            return v;
        }
    }
    return null;
}

/**
 * @param {number} n number
 * @returns {number} rounded to cents
 */
function round(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * @param {unknown} v price such as "1.79", "1,99 €", "2.49²" or a number
 * @returns {number | null} the price in euro, null when it is not one clear price (a percent offer, a text)
 */
function euro(v) {
    if (v === null || v === undefined || v === '' || typeof v === 'boolean') {
        return null;
    }
    if (isObj(v)) {
        for (const k of ['amountCents', 'cents', 'centAmount']) {
            if (Number.isFinite(Number(v[k]))) {
                return round(Number(v[k]) / 100);
            }
        }
        return euro(first(v, ['value', 'amount', 'gross', 'formatted', 'price', 'euro']));
    }
    if (typeof v === 'number') {
        return v >= 0 && v <= 1000 ? round(v) : null;
    }
    let s = String(v)
        .replace(/€|eur|\s/gi, '')
        .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹*]+$/g, '');
    if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
        s = s.replace(/\./g, '').replace(',', '.');
    } else if (s.includes(',')) {
        s = s.replace(',', '.');
    }
    if (!/^\d+(?:\.\d{1,2})?$/.test(s)) {
        return null;
    }
    const n = Number(s);
    return n >= 0 && n <= 1000 ? round(n) : null;
}

/**
 * @param {unknown} v picture or link: text, list or object with sizes
 * @returns {string} https link on penny.de or another https address, empty when there is none
 */
function urlify(v) {
    if (!v) {
        return '';
    }
    if (Array.isArray(v)) {
        for (const x of v) {
            const u = urlify(x);
            if (u) {
                return u;
            }
        }
        return '';
    }
    if (isObj(v)) {
        for (const p of [
            'tileMd',
            'tileLg',
            'tileXl',
            'tileSm',
            'tileXs',
            'src',
            'url',
            'href',
            'imageUrl',
            'image',
            'default',
            'large',
            'mobile',
            'desktop',
            'rendition',
            'renditions',
        ]) {
            const u = urlify(v[p]);
            if (u) {
                return u;
            }
        }
        return '';
    }
    const s = str(v);
    if (!s || /^(data:|javascript:)/i.test(s)) {
        return '';
    }
    try {
        const u = new URL(s, BASE);
        return u.protocol === 'https:' ? u.href : '';
    } catch {
        return '';
    }
}

/**
 * @param {Date | string} d a day (YYYY-MM-DD) or a date
 * @returns {string} the ISO week, for example 2026-48
 */
function isoWeek(d) {
    const src = typeof d === 'string' ? new Date(`${d}T12:00:00Z`) : d;
    const c = new Date(Date.UTC(src.getUTCFullYear(), src.getUTCMonth(), src.getUTCDate()));
    const wd = c.getUTCDay() || 7;
    c.setUTCDate(c.getUTCDate() + 4 - wd);
    const year = c.getUTCFullYear();
    const start = new Date(Date.UTC(year, 0, 1));
    return `${year}-${String(Math.ceil(((c - start) / 86400000 + 1) / 7)).padStart(2, '0')}`;
}

/**
 * @param {string} week ISO week such as 2026-48
 * @param {string} category category of the offer page
 * @param {string} source part of the offer page (montag, donnerstag, freitag)
 * @returns {{ von: string, bis: string }} the days the offer is valid, derived from the part of the page
 */
function period(week, category, source) {
    const [y, w] = week.split('-').map(Number);
    const jan4 = new Date(Date.UTC(y, 0, 4));
    const day = jan4.getUTCDay() || 7;
    const monday = new Date(jan4.getTime() - (day - 1) * 86400000 + (w - 1) * 7 * 86400000);
    const s = deaccent(`${str(source)} ${category}`);
    let off = 0;
    if (/fr[- ]?sa|framstag|freitag/.test(s)) {
        off = 4;
    } else if (/do[- ]?sa|donnerstag/.test(s) || THURSDAY.has(category)) {
        off = 3;
    }
    const date = n => new Date(monday.getTime() + n * 86400000).toISOString().slice(0, 10);
    return { von: date(off), bis: date(5) };
}

/**
 * @param {unknown} x date text
 * @returns {string} the day YYYY-MM-DD, empty when there is none
 */
function dayOf(x) {
    const t = str(x);
    if (/^\d{4}-\d\d-\d\d/.test(t)) {
        return t.slice(0, 10);
    }
    const m = t.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

/**
 * @param {object} o offer tile
 * @returns {string} the name of the offer
 */
function nameOf(o) {
    const raw = first(o, [
        'title',
        'name',
        'productName',
        'headline',
        'productData.title',
        'productData.name',
        'productData.productName',
        'product.name',
        'product.title',
        'article.name',
        'article.title',
    ]);
    return isObj(raw) ? cleanText(raw.text || raw.value) : cleanText(raw);
}

/**
 * @param {unknown} o tile of the offer page
 * @returns {boolean} true for a tile that is an offer (not an editorial tile)
 */
function isOffer(o) {
    return (
        isObj(o) &&
        o.primaryType !== 'contentTeaser' &&
        nameOf(o).length >= 2 &&
        first(o, [
            'price',
            'actionPrice',
            'benefitPrice',
            'offerPrice',
            'salePrice',
            'productData.price',
            'image',
            'imageRendition',
            'productData.imageRendition',
            'offerId',
        ]) !== null
    );
}

/**
 * @param {unknown} json answer of the offer page of a category
 * @returns {object[]} the tiles
 */
function tilesOf(json) {
    if (isObj(json) && Array.isArray(json.offerTiles)) {
        return json.offerTiles;
    }
    const out = [];
    const seen = new WeakSet();
    const dig = (v, depth) => {
        if (depth > 18 || !v || typeof v !== 'object' || seen.has(v)) {
            return;
        }
        seen.add(v);
        if (Array.isArray(v)) {
            v.forEach(z => dig(z, depth + 1));
        } else if (isOffer(v)) {
            out.push(v);
        } else {
            for (const [k, x] of Object.entries(v)) {
                if (!['metadata', 'facets', 'analytics', 'images'].includes(k)) {
                    dig(x, depth + 1);
                }
            }
        }
    };
    dig(json, 0);
    return out;
}

/**
 * Turns one tile into the format of the offer scripts.
 *
 * @param {object} o tile
 * @param {string} category category of the offer page
 * @param {string} week ISO week
 * @param {string} day part of the page (montag, donnerstag, freitag)
 * @param {string} market market number
 * @returns {object | null} the offer, null for a tile without a name
 */
function normalizeOffer(o, category, week, day, market) {
    let pd = {};
    if (isObj(o.productData)) {
        pd = o.productData;
    } else if (typeof o.productData === 'string') {
        try {
            pd = JSON.parse(o.productData);
        } catch {
            pd = {};
        }
    }
    const name = nameOf(o) || nameOf(pd);
    if (!name) {
        return null;
    }
    const price =
        euro(first(o, ['price', 'offerPrice', 'salePrice', 'currentPrice', 'finalPrice', 'productData.price'])) ??
        euro(pd.price);
    // "actionPrice" is a flag for a badge in the data of PENNY, not a price
    const before =
        euro(
            first(o, [
                'listPrice',
                'crossOutPrice',
                'originalPrice',
                'regularPrice',
                'oldPrice',
                'uvp',
                'strikethroughPrice',
                'formerPrice',
            ]),
        ) ?? euro(pd.rrp === 'not_set' ? null : pd.rrp);
    const app = euro(first(o, ['benefitPrice', 'appPrice', 'loyaltyPrice', 'pennyAppPrice']));
    const percent =
        price === null
            ? Number((str(first(o, ['price', 'offerPrice'])).match(/(\d{1,2})\s*%\s*Rabatt/i) || [])[1] || 0)
            : 0;
    const from = dayOf(
        first(o, [
            'validFrom',
            'startDate',
            'from',
            'dateFrom',
            'actionStart',
            'actionStartDate',
            'promotionPeriod.start',
            'period.start',
            'validity.start',
            'offerDateFrom',
        ]),
    );
    const to = dayOf(
        first(o, [
            'validTo',
            'endDate',
            'to',
            'dateTo',
            'actionEnd',
            'actionEndDate',
            'promotionPeriod.end',
            'period.end',
            'validity.end',
            'offerDateTo',
        ]),
    );
    const p = period(week, category, day);
    const unit = cleanText(first(o, ['quantity', 'grammage']));
    const description = [
        cleanText(first(o, ['description', 'subline', 'subtitle', 'teaser'])),
        cleanText(first(o, ['amount', 'unitText', 'basePriceText'])),
    ]
        .filter(Boolean)
        .join(' | ');
    const id = str(first(o, ['uuid', 'offerId', 'id', 'productId', 'articleNumber'])) || str(pd.id);
    const kategorie = CATEGORY_NAMES[category.replace(/1$/, '')] || category;
    let rabattText = '';
    if (percent) {
        rabattText = `${percent}% Rabatt`;
    } else if (app !== null) {
        rabattText = 'PENNY APP-PREIS';
    }
    return {
        id,
        name: cleanText(name.replace(/\*+\s*$/, '')),
        marke: '',
        beschreibung: description.slice(0, 200),
        einheit: unit,
        kategorie,
        kategorien: [kategorie],
        preisEuro: price,
        normalpreisEuro: before !== null && price !== null && before > price ? before : null,
        grundpreis: cleanText(first(o, ['basePrice', 'benefitGroundPrice'])),
        appPreisEuro: app,
        rabattProzent: percent,
        rabattText,
        angebotsart: category === PERMANENT ? 'dauerhaft' : 'wochenaktion',
        bild: urlify(
            first(o, [
                'imageRendition',
                'imageUrl',
                'image',
                'images',
                'productData.imageRendition',
                'productData.imageUrl',
            ]),
        ),
        link: urlify(first(o, ['linkHref', 'detailLinkHref', 'offerUrl', 'url', 'link'])),
        gueltigVon: from || p.von,
        gueltigBis: to || p.bis,
        zeitraumAbgeleitet: !(from && to),
        filiale: market,
        quelle: 'penny.de',
    };
}

/**
 * Puts the same offer found in several categories together.
 *
 * @param {object[]} items offers
 * @returns {object[]} offers, each once
 */
function mergeOffers(items) {
    const m = new Map();
    for (const p of items) {
        const key = [
            deaccent(p.name).replace(/[^a-z0-9]/g, ''),
            deaccent(p.einheit || p.beschreibung).replace(/[^a-z0-9]/g, ''),
            p.preisEuro,
            p.gueltigVon,
            p.gueltigBis,
        ].join('|');
        const old = m.get(key);
        if (!old) {
            m.set(key, { ...p, kategorien: [...p.kategorien] });
            continue;
        }
        old.kategorien = [...new Set([...old.kategorien, ...p.kategorien])];
        if (!old.bild && p.bild) {
            old.bild = p.bild;
        }
        if (old.appPreisEuro === null && p.appPreisEuro !== null) {
            old.appPreisEuro = p.appPreisEuro;
            old.rabattText = old.rabattText || p.rabattText;
        }
    }
    return [...m.values()];
}

/**
 * @param {unknown} html offer page of PENNY
 * @returns {{ pageWeek: string, categories: { category: string, day: string, expected: number }[] }} the week of the page and its categories
 */
function discoverCategories(html) {
    const text = String(html || '');
    const weeks =
        text.match(
            /class="js-weeks"[^>]*data-current-week="([0-9]{4}-[0-9]{2})"[^>]*data-next-week="([0-9]{4}-[0-9]{2})"/,
        ) || [];
    const categories = [];
    const seen = new Set();
    for (const match of text.matchAll(/<section\b[^>]*\bjs-category-section\b[^>]*>/gi)) {
        const h = match[0];
        const a = k => (h.match(new RegExp(`\\b${k}="([^"]*)"`, 'i')) || [])[1] || '';
        const day = (a('id').match(/^ab-(montag|donnerstag|freitag)--/) || [])[1] || '';
        const category = a('data-category-name');
        if (category && /^[a-z0-9-]{2,60}$/.test(category) && day && !seen.has(category)) {
            seen.add(category);
            categories.push({
                category,
                day,
                expected: Number((a('style').match(/--category-offers-count:\s*(\d+)/) || [])[1] || 0),
            });
        }
    }
    return { pageWeek: weeks[1] || '', categories };
}

/**
 * @param {unknown} v value
 * @returns {number} the number, NaN when there is none (not 0)
 */
function num(v) {
    return v === null || v === undefined || v === '' ? NaN : Number(v);
}

/**
 * @param {unknown} data answer of the market catalog
 * @returns {{ id: string, region: string, nextRegion: string, zip: string, city: string, street: string, name: string, lat: number, lng: number }[]} the markets
 */
function marketList(data) {
    const list =
        [
            data,
            get(data || {}, 'markets'),
            get(data || {}, 'data'),
            get(data || {}, 'items'),
            get(data || {}, 'content'),
        ].find(Array.isArray) || [];
    return list.filter(isObj).map(o => ({
        id: str(first(o, ['wwIdent', 'marketId', 'id', 'marketNumber', 'storeId'])),
        region: str(first(o, ['sellingRegion', 'sellingRegionId', 'region', 'regionCode'])),
        nextRegion: str(first(o, ['nextWeekSellingRegion', 'sellingRegionNextWeek', 'nextSellingRegion'])),
        zip: str(first(o, ['zipCode', 'postalCode', 'postcode', 'zip', 'address.zipCode', 'address.postalCode'])),
        city: str(first(o, ['city', 'town', 'address.city'])),
        street: str(first(o, ['streetWithHouseNumber', 'street', 'streetName', 'address.street'])),
        name: str(first(o, ['name', 'marketName', 'storeName'])) || 'PENNY',
        lat: num(first(o, ['latitude', 'lat', 'location.latitude', 'location.lat'])),
        lng: num(first(o, ['longitude', 'long', 'lng', 'lon', 'location.longitude', 'location.lng'])),
    }));
}

/**
 * Asks a page of penny.de. HTTP 403 and 429 stop everything (the error has `stop`), a missing page is `missing`.
 *
 * @param {typeof fetch} run fetch function
 * @param {string} path path with query
 * @param {boolean} html true to read a page, false for JSON
 * @param {number} timeoutMs time limit
 * @returns {Promise<{ missing?: boolean, html?: string, json?: unknown }>} the answer
 */
async function request(run, path, html, timeoutMs) {
    let res;
    try {
        res = await run(`${BASE}${path}`, {
            method: 'GET',
            headers: {
                ...HEADERS,
                Accept: html ? 'text/html,application/xhtml+xml' : 'application/json, text/plain, */*',
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (e) {
        throw new Error(e && e.name === 'TimeoutError' ? 'Timeout' : `Request failed: ${e && e.message}`);
    }
    if (res.status === 403 || res.status === 429) {
        throw Object.assign(new Error(`HTTP ${res.status}`), { stop: true });
    }
    if (res.status === 404) {
        return { missing: true };
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    if (res.url && new URL(res.url).hostname.split('.').slice(-2).join('.') !== HOST.split('.').slice(-2).join('.')) {
        throw new Error('Redirect to another host');
    }
    const body = await res.text();
    if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) {
        throw new Error('Answer is too large');
    }
    if (html) {
        return { html: body };
    }
    try {
        return { json: JSON.parse(body) };
    } catch {
        throw new Error('The answer is not JSON');
    }
}

/**
 * Reads one week of a region, category by category.
 *
 * @param {object} c context
 * @param {typeof fetch} c.run fetch function
 * @param {string} c.week ISO week
 * @param {string} c.region selling region
 * @param {string} c.market market number (for the offers)
 * @param {{ category: string, day: string }[]} c.categories the categories to read
 * @param {boolean} c.strict true when a missing category means the week is incomplete (the list is from the page)
 * @param {number} c.delayMs wait between two requests
 * @param {(ms: number) => Promise<void>} c.pause waits
 * @param {number} c.timeoutMs time limit of a request
 * @returns {Promise<{ published: boolean, offers: object[], total: number }>} the offers of the week
 */
async function scanWeek(c) {
    const items = [];
    let loaded = 0;
    let total = 0;
    for (let i = 0; i < c.categories.length; i++) {
        const { category, day } = c.categories[i];
        if (i > 0 && c.delayMs > 0) {
            await c.pause(c.delayMs);
        }
        const r = await request(
            c.run,
            `/.rest/offers/by-category/${encodeURIComponent(c.week)}/${encodeURIComponent(category)}?region=${encodeURIComponent(c.region)}`,
            false,
            c.timeoutMs,
        );
        if (r.missing) {
            if (c.strict) {
                throw new Error(`Category ${category} of week ${c.week} is missing`);
            }
            if (i === 0) {
                return { published: false, offers: [], total: 0 };
            }
            continue;
        }
        loaded++;
        const tiles = tilesOf(r.json);
        total += tiles.length;
        for (const tile of tiles) {
            if (!isOffer(tile)) {
                continue;
            }
            const p = normalizeOffer(tile, category, c.week, day, c.market);
            if (p && p.angebotsart !== 'dauerhaft') {
                items.push(p);
            }
        }
    }
    return { published: loaded > 0, offers: mergeOffers(items), total };
}

/**
 * @param {object[]} offers all offers that were read
 * @param {string} today YYYY-MM-DD
 * @param {string} [from] first day of "this week" (the Monday on a Sunday), default today
 * @returns {{ current: object[], next: object[] }} current = valid today or starting later this week, next = starting after this week; offers that are over are in neither list
 */
function sortWeeks(offers, today, from = today) {
    const end = addDays(from, (7 - new Date(`${from}T12:00:00Z`).getUTCDay()) % 7);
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
 * Reads the markets. Markets of the same selling region are read once. A region that fails does not stop the
 * others; after an HTTP 403 or 429 nothing more is asked.
 *
 * @param {object} o options
 * @param {unknown} o.markets one or more market numbers
 * @param {number} [o.delayMs] wait between two requests (default 1200)
 * @param {number} [o.timeoutMs] time limit of a request (default 20000)
 * @param {typeof fetch} [o.fetch] fetch function, for tests
 * @param {Date} [o.now] time, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number, errors: string[], markets: string[] }>} the offers
 */
async function fetchPenny(o) {
    const wanted = cleanMarkets(o.markets);
    if (!wanted.length) {
        throw new Error('The PENNY market number is not valid (digits only, for example 230009)');
    }
    const run = o.fetch || globalThis.fetch;
    const delayMs = o.delayMs === undefined ? 1200 : o.delayMs;
    // the adapter passes its own pause (ends when the adapter stops), without one there is no pause
    const pause = o.pause || (async () => {});
    const timeoutMs = o.timeoutMs || 20000;
    const today = berlinDay(o.now);
    const errors = [];
    const done = [];
    const all = [];
    let total = 0;
    let known = null;
    try {
        const r = await request(run, '/.rest/market', false, Math.max(timeoutMs, 45000));
        if (r.missing) {
            throw new Error('not found');
        }
        known = marketList(r.json);
    } catch (e) {
        throw new Error(`Market catalog: ${e.message}`);
    }
    // markets of the same selling region have the same offers
    const groups = new Map();
    for (const id of wanted) {
        const m = known.find(x => x.id === id);
        if (!m || !m.region) {
            errors.push(`${id}: market or selling region not found`);
            continue;
        }
        const key = `${m.region}|${m.nextRegion || m.region}`;
        groups.set(key, {
            region: m.region,
            nextRegion: m.nextRegion || m.region,
            ids: [...(groups.get(key) ? groups.get(key).ids : []), id],
        });
    }
    let page = { pageWeek: '', categories: [] };
    let stopped = false;
    try {
        const r = await request(run, '/angebote', true, timeoutMs);
        if (r.html) {
            page = discoverCategories(r.html);
        }
    } catch (e) {
        if (e.stop) {
            throw e;
        }
    }
    // for PENNY "this week" starts on Monday, so on a Sunday it is already the week that starts tomorrow
    const start = new Date(`${today}T12:00:00Z`).getUTCDay() === 0 ? addDays(today, 1) : today;
    const week0 = isoWeek(start);
    const week1 = isoWeek(addDays(start, 7));
    const weeks = [week0, week1];
    for (const g of groups.values()) {
        if (stopped) {
            break;
        }
        let ok = false;
        for (const week of weeks) {
            const fromPage = page.pageWeek === week && page.categories.length > 0;
            try {
                const r = await scanWeek({
                    run,
                    week,
                    region: week === week0 ? g.region : g.nextRegion,
                    market: g.ids.join(','),
                    categories: fromPage
                        ? page.categories
                        : FALLBACK_CATEGORIES.map(category => ({
                              category,
                              day: THURSDAY.has(category)
                                  ? 'donnerstag'
                                  : category === 'framstag'
                                    ? 'freitag'
                                    : 'montag',
                          })),
                    strict: fromPage,
                    delayMs,
                    pause,
                    timeoutMs,
                });
                total += r.total;
                if (r.published) {
                    ok = true;
                    all.push(...r.offers);
                }
            } catch (e) {
                errors.push(`${g.ids.join(',')} ${week}: ${e.message}`);
                if (e.stop) {
                    stopped = true;
                    break;
                }
            }
        }
        if (ok) {
            done.push(...g.ids);
        }
    }
    if (!done.length) {
        throw new Error(errors.length ? errors.join('; ') : 'No offers found');
    }
    const byKey = new Map();
    for (const p of all) {
        const key = `${p.id || p.name}|${p.einheit}|${p.preisEuro}|${p.gueltigVon}|${p.gueltigBis}`;
        const before = byKey.get(key);
        if (before) {
            addMarkets(before, p);
        } else {
            byKey.set(key, p);
        }
    }
    const list = [...byKey.values()];
    const { current, next } = sortWeeks(list, today, start);
    return { today, current, next, all: list, total, errors, markets: done };
}

module.exports = {
    cleanMarket,
    cleanMarkets,
    euro,
    isoWeek,
    period,
    discoverCategories,
    marketList,
    normalizeOffer,
    mergeOffers,
    sortWeeks,
    updateArchive,
    fetchPenny,
    BASE,
};
