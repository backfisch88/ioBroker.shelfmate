'use strict';

/**
 * Reads the offers of a Kaufland store from the public offer pages (no login). The result has the format of the
 * offer scripts ("produkte" with name, beschreibung, einheit, preisEuro, gueltigVon, gueltigBis, bild ...), so
 * ShelfMate reads it like any other saved offers.
 */

const { httpGet } = require('./shopHttp');
const { mergeArchive, DAY_RE } = require('./shopArchive');
const { addMarkets } = require('./shopMarkets');

const HOST = 'filiale.kaufland.de';
const OVERVIEW = '/angebote/uebersicht.html?kloffer-week=current';
const OVERVIEW_NEXT = '/angebote/uebersicht.html?kloffer-week=next';
const STORE_RE = /^[A-Z]{2}\d{3,5}$/;
const MIN_OFFERS = 100;
const MAX_STORES = 3;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;

/**
 * @param {unknown} value store number such as DE1234
 * @returns {string} the store number, empty when it is not valid
 */
function cleanStore(value) {
    const s = String(value || '')
        .trim()
        .toUpperCase();
    return STORE_RE.test(s) ? s : '';
}

/**
 * @param {unknown} value text with HTML entities or tags
 * @returns {string} plain text
 */
function plain(value) {
    const s = value === null || value === undefined ? '' : String(value);
    return s
        .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&apos;|&#39;/gi, "'")
        .replace(/&nbsp;/gi, ' ')
        .replace(/[\u2028\u2029]/g, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {unknown} v price as number or text such as "2,99 €"
 * @returns {number | null} the amount, null when there is none
 */
function amount(v) {
    if (typeof v === 'number') {
        return Number.isFinite(v) && v > 0 ? v : null;
    }
    const s = String(v === null || v === undefined ? '' : v).replace(/[^\d,.-]/g, '');
    if (!s) {
        return null;
    }
    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    let n;
    if (comma >= 0 && dot >= 0) {
        n = Number(comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''));
    } else {
        n = Number(s.replace(',', '.'));
    }
    return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * @param {string} message "12 Stück" or "10 + 2 gratis"
 * @returns {number | null} number of packs of a multi-pack offer
 */
function bundleCount(message) {
    const text = plain(message);
    const n = text.match(/^(\d+)\s*St[uü]ck$/i);
    if (n) {
        return Number(n[1]) > 1 ? Number(n[1]) : null;
    }
    const free = text.match(/^(\d+)\s*\+\s*(\d+)\s*gratis$/i);
    if (free) {
        const count = Number(free[1]) + Number(free[2]);
        return count > 1 ? count : null;
    }
    return null;
}

/**
 * @param {unknown} unit "je 1-l-Packg."
 * @param {number | null} count number of packs
 * @returns {string} "12 × 1 l", empty for a single pack
 */
function bundleUnit(unit, count) {
    if (!count || count <= 1) {
        return '';
    }
    const m = plain(unit).match(/\bje\s+(\d+(?:[,.]\d+)?)\s*[- ]\s*(kg|ml|l|g)\b/i);
    return `${count} × ${m ? `${m[1]} ${m[2]}` : 'Stück'}`;
}

/**
 * @param {number} n amount
 * @returns {string} "2,99 €"
 */
function money(n) {
    return `${Number(n).toFixed(2).replace('.', ',')} €`;
}

/**
 * @param {object} item offer
 * @returns {string} price as shown to the customer
 */
function priceText(item) {
    const price = item.preisEuro || item.xtraPreisEuro;
    if (item.aktionsmenge > 1 && price > 0) {
        return `${item.aktionsEinheit || `${item.aktionsmenge} Stück`} für insgesamt ${money(price)}${item.preisNurMitXtra ? ' (nur XTRA)' : ''}`;
    }
    if (price > 0) {
        return `${money(price)}${item.einheit ? ` / ${item.einheit}` : ''}${item.preisNurMitXtra ? ' (nur XTRA)' : ''}`;
    }
    return 'Preis unbekannt';
}

/**
 * Cuts the JSON object "OfferTemplate" out of the page.
 *
 * @param {string} page HTML of the offer page
 * @returns {object} the component
 */
function templateOf(page) {
    const marker = '{"component":"OfferTemplate"';
    const pos = page.indexOf(marker);
    if (pos < 0) {
        throw new Error('OfferTemplate is missing in the store page');
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = pos; i < page.length; i++) {
        const ch = page[i];
        if (inString) {
            if (escaped) {
                escaped = false;
            } else if (ch === '\\') {
                escaped = true;
            } else if (ch === '"') {
                inString = false;
            }
        } else if (ch === '"') {
            inString = true;
        } else if (ch === '{') {
            depth++;
        } else if (ch === '}') {
            depth--;
            if (depth === 0) {
                const parsed = JSON.parse(page.slice(pos, i + 1));
                if (parsed.component !== 'OfferTemplate') {
                    throw new Error('Wrong component in the store page');
                }
                return parsed;
            }
        }
    }
    throw new Error('OfferTemplate JSON is incomplete');
}

/**
 * @param {object} component OfferTemplate of the page
 * @param {object[]} availability offers that this store has
 * @param {string} store store number
 * @returns {{ total: number, offers: object[] }} the offers of the store
 */
function parseOffers(component, availability, store) {
    const cycles = (((component || {}).props || {}).offerData || {}).cycles;
    if (!Array.isArray(cycles) || !cycles.length) {
        throw new Error('No offer cycles in the page');
    }
    const available = new Set(availability.map(x => String(x.klNr || '')));
    const byId = new Map();
    // offers that Kaufland lists as multi-buy; the pack count is often missing for them (a 12-pack shows "1 l")
    const multiBuy = new Set();
    // all categories an offer is listed in (the first one is often only a theme like "Ab Do.: Unsere Knüller")
    const categories = new Map();
    let total = 0;
    for (const cycle of cycles) {
        for (const cat of cycle.categories || []) {
            for (const x of cat.offers || []) {
                total++;
                if (/multibuy/i.test(String(cat.name || '')) && x.offerId) {
                    multiBuy.add(String(x.offerId));
                }
                if (!x.offerId || !x.klNr || !available.has(String(x.klNr))) {
                    continue;
                }
                const catName = plain(cat.displayName || cat.name);
                if (catName) {
                    const names = categories.get(String(x.offerId)) || [];
                    if (!names.includes(catName)) {
                        names.push(catName);
                    }
                    categories.set(String(x.offerId), names);
                }
                const from = String(x.salesFrom || cat.salesFrom || x.dateFrom || '');
                const to = String(x.salesTo || cat.salesTo || x.dateTo || '');
                if (!DAY_RE.test(from) || !DAY_RE.test(to) || to < from) {
                    continue;
                }
                const regular = amount(x.formattedPrice) || amount(x.price);
                const loyalty = amount(x.loyaltyFormattedPrice);
                if (!regular && !loyalty) {
                    continue;
                }
                const title = plain(x.title);
                const name = `${title} ${plain(x.subtitle)}`.trim() || plain(x.detailTitle);
                if (!name) {
                    continue;
                }
                const messages = Array.isArray(x.bbyMessage) ? x.bbyMessage.map(plain).filter(Boolean) : [];
                const count = messages.length ? bundleCount(messages[0]) : null;
                const unitPrice =
                    messages.length > 1 ? amount((messages[1].match(/(\d+[,.]\d\d)\s*$/) || [])[1]) : null;
                const item = {
                    id: String(x.offerId),
                    artikelNr: String(x.klNr),
                    name,
                    marke: title,
                    beschreibung: plain(x.detailDescription),
                    einheit: plain(x.unit),
                    kategorie: plain(cat.displayName || cat.name),
                    kategorieId: plain(cat.name),
                    preisEuro: regular,
                    xtraPreisEuro: loyalty,
                    preisNurMitXtra: !regular && !!loyalty,
                    normalpreisEuro: amount(x.formattedOldPrice),
                    grundpreis: plain(x.formattedBasePrice || x.basePrice),
                    rabattProzent: Number(x.discount) || 0,
                    bild: String(x.listImage || ''),
                    gueltigVon: from,
                    gueltigBis: to,
                    aktionsmenge: count,
                    aktionshinweis: messages.join(' · '),
                    aktionspreisGesamtEuro: count && regular ? regular : null,
                    aktionsEinheit: bundleUnit(x.unit, count),
                    preisProPackungEuro: unitPrice,
                    nurFrischetheke: !!x.serviceCounter,
                    filiale: store,
                    quelle: 'kaufland.de / OfferTemplate',
                    aktionsphase: 'ungeprueft',
                };
                item.preisAnzeige = priceText(item);
                const existing = byId.get(item.id);
                // an offer that is in several categories: keep the variant with the most details
                const score = z =>
                    (z.xtraPreisEuro ? 20 : 0) +
                    (z.aktionshinweis ? 5 : 0) +
                    (z.bild ? 3 : 0) +
                    (z.preisEuro ? 2 : 0) +
                    (z.kategorieId === 'Vorwerbung' ? 0 : 1);
                if (!existing || score(item) > score(existing)) {
                    byId.set(item.id, item);
                }
            }
        }
    }
    const offers = [...byId.values()];
    for (const item of offers) {
        // without a count in the offer text the size is unknown: shown as "Mengenangebot"
        item.mengenangebot = multiBuy.has(item.id) && !item.aktionsmenge;
        item.kategorien = categories.get(item.id) || [item.kategorie];
    }
    if (offers.length < MIN_OFFERS) {
        throw new Error(`Protection stop: only ${offers.length} offers, the store data is incomplete`);
    }
    return { total, offers };
}

/**
 * @param {string} day YYYY-MM-DD
 * @param {number} days days to add
 * @returns {string} the later day
 */
function addDays(day, days) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

/**
 * @param {Date} [now] time, for tests
 * @returns {string} today as YYYY-MM-DD in Germany
 */
function berlinDay(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Berlin',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(now);
    const val = k => parts.find(p => p.type === k).value;
    return `${val('year')}-${val('month')}-${val('day')}`;
}

/**
 * On Sundays the week that starts on Monday counts already.
 *
 * @param {string} today YYYY-MM-DD
 * @returns {string} the day that decides which week is the current one
 */
function cutoffDay(today) {
    return new Date(`${today}T12:00:00Z`).getUTCDay() === 0 ? addDays(today, 1) : today;
}

/**
 * Sorts the offers into the current week (including offers that start later in this week) and the next week.
 *
 * @param {object[]} offers all offers that were read
 * @param {object} weekData weekData of the page
 * @param {string} today YYYY-MM-DD
 * @returns {{ current: object[], next: object[] }} offers by week
 */
function sortWeeks(offers, weekData, today) {
    const cutoff = cutoffDay(today);
    const days = weekData && Array.isArray(weekData.nextWeekDates) ? weekData.nextWeekDates : [];
    const nextFrom = days.length ? days[0] : addDays(today, 7);
    const nextTo = days.length ? days[days.length - 1] : addDays(today, 13);
    const current = [];
    const next = [];
    for (const item of offers) {
        if (item.gueltigVon <= cutoff && cutoff <= item.gueltigBis) {
            item.aktionsphase = 'aktuell';
            current.push(item);
        } else if (nextFrom <= item.gueltigVon && item.gueltigVon <= nextTo) {
            item.aktionsphase = 'naechsteWoche';
            next.push(item);
        } else if (item.gueltigVon > cutoff) {
            item.aktionsphase = 'inKuerze';
            current.push(item);
        } else {
            item.aktionsphase = 'abgelaufen';
        }
    }
    return { current, next };
}

/**
 * @param {object} p offer
 * @returns {object} compact form for the archive, with the picture
 */
function archiveEntry(p) {
    const kategorie = p.kategorie || (Array.isArray(p.kategorien) ? p.kategorien[0] : '') || '';
    return {
        id: p.id || '',
        name: p.name,
        beschreibung: String(p.beschreibung || '').slice(0, 120),
        kategorien: kategorie ? [kategorie] : [],
        preisEuro: p.preisEuro || null,
        xtraPreisEuro: p.xtraPreisEuro || null,
        preisNurMitXtra: !!p.preisNurMitXtra,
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
        key: p => `${p.id || p.name}|${p.gueltigVon}|${p.gueltigBis}`,
        entry: archiveEntry,
        today,
        days: ARCHIVE_DAYS,
        max: ARCHIVE_MAX,
    });
}

/**
 * Reads the store.
 *
 * @param {object} o options
 * @param {string} o.store store number such as DE1234
 * @param {number} [o.timeoutMs] time limit per request
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @param {Date} [o.now] time, for tests
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number }>} the offers
 */
async function fetchKaufland(o) {
    const store = cleanStore(o.store);
    if (!store) {
        throw new Error('The Kaufland store number is not valid (for example DE1234)');
    }
    const get = path =>
        httpGet({
            host: HOST,
            path,
            timeoutMs: o.timeoutMs || 25000,
            request: o.request,
            headers: {
                'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0 Safari/537.36',
                Accept: path.endsWith('.json') ? 'application/json' : 'text/html,application/xhtml+xml',
                'Accept-Language': 'de-DE,de;q=0.9',
                'Accept-Encoding': 'identity',
                Cookie: `x-aem-variant=${store}`,
            },
        });
    const [page, list] = await Promise.all([get(OVERVIEW), get(`/.kloffers.storeName=${store}.json`)]);
    const component = templateOf(page);
    const availability = JSON.parse(list);
    if (!Array.isArray(availability) || availability.length < MIN_OFFERS) {
        throw new Error('The offers of the store are empty or invalid');
    }
    const parsed = parseOffers(component, availability, store);
    const today = berlinDay(o.now);
    let more = [];
    if (new Date(`${today}T12:00:00Z`).getUTCDay() === 0) {
        // the standard page does not always have the next week: on Sundays the preview page is read too
        try {
            more = parseOffers(templateOf(await get(OVERVIEW_NEXT)), availability, store).offers;
        } catch {
            more = [];
        }
    }
    const byWeek = new Map();
    for (const item of [...parsed.offers, ...more]) {
        byWeek.set(`${item.id}|${item.gueltigVon}|${item.gueltigBis}`, item);
    }
    const all = [...byWeek.values()];
    const { current, next } = sortWeeks(all, component.props && component.props.weekData, today);
    return { today, current, next, all, total: parsed.total };
}

/**
 * @param {unknown} value one or more store numbers separated by comma, semicolon or space
 * @returns {string[]} the store numbers (at most three, each once); empty when one of them is not valid
 */
function cleanStores(value) {
    const stores = String(value || '')
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(cleanStore);
    if (!stores.length || stores.some(s => !s)) {
        return [];
    }
    return [...new Set(stores)].slice(0, MAX_STORES);
}

/**
 * Reads the stores. A store that fails does not stop the others; after an HTTP 403 or 429 no further store is
 * asked. The same offer in several stores counts once.
 *
 * @param {object} o options of fetchKaufland, but `stores` (one or more store numbers) instead of `store`
 * @returns {Promise<{ today: string, current: object[], next: object[], all: object[], total: number, errors: string[], stores: string[] }>} the offers
 */
async function fetchKauflandStores(o) {
    const stores = cleanStores(o.stores);
    if (!stores.length) {
        throw new Error('The Kaufland store number is not valid (for example DE1234)');
    }
    const maps = { current: new Map(), next: new Map(), all: new Map() };
    const errors = [];
    const done = [];
    let total = 0;
    let today = '';
    for (const store of stores) {
        try {
            const r = await fetchKaufland({ ...o, store });
            today = r.today;
            total += r.total;
            done.push(store);
            for (const name of ['current', 'next', 'all']) {
                for (const item of r[name]) {
                    const key = `${item.name}|${item.einheit}|${item.preisEuro}|${item.gueltigVon}|${item.gueltigBis}`;
                    const before = maps[name].get(key);
                    if (!before) {
                        maps[name].set(key, item);
                    } else {
                        addMarkets(before, item);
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
    return {
        today,
        current: [...maps.current.values()],
        next: [...maps.next.values()],
        all: [...maps.all.values()],
        total,
        errors,
        stores: done,
    };
}

module.exports = {
    cleanStore,
    cleanStores,
    fetchKauflandStores,
    plain,
    amount,
    templateOf,
    parseOffers,
    sortWeeks,
    updateArchive,
    fetchKaufland,
    berlinDay,
    cutoffDay,
    addDays,
};
