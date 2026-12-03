'use strict';

/**
 * The note ("specification") of a Bring! item that comes from offers, in the format of the former
 * BringManager script:
 *
 *   Barilla, De Cecco · REWE 0,88 € (Bonus 0,10 €) bis 21.11. · Kaufland 1,29 €, XTRA 1,09 € bis 23.11.
 *   Barilla · ab Do. 26.11.: REWE 1,29 € (Barilla Spaghetti 500 g) bis Sa. 29.11. · REWE 1,99 € bis 22.11.
 *
 * The personal part (the notes of the user) comes first and is never changed. The offer parts follow and are
 * replaced on every update. Parts are separated by " · ".
 */

// Bring! keeps about 200 bytes of a note and cuts the rest (a longer note never matches what was written)
const MAX_NOTE_BYTES = 200;
const SEP = ' · ';
const DAYS = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];

/**
 * @param {unknown} n amount
 * @returns {string} "1,29 €"
 */
function eur(n) {
    return `${Number(n).toFixed(2).replace('.', ',')} €`;
}

/**
 * @param {string} iso YYYY-MM-DD
 * @returns {boolean} true for a valid date
 */
function validDate(iso) {
    return typeof iso === 'string' && /^\d{4}-\d\d-\d\d$/.test(iso);
}

/**
 * @param {string} iso YYYY-MM-DD
 * @returns {string} "21.11."
 */
function shortDate(iso) {
    return validDate(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : '?';
}

/**
 * @param {string} iso YYYY-MM-DD
 * @returns {string} "Do. 27.11."
 */
function weekdayDate(iso) {
    if (!validDate(iso)) {
        return '?';
    }
    return `${DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${shortDate(iso)}`;
}

/**
 * @param {string} label name of the data point ("REWE", "Kaufland", ...)
 * @returns {string} shop
 */
function shopOf(label) {
    const s = String(label || '');
    if (/rewe/i.test(s)) {
        return 'REWE';
    }
    if (/kaufland/i.test(s)) {
        return 'Kaufland';
    }
    if (/lidl/i.test(s)) {
        return 'Lidl';
    }
    if (/edeka/i.test(s)) {
        return 'EDEKA';
    }
    if (/penny/i.test(s)) {
        return 'PENNY';
    }
    if (/^hit\b/i.test(s)) {
        return 'HIT';
    }
    if (/^aldi\b/i.test(s)) {
        return 'ALDI';
    }
    return s.trim() || 'Angebot';
}

/** The shops in the order of the notes when the prices do not decide. */
const SHOPS = ['REWE', 'Kaufland', 'Lidl', 'EDEKA', 'PENNY', 'HIT', 'ALDI'];

const norm = s =>
    String(s || '')
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/ß/g, 'ss')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

/**
 * @param {object} o offer
 * @returns {number | null} price that counts for the comparison: card price, REWE bonus deducted
 */
function effective(o) {
    const v = [o.price, o.card].filter(x => Number.isFinite(x) && x > 0);
    if (!v.length) {
        return null;
    }
    let p = Math.min(...v);
    if (Number.isFinite(o.bonus) && o.bonus > 0 && o.bonus < p) {
        p -= o.bonus;
    }
    return p;
}

/**
 * @param {string} unit pack size such as "500 g" or "1,5 l"
 * @returns {{ kind: string, amount: number } | null} size in g or ml
 */
function sizeOf(unit) {
    const m = String(unit || '').match(/^(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|cl)$/i);
    if (!m) {
        return null;
    }
    const n = Number(m[1].replace(',', '.'));
    const u = m[2].toLowerCase();
    const mass = u === 'g' || u === 'kg';
    const f = { kg: 1000, g: 1, l: 1000, ml: 1, cl: 10 }[u];
    return n > 0 ? { kind: mass ? 'mass' : 'volume', amount: n * f } : null;
}

/**
 * @param {object} o offer
 * @returns {string} text of one offer without the shop: "0,88 € (Bonus 0,10 €)", "1,29 €, XTRA 1,09 €"
 */
function priceText(o) {
    const price = Number.isFinite(o.price) ? eur(o.price) : 'Angebot';
    if (o.cardOnly) {
        return `${price} (nur XTRA)`;
    }
    if (Number.isFinite(o.card)) {
        return `${price}, XTRA ${eur(o.card)}`;
    }
    if (Number.isFinite(o.bonus) && o.bonus > 0) {
        return `${price} (Bonus ${eur(o.bonus)})`;
    }
    return price;
}

/**
 * @param {object} o offer
 * @returns {boolean} true for a short offer that starts on a Thursday (REWE "Donnerstagsaktion")
 */
function isThursdayDeal(o) {
    return Boolean(
        o && o.limited && validDate(o.from) && validDate(o.until) && new Date(`${o.from}T12:00:00Z`).getUTCDay() === 4,
    );
}

/**
 * @param {object[]} list offers of one shop
 * @returns {object | null} cheapest offer
 */
function cheapest(list) {
    return (
        [...list].sort(
            (a, b) =>
                (effective(a) ?? Infinity) - (effective(b) ?? Infinity) ||
                String(a.until || '').localeCompare(String(b.until || '')),
        )[0] || null
    );
}

/**
 * @param {object} o offer
 * @param {boolean} late true when it started after the others
 * @param {boolean} [compact] only the shop and the price
 * @returns {string} "REWE 0,88 € bis 21.11."
 */
function currentText(o, late, compact = false) {
    if (compact) {
        return `${shopOf(o.store)} ${priceText(o)}`;
    }
    const from = late && validDate(o.from) ? ` seit ${weekdayDate(o.from)}` : '';
    const until = validDate(o.until) ? ` bis ${late || o.limited ? weekdayDate(o.until) : shortDate(o.until)}` : '';
    return `${shopOf(o.store)} ${priceText(o)}${from}${until}`;
}

/**
 * @param {object} o offer
 * @param {boolean} [compact] only the day of the start, the shop and the price
 * @returns {string} "ab Do. 26.11.: REWE 1,29 € (Barilla Spaghetti 500 g) bis Sa. 29.11."
 */
function upcomingText(o, compact = false) {
    const name = o.product && !compact ? ` (${String(o.product).slice(0, 55)})` : '';
    const until = validDate(o.until) && !compact ? ` bis ${weekdayDate(o.until)}` : '';
    return `ab ${weekdayDate(o.from)}: ${shopOf(o.store)} ${priceText(o)}${name}${until}`;
}

/**
 * What the offers of a product put on the list.
 *
 * @param {object[]} offers offers { store, product, price, card, cardOnly, bonus, from, until, unit, upcoming, late, limited }
 * @param {string} today YYYY-MM-DD
 * @param {boolean} [compact] short texts: only shop and price (and the start day of a later offer), no heading
 * @returns {{ lead: string[], current: string[], heading: string, any: boolean, deal: object | null, shown: object[] }} text parts
 */
function offerParts(offers, today, compact = false) {
    const live = (offers || []).filter(o => o && !(validDate(o.until) && o.until < today));
    const shops = [...new Set(live.map(o => shopOf(o.store)))].sort((a, b) => SHOPS.indexOf(a) - SHOPS.indexOf(b));
    const picked = [];
    for (const shop of shops) {
        const mine = live.filter(o => shopOf(o.store) === shop);
        const cur = cheapest(mine.filter(o => !o.upcoming));
        const ups = mine.filter(o => o.upcoming && validDate(o.from));
        const up = cheapest(ups);
        const showUp =
            up && (!cur || (effective(up) ?? Infinity) < (effective(cur) ?? Infinity) - 0.001 || isThursdayDeal(up));
        picked.push({ shop, cur, up: showUp ? up : null });
    }
    // the better shop first when the prices are comparable (same kind of pack size)
    const both = picked.filter(x => x.cur);
    let heading = '';
    if (both.length >= 2) {
        const sizes = both.map(x => sizeOf(x.cur.unit));
        const prices = both.map(x => effective(x.cur));
        const comparable =
            sizes.every(z => Boolean(z) === Boolean(sizes[0])) &&
            sizes.every(z => !z || z.kind === sizes[0].kind) &&
            prices.every(v => v !== null);
        const rates = comparable ? both.map((x, i) => (sizes[i] ? prices[i] / sizes[i].amount : prices[i])) : [];
        const tied = comparable && Math.max(...rates) - Math.min(...rates) < 1e-8;
        let names = both.map(x => x.shop);
        if (comparable && !tied) {
            const order = both.map((x, i) => ({ x, r: rates[i] })).sort((m, n) => m.r - n.r);
            names = order.map(m => m.x.shop);
            // the shops with a current offer take the places of the sorted ones, the others stay where they are
            let k = 0;
            for (let i = 0; i < picked.length; i++) {
                if (picked[i].cur) {
                    picked[i] = order[k++].x;
                }
            }
        }
        heading = compact
            ? ''
            : comparable && !tied
              ? `${names.join(', ')} Angebot`
              : `${names.length > 2 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : names.join(' & ')} Angebot`;
    }
    const lead = picked.filter(x => x.up).map(x => upcomingText(x.up, compact));
    const current = picked.filter(x => x.cur).map(x => currentText(x.cur, Boolean(x.cur.late), compact));
    const deals = live.filter(o => isThursdayDeal(o) && Number(o.price) > 0);
    const deal = deals.length ? cheapest(deals) : null;
    // the offers of the note in the order of the note: current ones first, then the ones that start later
    const shown = [...picked.filter(x => x.cur).map(x => x.cur), ...picked.filter(x => x.up).map(x => x.up)];
    return { lead, current, heading, any: lead.length + current.length > 0, deal, shown };
}

/**
 * @param {string} seg part of a note
 * @returns {boolean} true when the part comes from offers and is replaced on an update
 */
function isOfferSegment(seg) {
    // "HIT" and "ALDI" count only in capitals, so a note like "Hit der Woche" or "Aldi hat es billiger" stays
    const s = String(seg || '')
        .trim()
        .replace(/\b(?:HIT|ALDI)\b/g, 'REWE');
    return (
        /^(?:REWE|Kaufland|Lidl|EDEKA|PENNY)(?:\s|:|$)/i.test(s) ||
        /^(?:REWE|Kaufland|Lidl|EDEKA|PENNY)(?:\s*[,&]\s*(?:REWE|Kaufland|Lidl|EDEKA|PENNY))+\s+Angebot\b/i.test(s) ||
        /^ab\s+(?:[A-Za-z]{2}\.\s+)?\d{1,2}\.\d{1,2}\.?:\s+(?:REWE|Kaufland|Lidl|EDEKA|PENNY)\b/i.test(s)
    );
}

/**
 * Puts the offers into a note. What the user wrote stays, the offer parts are replaced.
 *
 * @param {string} existing note that is on the list now ('' for a new item)
 * @param {string[]} personal notes of the products ("Barilla", "De Cecco")
 * @param {object[]} offers offers of the products
 * @param {string} today YYYY-MM-DD
 * @returns {{ note: string, discounted: boolean, deal: object | null }} new note and what it means for the labels
 */
function composeNote(existing, personal, offers, today) {
    const kept = String(existing || '')
        .split(/\s+(?:\||·|•)\s+/)
        .map(s => s.trim())
        .filter(Boolean)
        .filter(s => !isOfferSegment(s));
    // notes of the products that are not in the note yet are added to the first part, separated by a comma
    const known = new Set(kept.flatMap(s => s.split(',').map(x => norm(x))));
    const wanted = (personal || []).flatMap(s => String(s).split(/[,;]/)).map(s => s.trim());
    const extra = [...new Set(wanted.filter(Boolean))].filter(s => !known.has(norm(s)));
    if (extra.length) {
        if (kept.length) {
            kept[0] = `${kept[0]}, ${extra.join(', ')}`;
        } else {
            kept.push(extra.join(', '));
        }
    }
    const fits = text => Buffer.byteLength(text) <= MAX_NOTE_BYTES;
    // too long: everything but shop and price is left out, then whole offers from the end (offers that start
    // later go first), never half an offer
    const build = compact => {
        const parts = offerParts(offers, today, compact);
        return {
            parts,
            lead: parts.lead,
            cur: parts.current.map((t, i) => (i === 0 && parts.heading ? `${parts.heading} ${t}` : t)),
        };
    };
    let { parts, lead, cur } = build(false);
    const join = () => [...kept, ...lead, ...cur].join(SEP);
    if (!fits(join())) {
        ({ parts, lead, cur } = build(true));
    }
    while (!fits(join()) && lead.length) {
        lead = lead.slice(0, -1);
    }
    while (!fits(join()) && cur.length > 1) {
        cur = cur.slice(0, -1);
    }
    let note = join();
    while (!fits(note)) {
        // only the own notes or a single offer are still too long
        note = note.slice(0, -1);
    }
    return { note, discounted: parts.any, deal: parts.deal };
}

module.exports = {
    composeNote,
    offerParts,
    isOfferSegment,
    isThursdayDeal,
    shopOf,
    eur,
    shortDate,
    weekdayDate,
    norm,
    SEP,
};
