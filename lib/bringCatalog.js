'use strict';

const URL_OF = locale => `https://web.getbring.com/locale/catalog.${locale}.json`;

/**
 * The item names of the Bring! catalog. The file lists sections with items ({ itemId, name }); a plain object of
 * key and name (the article translations) is read as well.
 *
 * @param {unknown} json parsed file
 * @returns {string[]} names, without duplicates
 */
function parseCatalog(json) {
    const out = new Set();
    const add = v => {
        const s = String(v ?? '')
            .replace(/_/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (s.length > 1 && s.length <= 60) {
            out.add(s);
        }
    };
    const root = json && typeof json === 'object' ? json : {};
    const sections = (root.catalog && root.catalog.sections) || root.sections || [];
    if (Array.isArray(sections) && sections.length) {
        for (const sec of sections) {
            for (const it of Array.isArray(sec && sec.items) ? sec.items : []) {
                add(it && (it.name || it.itemId));
            }
        }
    } else {
        for (const v of Object.values(root)) {
            if (typeof v === 'string') {
                add(v);
            }
        }
    }
    return [...out].sort((a, b) => a.localeCompare(b, 'de'));
}

/**
 * Reads the catalog of Bring! (the public file of the app).
 *
 * @param {{ fetch?: typeof fetch, locale?: string, timeoutMs?: number }} [o] options
 * @returns {Promise<string[]>} item names
 */
async function loadCatalog(o = {}) {
    const res = await (o.fetch || fetch)(URL_OF(o.locale || 'de-DE'), {
        signal: AbortSignal.timeout(o.timeoutMs || 20000),
    });
    if (!res.ok) {
        throw new Error(`Bring! catalog: HTTP ${res.status}`);
    }
    const names = parseCatalog(await res.json());
    if (!names.length) {
        throw new Error('Bring! catalog: no items found');
    }
    return names;
}

module.exports = { parseCatalog, loadCatalog };
