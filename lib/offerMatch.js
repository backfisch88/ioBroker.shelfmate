'use strict';

/**
 * Preview of an offer search. The real search is done by the offer scripts (REWE, Kaufland); this only shows
 * in the product editor whether a search would find something in the offers they have saved. The rules are
 * the same as in the scripts (see offerSyntax.js): words in the name, !!exclusions, ((must be somewhere)),
 * [[must be in the description]] or regex:/expression/i.
 */

const { prepareQuery } = require('./offerRules');
const { norm, parseExpression, isEmptyPlan, matchesPlan, regexText } = require('./offerSyntax');

const MAX_HITS = 12;
const MAX_LISTED = 8;
const MAX_PRODUCTS = 30000;

/**
 * @param {string} q search text
 * @returns {RegExp | null} the regex of a regex:/…/ search, null for a normal search; throws on a bad regex
 */
function compileRegex(q) {
    if (!/^(?:regex|re):/i.test(q)) {
        return null;
    }
    const m = q.match(/^(?:regex|re):\/([\s\S]*)\/([a-z]*)$/i);
    if (!m) {
        throw new Error('Regex format: regex:/expression/i');
    }
    if (!m[1] || m[1].length > 500) {
        throw new Error('Regex must have 1 to 500 characters');
    }
    let flags = m[2];
    if (/[^imsu]/.test(flags) || new Set(flags).size !== flags.length) {
        throw new Error('Allowed regex flags: i, m, s, u');
    }
    if (!flags.includes('i')) {
        flags += 'i';
    }
    return new RegExp(m[1], flags);
}

/**
 * @param {object} p product of the script
 * @returns {string} picture link, empty when there is none
 */
function pictureOf(p) {
    for (const k of ['bild', 'bildUrl', 'imageUrl', 'image', 'imageRaw', 'img']) {
        if (typeof p[k] === 'string' && p[k].trim()) {
            return p[k].trim().slice(0, 300);
        }
    }
    return '';
}

/**
 * @param {unknown} value `filiale` of an offer or of a data point: market numbers separated by comma
 * @returns {string[]} the market numbers (at most six)
 */
function marketsOf(value) {
    return String(value === null || value === undefined ? '' : value)
        .split(',')
        .map(x => x.trim().slice(0, 40))
        .filter(Boolean)
        .slice(0, 6);
}

/**
 * Reads the saved offers of a script. Both formats work: REWE (name, beschreibung, kategorien, preisEuro,
 * gueltigVon, gueltigBis) and Kaufland (name, beschreibung, kategorie, einheit, preisEuro, rabattProzent …).
 *
 * @param {unknown} value JSON text or object with "produkte"
 * @returns {{ name: string, description: string, categories: string[], price: number | null, card: number | null, cardOnly: boolean, bonus: number | null, from: string, until: string, unit: string, multi: boolean, discount: number | null }[]} offers
 */
function readRawOffers(value) {
    let d = value;
    if (typeof d === 'string') {
        try {
            d = JSON.parse(d);
        } catch {
            return [];
        }
    }
    const list = d && Array.isArray(d.produkte) ? d.produkte : Array.isArray(d) ? d : [];
    const out = [];
    for (const p of list.slice(0, MAX_PRODUCTS)) {
        if (!p || typeof p !== 'object' || !p.name) {
            continue;
        }
        const cats = Array.isArray(p.kategorien) ? p.kategorien : p.kategorie ? [p.kategorie] : [];
        let price =
            p.preisEuro === null || p.preisEuro === undefined || !Number.isFinite(Number(p.preisEuro))
                ? null
                : Number(p.preisEuro);
        const discount = Number(p.rabattProzent);
        const xtra = p.xtraPreisEuro === null || p.xtraPreisEuro === undefined ? NaN : Number(p.xtraPreisEuro);
        let card = null;
        let cardOnly = false;
        if (Number.isFinite(xtra) && xtra > 0) {
            if (price === null || p.preisNurMitXtra) {
                price = xtra;
                cardOnly = true;
            } else if (xtra < price) {
                card = xtra;
            }
        }
        const bonusRaw = [p.bonusEuro, p.bonusEuroRechnerisch].find(
            v => v !== null && v !== undefined && Number(v) > 0,
        );
        const bonusV = bonusRaw === undefined ? NaN : Number(bonusRaw);
        // the price of a bundle ("3 pieces for 6 EUR") is the price of all of them: show the count with the size
        const count = Math.floor(Number(p.aktionsmenge));
        const bundle = Number.isFinite(count) && count > 1 && count <= 100 ? count : 0;
        const multi = !bundle && p.mengenangebot === true;
        const size = packSize(p.einheit, p.beschreibung);
        out.push({
            name: String(p.name),
            // Kaufland writes the pack size in "einheit"; like in the scripts it counts as description
            description: [p.beschreibung, p.einheit].filter(Boolean).join(' '),
            categories: cats.map(String),
            price,
            card,
            cardOnly,
            bonus: Number.isFinite(bonusV) && bonusV > 0 ? bonusV : null,
            from: /^\d{4}-\d\d-\d\d$/.test(String(p.gueltigVon)) ? String(p.gueltigVon) : '',
            until: /^\d{4}-\d\d-\d\d$/.test(String(p.gueltigBis)) ? String(p.gueltigBis) : '',
            unit: bundle
                ? `${bundle} × ${size || 'Stück'}`
                : multi
                  ? size
                      ? `${size} · Mengenangebot`
                      : 'Mengenangebot'
                  : size,
            multi,
            image: pictureOf(p),
            ...(p.marke && typeof p.marke === 'string' ? { brand: p.marke.trim().slice(0, 60) } : {}),
            limited: Boolean(p.aktionsHinweis),
            ...(p.quelle === 'rewe-pickup' ? { pickup: true } : {}),
            ...(marketsOf(p.filiale).length ? { markets: marketsOf(p.filiale) } : {}),
            discount: Number.isFinite(discount) && discount > 0 ? discount : null,
        });
    }
    // the markets the data point was read for and their names (only when the head of the data point has them)
    const head = d && !Array.isArray(d) ? d : {};
    const names = {};
    if (head.filialeNamen && typeof head.filialeNamen === 'object') {
        for (const [id, name] of Object.entries(head.filialeNamen)) {
            if (typeof name === 'string' && name.trim()) {
                names[String(id).slice(0, 40)] = name.trim().slice(0, 80);
            }
        }
    }
    out.names = names;
    out.marketCount = marketsOf(head.filiale).length;
    return out;
}

/**
 * The pack size of an offer, so offers of different sizes are not compared by accident.
 *
 * @param {unknown} unit "einheit" of the script (Kaufland), for example "je 500-g-Packg."
 * @param {unknown} description description, REWE writes the size in it: "Natur, je 195-g-Pckg. (1 kg = 5,69 €)"
 * @returns {string} short size such as "500 g" or "6 Stück", empty when unknown
 */
function packSize(unit, description) {
    let text = String(unit || '').trim();
    if (!text) {
        const m = String(description || '').match(/(?:^|[\s,])je\s+([^()]+?)(?=\s*\(|,\s|$)/i);
        text = m ? m[1] : '';
    }
    text = text.replace(/^je(?![a-zäöüß])\s*/i, '').trim();
    const amount = text.match(/^(\d+(?:[.,]\d+)?)\s*-?\s*(kg|g|ml|l|cl)(?![a-z])/i);
    if (amount) {
        return `${amount[1]} ${amount[2].toLowerCase()}`;
    }
    return text.replace(/\.$/, '').slice(0, 30);
}

const normCache = new WeakMap();

/**
 * @param {{ name: string, description: string }} o offer
 * @returns {{ name: string, description: string, both: string }} name and description to compare
 */
function normed(o) {
    let n = normCache.get(o);
    if (!n) {
        const name = norm(o.name);
        const description = norm(o.description);
        n = { name, description, both: `${name} ${description}` };
        normCache.set(o, n);
    }
    return n;
}

/**
 * Makes the check of one search, the same rules as in the scripts.
 *
 * @param {{ q: string, category?: string, groups?: string[], shops?: string[] }} rule search, category or groups, and shops
 * @returns {(o: ReturnType<typeof readRawOffers>[number], label?: string) => boolean} true when the offer fits the search (the label is the shop)
 * @throws {Error} when the search is wrong
 */
function makeMatcher(rule) {
    const q = prepareQuery(rule.q);
    const regex = compileRegex(q);
    const plan = regex ? null : parseExpression(q);
    if (plan && isEmptyPlan(plan)) {
        throw new Error('Product name is missing');
    }
    const cat = norm(rule.category);
    const groups = new Set(Array.isArray(rule.groups) ? rule.groups : []);
    const shops = new Set((Array.isArray(rule.shops) ? rule.shops : []).map(x => norm(x)).filter(Boolean));
    return (o, label) => {
        // limited to some shops: the label of the data point is the shop
        if (shops.size && label !== undefined && !shops.has(norm(label))) {
            return false;
        }
        if (regex) {
            if (!regex.test(regexText(o))) {
                return false;
            }
        } else {
            if (!matchesPlan(plan, normed(o))) {
                return false;
            }
        }
        if (groups.size) {
            // the group of ShelfMate, the same that "All offers" shows (loaded late, offerBrowse needs this file)
            return groups.has(require('./offerBrowse').groupOf(o.categories, o.name).id);
        }
        if (!cat) {
            return true;
        }
        return o.categories.some(c => norm(c).includes(cat));
    };
}

/**
 * Identifies an offer, so the same offer in several data points counts once.
 * The description is cut like in the archive of the script.
 *
 * @param {ReturnType<typeof readRawOffers>[number]} o offer
 * @returns {string} key
 */
function offerKey(o) {
    return `${norm(o.name)}|${norm(o.description).slice(0, 100)}|${o.price}|${o.card ?? ''}|${o.cardOnly ? 1 : 0}|${o.until}`;
}

/**
 * @param {{ names?: Record<string, string>, marketCount?: number }} s source (data point)
 * @param {{ markets?: string[] }} o offer
 * @returns {string[]} the names of the markets that have the offer, empty when only one market is chosen
 */
function whereOf(s, o) {
    return s.marketCount > 1 ? (o.markets || []).map(id => (s.names && s.names[id]) || id) : [];
}

/**
 * @returns {string} today in Berlin, YYYY-MM-DD
 */
function berlinToday() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

/**
 * Checks a search against saved offers.
 *
 * @param {{ q: string, category?: string, groups?: string[], shops?: string[] }} rule search, category or groups, and shops
 * @param {{ label: string, offers: ReturnType<typeof readRawOffers> }[]} sources saved offers by data point
 * @param {string} [today] YYYY-MM-DD, offers that ended before are listed last
 * @returns {{ ok: boolean, error?: string, scanned: number, total: number, hits: object[] }} hits, at most 12
 */
function previewMatches(rule, sources, today = berlinToday()) {
    const scanned = sources.reduce((n, s) => n + s.offers.length, 0);
    if (!String(rule && rule.q ? rule.q : '').trim()) {
        return { ok: true, scanned, total: 0, hits: [] };
    }
    let fits;
    try {
        fits = makeMatcher(rule);
    } catch (e) {
        return { ok: false, error: e.message, scanned, total: 0, hits: [] };
    }
    const found = [];
    const seen = new Set();
    for (const s of sources) {
        for (const o of s.offers) {
            if (!fits(o, s.label)) {
                continue;
            }
            const key = offerKey(o);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            found.push(hitOf(s.label, o));
        }
    }
    // running and coming offers first, offers that have ended last (the most recent of them first), then by shop
    const ended = h => !!(h.until && h.until < today);
    found.sort(
        (a, b) =>
            Number(ended(a)) - Number(ended(b)) ||
            (ended(a) ? b.until.localeCompare(a.until) : 0) ||
            a.label.localeCompare(b.label, 'de'),
    );
    const total = found.length;
    const hits = found.slice(0, MAX_HITS);
    return { ok: true, scanned, total, hits };
}

/**
 * @param {string} label name of the data point
 * @param {ReturnType<typeof readRawOffers>[number]} o offer
 * @returns {{ label: string, product: string, price: number | null, card: number | null, cardOnly: boolean, bonus: number | null, from: string, until: string, unit: string, discount: number | null }} hit
 */
function hitOf(label, o) {
    return {
        label,
        product: o.name,
        price: o.price,
        card: o.card,
        cardOnly: o.cardOnly,
        bonus: o.bonus,
        from: o.from,
        until: o.until,
        unit: o.unit,
        image: o.image,
        limited: o.limited,
        multi: !!o.multi,
        discount: o.discount,
    };
}

const startCache = new WeakMap();

/**
 * An offer starts late when other offers of the same data point end the same day but start earlier
 * (for example Thursday offers in a week that starts on Monday).
 *
 * @param {ReturnType<typeof readRawOffers>} offers all offers of the data point
 * @param {ReturnType<typeof readRawOffers>[number]} o offer
 * @returns {boolean} true when the offer starts later than the others
 */
function startsLate(offers, o) {
    if (!o.from || !o.until) {
        return false;
    }
    let first = startCache.get(offers);
    if (!first) {
        first = new Map();
        for (const x of offers) {
            if (x.from && x.until && (!first.has(x.until) || x.from < first.get(x.until))) {
                first.set(x.until, x.from);
            }
        }
        startCache.set(offers, first);
    }
    return o.from > first.get(o.until);
}

/**
 * Finds what a product has on offer today, what starts later and when it was on offer last.
 * The same offer in several data points counts once (the first data point wins).
 *
 * @param {{ q: string, category?: string, groups?: string[], shops?: string[] }} rule search, category or groups, and shops of the product
 * @param {{ label: string, offers: ReturnType<typeof readRawOffers> }[]} sources saved offers by data point
 * @param {string} today YYYY-MM-DD
 * @returns {{ ok: boolean, error?: string, current: object[], upcoming: object[], last: object | null }} offers by time
 */
function matchOffers(rule, sources, today) {
    const out = { ok: true, current: [], upcoming: [], last: null };
    if (!String(rule && rule.q ? rule.q : '').trim()) {
        return out;
    }
    let fits;
    try {
        fits = makeMatcher(rule);
    } catch (e) {
        return { ...out, ok: false, error: e.message };
    }
    const seen = new Map();
    for (const s of sources) {
        for (const o of s.offers) {
            if (!fits(o, s.label)) {
                continue;
            }
            // the same offer with another start day (a shop may list it twice) counts once, from the earlier start
            const key = offerKey(o);
            const first = seen.get(key);
            const where = whereOf(s, o);
            if (first) {
                // the same offer in another data point: it may have the picture the first one lacks
                if (!first.hit.image && o.image) {
                    first.hit.image = o.image;
                }
                for (const name of where) {
                    if (!first.hit.markets.includes(name)) {
                        first.hit.markets.push(name);
                    }
                }
                if (o.from && (!first.hit.from || o.from < first.hit.from)) {
                    first.hit.from = o.from;
                    first.hit.late = startsLate(s.offers, o);
                }
                continue;
            }
            seen.set(key, {
                hit: { ...hitOf(s.label, o), late: startsLate(s.offers, o), markets: where },
                until: o.until,
                count: s.marketCount || 0,
            });
        }
    }
    for (const { hit, until, count } of seen.values()) {
        // an offer that every chosen market has says so instead of naming them all
        if (hit.markets.length && hit.markets.length >= count) {
            hit.allMarkets = true;
        }
        if (!hit.markets.length || hit.allMarkets) {
            hit.markets = [];
        }
        if (until && until < today) {
            const l = out.last;
            if (
                !l ||
                until > l.until ||
                (until === l.until &&
                    Math.min(hit.price ?? 1e9, hit.card ?? 1e9) < Math.min(l.price ?? 1e9, l.card ?? 1e9))
            ) {
                out.last = hit;
            }
        } else if (hit.from && hit.from > today) {
            out.upcoming.push(hit);
        } else {
            out.current.push(hit);
        }
    }
    const low = h => Math.min(h.price ?? 1e9, h.card ?? 1e9);
    const byPrice = (a, b) => low(a) - low(b);
    out.current.sort(byPrice).splice(MAX_LISTED);
    out.upcoming.sort((a, b) => a.from.localeCompare(b.from) || byPrice(a, b)).splice(MAX_LISTED);
    return out;
}

module.exports = {
    packSize,
    norm,
    parseExpression,
    compileRegex,
    makeMatcher,
    readRawOffers,
    previewMatches,
    matchOffers,
    whereOf,
};
