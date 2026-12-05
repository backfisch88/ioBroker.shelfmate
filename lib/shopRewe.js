'use strict';

/**
 * Reads the offers of a REWE market from the mobile API. The API needs a client certificate that the user gets
 * and enters on their own, ShelfMate does not ship one. The result has the format of the offer scripts, so
 * ShelfMate reads it like any other saved offers.
 */

const { httpGet } = require('./shopHttp');
const { mergeArchive } = require('./shopArchive');
const { berlinDay, addDays } = require('./shopKaufland');
const { addMarkets } = require('./shopMarkets');

const HOST = 'mobile-clients-api.rewe.de';
const MARKET_RE = /^\d{3,10}$/;
const MAX_MARKETS = 3;
const ARCHIVE_DAYS = 365;
const ARCHIVE_MAX = 30000;

/**
 * @param {unknown} value market number
 * @returns {string} the number, empty when it is not valid
 */
function cleanMarket(value) {
    const s = String(value || '').trim();
    return MARKET_RE.test(s) ? s : '';
}

const norm = s =>
    String(s === null || s === undefined ? '' : s)
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const cents = n => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) / 100 : null);

/**
 * @param {unknown} v price as number or text
 * @returns {number | null} the amount
 */
function textPrice(v) {
    if (typeof v === 'number' && Number.isFinite(v)) {
        return v;
    }
    if (typeof v !== 'string') {
        return null;
    }
    const m = v.match(/\d[\d.,]*/);
    if (!m) {
        return null;
    }
    const s = m[0].includes(',') ? m[0].replace(/\./g, '').replace(',', '.') : m[0];
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
}

/**
 * @returns {object} a week without offers
 */
function emptyWeek() {
    return {
        von: null,
        bis: null,
        kalenderwoche: null,
        verfuegbar: false,
        kategorienAnzahl: 0,
        eintraegeOriginal: 0,
        anzahlDubletten: 0,
        anzahlOhnePreis: 0,
        produkte: [],
    };
}

/**
 * A card can have its own period in "overline", for example "Do. 19.11. bis Sa. 21.11.". Only dates that lie in
 * the week of the API count, nothing is guessed.
 *
 * @param {unknown} overline text of the card
 * @param {string} von first day of the week
 * @param {string} bis last day of the week
 * @returns {{ von: string, bis: string } | null} the period of the card
 */
function dayRange(overline, von, bis) {
    if (typeof overline !== 'string' || !von || !bis || von > bis) {
        return null;
    }
    const label = overline.replace(/\s+/g, ' ').trim();
    if (!label || label.length > 240) {
        return null;
    }
    const m = [...label.matchAll(/(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?/g)];
    if (!m.length || m.length > 2) {
        return null;
    }
    const toIso = token => {
        const day = +token[1];
        const month = +token[2];
        if (day < 1 || day > 31 || month < 1 || month > 12) {
            return null;
        }
        const weekYear = +von.slice(0, 4);
        for (const y of [weekYear, weekYear - 1, weekYear + 1]) {
            const dt = new Date(Date.UTC(y, month - 1, day));
            if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
                continue;
            }
            const date = dt.toISOString().slice(0, 10);
            if (date >= von && date <= bis) {
                return date;
            }
        }
        return null;
    };
    const times = m.map(toIso);
    if (times.some(x => !x)) {
        return null;
    }
    let from = von;
    let until = bis;
    if (times.length === 2) {
        const between = label.slice(m[0].index + m[0][0].length, m[1].index);
        if (!/\b(?:bis|to)\b|[-–—]/i.test(between)) {
            return null;
        }
        [from, until] = times;
    } else {
        const before = label.slice(0, m[0].index);
        if (/\b(?:ab|von|from)\b/i.test(before)) {
            from = times[0];
        } else if (/\b(?:bis|until)\b/i.test(before)) {
            until = times[0];
        } else {
            return null;
        }
    }
    if (from > until || from < von || until > bis) {
        return null;
    }
    return { von: from, bis: until };
}

/**
 * @param {object} woche week of the API
 * @returns {object} the week in the format of the offer scripts
 */
function parseWeek(woche) {
    if (!woche || woche.available === false) {
        return emptyWeek();
    }
    const kats = Array.isArray(woche.categories) ? woche.categories : [];
    const map = new Map();
    let original = 0;
    for (const kat of kats) {
        const kategorie = String((kat && kat.title) || 'Sonstiges');
        const offers = Array.isArray(kat && kat.offers) ? kat.offers : [];
        for (const a of offers) {
            if (!a || a.cellType === 'MOOD') {
                continue;
            }
            const p = a.product || {};
            const listing = p.listing || {};
            const name = String(p.title || a.title || a.subtitle || '')
                .replace(/\s+/g, ' ')
                .trim();
            if (!name) {
                continue;
            }
            original++;
            let preisEuro = cents(listing.currentRetailPrice);
            if (preisEuro === null) {
                preisEuro = textPrice((a.priceData && (a.priceData.formattedPrice ?? a.priceData.price)) ?? null);
            }
            if (preisEuro === null && typeof a.price === 'number') {
                preisEuro = cents(a.price);
            }
            const bonus = a.loyaltyBonus || listing.loyaltyBonus || null;
            const bonusTyp = bonus && bonus.bonusType ? String(bonus.bonusType).toUpperCase() : null;
            const bonusWert = bonus && typeof bonus.bonusValue === 'number' ? bonus.bonusValue : null;
            const bonusEuro = bonusTyp === 'CENT' ? cents(bonusWert) : null;
            const bonusProzent = ['PCT', 'PERCENT'].includes(bonusTyp) ? bonusWert : null;
            const bonusEuroRechnerisch =
                bonusEuro !== null
                    ? bonusEuro
                    : bonusProzent !== null && preisEuro !== null
                      ? round2((preisEuro * bonusProzent) / 100)
                      : null;
            const preisNachBonusRechnerisch =
                preisEuro !== null && bonusEuroRechnerisch !== null
                    ? round2(Math.max(0, preisEuro - bonusEuroRechnerisch))
                    : null;
            const img = Array.isArray(a.images) ? a.images[0] : null;
            const bild = p.imageURL || a.imageURL || (typeof img === 'string' ? img : img && img.url) || null;
            const beschreibung = String(a.subtitle || '').trim();
            const id = String(p.productId || a.productId || a.id || '');
            const zeitraum = dayRange(a.overline, woche.fromDate, woche.untilDate);
            const eintrag = {
                id,
                name,
                beschreibung,
                gueltigVon: (zeitraum && zeitraum.von) || woche.fromDate || null,
                gueltigBis: (zeitraum && zeitraum.bis) || woche.untilDate || null,
                aktionsHinweis: zeitraum ? String(a.overline).slice(0, 120) : null,
                grammage: listing.grammage || '',
                preisEuro,
                bonusEuro,
                bonusProzent,
                bonusTyp,
                bonusWert,
                bonusEuroRechnerisch,
                preisNachBonusRechnerisch,
                hatBonus: bonus !== null,
                bild,
                badge: a.badge || null,
                tags: a.tags || [],
                kategorien: [kategorie],
            };
            // an offer in several categories counts once, other prices and pack sizes stay
            const key = [
                id || norm(name),
                norm(beschreibung),
                preisEuro ?? 'ohne-preis',
                bonusTyp || 'ohne-bonus',
                bonusWert ?? 'ohne-wert',
                eintrag.gueltigVon,
                eintrag.gueltigBis,
            ].join('|');
            if (map.has(key)) {
                const alt = map.get(key);
                if (!alt.kategorien.includes(kategorie)) {
                    alt.kategorien.push(kategorie);
                }
            } else {
                map.set(key, eintrag);
            }
        }
    }
    const produkte = [...map.values()];
    return {
        von: woche.fromDate || null,
        bis: woche.untilDate || null,
        kalenderwoche: woche.calendarWeek ?? null,
        verfuegbar: true,
        kategorienAnzahl: kats.length,
        eintraegeOriginal: original,
        anzahlDubletten: original - produkte.length,
        anzahlOhnePreis: produkte.filter(p => p.preisEuro === null).length,
        produkte,
    };
}

/**
 * @param {object} apiCurrent current week of the API, parsed
 * @param {object} apiNext next week of the API, parsed
 * @param {string} day the day that decides which week is the current one
 * @returns {{ current: object, next: object, past: object }} the weeks
 */
function orderWeeks(apiCurrent, apiNext, day) {
    const all = [apiCurrent, apiNext]
        .filter(w => w.verfuegbar && w.von && w.bis)
        .sort((a, b) => a.von.localeCompare(b.von));
    return {
        current: all.filter(w => w.von <= day && w.bis >= day).at(-1) || emptyWeek(),
        next: all.find(w => w.von > day) || emptyWeek(),
        past: all.filter(w => w.bis < day).at(-1) || emptyWeek(),
    };
}

/**
 * REWE names a later start (for example Thursday to Saturday) only in advance. What the last saved week knew is
 * taken over. An offer that shows up only during the week starts on the day it was first seen.
 *
 * @param {{ current: object }} w the weeks that were read
 * @param {{ current?: object | null, next?: object | null }} old the weeks that were saved before
 * @param {string} today YYYY-MM-DD
 * @returns {number} number of offers that were changed
 */
function detectLate(w, old, today) {
    const woche = w.current;
    if (!woche.von || !woche.bis) {
        return 0;
    }
    const basis = [old.current, old.next].find(
        x => x && x.von === woche.von && x.bis === woche.bis && Array.isArray(x.produkte) && x.produkte.length >= 50,
    );
    if (!basis) {
        return 0;
    }
    const keyOf = p => [norm(p.name), norm(p.beschreibung), p.preisEuro ?? '-'].join('|');
    const known = new Map(basis.produkte.map(p => [keyOf(p), p]));
    let changed = 0;
    for (const p of woche.produkte) {
        const k = known.get(keyOf(p));
        if (k) {
            if (k.gueltigVon > p.gueltigVon && k.gueltigVon <= woche.bis) {
                p.gueltigVon = k.gueltigVon;
                p.spaeterErkannt = true;
                changed++;
            }
            if (k.gueltigBis < p.gueltigBis && k.gueltigBis >= p.gueltigVon) {
                p.gueltigBis = k.gueltigBis;
                p.spaeterErkannt = true;
            }
        } else if (today > woche.von && p.gueltigVon === woche.von) {
            p.gueltigVon = today;
            p.spaeterErkannt = true;
            changed++;
        }
    }
    return changed;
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
        preisEuro: p.preisEuro,
        gueltigVon: p.gueltigVon,
        gueltigBis: p.gueltigBis,
        grammage: p.grammage || '',
        bild: p.bild || '',
    };
}

/**
 * @param {object[]} old archive so far
 * @param {object[]} weeks weeks that were read
 * @param {string} today YYYY-MM-DD
 * @returns {object[]} the new archive
 */
function updateArchive(old, weeks, today) {
    return mergeArchive(
        old,
        weeks.flatMap(w => (w && w.produkte) || []),
        {
            // without gueltigVon: when a start is detected later, the new entry replaces the old one
            key: p => [p.id || norm(p.name), norm(p.beschreibung), p.preisEuro ?? 'ohne-preis', p.gueltigBis].join('|'),
            entry: archiveEntry,
            today,
            days: ARCHIVE_DAYS,
            max: ARCHIVE_MAX,
        },
    );
}

/**
 * Reads the API.
 *
 * @param {object} o options
 * @param {string} o.market market number
 * @param {Buffer | string} o.cert client certificate (PEM)
 * @param {Buffer | string} o.key private key (PEM)
 * @param {number} [o.timeoutMs] time limit
 * @param {typeof import('node:https').request} [o.request] request function, for tests
 * @returns {Promise<object>} the answer of the API
 */
async function loadApi(o) {
    const market = cleanMarket(o.market);
    if (!market) {
        throw new Error('The REWE market number is not valid');
    }
    const text = await httpGet({
        host: HOST,
        path: `/api/stationary-offers/${encodeURIComponent(market)}`,
        cert: o.cert,
        key: o.key,
        timeoutMs: o.timeoutMs || 30000,
        maxBytes: 10 * 1024 * 1024,
        request: o.request,
        headers: {
            Accept: 'application/json',
            'Accept-Language': 'de-DE,de;q=0.9',
            'User-Agent': 'REWE-Mobile-Client/3.17.1.32270 Android/11 Phone/Google_sdk_gphone_x86_64',
        },
    });
    return JSON.parse(text);
}

/**
 * Reads the market and puts the weeks in order.
 *
 * @param {object} o options of loadApi
 * @param {{ current?: object | null, next?: object | null, past?: object | null }} old weeks saved before
 * @param {Date} [now] time, for tests
 * @returns {Promise<{ today: string, weeks: { current: object, next: object, past: object }, fresh: object[] }>} result
 */
async function fetchRewe(o, old, now) {
    const today = berlinDay(now);
    const sunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
    const day = sunday ? addDays(today, 1) : today;
    const api = await loadApi(o);
    const raw = api && api.data && api.data.offers;
    if (!raw || (!raw.current && !raw.next)) {
        throw new Error('Unexpected structure of the REWE offers');
    }
    const apiCurrent = parseWeek(raw.current);
    const apiNext = parseWeek(raw.next);
    if (!apiCurrent.produkte.length && !apiNext.produkte.length) {
        throw new Error('No offers could be read, the old data stays');
    }
    const weeks = orderWeeks(apiCurrent, apiNext, day);
    // REWE does not give a past week: the last saved week stays when it has ended
    if (!weeks.past.produkte.length) {
        const olds = [old.current, old.past]
            .filter(x => x && Array.isArray(x.produkte) && x.produkte.length && x.bis && x.bis < day)
            .sort((a, b) => a.bis.localeCompare(b.bis));
        if (olds.length) {
            weeks.past = olds[olds.length - 1];
        }
    }
    detectLate(weeks, { current: old.current, next: old.next }, today);
    return { today, weeks, fresh: [apiCurrent, apiNext] };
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
 * Puts the same week of several markets together. The same offer counts once.
 *
 * @param {object[]} weeks the weeks of the markets
 * @returns {object} one week
 */
function mergeWeeks(weeks) {
    const have = weeks.filter(w => w && Array.isArray(w.produkte) && w.produkte.length && w.von && w.bis);
    if (!have.length) {
        return weeks.find(w => w && w.von) || emptyWeek();
    }
    const base = { ...have[0] };
    const byKey = new Map();
    for (const w of have.filter(x => x.von === base.von && x.bis === base.bis)) {
        for (const p of w.produkte) {
            const key = [
                p.id || norm(p.name),
                norm(p.beschreibung),
                p.preisEuro ?? '-',
                p.gueltigVon,
                p.gueltigBis,
            ].join('|');
            const before = byKey.get(key);
            if (!before) {
                byKey.set(key, { ...p });
            } else {
                addMarkets(before, p);
            }
        }
    }
    base.produkte = [...byKey.values()];
    return base;
}

/**
 * Reads the markets. A market that fails does not stop the others.
 *
 * @param {object} o options of loadApi, but `markets` (one or more market numbers) instead of `market`
 * @param {{ current?: object | null, next?: object | null, past?: object | null }} old weeks saved before
 * @param {Date} [now] time, for tests
 * @returns {Promise<{ today: string, weeks: { current: object, next: object, past: object }, fresh: object[], errors: string[], markets: string[] }>} result
 */
async function fetchReweMarkets(o, old, now) {
    const markets = cleanMarkets(o.markets);
    if (!markets.length) {
        throw new Error('The REWE market number is not valid');
    }
    const results = [];
    const errors = [];
    const done = [];
    for (const market of markets) {
        try {
            const r = await fetchRewe({ ...o, market }, old, now);
            // every offer knows its market, so the offers of several markets can be told apart
            for (const name of ['current', 'next', 'past']) {
                r.weeks[name] = {
                    ...r.weeks[name],
                    produkte: ((r.weeks[name] && r.weeks[name].produkte) || []).map(p => ({ ...p, filiale: market })),
                };
            }
            results.push(r);
            done.push(market);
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
    return {
        today: results[0].today,
        weeks: {
            current: mergeWeeks(results.map(r => r.weeks.current)),
            next: mergeWeeks(results.map(r => r.weeks.next)),
            past: mergeWeeks(results.map(r => r.weeks.past)),
        },
        fresh: results.flatMap(r => r.fresh),
        errors,
        markets: done,
    };
}

module.exports = {
    cleanMarket,
    cleanMarkets,
    mergeWeeks,
    fetchReweMarkets,
    emptyWeek,
    dayRange,
    parseWeek,
    orderWeeks,
    detectLate,
    updateArchive,
    loadApi,
    fetchRewe,
};
