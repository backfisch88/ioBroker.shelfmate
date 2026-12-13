'use strict';

/**
 * Search rules for offers. ShelfMate does not search itself: it writes the rules of its products as lines
 * into the "Suchregeln" data point of the offer scripts (REWE, Kaufland) and the scripts do the search.
 * A rule belongs to a product and has two parts:
 *
 * - q:        what to search for, in the syntax of the scripts (see offerSyntax.js):
 *             Name1 Name2 | Name3 !!Exclusion ((must be somewhere)) [[must be in the description]]
 *             or regex:/expression/i, also with plain texts as alternatives: regex:/expression/i | Name1 Name2
 * - category: optional part of a category name of the shop
 * - groups:   optional ids of groups of ShelfMate instead of a category of the shop (only ShelfMate checks that)
 * - shops:    optional shops the search is limited to (only ShelfMate checks that), without: all
 * - bring:    optional name for the shopping list, otherwise the list name of the product is used
 * - note:     optional note, shown in Bring after the name (written as "name; note")
 *
 * ShelfMate only keeps its own lines between two marker lines, everything else in the data point stays.
 */

const { parseExpression, isEmptyPlan, splitQuery, mergeRegexQuery } = require('./offerSyntax');

/**
 * @param {string} t text
 * @returns {string} lower case without umlauts, letters and digits only
 */
function fold(t) {
    return require('./offerBrowse').fold(t);
}

const MAX_QUERY = 600;
const MAX_REGEX = 500;
const MAX_CATEGORY = 80;
const MAX_NAME = 80;
const MAX_SHOP = 40;
const MAX_SHOPS = 20;
const MAX_NOTE = 120;
const START = '# --- ShelfMate start (written by ShelfMate, do not edit) ---';
const END = '# --- ShelfMate end ---';

/**
 * The scripts read the search as it is, only "||" is written as "|" (both mean or). A regex with plain texts
 * next to it becomes one regex.
 *
 * @param {string} q search text
 * @returns {string} search for the scripts
 * @throws {Error} when a plain text next to a regex has no word to search for
 */
function prepareQuery(q) {
    const text = String(q || '').trim();
    const regex = mergeRegexQuery(text);
    return regex === null ? text.replace(/\s*\|{2,}\s*/g, '|') : regex;
}

/**
 * Checks the search text the same way the scripts read it.
 *
 * @param {string} q search text
 */
function checkQuery(q) {
    if (/^(?:regex|re):/i.test(q)) {
        const m = q.match(/^(?:regex|re):\/([\s\S]*)\/([a-z]*)$/i);
        if (!m) {
            throw new Error('Regex format: regex:/expression/i');
        }
        if (!m[1] || m[1].length > MAX_REGEX) {
            throw new Error(`Regex must have 1 to ${MAX_REGEX} characters`);
        }
        if (/[^imsu]/.test(m[2]) || new Set(m[2]).size !== m[2].length) {
            throw new Error('Allowed regex flags: i, m, s, u');
        }
        new RegExp(m[1], m[2]); // throws on invalid expressions
        return;
    }
    if (/[,;]/.test(q)) {
        throw new Error(
            'No comma or semicolon in the search: separate alternatives with a vertical bar or use a regex',
        );
    }
    if (isEmptyPlan(parseExpression(q))) {
        throw new Error('Product name is missing');
    }
}

/**
 * Checks and cleans the rule of a product.
 *
 * @param {unknown} input rule: { q, category, bring, note } or just the search text
 * @returns {{ q: string, category: string, bring?: string, note?: string }} clean rule, an error tells what is wrong
 */
function cleanOfferRule(input) {
    const r = typeof input === 'string' ? { q: input } : input && typeof input === 'object' ? input : {};
    const q = String(r.q === undefined || r.q === null ? '' : r.q)
        .replace(/\s+/g, ' ')
        .trim();
    if (!q || q.length > MAX_QUERY) {
        throw new Error(`Search must have 1 to ${MAX_QUERY} characters`);
    }
    if (q.startsWith('#') || q.startsWith('//')) {
        throw new Error('Search must not start with # or //');
    }
    const parts = splitQuery(q);
    const isRegex = parts !== null || /^(?:regex|re):/i.test(q);
    if (isRegex && !parts && (q.match(/(?:regex|re):\//gi) || []).length > 1) {
        throw new Error('Separate several regex and texts with a vertical bar');
    }
    const query = isRegex ? q : q.replace(/\s*\|{2,}\s*/g, '|');
    // a comma or semicolon is only a problem in plain texts, a regex may have them
    const plain = parts ? parts.filter(x => x.kind === 'text').map(x => x.text) : isRegex ? [] : [query];
    if (plain.some(x => /[,;]/.test(x))) {
        throw new Error(
            'No comma or semicolon in the search: separate alternatives with a vertical bar or use a regex',
        );
    }
    checkQuery(prepareQuery(query));
    const category = String(r.category || '')
        .replace(/[,;\s]+/g, ' ')
        .trim()
        .slice(0, MAX_CATEGORY);
    const bring = lineName(r.bring).slice(0, MAX_NAME);
    const note = lineNote(r.note);
    // markets the search is limited to (none: all of them) and whether the category is one of ShelfMate (not of the market)
    const shops = [
        ...new Set((Array.isArray(r.shops) ? r.shops : []).map(x => lineName(x).slice(0, MAX_SHOP)).filter(Boolean)),
    ].slice(0, MAX_SHOPS);
    // groups of ShelfMate instead of the category of the shop (an older rule with catOwn has the label of one group in the category)
    const known = require('./offerBrowse').GROUPS;
    const groups = [
        ...new Set(
            [
                ...(Array.isArray(r.groups) ? r.groups : []),
                ...(r.catOwn === true && category
                    ? known.filter(g => fold(g.label).includes(fold(category))).map(g => g.id)
                    : []),
            ].filter(id => known.some(g => g.id === id)),
        ),
    ];
    return {
        q: query,
        category: groups.length || r.catOwn === true ? '' : category,
        ...(groups.length ? { groups } : {}),
        ...(shops.length ? { shops } : {}),
        ...(bring ? { bring } : {}),
        ...(note ? { note } : {}),
    };
}

/**
 * @param {unknown} name name of the product or group on the shopping list
 * @returns {string} name that fits in a line of the scripts (no comma, no semicolon)
 */
function lineName(name) {
    return String(name || '')
        .replace(/[,;\r\n]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {unknown} note note, ";" separates several notes
 * @returns {string} note that fits behind the name (no comma)
 */
function lineNote(note) {
    return String(note || '')
        .split(';')
        .map(lineName)
        .filter(Boolean)
        .join('; ')
        .slice(0, MAX_NOTE);
}

/**
 * @param {{ q: string, category: string, bring?: string, note?: string }} rule clean rule
 * @param {string} name name of the product or group on the shopping list, used when the rule has no own name
 * @returns {string} line for the data point, empty without a name
 */
function ruleLine(rule, name) {
    const n = lineName(rule.bring) || lineName(name);
    if (!n) {
        return '';
    }
    const note = lineNote(rule.note);
    // the scripts know the categories of the shops only, the groups of ShelfMate are not written
    return `${prepareQuery(rule.q)}, ${rule.category ? `${rule.category}, ` : ''}${n}${note ? `; ${note}` : ''}`;
}

/**
 * The lines of all products that have a rule. Products with a broken rule are reported and left out.
 *
 * @param {Record<string, { id?: string, name?: string, offerRule?: unknown }>} products products by id
 * @param {(product: object) => string} nameOf name that goes on the shopping list (a name in the rule is not used)
 * @param {(product: object) => string[]} [noteOf] notes of the product, when it does not have them in the rule
 * @returns {{ lines: string[], errors: { id: string, name: string, error: string }[] }} lines and problems
 */
function buildLines(products, nameOf, noteOf) {
    const entries = [];
    const errors = [];
    for (const [id, p] of Object.entries(products || {})) {
        if (!p || !p.offerRule) {
            continue;
        }
        try {
            const rule = cleanOfferRule(p.offerRule);
            delete rule.bring;
            const notes = noteOf ? noteOf(p) : null;
            if (notes) {
                rule.note = notes.join('; ');
            }
            const line = ruleLine(rule, nameOf(p));
            if (!line) {
                throw new Error('Name for the shopping list is missing');
            }
            entries.push(line);
        } catch (e) {
            errors.push({ id, name: String(p.name || ''), error: e.message });
        }
    }
    const lines = [...new Set(entries)].sort((a, b) => a.localeCompare(b, 'de'));
    return { lines, errors };
}

/**
 * Puts the lines of ShelfMate into the text of a "Suchregeln" data point. Everything outside of the
 * marker lines is kept as it is. Without lines the block is removed, a text without a block stays untouched.
 *
 * @param {string} text current text
 * @param {string[]} lines lines of ShelfMate
 * @returns {string} new text
 */
function mergeBlock(text, lines) {
    const source = String(text === undefined || text === null ? '' : text);
    const all = source.split(/\r?\n/);
    const rest = [];
    let hadBlock = false;
    for (let i = 0; i < all.length; i++) {
        if (all[i].trim() === START) {
            const end = all.findIndex((l, j) => j > i && l.trim() === END);
            if (end > i) {
                hadBlock = true;
                i = end;
                continue;
            }
            hadBlock = true; // start without end: only the marker goes, nothing of the user is lost
            continue;
        }
        if (all[i].trim() === END) {
            hadBlock = true;
            continue;
        }
        rest.push(all[i]);
    }
    if (!lines.length && !hadBlock) {
        return source;
    }
    while (rest.length && !rest[rest.length - 1].trim()) {
        rest.pop();
    }
    const out = lines.length ? [...rest, START, ...lines, END] : rest;
    return out.join('\n');
}

module.exports = { cleanOfferRule, prepareQuery, ruleLine, buildLines, mergeBlock, START, END };
