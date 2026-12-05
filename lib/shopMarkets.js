'use strict';

/**
 * Keeps track of the markets (stores) an offer is valid in. An offer that several chosen markets have is saved once,
 * `filiale` then holds all their numbers, separated by comma.
 */

/**
 * @param {...unknown} parts lists of market numbers (text with commas or array) or single numbers
 * @returns {string} all numbers, each once, separated by comma
 */
function joinMarkets(...parts) {
    const out = [];
    for (const part of parts) {
        for (const id of String(part === null || part === undefined ? '' : part).split(',')) {
            const t = id.trim();
            if (t && !out.includes(t)) {
                out.push(t);
            }
        }
    }
    return out.join(',');
}

/**
 * Adds the markets of a second copy of an offer to the first one.
 *
 * @param {{ filiale?: string }} keep the offer that is kept
 * @param {{ filiale?: string }} other the same offer from another market
 */
function addMarkets(keep, other) {
    keep.filiale = joinMarkets(keep.filiale, other && other.filiale);
}

// the settings of the markets: the first field takes the list, the others are the old fields for a second and third market
const MARKET_FIELDS = [
    ['offersKauflandStore', 'offersKauflandStore2', 'offersKauflandStore3'],
    ['offersReweMarket', 'offersReweMarket2', 'offersReweMarket3'],
    ['offersLidlStore', 'offersLidlStore2', 'offersLidlStore3'],
    ['offersEdekaMarket', 'offersEdekaMarket2', 'offersEdekaMarket3'],
    ['offersPennyMarket', 'offersPennyMarket2', 'offersPennyMarket3'],
    ['offersHitMarket', 'offersHitMarket2', 'offersHitMarket3'],
    ['offersAldiMarket', 'offersAldiMarket2', 'offersAldiMarket3'],
];

/** The setting that holds the markets of a chain. */
const FIELD_OF = Object.fromEntries(
    MARKET_FIELDS.map(([first]) => [
        first
            .replace(/^offers/, '')
            .replace(/(Store|Market)$/, '')
            .toLowerCase(),
        first,
    ]),
);

/**
 * @param {unknown} value a setting: list, text with commas or empty
 * @returns {string[]} the market numbers
 */
function listOfMarkets(value) {
    return joinMarkets(Array.isArray(value) ? value.join(',') : value)
        .split(',')
        .filter(Boolean);
}

/**
 * Older settings had one field per market. The settings now hold one list of markets per shop (multiple choice).
 *
 * @param {Record<string, unknown>} native the settings
 * @returns {Record<string, unknown> | null} the settings to save, null when nothing has to change
 */
function migrateMarkets(native) {
    const patch = {};
    for (const [first, second, third] of MARKET_FIELDS) {
        const ids = listOfMarkets([native[first], native[second], native[third]].map(v => joinMarkets(v)).join(','));
        const old = String(native[second] || '').trim() || String(native[third] || '').trim();
        if (ids.length && (!Array.isArray(native[first]) || old)) {
            patch[first] = ids;
            patch[second] = '';
            patch[third] = '';
        }
    }
    return Object.keys(patch).length ? patch : null;
}

/**
 * Makes the lists of the markets in the running settings plain text again (numbers separated by comma), which is
 * what all readers of the shops expect.
 *
 * @param {Record<string, unknown>} config the settings of the running adapter
 */
function flattenMarkets(config) {
    for (const [first] of MARKET_FIELDS) {
        if (Array.isArray(config[first])) {
            config[first] = joinMarkets(config[first].join(','));
        }
    }
}

module.exports = { joinMarkets, addMarkets, migrateMarkets, flattenMarkets, MARKET_FIELDS, FIELD_OF };
