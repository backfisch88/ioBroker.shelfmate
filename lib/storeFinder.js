'use strict';

/**
 * Looks up the stores of a chain near a postal code, so that the number of the store does not have to be searched
 * by hand. Only public pages of the chains are read (no login, no certificate). The answers are kept for a while,
 * because the admin asks again every time the postal code changes.
 */

const { gate } = require('./netGate');
const { cleanStore, plain } = require('./shopKaufland');
const { cleanStore: cleanLidlStore } = require('./shopLidl');
const { cleanMarket: cleanPennyMarket, marketList: pennyMarketList } = require('./shopPenny');
const { cleanMarket } = require('./shopEdeka');
const { marketList: hitMarketList } = require('./shopHit');
const { suedStoreList, nordStoreList } = require('./shopAldi');

const ZIP_RE = /^\d{5}$/;
const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 25000;
const LIST_MAX = 20;
const NEAR_MAX = 12;
const SHORT_CACHE_MS = 60 * 60 * 1000;
const LONG_CACHE_MS = 6 * 60 * 60 * 1000;
const CHAINS = ['rewe', 'edeka', 'kaufland', 'lidl', 'penny', 'hit', 'aldi'];
const ALDI_RADIUS_KM = 15;
const HEADERS = {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7',
    'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

const cache = new Map();

/**
 * @param {string} key cache key
 * @param {number} ms how long an answer stays
 * @param {() => Promise<unknown>} load loads the answer
 * @returns {Promise<unknown>} the answer, from the cache while it is fresh
 */
async function cached(key, ms, load) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ms) {
        return hit.data;
    }
    const data = await load();
    cache.set(key, { at: Date.now(), data });
    return data;
}

/**
 * @param {string} found host the answer came from (after redirects)
 * @param {string} host host that was asked
 * @returns {boolean} true when both belong to the same site (same last two parts, like shop.rewe.de and www.rewe.de)
 */
function sameSite(found, host) {
    const site = h => h.toLowerCase().split('.').slice(-2).join('.');
    return site(found) === site(host);
}

/**
 * Reads one JSON page. Only the site of the given host is accepted, also after a redirect.
 *
 * @param {typeof fetch} run fetch function
 * @param {string} host the only allowed host
 * @param {string} path path with query
 * @param {Record<string, string>} [extra] more request headers
 * @returns {Promise<unknown>} the parsed answer
 */
async function getJson(run, host, path, extra) {
    const body = await getText(run, host, path, extra);
    try {
        return JSON.parse(body);
    } catch {
        throw new Error('The answer is not JSON');
    }
}

/**
 * Reads one page as text. Only the site of the given host is accepted, also after a redirect.
 *
 * @param {typeof fetch} run fetch function
 * @param {string} host the only allowed host
 * @param {string} path path with query
 * @param {Record<string, string>} [extra] more request headers
 * @param {Record<string, string>} [base] headers every request starts with
 * @returns {Promise<string>} the answer
 */
async function getText(run, host, path, extra, base = HEADERS) {
    let res;
    try {
        res = await run(`https://${host}${path}`, {
            method: 'GET',
            headers: { ...base, ...extra },
            redirect: 'follow',
            timeoutMs: TIMEOUT_MS,
        });
    } catch (e) {
        throw new Error(e && e.name === 'TimeoutError' ? 'Timeout' : `Request failed: ${e && e.message}`);
    }
    if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
    }
    if (res.url && !sameSite(new URL(res.url).hostname, host)) {
        throw new Error('Redirect to another host');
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
 * @param {number} km distance in kilometres
 * @param {string} lang language of the admin
 * @returns {string} the distance for a label, empty when it is not worth saying
 */
function kmText(km, lang) {
    if (!Number.isFinite(km) || km < 0.5) {
        return '';
    }
    const t = km.toFixed(1);
    return ` · ${lang === 'de' ? t.replace('.', ',') : t} km`;
}

/**
 * @param {...unknown} parts parts of a text
 * @returns {string} the parts that are not empty, joined by a blank
 */
function join(...parts) {
    return parts
        .map(p => (p === null || p === undefined ? '' : String(p).trim()))
        .filter(Boolean)
        .join(' ');
}

/**
 * REWE: the market selection of the shop (the markets with pick-up service near the postal code, nearest first).
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findRewe(zip, d) {
    const data = await cached(`rewe:${zip}`, SHORT_CACHE_MS, () =>
        getJson(d.fetch, 'shop.rewe.de', `/api/marketselection/zipcodes/${zip}/services/pickup`, {
            Accept: 'application/json, text/html;q=0.9, */*;q=0.8',
            Referer: 'https://shop.rewe.de/',
        }),
    );
    if (!Array.isArray(data)) {
        throw new Error('Unexpected answer of the REWE market selection');
    }
    const out = [];
    for (const m of data) {
        const id = m && /^\d{4,12}$/.test(String(m.wwIdent || '')) ? String(m.wwIdent) : '';
        if (!id || out.some(x => x.value === id)) {
            continue;
        }
        const label = `${join(m.companyName || m.displayName || 'REWE')} · ${join(m.street, m.houseNumber)}, ${join(m.zipCode, m.city)}${kmText(Number(m.distance) / 1000, d.lang)}`;
        out.push({ label, value: id });
        if (out.length >= LIST_MAX) {
            break;
        }
    }
    return out;
}

/**
 * EDEKA: the search page of the markets on edeka.de. The value of a store is the number in the address of its market
 * page, which is what the offers are read with. The request goes out without own headers, as it was tested.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findEdeka(zip, d) {
    const page = String(
        await cached(`edeka:${zip}`, SHORT_CACHE_MS, async () => {
            const html = await getText(d.fetch, 'www.edeka.de', `/maerkte/suche/?suchbegriff=${zip}`, {}, {});
            if (!html.includes('id="search-results-markets-list"')) {
                throw new Error('Unexpected answer of the EDEKA market search');
            }
            return html;
        }),
    );
    const out = [];
    let near = false;
    for (const part of page.split('<li id="results-').slice(1)) {
        const id = cleanMarket((part.match(/href="\/maerkte\/(\d+)[/"]/) || [])[1]);
        if (!id || out.some(x => x.value === id)) {
            continue;
        }
        const name = plain((part.match(/market_name&quot;:&quot;(.*?)&quot;/) || [])[1]) || 'EDEKA';
        const address = plain((part.match(/<address[^>]*>([\s\S]*?)<\/address>/) || [])[1]);
        const code = (address.match(/\b\d{5}\b(?!.*\b\d{5}\b)/) || [''])[0];
        near = near || code.startsWith(zip.slice(0, 2));
        out.push({ label: address ? `${name} · ${address}` : name, value: id });
        if (out.length >= LIST_MAX) {
            break;
        }
    }
    // if the search word is ignored, the page shows markets from all over Germany: those are no answer
    return near ? out : [];
}

/**
 * @param {number} lat1 latitude of the first point
 * @param {number} lng1 longitude of the first point
 * @param {number} lat2 latitude of the second point
 * @param {number} lng2 longitude of the second point
 * @returns {number} distance in kilometres
 */
function distanceKm(lat1, lng1, lat2, lng2) {
    const rad = x => (x * Math.PI) / 180;
    const a =
        Math.sin(rad(lat2 - lat1) / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(a));
}

/**
 * The stores of a list that are nearest to the middle of the stores with this postal code, or, when no store has it,
 * of the stores with the same first three digits.
 *
 * @param {{id: string, lat: number, lng: number, pc: string, name: string, street: string, town: string}[]} stores all
 * stores of a chain
 * @param {string} zip postal code
 * @param {string} lang language of the admin
 * @param {string} fallbackName name for a store without one
 * @param {number[]} [prefixes] how many first digits are tried one after the other when no store has the code
 * @returns {{label: string, value: string}[]} the nearest stores
 */
function nearest(stores, zip, lang, fallbackName, prefixes = [3]) {
    let near = stores.filter(s => s.pc === zip);
    for (const n of prefixes) {
        if (!near.length) {
            near = stores.filter(s => s.pc.startsWith(zip.slice(0, n)));
        }
    }
    if (!near.length) {
        return [];
    }
    const lat = near.reduce((n, s) => n + s.lat, 0) / near.length;
    const lng = near.reduce((n, s) => n + s.lng, 0) / near.length;
    return stores
        .map(s => ({ s, km: distanceKm(lat, lng, s.lat, s.lng) }))
        .sort((a, b) => a.km - b.km)
        .slice(0, NEAR_MAX)
        .map(({ s, km }) => ({
            label: `${join(s.name || fallbackName)} · ${join(s.street)}, ${join(s.pc, s.town)}${kmText(km, lang)}`,
            value: s.id,
        }));
}

/**
 * Kaufland: the list of all stores of the store finder (about 800), searched here.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findKaufland(zip, d) {
    const data = await cached('kaufland:all', LONG_CACHE_MS, () =>
        getJson(d.fetch, 'filiale.kaufland.de', '/.klstorefinder.json'),
    );
    if (!Array.isArray(data)) {
        throw new Error('Unexpected answer of the Kaufland store finder');
    }
    const stores = [];
    for (const s of data) {
        const id = cleanStore(s && s.n);
        const lat = Number(s && s.lat);
        const lng = Number(s && s.lng);
        if (id && Number.isFinite(lat) && Number.isFinite(lng)) {
            stores.push({ id, lat, lng, pc: String(s.pc || ''), name: s.cn, street: s.sn, town: s.t });
        }
    }
    return nearest(stores, zip, d.lang, 'Kaufland');
}

/**
 * Lidl: the list of all stores of the Lidl Plus store finder (about 3300), searched here.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findLidl(zip, d) {
    const data = await cached('lidl:all', LONG_CACHE_MS, () => getJson(d.fetch, 'stores.lidlplus.com', '/api/v4/DE'));
    if (!Array.isArray(data)) {
        throw new Error('Unexpected answer of the Lidl store finder');
    }
    const stores = [];
    for (const s of data) {
        const id = cleanLidlStore(s && s.storeKey);
        const lat = Number(s && s.location && s.location.latitude);
        const lng = Number(s && s.location && s.location.longitude);
        if (id && Number.isFinite(lat) && Number.isFinite(lng)) {
            stores.push({
                id,
                lat,
                lng,
                pc: String(s.postalCode || ''),
                name: `Lidl ${join(s.name)}`,
                street: s.address,
                town: s.locality,
            });
        }
    }
    return nearest(stores, zip, d.lang, 'Lidl');
}

/**
 * PENNY: the market catalog of penny.de (about 2100 markets, 4 MB), searched here.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findPenny(zip, d) {
    const data = await cached('penny:all', LONG_CACHE_MS, () => getJson(d.fetch, 'www.penny.de', '/.rest/market'));
    const list = pennyMarketList(data);
    if (!list.length) {
        throw new Error('Unexpected answer of the PENNY market catalog');
    }
    const stores = [];
    for (const m of list) {
        const id = cleanPennyMarket(m.id);
        if (id) {
            stores.push({ id, lat: m.lat, lng: m.lng, pc: m.zip, name: m.name, street: m.street, town: m.city });
        }
    }
    const located = stores.filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lng));
    if (located.length) {
        return nearest(located, zip, d.lang, 'PENNY');
    }
    // without coordinates only the markets with the same postal code or the same first digits can be offered
    const same = stores.filter(s => s.pc === zip);
    return (same.length ? same : stores.filter(s => s.pc.startsWith(zip.slice(0, 3))))
        .slice(0, NEAR_MAX)
        .map(s => ({ label: `${join(s.name)} · ${join(s.street)}, ${join(s.pc, s.town)}`, value: s.id }));
}

/**
 * HIT: the market finder page of hit.de (about 90 markets, the list is in the page), searched here. HIT has few
 * markets, so when none has the postal code, the first three and then the first two digits are tried.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findHit(zip, d) {
    const html = await cached('hit:all', LONG_CACHE_MS, () =>
        getText(d.fetch, 'www.hit.de', '/maerkte', { Accept: 'text/html,application/xhtml+xml' }),
    );
    const list = hitMarketList(html);
    if (!list.length) {
        throw new Error('Unexpected answer of the HIT market finder');
    }
    const stores = list.map(m => ({
        id: m.id,
        lat: m.lat,
        lng: m.lng,
        pc: m.zip,
        name: `HIT ${m.name}`,
        street: m.street,
        town: m.city,
    }));
    return nearest(stores, zip, d.lang, 'HIT', [3, 2]);
}

/**
 * ALDI: ALDI SÜD and ALDI Nord together. Both have no list of all stores that fits one request, so the postal code
 * is turned into coordinates, ALDI SÜD is asked for the stores within 15 km and ALDI Nord (the store page, about
 * 2200 stores) is searched here. The stores are "S-" (SÜD) or "N-" (Nord) and the number of the store. When only one
 * of the two answers, its stores are still offered.
 *
 * @param {string} zip postal code
 * @param {{lang: string, fetch: typeof fetch}} d dependencies
 * @returns {Promise<{label: string, value: string}[]>} stores
 */
async function findAldi(zip, d) {
    const geo = await cached(`aldi:geo:${zip}`, LONG_CACHE_MS, () =>
        getJson(d.fetch, 'api.zippopotam.us', `/de/${zip}`),
    );
    const place = geo && Array.isArray(geo.places) ? geo.places[0] : null;
    const lat = Number(place && place.latitude);
    const lng = Number(place && place.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        throw new Error('The postal code is not known');
    }
    const [sued, nord] = await Promise.allSettled([
        cached(`aldi:sued:${zip}`, SHORT_CACHE_MS, async () =>
            suedStoreList(
                await getJson(
                    d.fetch,
                    'api.aldi-sued.de',
                    `/v2/service-points?latitude=${lat}&longitude=${lng}&radius=${ALDI_RADIUS_KM}&limit=60&offset=0`,
                    { Accept: 'application/json', 'User-Agent': 'node' },
                ),
            ),
        ),
        cached('aldi:nord:all', LONG_CACHE_MS, async () =>
            nordStoreList(
                await getText(d.fetch, 'www.aldi-nord.de', '/filialen-und-oeffnungszeiten.html', {
                    Accept: 'text/html,application/xhtml+xml',
                }),
            ),
        ),
    ]);
    if (sued.status === 'rejected' && nord.status === 'rejected') {
        throw sued.reason;
    }
    const all = [
        ...(sued.status === 'fulfilled' ? sued.value.map(s => ({ ...s, id: `S-${s.id}` })) : []),
        ...(nord.status === 'fulfilled' ? nord.value.map(s => ({ ...s, id: `N-${s.id}` })) : []),
    ];
    return all
        .map(s => ({ s, km: distanceKm(lat, lng, s.lat, s.lng) }))
        .filter(x => x.km <= ALDI_RADIUS_KM)
        .sort((a, b) => a.km - b.km)
        .slice(0, NEAR_MAX)
        .map(({ s, km }) => ({
            label: `${s.name} · ${join(s.street)}, ${join(s.zip, s.city)}${kmText(km, d.lang)}`,
            value: s.id,
        }));
}

const labels = new Map();
const REMOVE_LABEL = {
    de: '– keine Auswahl –',
    en: '– no selection –',
    ru: '– не выбрано –',
    pt: '– sem seleção –',
    nl: '– geen keuze –',
    fr: '– aucune sélection –',
    it: '– nessuna selezione –',
    es: '– sin selección –',
    pl: '– brak wyboru –',
    uk: '– не вибрано –',
    'zh-cn': '– 未选择 –',
};
const ID_LIST_RE = /^[A-Za-z0-9, -]{0,200}$/;

/**
 * @param {unknown} value a value from the admin (it can be missing or the text "undefined")
 * @returns {string} the value when it is a plain list of numbers, otherwise an empty text
 */
function plainIds(value) {
    const t = String(value === null || value === undefined ? '' : value).trim();
    return t === 'undefined' || t === 'null' || !ID_LIST_RE.test(t) ? '' : t;
}

/**
 * Makes sure the store that is already chosen stays in the list (so a new postal code cannot replace it) and that
 * stores chosen in the other fields are not offered again.
 *
 * @param {string} chain rewe, edeka, kaufland, lidl, penny, hit or aldi
 * @param {{label: string, value: string}[]} list stores found
 * @param {unknown} keep value of this field
 * @param {unknown[]} skip values of the other fields of the same chain
 * @param {string} lang language of the admin
 * @param {boolean} empty true to add an entry on top that empties the field
 * @returns {{label: string, value: string}[]} the list for the admin
 */
function withChosen(chain, list, keep, skip, lang, empty) {
    // the field can hold several stores (a list separated by comma): all of them stay in the list
    const chosen = plainIds(keep)
        .split(',')
        .map(x => x.trim())
        .filter(Boolean);
    const other = new Set(
        skip
            .map(plainIds)
            .join(',')
            .split(',')
            .map(x => x.trim())
            .filter(Boolean),
    );
    const out = list.filter(x => !chosen.includes(x.value) && !other.has(x.value));
    for (const id of [...chosen].reverse()) {
        out.unshift({ label: labels.get(`${chain}:${id}`) || id, value: id });
    }
    if (empty) {
        // the admin has no cross to empty a selection, so the list has an entry for it (the list is not asked again
        // after a choice, so the entry cannot depend on the choice)
        out.unshift({ label: REMOVE_LABEL[lang] || REMOVE_LABEL.en, value: '' });
    }
    return out;
}

/**
 * @param {string} chain rewe, edeka, kaufland, lidl, penny, hit or aldi
 * @param {string} zip postal code with five digits
 * @param {{lang?: string, fetch?: typeof fetch, keep?: unknown, skip?: unknown[], emptyEntry?: boolean}} [deps] language of
 * the admin and fetch function (for tests), the value of the field and the values of the other fields of the chain,
 * and whether the list gets an entry that empties the field
 * @returns {Promise<{label: string, value: string}[]>} stores near the postal code, empty for an invalid code
 */
async function findStores(chain, zip, deps = {}) {
    if (!CHAINS.includes(chain)) {
        throw new Error(`Unknown chain: ${String(chain).slice(0, 20)}`);
    }
    const code = String(zip || '').trim();
    let list = [];
    if (ZIP_RE.test(code)) {
        const d = { lang: deps.lang || 'en', fetch: deps.fetch ? gate(deps.fetch) : gate(globalThis.fetch) };
        if (chain === 'rewe') {
            list = await findRewe(code, d);
        } else if (chain === 'edeka') {
            list = await findEdeka(code, d);
        } else if (chain === 'lidl') {
            list = await findLidl(code, d);
        } else if (chain === 'penny') {
            list = await findPenny(code, d);
        } else if (chain === 'hit') {
            list = await findHit(code, d);
        } else if (chain === 'aldi') {
            list = await findAldi(code, d);
        } else {
            list = await findKaufland(code, d);
        }
        for (const x of list) {
            labels.set(`${chain}:${x.value}`, x.label);
        }
    }
    return withChosen(chain, list, deps.keep, deps.skip || [], deps.lang || 'en', !!deps.emptyEntry);
}

/**
 * @param {string} label label of a store in the list of the admin
 * @returns {string} name and address without the postal code and the distance
 */
function shortLabel(label) {
    return String(label || '')
        .replace(/ · [\d.,]+ km$/, '')
        .replace(/\b\d{5}\s+/g, '')
        .trim()
        .slice(0, 80);
}

/**
 * The names of chosen stores, so the offers can say which store they are from. Without a postal code or when the
 * search fails the names that are known are returned.
 *
 * @param {string} chain rewe, edeka, kaufland, lidl, penny, hit or aldi
 * @param {string} zip postal code the stores were searched with
 * @param {string[]} ids chosen stores
 * @param {{lang?: string, fetch?: typeof fetch}} [deps] language and fetch function (for tests)
 * @returns {Promise<Record<string, string>>} the name by store number (only the stores that are known)
 */
async function storeNames(chain, zip, ids, deps = {}) {
    if (!CHAINS.includes(chain) || !ids.length) {
        return {};
    }
    try {
        await findStores(chain, zip, { lang: deps.lang || 'de', fetch: deps.fetch });
    } catch {
        // the names of an earlier search are still there
    }
    const out = {};
    for (const id of ids) {
        const label = labels.get(`${chain}:${id}`);
        if (label) {
            out[id] = shortLabel(label);
        }
    }
    return out;
}

/** Forgets the saved answers (for tests). */
function clearCache() {
    cache.clear();
    labels.clear();
}

module.exports = { findStores, storeNames, shortLabel, distanceKm, clearCache, CHAINS };
