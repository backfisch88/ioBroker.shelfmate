'use strict';

const DAY_RE = /^\d{4}-\d\d-\d\d$/;

/**
 * @param {string} day YYYY-MM-DD
 * @param {number} days days to go back
 * @returns {string} the earlier day
 */
function dayBefore(day, days) {
    const d = new Date(`${day}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
}

/**
 * Adds the offers that were read to the archive. The same offer is kept once, offers older than the limit and
 * everything over the maximum are dropped.
 *
 * @param {object[]} old offers of the archive so far
 * @param {object[]} fresh offers that were read
 * @param {object} o options
 * @param {(offer: object) => string} o.key identifies an offer
 * @param {(offer: object) => object} o.entry compact form of an offer for the archive
 * @param {string} o.today YYYY-MM-DD
 * @param {number} o.days how many days the archive reaches back
 * @param {number} o.max maximum number of offers
 * @returns {object[]} the archive, newest first
 */
function mergeArchive(old, fresh, o) {
    const limit = dayBefore(o.today, o.days);
    const map = new Map();
    for (const p of Array.isArray(old) ? old : []) {
        if (p && p.name && DAY_RE.test(String(p.gueltigBis))) {
            map.set(o.key(p), p);
        }
    }
    for (const p of fresh) {
        if (p && p.name && DAY_RE.test(String(p.gueltigBis))) {
            const e = o.entry(p);
            const before = map.get(o.key(p));
            // a picture that was known once stays
            if (before && before.bild && !e.bild) {
                e.bild = before.bild;
            }
            map.set(o.key(p), e);
        }
    }
    return [...map.values()]
        .filter(p => p.gueltigBis >= limit)
        .sort(
            (a, b) =>
                String(b.gueltigVon).localeCompare(String(a.gueltigVon)) ||
                String(a.name).localeCompare(String(b.name), 'de'),
        )
        .slice(0, o.max);
}

/**
 * @param {unknown} value text of the archive data point
 * @returns {object[]} the offers in it, empty when it cannot be read
 */
function readArchive(value) {
    try {
        const d = typeof value === 'string' ? JSON.parse(value) : value;
        return d && Array.isArray(d.produkte) ? d.produkte : [];
    } catch {
        return [];
    }
}

/**
 * @param {object[]} produkte offers of the archive
 * @param {number} days how many days the archive reaches back
 * @returns {object} the content of the archive data point
 */
function archiveDocument(produkte, days) {
    return {
        von: produkte.length ? produkte[produkte.length - 1].gueltigVon : null,
        bis: produkte.length ? produkte.reduce((m, p) => (p.gueltigBis > m ? p.gueltigBis : m), '') : null,
        tage: days,
        aktualisiert: new Date().toISOString(),
        anzahl: produkte.length,
        produkte,
    };
}

module.exports = { mergeArchive, readArchive, archiveDocument, dayBefore, DAY_RE };
