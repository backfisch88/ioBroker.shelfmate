'use strict';

/**
 * Search syntax of the offers, the same as in the offer scripts (REWE, Kaufland):
 *
 *   Barilla Pasta        words with a space or && must all be in the product name (and)
 *   Barilla | Rummo      alternatives, || is the same as | (or)
 *   !!Aspik              must not be in name, description or pack size
 *   ((De Cecco))         must be somewhere: name, description or pack size
 *   [[je 500 g]]         must be in the description (or the pack size)
 *   regex:/expression/i  regular expression over name and description, handled by the callers
 *   regex:/a/i | Barilla  a regex and plain texts as alternatives (or); ShelfMate makes one regex of it for the scripts
 */

/**
 * @param {unknown} s text
 * @returns {string} lower case letters and digits, umlauts and accents removed, single spaces
 */
function norm(s) {
    return String(s === undefined || s === null ? '' : s)
        .toLocaleLowerCase('de-DE')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/ß/g, 'ss')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/**
 * Takes the markup ((…)), [[…]] and !!… out of a search text.
 *
 * @param {string} raw search text without regex
 * @returns {{ rest: string, inDescription: string[], anywhere: string[], negatives: string[] }} the text that is left and the marked parts as written
 */
function rawParts(raw) {
    let rest = String(raw || '');
    const inDescription = [];
    const anywhere = [];
    const negatives = [];
    const take = (list, v) => {
        const t = String(v || '').trim();
        if (norm(t)) {
            list.push(t);
        }
        return ' ';
    };
    rest = rest.replace(/(?:^|\s)\[\[(.*?)\]\](?=\s|$)/g, (w, part) => take(inDescription, part));
    rest = rest.replace(/(?:^|\s)\(\((.*?)\)\)(?=\s|$)/g, (w, part) => take(anywhere, part));
    rest = rest.replace(/(?:^|\s)!!(?:"([^"]+)"|'([^']+)'|(\S+))/g, (w, a, b, c) => take(negatives, a || b || c));
    return { rest, inDescription, anywhere, negatives };
}

/**
 * Splits the search expression.
 *
 * @param {string} raw search text without regex
 * @returns {{ alternatives: string[][], negatives: string[], anywhere: string[], inDescription: string[] }} parts of the search
 */
function parseExpression(raw) {
    const p = rawParts(raw);
    const unique = list => [...new Set(list.map(norm))];
    const alternatives = p.rest
        .split(/\|+/)
        .map(alt =>
            alt
                .split(/&&|\s+/)
                .map(norm)
                .filter(Boolean),
        )
        .filter(alt => alt.length);
    return {
        alternatives,
        negatives: unique(p.negatives),
        anywhere: unique(p.anywhere),
        inDescription: unique(p.inDescription),
    };
}

/**
 * @param {ReturnType<typeof parseExpression>} plan parsed search
 * @returns {boolean} true when nothing is searched for
 */
function isEmptyPlan(plan) {
    return !plan.alternatives.length && !plan.anywhere.length && !plan.inDescription.length;
}

/**
 * @param {ReturnType<typeof parseExpression>} plan parsed search
 * @param {{ name: string, description: string, both: string }} n normalized name, description and both
 * @returns {boolean} true when the offer fits
 */
function matchesPlan(plan, n) {
    if (plan.alternatives.length && !plan.alternatives.some(alt => alt.every(t => n.name.includes(t)))) {
        return false;
    }
    if (plan.negatives.some(t => n.both.includes(t))) {
        return false;
    }
    if (plan.anywhere.some(t => !n.both.includes(t))) {
        return false;
    }
    return !plan.inDescription.some(t => !n.description.includes(t));
}

/**
 * The text a regex search is tested against: name and description in one line. Line breaks and double spaces
 * become one space and umlauts are in one piece, so "^(?=.*olivenöl).*$" works as it reads.
 *
 * @param {{ name?: string, description?: string }} o offer
 * @returns {string} text
 */
function regexText(o) {
    return [o && o.name, o && o.description].filter(Boolean).join(' ').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/**
 * Cuts a search text into its alternatives when it has a regex in it: "regex:/…/i | Bertolli Olivenöl".
 * The regex ends at the first "/" that is not escaped and not in a character class, like in JavaScript.
 *
 * @param {string} q search text
 * @returns {({ kind: 'regex', body: string, flags: string } | { kind: 'text', text: string })[] | null} the alternatives, null without a regex or when the regex cannot be cut out (then the whole text is one regex)
 */
function splitQuery(q) {
    const s = String(q || '').trim();
    if (!/(?:^|\|)\s*(?:regex|re):\//i.test(s)) {
        return null;
    }
    const out = [];
    const n = s.length;
    let i = 0;
    while (i < n) {
        while (i < n && (s[i] === '|' || /\s/.test(s[i]))) {
            i++;
        }
        if (i >= n) {
            break;
        }
        const start = /^(?:regex|re):\//i.exec(s.slice(i));
        if (!start) {
            let j = s.indexOf('|', i);
            j = j < 0 ? n : j;
            const text = s.slice(i, j).trim();
            if (text) {
                out.push({ kind: 'text', text });
            }
            i = j;
            continue;
        }
        const from = i + start[0].length;
        let j = from;
        let inClass = false;
        let closed = false;
        for (; j < n; j++) {
            const c = s[j];
            if (c === '\\') {
                j++;
            } else if (inClass) {
                inClass = c !== ']';
            } else if (c === '[') {
                inClass = true;
            } else if (c === '/') {
                closed = true;
                break;
            }
        }
        if (!closed) {
            return null;
        }
        let k = j + 1;
        while (k < n && /[a-z]/i.test(s[k])) {
            k++;
        }
        let l = k;
        while (l < n && /\s/.test(s[l])) {
            l++;
        }
        if (l < n && s[l] !== '|') {
            return null;
        }
        out.push({ kind: 'regex', body: s.slice(from, j), flags: s.slice(j + 1, k) });
        i = l;
    }
    return out;
}

/**
 * @param {string} q search text
 * @returns {boolean} true when the search has a regex in it, alone or next to other alternatives
 */
function hasRegex(q) {
    const s = String(q || '').trim();
    return /^(?:regex|re):/i.test(s) || splitQuery(s) !== null;
}

/**
 * @param {string} t word
 * @returns {string} the word as a part of a regex: special characters escaped, ä ö ü ß also found as ae oe ue ss
 */
function wordRegex(t) {
    return t
        .replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
        .replace(
            /[äöüß]/gi,
            c => ({ ä: '(?:ä|ae|a)', ö: '(?:ö|oe|o)', ü: '(?:ü|ue|u)', ß: '(?:ß|ss)' })[c.toLowerCase()],
        );
}

/**
 * The same search as a regular expression, so a plain text can be one alternative of a regex.
 *
 * @param {string} text plain search text (no "|")
 * @returns {string} expression without the delimiters, it tests name and description together
 * @throws {Error} when the text has no word to search for
 */
function textToRegexBody(text) {
    const p = rawParts(text);
    const words = p.rest
        .split(/&&|\s+/)
        .map(t => t.trim())
        .filter(Boolean);
    if (!words.length && !p.anywhere.length && !p.inDescription.length) {
        throw new Error('Product name is missing');
    }
    const any = '[\\s\\S]*';
    const none = p.negatives.length ? `(?!${any}(?:${p.negatives.map(wordRegex).join('|')}))` : '';
    return `^${none}${[...p.anywhere, ...p.inDescription, ...words].map(t => `(?=${any}${wordRegex(t)})`).join('')}`;
}

/**
 * A search with a regex and other alternatives becomes one regex, because the scripts read one regex or a plain
 * text, not a mix: "regex:/a/i | b c" is read as "regex:/(?:a)|(?:^(?=[\s\S]*b)(?=[\s\S]*c))/i".
 *
 * @param {string} q search text
 * @returns {string | null} the search for the scripts, null when the search has no regex
 * @throws {Error} when a plain text in it has no word to search for
 */
function mergeRegexQuery(q) {
    const text = String(q || '').trim();
    const parts = splitQuery(text);
    if (!parts) {
        return /^(?:regex|re):/i.test(text) ? text : null;
    }
    if (parts.length === 1 && parts[0].kind === 'regex') {
        return text;
    }
    const flags = new Set(['i']);
    const bodies = parts.map(p => {
        for (const f of p.kind === 'regex' ? p.flags : '') {
            flags.add(f);
        }
        return p.kind === 'regex' ? p.body : textToRegexBody(p.text);
    });
    const body = bodies.length > 1 ? bodies.map(b => `(?:${b})`).join('|') : bodies[0];
    return `regex:/${body}/${[...flags].sort().join('')}`;
}

module.exports = {
    norm,
    parseExpression,
    isEmptyPlan,
    matchesPlan,
    regexText,
    splitQuery,
    hasRegex,
    mergeRegexQuery,
    textToRegexBody,
};
