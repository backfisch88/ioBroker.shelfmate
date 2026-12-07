'use strict';

const crypto = require('node:crypto');
const { unitAmount } = require('./scanner');
const { pluOf } = require('./plu');
const { cleanOfferRule } = require('./offerRules');
const { textCodeOf } = require('../www/scanCodes');
const { catalogSplit } = require('../www/offerName');
const { guessShelfLife, guessOpenedDays, setShelfRules, isNonFood } = require('../www/shelfLife');

const DEFAULT_AREAS = ['Speisekammer'];
const SEED = {
    de: ['Speisekammer', 'Regal 1', 'Nudeln', 'Teigwaren', 'Packung'],
    en: ['Pantry', 'Shelf 1', 'Pasta', 'Pasta', 'Pack'],
    ru: ['Кладовая', 'Полка 1', 'Макароны', 'Макаронные изделия', 'Упаковка'],
    pt: ['Despensa', 'Prateleira 1', 'Massa', 'Massas', 'Pacote'],
    nl: ['Voorraadkast', 'Plank 1', 'Pasta', 'Pasta', 'Pak'],
    fr: ['Garde-manger', 'Étagère 1', 'Pâtes', 'Pâtes', 'Paquet'],
    it: ['Dispensa', 'Scaffale 1', 'Pasta', 'Pasta', 'Confezione'],
    es: ['Despensa', 'Estante 1', 'Pasta', 'Pasta', 'Paquete'],
    pl: ['Spiżarnia', 'Półka 1', 'Makaron', 'Makarony', 'Opakowanie'],
    uk: ['Комора', 'Полиця 1', 'Макарони', 'Макаронні вироби', 'Упаковка'],
    'zh-cn': ['储藏室', '1号架', '意面', '面食', '包'],
};
const LOCATION_ID = 'speisekammer-regal-1';

/**
 * Default data (area and location) in the given language.
 *
 * @param {string} [lang] language code
 */
function defaultData(lang) {
    const [group, name] = SEED[lang] || SEED.en;
    return { areas: [group], locations: { [LOCATION_ID]: { id: LOCATION_ID, group, name, qr: `${group}\n${name}` } } };
}
const MAX_HISTORY = 1000;
const UNDO_KEEP = 20;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Books, magazines and sheet music neither spoil nor come in packs: no best-before date, shelf life or pack size. */
const NO_EXPIRY_CATEGORY = 'Bücher';
/**
 * @param {object} product product
 * @returns {boolean} true if the product has no best-before date at all
 */
function noExpiry(product) {
    return !!product && product.category === NO_EXPIRY_CATEGORY;
}

/**
 * Validate a best-before date.
 *
 * @param {unknown} v date as YYYY-MM-DD or empty
 * @returns {string} the date or an empty string
 */
function cleanDate(v) {
    const t = clean(v, 10);
    if (!t) {
        return '';
    }
    assert(DATE_RE.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)), 'Invalid best-before date');
    return t;
}

/**
 * Trim and shorten a value to a string.
 *
 * @param {unknown} x value
 * @param {number} [max] maximum length
 */
function clean(x, max = 160) {
    return String(x ?? '')
        .trim()
        .slice(0, max);
}

/**
 * Create a short unique id.
 */
function uuid() {
    return `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
}

/**
 * Normalise a product name for the shopping list (same rules as the web app).
 *
 * @param {unknown} name product or group name
 */
function listName(name) {
    return String(name ?? '')
        .replace(/[-–—/]/g, ' ')
        .replace(/[^\p{L}\p{N} ]/gu, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * @param {boolean} condition must be true
 * @param {string} message error text otherwise
 */
function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

/**
 * Date in a number of days, as YYYY-MM-DD.
 *
 * @param {number} days days from now
 * @param {Date} [now] current time
 */
function addDays(days, now = new Date()) {
    const t = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/**
 * Whole days within limits, 0 when invalid.
 *
 * @param {unknown} v value
 * @param {number} max upper limit
 */
function days(v, max) {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) && n > 0 && n <= max ? n : 0;
}

const NAME_FILLER = new Set([
    'bio',
    'frisch',
    'frische',
    'original',
    'classic',
    'und',
    'mit',
    'ohne',
    'the',
    // size and style words say nothing about what the product is ("Mini-Pancakes" and "Mini-Mozzarella" are not one group)
    'mini',
    'maxi',
    'midi',
    'xxl',
    'vegan',
    'vegane',
    'veganer',
    'veganes',
    'light',
    'zero',
    'extra',
    'fein',
    'feine',
    'feiner',
    'feines',
    'klein',
    'kleine',
    'kleiner',
    'kleines',
    'groß',
    'große',
    'großer',
    'großes',
    'natur',
    'naturell',
    'premium',
]);

/**
 * First meaningful word of a product name, used to find products that belong together.
 * The brand and filler words are skipped, so "Ostmann Zimt" and "Zimt gemahlen" give the same key.
 *
 * @param {string} name product name
 * @param {string} [brand] brand of the product
 * @returns {string} lower case key, empty when there is none
 */
function nameKey(name, brand) {
    const base = String(name || '')
        .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
        .split(/\s[-–—]\s|,/)[0]
        .toLowerCase();
    const words = base.match(/[\p{L}]{3,}/gu) || [];
    const skip = new Set(
        String(brand || '')
            .toLowerCase()
            .match(/[\p{L}]{3,}/gu) || [],
    );
    return words.find(w => !skip.has(w) && !NAME_FILLER.has(w)) || words[0] || '';
}

/**
 * Pure inventory logic. No I/O, so it can be tested without ioBroker.
 */
class Inventory {
    /**
     * @param {object} [data] stored data
     * @param {string} [lang] language for the example data
     */
    constructor(data, lang) {
        this.lang = lang || 'en';
        this.bbMode = 'off';
        this.autoShelf = true;
        this.listByGroup = true;
        // names of the Bring! catalog: what is on the shopping list is called like Bring! calls it
        this.catalog = [];
        this.catalogRest = true;
        this.catalogProducts = true;
        this.autoDate = true;
        this.autoScope = 'all';
        this.freezeDefault = 180;
        this.data = Inventory.normalize(data ?? defaultData(this.lang));
        if (!data) {
            this.addExample();
        }
    }

    /**
     * Put one example product into an empty inventory so a first start is not blank.
     */
    addExample() {
        const [, , group, category, unit] = SEED[this.lang] || SEED.en;
        const r = this.handle({
            action: 'saveProduct',
            product: {
                name: 'Fusilli No. 98',
                brand: 'Barilla',
                ean: '8076802085981',
                category,
                group,
                nutriscore: 'a',
                unit,
                packageSize: '500 g',
                image: 'https://images.openfoodfacts.org/images/products/807/680/208/5981/front_de.4132.200.jpg',
                source: 'off',
            },
        });
        this.handle({ action: 'changeStock', productId: r.productId, locationId: LOCATION_ID, delta: 2 });
        this.data.history = [];
    }

    /**
     * @param {object} data raw stored data
     */
    static normalize(data) {
        const d = data && typeof data === 'object' ? data : {};
        const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
        const areas = Array.isArray(d.areas) ? d.areas.map(a => clean(a, 80)).filter(Boolean) : [];
        return {
            products: obj(d.products),
            inventory: obj(d.inventory),
            batches: obj(d.batches),
            locations: obj(d.locations),
            history: Array.isArray(d.history) ? d.history.slice(-MAX_HISTORY) : [],
            areas: areas.length ? areas : [...DEFAULT_AREAS],
            hints: Inventory.normalizeHints(d.hints),
        };
    }

    /**
     * Dismissed suggestions, shared by all devices.
     *
     * @param {object} h raw hints
     */
    static normalizeHints(h) {
        const src = h && typeof h === 'object' ? h : {};
        const list = v =>
            (Array.isArray(v) ? v : [])
                .map(x => clean(x, 2000))
                .filter(Boolean)
                .slice(-2000);
        const minIgnore = {};
        const mi =
            src.minIgnore && typeof src.minIgnore === 'object' && !Array.isArray(src.minIgnore) ? src.minIgnore : {};
        for (const [k, v] of Object.entries(mi).slice(-2000)) {
            if (Number.isFinite(Number(v))) {
                minIgnore[clean(k, 100)] = Number(v);
            }
        }
        const days = v => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(3650, Math.round(Number(v))) : 0);
        const shelfRules = (Array.isArray(src.shelfRules) ? src.shelfRules : [])
            .map(r => ({ words: clean(r?.words, 300), shelf: days(r?.shelf), opened: days(r?.opened) }))
            .filter(r => r.words && (r.shelf || r.opened))
            .slice(0, 200);
        setShelfRules(shelfRules);
        return {
            minIgnore,
            grpIgnore: list(src.grpIgnore),
            grpExcl: list(src.grpExcl),
            invIgnore: clean(src.invIgnore, 30),
            shelfRules,
        };
    }

    /**
     * @param {string} productId product id
     */
    stockOf(productId) {
        return Object.values(this.data.inventory[productId] || {}).reduce((s, n) => s + Number(n || 0), 0);
    }

    /**
     * Products that count together: same group and same unit type, else the product itself.
     *
     * @param {object} product product
     */
    members(product) {
        const { products } = this.data;
        return Object.values(products).filter(x =>
            product.group ? x.group === product.group && x.type === product.type : x.id === product.id,
        );
    }

    /**
     * @param {object} product product
     */
    isLow(product) {
        const members = this.members(product);
        const min = Math.max(0, ...members.map(x => Number(x.minStock) || 0));
        return min > 0 && members.reduce((s, x) => s + this.stockOf(x.id), 0) <= min;
    }

    /**
     * Name that goes on the shopping list for a product: the group name, or with listByGroup off
     * the first empty product of the group (otherwise the first by name).
     *
     * @param {object} product product
     * @returns {string} list name
     */
    listNameOf(product) {
        const own = this.bringNameOf(product);
        if (own) {
            return own;
        }
        const raw = this.automaticNameOf(product);
        const c = this.catalogOf(raw);
        return c ? listName(c.name) : raw;
    }

    /**
     * The name from the product or its group, before the catalog of Bring! is looked at.
     *
     * @param {object} product product
     * @returns {string} list name
     */
    automaticNameOf(product) {
        if (!product.group) {
            return listName(product.name);
        }
        if (this.listByGroup) {
            return listName(product.group);
        }
        const all = this.members(product).sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const first = all.find(x => this.stockOf(x.id) <= 0) || all[0] || product;
        return listName(first.name);
    }

    /**
     * @param {string} raw name from the product
     * @returns {{ name: string, note: string } | null} the name of the Bring! catalog and the rest of the name, null when not used
     */
    catalogOf(raw) {
        return this.catalogProducts && this.catalog.length ? catalogSplit(raw, this.catalog, this.catalogRest) : null;
    }

    /**
     * The name for the shopping list that the user gave to a product, or to its group (the first one found).
     * An old search rule may still carry it.
     *
     * @param {object} product product
     * @returns {string} Bring name, empty when there is none
     */
    bringNameOf(product) {
        const of = x => x.bringName ?? (x.offerRule && x.offerRule.bring);
        const own = product.group ? this.members(product).map(of).find(Boolean) : of(product);
        return listName(own || '');
    }

    /**
     * @param {object} product product
     * @returns {string[]} notes for the shopping list ("Barilla")
     */
    bringNotesOf(product) {
        const raw = product.bringNote ?? (product.offerRule && product.offerRule.note) ?? '';
        const own = String(raw)
            .split(/[,;]/)
            .map(x => x.trim())
            .filter(Boolean);
        // what the catalog of Bring! leaves of the name ("gemischt") comes first
        const c = this.bringNameOf(product) ? null : this.catalogOf(this.automaticNameOf(product));
        return c && c.note ? [c.note, ...own] : own;
    }

    /**
     * @param {string} name name as it is on the list
     * @returns {string[]} the notes of the first product that has this list name
     */
    notesForListName(name) {
        const key = String(name).toLowerCase();
        const p = Object.values(this.data.products).find(x => this.listNameOf(x).toLowerCase() === key);
        return p ? this.bringNotesOf(p) : [];
    }

    /**
     * Names (group or product) of everything at or below the minimum stock, without duplicates.
     */
    lowStockNames() {
        const names = new Set();
        for (const p of Object.values(this.data.products)) {
            if (this.isLow(p)) {
                const n = this.listNameOf(p);
                if (n) {
                    names.add(n);
                }
            }
        }
        return [...names].sort((a, b) => a.localeCompare(b));
    }

    /**
     * Keep the best-before batches of one product and location in line with a stock change.
     * Removing takes the oldest dated batch first. Stock without a batch counts as "no date".
     *
     * @param {string} productId product id
     * @param {string} loc location id
     * @param {number} delta stock change
     * @param {number} next new stock
     * @param {string} date best-before date of added stock, may be empty
     * @param {boolean} [auto] date was filled in automatically
     */
    updateBatches(productId, loc, delta, next, date, auto = false) {
        const all = this.data.batches;
        if (!all[productId]) {
            all[productId] = {};
        }
        let list = Array.isArray(all[productId][loc]) ? all[productId][loc] : [];
        if (next === 0) {
            list = [];
        } else if (delta > 0) {
            if (date) {
                const hit = list.find(b => b.d === date && !b.o);
                if (hit) {
                    hit.q = Math.round((hit.q + delta) * 1000) / 1000;
                    if (!auto) {
                        delete hit.a;
                    }
                } else {
                    list.push({ d: date, q: delta, ...(auto ? { a: 1 } : {}) });
                }
            }
        } else {
            let left = -delta;
            // opened packages go first, then the nearest date
            list.sort((a, b) => (a.o ? 0 : 1) - (b.o ? 0 : 1) || a.d.localeCompare(b.d));
            for (const b of list) {
                const take = Math.min(b.q, left);
                b.q = Math.round((b.q - take) * 1000) / 1000;
                left -= take;
            }
            list = list.filter(b => b.q > 0);
        }
        // never track more than is in stock
        let sum = list.reduce((x, b) => x + b.q, 0);
        for (let i = list.length - 1; i >= 0 && sum > next + 1e-9; i--) {
            const cut = Math.min(list[i].q, sum - next);
            list[i].q = Math.round((list[i].q - cut) * 1000) / 1000;
            sum -= cut;
        }
        list = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
        if (list.length) {
            all[productId][loc] = list;
        } else {
            delete all[productId][loc];
        }
        if (!Object.keys(all[productId]).length) {
            delete all[productId];
        }
    }

    /**
     * Stock and batches of one product at one location, to be able to undo a booking.
     *
     * @param {string} productId product id
     * @param {string} loc location id
     */
    snapshot(productId, loc) {
        return {
            s: Number(this.data.inventory[productId]?.[loc] || 0),
            b: JSON.parse(JSON.stringify(this.data.batches[productId]?.[loc] || [])),
        };
    }

    /**
     * Add a history entry, keep the history short and the undo data for the latest entries only.
     *
     * @param {object} entry history entry
     * @returns {string} id of the entry
     */
    logHistory(entry) {
        const h = this.data.history;
        h.push(entry);
        if (h.length > MAX_HISTORY) {
            this.data.history = h.slice(-MAX_HISTORY);
        }
        const old = this.data.history[this.data.history.length - 1 - UNDO_KEEP];
        if (old) {
            delete old.u;
            delete old.u2;
        }
        return entry.id;
    }

    /**
     * Everything that was booked in the last hours, newest first, with names next to the ids.
     *
     * @param {number} [hours] period in hours
     * @param {Date} [now] current time
     * @returns {object[]} history entries without the undo data
     */
    recentHistory(hours = 24, now = new Date()) {
        const since = now.getTime() - hours * 3600000;
        return this.data.history
            .filter(h => new Date(h.time).getTime() >= since)
            .map(h => {
                const { u, id, ...rest } = h;
                const l = this.data.locations[h.locationId];
                const action = h.kind || (Number(h.delta) > 0 ? 'in' : Number(h.delta) < 0 ? 'out' : '');
                return {
                    ...rest,
                    ...(action ? { action } : {}),
                    ...(l ? { location: l.group ? `${l.group} · ${l.name}` : l.name } : {}),
                };
            })
            .reverse();
    }

    /**
     * Stock that was thrown away in the last days.
     *
     * @param {number} [days] period in days
     * @param {Date} [now] current time
     * @returns {{name: string, unit: string, n: number}[]} sorted by quantity
     */
    spoiled(days = 30, now = new Date()) {
        const since = now.getTime() - days * 86400000;
        const sum = {};
        for (const h of this.data.history) {
            if (
                h.kind === 'spoiled' &&
                !h.undone &&
                !h.nostat &&
                Date.parse(h.time) >= since &&
                this.data.products[h.productId]
            ) {
                sum[h.productId] = (sum[h.productId] || 0) - Number(h.delta || 0);
            }
        }
        return Object.entries(sum)
            .map(([id, n]) => ({ name: this.data.products[id].name, unit: this.data.products[id].unit || '', n }))
            .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    }

    /**
     * Shelf life after opening: its own value, then that of a product in the same group, otherwise a suggestion.
     *
     * @param {object} product product
     * @returns {number} days, 0 if none
     */
    openedDaysOf(product) {
        if (noExpiry(product)) {
            return 0;
        }
        if (Number(product.openedDays) > 0) {
            return Number(product.openedDays);
        }
        if (product.group) {
            const mate = Object.values(this.data.products).find(
                x => x.group === product.group && x.type === product.type && Number(x.openedDays) > 0,
            );
            if (mate) {
                return Number(mate.openedDays);
            }
        }
        return this.autoShelf
            ? guessOpenedDays([product.name, product.category, product.group, ...(product.tags || [])].join(' '))
            : 0;
    }

    /**
     * Shelf life in a freezer location: the product's own value, otherwise the default of the settings.
     * Products that were bought frozen keep their normal shelf life.
     *
     * @param {object} product product
     * @param {object} [loc] location
     * @returns {number} days, 0 if the normal shelf life applies
     */
    freezeDays(product, loc) {
        if (!loc?.freezer || product.frozenProduct || noExpiry(product)) {
            return 0;
        }
        return Number(product.freezeDays) > 0 ? Number(product.freezeDays) : this.freezeDefault;
    }

    /**
     * Where a package that is opened in this location goes: a freezer can name another location for it.
     *
     * @param {string} loc location id
     * @returns {string} id of the target location, empty if the package stays
     */
    openTarget(loc) {
        const l = this.data.locations[loc];
        const target = l?.freezer ? l.openMove : '';
        return target && target !== loc && this.data.locations[target] ? target : '';
    }

    /**
     * Days for a date that is filled in automatically: everything with a standard shelf life, or only the suggestions for dry goods.
     *
     * @param {object} product product
     * @param {object} [loc] location it is stocked in
     * @returns {number} days, 0 if none
     */
    autoDays(product, loc) {
        const frozen = this.freezeDays(product, loc);
        if (frozen > 0) {
            return frozen;
        }
        if (this.autoScope !== 'dry') {
            return this.shelfDays(product);
        }
        return this.autoShelf
            ? guessShelfLife(
                  [product.name, product.category, product.group, ...(product.tags || [])].join(' '),
                  `${product.name} ${product.group || ''}`,
              )
            : 0;
    }

    /**
     * Standard shelf life of a product: its own value, then that of a product in the same group, otherwise a suggestion for dry goods (when switched on).
     *
     * @param {object} product product
     * @returns {number} days, 0 if none
     */
    shelfDays(product) {
        if (noExpiry(product)) {
            return 0;
        }
        if (Number(product.shelfLifeDays) > 0) {
            if (product.shelfLifeAuto && this.autoShelf) {
                // value only filled in automatically earlier: the current suggestion wins
                const g = guessShelfLife(
                    [product.name, product.category, product.group, ...(product.tags || [])].join(' '),
                    `${product.name} ${product.group || ''}`,
                );
                if (g > 0) {
                    return g;
                }
                if (isNonFood([product.name, product.category, product.group, ...(product.tags || [])].join(' '))) {
                    return 0;
                }
            }
            return Number(product.shelfLifeDays);
        }
        if (product.group) {
            const mate = Object.values(this.data.products).find(
                x =>
                    x.group === product.group &&
                    x.type === product.type &&
                    !x.shelfLifeAuto &&
                    Number(x.shelfLifeDays) > 0,
            );
            if (mate) {
                return Number(mate.shelfLifeDays);
            }
        }
        if (!this.autoShelf) {
            return 0;
        }
        return guessShelfLife(
            [product.name, product.category, product.group, ...(product.tags || [])].join(' '),
            `${product.name} ${product.group || ''}`,
        );
    }

    /**
     * Consumption of the last days from the history (moves between locations do not count).
     *
     * @param {number} [days] period in days
     * @param {Date} [now] current time
     * @returns {{name: string, unit: string, used: number, perWeek: number, suggestedMin: number}[]} sorted by use
     */
    consumption(days = 30, now = new Date()) {
        const since = now.getTime() - days * 86400000;
        const used = {};
        for (const h of this.data.history) {
            const d = Number(h.delta || 0);
            if (
                d < 0 &&
                !['move', 'stocktake', 'spoiled', 'undo'].includes(h.kind) &&
                !h.undone &&
                !h.nostat &&
                this.data.products[h.productId] &&
                Date.parse(h.time) >= since
            ) {
                used[h.productId] = (used[h.productId] || 0) - d;
            }
        }
        return Object.entries(used)
            .map(([id, n]) => {
                const p = this.data.products[id];
                const perWeek = Math.round((n / days) * 7 * 10) / 10;
                return {
                    name: p.name,
                    unit: p.unit || '',
                    used: Math.round(n * 100) / 100,
                    perWeek,
                    suggestedMin: Math.ceil(perWeek),
                };
            })
            .sort((a, b) => b.used - a.used || a.name.localeCompare(b.name));
    }

    /**
     * Products whose best-before date is expired or within the warning period.
     *
     * @param {'off' | 'product' | 'batch'} mode best-before mode
     * @param {number} warnDays warning period in days
     * @param {Date} [now] current time
     * @returns {object[]} entries sorted by date
     */
    expiryList(mode, warnDays, now = new Date()) {
        if (mode !== 'product' && mode !== 'batch') {
            return [];
        }
        const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const out = [];
        const add = (p, date, amount, place, opened = false) => {
            const days = Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86400000);
            if (days <= warnDays) {
                out.push({
                    name: p.name,
                    ...(p.brand ? { brand: p.brand } : {}),
                    date,
                    days,
                    expired: days < 0,
                    amount,
                    place,
                    ...(opened ? { opened: true } : {}),
                });
            }
        };
        for (const p of Object.values(this.data.products)) {
            const amount = this.stockOf(p.id);
            if (amount <= 0 || noExpiry(p)) {
                continue;
            }
            if (mode === 'product') {
                if (p.bestBefore) {
                    add(p, p.bestBefore, amount, '');
                }
                continue;
            }
            for (const [loc, list] of Object.entries(this.data.batches[p.id] || {})) {
                const l = this.data.locations[loc];
                for (const b of list) {
                    if (b.d) {
                        add(p, b.d, b.q, l ? (l.group ? `${l.group} · ${l.name}` : l.name) : '', !!b.o);
                    }
                }
            }
        }
        return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    }

    /**
     * Overview of everything that is in stock (for the inventory data point).
     *
     * @returns {object[]} items sorted by name
     */
    inventoryList() {
        const { products, locations, inventory } = this.data;
        const list = [];
        for (const p of Object.values(products)) {
            const places = Object.entries(inventory[p.id] || {})
                .filter(([id, n]) => Number(n) > 0 && locations[id])
                .map(([id, n]) => {
                    const l = locations[id];
                    return { place: l.group ? `${l.group} · ${l.name}` : l.name, amount: Number(n) };
                });
            const amount = places.reduce((sum, x) => sum + x.amount, 0);
            if (amount > 0) {
                list.push({
                    name: p.name,
                    brand: p.brand || '',
                    category: p.category || '',
                    amount,
                    unit: p.type === 'weight' ? 'g' : p.type === 'volume' ? 'ml' : p.unit || 'Stück',
                    minStock: Number(p.minStock) || 0,
                    low: this.isLow(p),
                    places,
                });
            }
        }
        return list.sort((x, y) => x.name.localeCompare(y.name));
    }

    /**
     * Everything in stock at locations marked as consumables storage (for example the fridge).
     *
     * @param {string} [mode] best before mode (off, product, batch)
     * @param {number} [warnDays] days before the best before date that count as expiring soon
     * @param {Date} [now] current time
     * @returns {object[]} items sorted by name, with opened amount and nearest best before date
     */
    consumablesList(mode = 'off', warnDays = 7, now = new Date()) {
        const { products, locations, inventory, batches } = this.data;
        const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const daysTo = date => Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86400000);
        const list = [];
        for (const p of Object.values(products)) {
            const places = [];
            let amount = 0;
            let opened = 0;
            let next = '';
            for (const [id, n] of Object.entries(inventory[p.id] || {})) {
                if (!(Number(n) > 0) || !locations[id]?.consumable) {
                    continue;
                }
                amount += Number(n);
                places.push(locations[id].name);
                if (mode === 'batch') {
                    for (const b of batches[p.id]?.[id] || []) {
                        opened += b.o ? b.q : 0;
                        if (b.d && (!next || b.d < next)) {
                            next = b.d;
                        }
                    }
                } else {
                    for (const b of batches[p.id]?.[id] || []) {
                        opened += b.o ? b.q : 0;
                    }
                }
            }
            if (mode === 'product' && p.bestBefore && amount > 0) {
                next = p.bestBefore;
            }
            if (amount > 0) {
                const days = next ? daysTo(next) : null;
                list.push({
                    name: p.name,
                    brand: p.brand || '',
                    amount,
                    unit: p.type === 'weight' ? 'g' : p.type === 'volume' ? 'ml' : p.unit || 'Stück',
                    places,
                    opened,
                    ...(next ? { bestBefore: next, days, expiring: days <= warnDays } : { expiring: false }),
                });
            }
        }
        return list.sort((x, y) => x.name.localeCompare(y.name));
    }

    /**
     * Find the existing group a new product belongs to: the one that products with the same
     * key already share. Returns an empty string when there is none or it is not clear.
     *
     * @param {string} name product name
     * @param {string} brand brand
     * @param {string} type stock type
     * @returns {string} group name or an empty string
     */
    findGroup(name, brand, type) {
        const key = nameKey(name, brand);
        if (!key) {
            return '';
        }
        const found = new Set();
        for (const x of Object.values(this.data.products)) {
            if (x.group && x.type === type && (nameKey(x.name, x.brand) === key || nameKey(x.group) === key)) {
                found.add(x.group);
            }
        }
        return found.size === 1 ? [...found][0] : '';
    }

    /**
     * Execute a command and mutate the data. The caller must roll back on error.
     *
     * @param {object} cmd command from the web app
     * @returns {{changed: string[], [key: string]: object}} result
     */
    handle(cmd) {
        assert(cmd && typeof cmd === 'object', 'Invalid request');
        const d = this.data;
        switch (cmd.action) {
            case 'saveProduct': {
                const p = cmd.product || {};
                const name = clean(p.name, 180);
                const ean = clean(p.ean, 40);
                const book = noExpiry({ category: clean(p.category) });
                const type = !book && ['count', 'weight', 'volume'].includes(p.type) ? p.type : 'count';
                assert(name.length > 0, 'Product name missing');
                // produce numbers (PLU, also a store's own) have four digits, organic ones five, and there are codes of letters and digits
                assert(!ean || /^\d{8,14}$/.test(ean) || pluOf(ean) || textCodeOf(ean) === ean, 'Invalid barcode');
                if (ean) {
                    for (const x of Object.values(d.products)) {
                        if (x.ean === ean && x.id !== p.id) {
                            throw new Error(`Barcode already belongs to ${x.name}`);
                        }
                    }
                }
                const id = p.id && d.products[p.id] ? p.id : `p-${uuid()}`;
                const previous = d.products[id];
                const wasOff =
                    !!previous &&
                    (previous.source === 'off' ||
                        /\.open(food|beauty|petfood|products)facts\./i.test(previous.image || ''));
                if (wasOff && previous.ean && ean !== previous.ean) {
                    throw new Error('The barcode of Open Food Facts products cannot be changed');
                }
                if (
                    previous &&
                    previous.type !== type &&
                    Object.values(d.inventory[id] || {}).some(q => Number(q) > 0)
                ) {
                    throw new Error('Change the stock type only when the stock is zero');
                }
                let rawImage = typeof p.image === 'string' ? p.image.trim() : '';
                // the app only gets a link to an uploaded picture (see imageLink), the picture itself stays here
                const linked = /^\/api\/img\/([^/?&#]+)/.exec(rawImage);
                if (linked) {
                    const from = d.products[decodeURIComponent(linked[1])];
                    rawImage = /^data:image\/jpeg;base64,/.test((from && from.image) || '')
                        ? from.image
                        : (previous && previous.image) || '';
                }
                const uploaded = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(rawImage);
                assert(!uploaded || rawImage.length <= 48000, 'Image is too large');
                const image = uploaded ? rawImage : clean(linked ? rawImage : p.image, 800);
                assert(!image || uploaded || /^https:\/\//i.test(image), 'Image URL must use HTTPS');
                const tags = Array.isArray(p.tags)
                    ? [...new Set(p.tags.map(t => clean(t, 60)).filter(Boolean))].slice(0, 30)
                    : previous?.tags || [];
                let group = p.group === undefined ? previous?.group || '' : clean(p.group, 60);
                let autoGroup = '';
                if (!previous && !group) {
                    autoGroup = this.findGroup(name, clean(p.brand), type);
                    group = autoGroup;
                }
                const minRaw = p.minStock === undefined ? previous?.minStock : p.minStock;
                const min = Math.floor(Number(minRaw));
                let nutriscore = previous?.nutriscore || '';
                if (/^[a-e]$/.test(p.nutriscore)) {
                    nutriscore = p.nutriscore;
                } else if (p.nutriscore === '') {
                    nutriscore = '';
                }
                // search for offers of the shops (written to the offer scripts): empty removes it, a broken one is refused
                let offerRule = previous?.offerRule;
                if (p.offerRule !== undefined) {
                    const q = p.offerRule && typeof p.offerRule === 'object' ? p.offerRule.q : p.offerRule;
                    offerRule =
                        q === null || q === undefined || !String(q).trim() ? undefined : cleanOfferRule(p.offerRule);
                }
                // name and note for the shopping list; an empty one removes it. The group shares the name.
                const bringName =
                    p.bringName === undefined ? previous?.bringName || '' : listName(clean(p.bringName, 60));
                const bringNote =
                    p.bringNote === undefined
                        ? previous?.bringNote || ''
                        : clean(p.bringNote, 120)
                              .replace(/;/g, ',')
                              .replace(/\s*,\s*/g, ', ')
                              .replace(/^,\s*|,\s*$/g, '');
                if (offerRule && (p.bringName !== undefined || p.bringNote !== undefined)) {
                    // the old place of both in the search rule: the product holds them now
                    const { bring: _b, note: _n, ...rest } = offerRule;
                    offerRule = {
                        ...rest,
                        ...(p.bringName === undefined && _b ? { bring: _b } : {}),
                        ...(p.bringNote === undefined && _n ? { note: _n } : {}),
                    };
                }
                d.products[id] = {
                    id,
                    name,
                    ean,
                    brand: clean(p.brand),
                    category: clean(p.category),
                    tags,
                    group,
                    minStock: Number.isFinite(min) && min > 0 && min <= 100000 ? min : 0,
                    nutriscore,
                    ...(offerRule ? { offerRule } : {}),
                    ...(bringName ? { bringName } : {}),
                    ...(bringNote ? { bringNote } : {}),
                    image,
                    // where the data came from: Open Facts ('off') or a shop (dm.de, rossmann.de)
                    source:
                        wasOff || p.source === 'off'
                            ? 'off'
                            : /^[a-z0-9][a-z0-9.-]{2,39}$/i.test(String(p.source || ''))
                              ? String(p.source).toLowerCase()
                              : '',
                    type,
                    unit: book ? 'Stück' : clean(p.unit, 30) || 'Stück',
                    packageSize: clean(p.packageSize, 50),
                    bestBefore: p.bestBefore === undefined ? previous?.bestBefore || '' : cleanDate(p.bestBefore),
                    ...(previous?.bestBeforeAuto &&
                    (p.bestBefore === undefined || cleanDate(p.bestBefore) === previous.bestBefore)
                        ? { bestBeforeAuto: true }
                        : {}),
                    shelfLifeDays: days(
                        p.shelfLifeDays === undefined ? previous?.shelfLifeDays : p.shelfLifeDays,
                        36500,
                    ),
                    openedDays: days(p.openedDays === undefined ? previous?.openedDays : p.openedDays, 3650),
                    ...(days(p.freezeDays === undefined ? previous?.freezeDays : p.freezeDays, 36500) > 0
                        ? { freezeDays: days(p.freezeDays === undefined ? previous?.freezeDays : p.freezeDays, 36500) }
                        : {}),
                    ...((p.frozenProduct === undefined ? previous?.frozenProduct : p.frozenProduct)
                        ? { frozenProduct: true }
                        : {}),
                    ...(previous?.shelfLifeAuto &&
                    (p.shelfLifeDays === undefined || Number(p.shelfLifeDays) === Number(previous.shelfLifeDays))
                        ? { shelfLifeAuto: true }
                        : {}),
                    incomplete: p.incomplete === undefined ? !!previous?.incomplete : !!p.incomplete,
                    createdAt: previous?.createdAt || new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                };
                if (book) {
                    // nothing to spoil: drop every date and every value that only serves dates
                    const q = d.products[id];
                    q.bestBefore = '';
                    q.shelfLifeDays = 0;
                    q.openedDays = 0;
                    for (const k of ['bestBeforeAuto', 'shelfLifeAuto', 'freezeDays', 'frozenProduct']) {
                        delete q[k];
                    }
                    delete d.batches[id];
                }
                if (group && p.bringName !== undefined) {
                    for (const x of Object.values(d.products)) {
                        if (x.id !== id && x.group === group && x.type === type) {
                            if (bringName) {
                                x.bringName = bringName;
                            } else {
                                delete x.bringName;
                            }
                            if (x.offerRule && x.offerRule.bring) {
                                const { bring: _g, ...rest } = x.offerRule;
                                x.offerRule = rest;
                            }
                        }
                    }
                }
                return {
                    changed: ['products', ...(book ? ['batches'] : [])],
                    productId: id,
                    ...(autoGroup ? { autoGroup } : {}),
                };
            }
            case 'setGroup': {
                const ids = Array.isArray(cmd.productIds) ? [...new Set(cmd.productIds.map(String))] : [];
                assert(ids.length > 0 && ids.length <= 5000, 'No products selected');
                const group = clean(cmd.group, 60);
                let count = 0;
                for (const id of ids) {
                    const p = d.products[id];
                    if (p && (p.group || '') !== group) {
                        p.group = group;
                        p.updatedAt = new Date().toISOString();
                        count++;
                    }
                }
                return { changed: ['products'], updated: count };
            }
            case 'setOfferRule': {
                // the search for offers of a product: only the text changes, the category and the Bring! name stay
                const p = d.products[String(cmd.productId)];
                assert(p, 'Product not found');
                p.offerRule = cleanOfferRule({ ...(p.offerRule || {}), q: cmd.q });
                p.updatedAt = new Date().toISOString();
                return { changed: ['products'], productId: p.id };
            }
            case 'setMinStock': {
                const ids = Array.isArray(cmd.productIds) ? [...new Set(cmd.productIds.map(String))] : [];
                assert(ids.length > 0 && ids.length <= 5000, 'No products selected');
                const min = Math.round(Number(cmd.minStock));
                assert(Number.isFinite(min) && min >= 0 && min <= 100000, 'Invalid minimum stock');
                let count = 0;
                for (const id of ids) {
                    const p = d.products[id];
                    if (p && (Number(p.minStock) || 0) !== min) {
                        p.minStock = min;
                        p.updatedAt = new Date().toISOString();
                        count++;
                    }
                }
                return { changed: ['products'], updated: count };
            }
            case 'saveLocation': {
                const l = cmd.location || {};
                const group = clean(l.group, 80);
                const name = clean(l.name, 80);
                const qr = clean(l.qr, 400);
                assert(group && name, 'Area and name missing');
                const id = l.id && d.locations[l.id] ? l.id : `loc-${uuid()}`;
                const n = s =>
                    String(s || '')
                        .replace(/\s+/g, ' ')
                        .trim()
                        .toLocaleLowerCase('de');
                assert(
                    !qr || !Object.values(d.locations).some(x => x.id !== id && n(x.qr) === n(qr)),
                    'QR code is already assigned to another location',
                );
                // categories whose products belong here by default; a category has one such place only
                const defaultFor = Array.isArray(l.defaultFor)
                    ? [...new Set(l.defaultFor.map(c => clean(c, 40)).filter(Boolean))].slice(0, 12)
                    : d.locations[id]?.defaultFor || [];
                if (defaultFor.length) {
                    for (const x of Object.values(d.locations)) {
                        if (x.id !== id && Array.isArray(x.defaultFor)) {
                            x.defaultFor = x.defaultFor.filter(c => !defaultFor.includes(c));
                            if (!x.defaultFor.length) {
                                delete x.defaultFor;
                            }
                        }
                    }
                }
                d.locations[id] = {
                    id,
                    group,
                    name,
                    qr,
                    ...(defaultFor.length ? { defaultFor } : {}),
                    ...(l.consumable ? { consumable: true } : {}),
                    ...(l.needsDate ? { needsDate: true } : {}),
                    ...(l.freezer ? { freezer: true } : {}),
                    ...(l.freezer && clean(l.openMove) && clean(l.openMove) !== id && d.locations[clean(l.openMove)]
                        ? { openMove: clean(l.openMove) }
                        : {}),
                    ...(d.locations[id]?.stocktake ? { stocktake: d.locations[id].stocktake } : {}),
                };
                if (!d.areas.includes(group)) {
                    d.areas.push(group);
                }
                return { changed: ['locations', 'areas'], locationId: id };
            }
            case 'setBatchDate': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                const from = cleanDate(cmd.from);
                const opened = !!cmd.opened;
                const to = cleanDate(cmd.to);
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const have = Number(d.inventory[id]?.[loc] || 0);
                const source = from || opened ? list.find(b => b.d === from && !!b.o === opened) : null;
                assert(!(from || opened) || source, 'Batch not found');
                const tracked = list.reduce((n, b) => n + b.q, 0);
                const avail = source ? source.q : Math.round((have - tracked) * 1000) / 1000;
                const want = Number(cmd.quantity);
                const qty = want > 0 ? Math.min(want, avail) : avail;
                assert(qty > 0, 'Nothing to change');
                const snapshot = this.snapshot(id, loc);
                if (source) {
                    source.q = Math.round((source.q - qty) * 1000) / 1000;
                }
                if (opened) {
                    const hit = list.find(b => b.o && b.d === to && b !== source);
                    if (hit) {
                        hit.q = Math.round((hit.q + qty) * 1000) / 1000;
                    } else {
                        list.push({
                            d: to,
                            q: qty,
                            o: 1,
                            ...(source?.f ? { f: source.f } : {}),
                            ...(source?.s ? { s: source.s } : {}),
                        });
                    }
                } else if (to) {
                    const hit = list.find(b => !b.o && b.d === to && b !== source);
                    if (hit) {
                        hit.q = Math.round((hit.q + qty) * 1000) / 1000;
                    } else {
                        list.push({ d: to, q: qty });
                    }
                }
                const kept = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                if (kept.length) {
                    d.batches[id] = { ...d.batches[id], [loc]: kept };
                } else if (d.batches[id]) {
                    delete d.batches[id][loc];
                    if (!Object.keys(d.batches[id]).length) {
                        delete d.batches[id];
                    }
                }
                this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta: 0,
                    kind: 'date',
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                    u: snapshot,
                });
                return { changed: ['batches', 'history'], productId: id, locationId: loc };
            }
            case 'setUnitDates': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                assert(Array.isArray(cmd.items) && cmd.items.length <= 200, 'Invalid dates');
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const opened = list.filter(b => b.o);
                const qty =
                    Math.round((Number(d.inventory[id]?.[loc] || 0) - opened.reduce((n, b) => n + b.q, 0)) * 1000) /
                    1000;
                const sum = Math.round(cmd.items.reduce((n, i) => n + Number(i.q || 0), 0) * 1000) / 1000;
                assert(qty > 0 && sum <= qty + 0.001, 'The stock has changed, please reload');
                const snapshot = this.snapshot(id, loc);
                const kept = [...opened];
                for (const i of cmd.items) {
                    const to = cleanDate(i.d);
                    const q = Number(i.q);
                    assert(q > 0, 'Invalid dates');
                    const hit = to ? kept.find(b => !b.o && b.d === to) : null;
                    if (hit) {
                        hit.q = Math.round((hit.q + q) * 1000) / 1000;
                    } else if (to) {
                        kept.push({ d: to, q });
                    }
                }
                kept.sort((a, b) => a.d.localeCompare(b.d));
                if (kept.length) {
                    d.batches[id] = { ...d.batches[id], [loc]: kept };
                } else if (d.batches[id]) {
                    delete d.batches[id][loc];
                    if (!Object.keys(d.batches[id]).length) {
                        delete d.batches[id];
                    }
                }
                const historyId = this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta: 0,
                    kind: 'date',
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                    u: snapshot,
                });
                return { changed: ['batches', 'history'], productId: id, locationId: loc, historyId };
            }
            case 'setAllDates': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                const to = cleanDate(cmd.to);
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const have = Number(d.inventory[id]?.[loc] || 0);
                const opened = list.filter(b => b.o);
                const openQty = opened.reduce((n, b) => n + b.q, 0);
                const qty = Math.round((have - openQty) * 1000) / 1000;
                assert(qty > 0, 'Nothing to change');
                const snapshot = this.snapshot(id, loc);
                const kept = to ? [...opened, { d: to, q: qty }] : opened;
                kept.sort((a, b) => a.d.localeCompare(b.d));
                if (kept.length) {
                    d.batches[id] = { ...d.batches[id], [loc]: kept };
                } else if (d.batches[id]) {
                    delete d.batches[id][loc];
                    if (!Object.keys(d.batches[id]).length) {
                        delete d.batches[id];
                    }
                }
                const historyId = this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta: 0,
                    kind: 'date',
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                    u: snapshot,
                });
                return { changed: ['batches', 'history'], productId: id, locationId: loc, historyId };
            }
            case 'skipDate': {
                // packages that need no best-before date: they drop out of the list "Ohne MHD"
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                const units = Math.floor(Number(cmd.units));
                assert(units >= 1, 'Invalid quantity');
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const have = Number(d.inventory[id]?.[loc] || 0);
                const known = list.filter(b => b.o || b.nd || (b.d && !b.a)).reduce((n, b) => n + b.q, 0);
                const open = Math.round((have - known) * 1000) / 1000;
                assert(open > 0, 'Nothing to change');
                const per = (product.type === 'count' ? 1 : unitAmount(product)) || open;
                const amount = Math.min(units * per, open);
                let left = amount;
                for (const b of list.filter(x => x.a && !x.o)) {
                    const cut = Math.min(b.q, left);
                    b.q = Math.round((b.q - cut) * 1000) / 1000;
                    left = Math.round((left - cut) * 1000) / 1000;
                }
                const same = list.find(b => b.nd && !b.o);
                if (same) {
                    same.q = Math.round((same.q + amount) * 1000) / 1000;
                } else {
                    list.push({ d: '', q: amount, nd: 1 });
                }
                const kept = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                d.batches[id] = { ...d.batches[id], [loc]: kept };
                return { changed: ['batches'], productId: id, locationId: loc };
            }
            case 'dateUnits': {
                // a date for a number of packages without a confirmed date (none or only an estimated one)
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                const to = cleanDate(cmd.to);
                assert(to, 'Date missing');
                const units = Math.floor(Number(cmd.units));
                assert(units >= 1, 'Invalid quantity');
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const have = Number(d.inventory[id]?.[loc] || 0);
                const known = list.filter(b => b.o || b.nd || (b.d && !b.a)).reduce((n, b) => n + b.q, 0);
                const open = Math.round((have - known) * 1000) / 1000;
                assert(open > 0, 'Nothing to change');
                const per = (product.type === 'count' ? 1 : unitAmount(product)) || open;
                const amount = Math.min(units * per, open);
                const snapshot = this.snapshot(id, loc);
                let left = amount;
                for (const b of list.filter(x => x.a && !x.o)) {
                    const cut = Math.min(b.q, left);
                    b.q = Math.round((b.q - cut) * 1000) / 1000;
                    left = Math.round((left - cut) * 1000) / 1000;
                }
                const same = list.find(b => b.d === to && !b.o && !b.a);
                if (same) {
                    same.q = Math.round((same.q + amount) * 1000) / 1000;
                } else {
                    list.push({ d: to, q: amount });
                }
                const kept = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                d.batches[id] = { ...d.batches[id], [loc]: kept };
                const historyId = this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta: 0,
                    kind: 'date',
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                    u: snapshot,
                });
                return { changed: ['batches', 'history'], productId: id, locationId: loc, historyId };
            }
            case 'fillShelfLife': {
                let filled = 0;
                let already = 0;
                const nomatch = [];
                for (const p of Object.values(d.products)) {
                    if (noExpiry(p)) {
                        continue;
                    }
                    if (Number(p.shelfLifeDays) > 0) {
                        if (p.shelfLifeAuto) {
                            // earlier automatic value: refresh it, and re-date the stock that was dated with it
                            const g = guessShelfLife(
                                [p.name, p.category, p.group, ...(p.tags || [])].join(' '),
                                `${p.name} ${p.group || ''}`,
                            );
                            if (g === 0 && isNonFood([p.name, p.category, p.group, ...(p.tags || [])].join(' '))) {
                                // drugstore or household product that got a food guess earlier: take it back
                                delete p.shelfLifeDays;
                                delete p.shelfLifeAuto;
                                delete p.bestBefore;
                                delete p.bestBeforeAuto;
                                for (const [loc, list] of Object.entries(d.batches[p.id] || {})) {
                                    d.batches[p.id][loc] = list.filter(x => !x.a);
                                }
                                filled++;
                                continue;
                            }
                            if (g > 0 && g !== Number(p.shelfLifeDays)) {
                                p.shelfLifeDays = g;
                                if (p.bestBeforeAuto) {
                                    delete p.bestBefore;
                                    delete p.bestBeforeAuto;
                                }
                                for (const [loc, list] of Object.entries(d.batches[p.id] || {})) {
                                    d.batches[p.id][loc] = list.filter(x => !x.a);
                                }
                                filled++;
                                continue;
                            }
                        }
                        already++;
                        continue;
                    }
                    const guess = guessShelfLife(
                        [p.name, p.category, p.group, ...(p.tags || [])].join(' '),
                        `${p.name} ${p.group || ''}`,
                    );
                    if (guess > 0) {
                        p.shelfLifeDays = guess;
                        p.shelfLifeAuto = true;
                        filled++;
                    } else {
                        nomatch.push(p.name);
                    }
                }
                // stock without a date gets the stocking day plus the shelf life
                let dated = 0;
                let open = 0;
                if (this.bbMode === 'product') {
                    for (const [pid, locs] of Object.entries(d.inventory)) {
                        const p = d.products[pid];
                        const life = p ? Number(p.shelfLifeDays) : 0;
                        if (!(life > 0) || p.bestBefore || !Object.values(locs).some(n => Number(n) > 0)) {
                            continue;
                        }
                        const last = d.history
                            .filter(
                                h =>
                                    h.productId === pid &&
                                    Number(h.delta) > 0 &&
                                    !h.undone &&
                                    !['stocktake', 'undo'].includes(h.kind),
                            )
                            .pop();
                        if (last) {
                            p.bestBefore = addDays(life, new Date(last.time));
                            p.bestBeforeAuto = true;
                            dated++;
                        } else {
                            open++;
                        }
                    }
                }
                if (this.bbMode === 'batch') {
                    for (const [pid, locs] of Object.entries(d.inventory)) {
                        const p = d.products[pid];
                        const life = p ? Number(p.shelfLifeDays) : 0;
                        if (!(life > 0)) {
                            continue;
                        }
                        for (const [loc, have] of Object.entries(locs)) {
                            const list = (d.batches[pid]?.[loc] || []).map(x => ({ ...x }));
                            let left = Math.round((Number(have) - list.reduce((n, x) => n + x.q, 0)) * 1000) / 1000;
                            const arrivals = d.history.filter(
                                h =>
                                    h.productId === pid &&
                                    h.locationId === loc &&
                                    Number(h.delta) > 0 &&
                                    !h.undone &&
                                    !['stocktake', 'undo'].includes(h.kind),
                            );
                            for (let i = arrivals.length - 1; i >= 0 && left > 0; i--) {
                                const take = Math.min(left, Number(arrivals[i].delta));
                                const date = addDays(life, new Date(arrivals[i].time));
                                const hit = list.find(x => x.d === date && !x.o);
                                if (hit) {
                                    hit.q = Math.round((hit.q + take) * 1000) / 1000;
                                } else {
                                    list.push({ d: date, q: take, a: 1 });
                                }
                                left = Math.round((left - take) * 1000) / 1000;
                                dated++;
                            }
                            if (left > 0) {
                                open++;
                            }
                            if (list.length) {
                                d.batches[pid] = {
                                    ...d.batches[pid],
                                    [loc]: list.sort((x, y) => x.d.localeCompare(y.d)),
                                };
                            }
                        }
                    }
                }
                // dates that are exactly stocking day plus shelf life were filled in automatically
                let marked = 0;
                for (const [pid, locs] of Object.entries(d.batches)) {
                    const life = Number(d.products[pid]?.shelfLifeDays);
                    if (!(life > 0)) {
                        continue;
                    }
                    for (const [loc, list] of Object.entries(locs)) {
                        const days = d.history
                            .filter(
                                h => h.productId === pid && h.locationId === loc && Number(h.delta) > 0 && !h.undone,
                            )
                            .map(h => addDays(life, new Date(h.time)));
                        for (const b of list) {
                            if (!b.o && !b.a && days.includes(b.d)) {
                                b.a = 1;
                                marked++;
                            }
                        }
                    }
                }
                for (const [pid, p] of Object.entries(d.products)) {
                    const life = Number(p.shelfLifeDays);
                    if (this.bbMode === 'product' && life > 0 && p.bestBefore && !p.bestBeforeAuto) {
                        const hit = d.history.some(
                            h =>
                                h.productId === pid &&
                                Number(h.delta) > 0 &&
                                !h.undone &&
                                addDays(life, new Date(h.time)) === p.bestBefore,
                        );
                        if (hit) {
                            p.bestBeforeAuto = true;
                            marked++;
                        }
                    }
                }
                return {
                    changed: filled || dated || marked ? ['products', 'batches'] : [],
                    filled,
                    dated,
                    report: { filled, dated, open, already, nomatch: nomatch.slice(0, 40), mode: this.bbMode },
                };
            }
            case 'resetStats': {
                for (const h of d.history) {
                    h.nostat = true;
                }
                return { changed: ['history'] };
            }
            case 'markStocktake': {
                const id = clean(cmd.locationId);
                assert(d.locations[id], 'Location not found');
                d.locations[id].stocktake = new Date().toISOString();
                return { changed: ['locations'] };
            }
            case 'changeStock': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const delta = Number(cmd.delta);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                assert(Number.isFinite(delta) && delta !== 0 && Math.abs(delta) <= 1e7, 'Invalid quantity');
                assert(product.type !== 'count' || Number.isInteger(delta), 'Counts must be whole numbers');
                assert(cmd.kind !== 'spoiled' || delta < 0, 'Only taken out stock can be spoiled');
                const existing = Number(d.inventory[id]?.[loc] || 0);
                const next = Math.round((existing + delta) * 1000) / 1000;
                assert(next >= 0, 'Not enough stock');
                const snapshot = this.snapshot(id, loc);
                let date = noExpiry(product) ? '' : cleanDate(cmd.bestBefore);
                let auto = false;
                const target = d.locations[loc];
                // moved from a normal location into a freezer: the frozen shelf life starts today
                const fromLoc = d.locations[clean(cmd.fromLocationId)];
                const freezing =
                    cmd.kind === 'move' &&
                    delta > 0 &&
                    this.autoShelf &&
                    !!fromLoc &&
                    !fromLoc.freezer &&
                    this.freezeDays(product, target) > 0;
                if (freezing && this.bbMode === 'batch') {
                    date = addDays(this.freezeDays(product, target));
                    auto = true;
                }
                if (freezing && this.bbMode === 'product') {
                    snapshot.p = product.bestBefore || '';
                    product.bestBefore = addDays(this.freezeDays(product, target));
                    product.bestBeforeAuto = true;
                }
                if (
                    !date &&
                    delta > 0 &&
                    this.autoDate &&
                    this.bbMode === 'batch' &&
                    this.autoDays(product, target) > 0 &&
                    !['move', 'stocktake'].includes(cmd.kind)
                ) {
                    date = addDays(this.autoDays(product, target));
                    auto = true;
                }
                if (
                    this.bbMode === 'product' &&
                    this.autoDate &&
                    !date &&
                    delta > 0 &&
                    !['move', 'stocktake'].includes(cmd.kind) &&
                    !Object.values(d.inventory[id] || {}).some(n => Number(n) > 0) &&
                    this.autoDays(product, target) > 0 &&
                    (!product.bestBefore || product.bestBefore < addDays(0))
                ) {
                    snapshot.p = product.bestBefore || '';
                    product.bestBefore = addDays(this.autoDays(product, target));
                    product.bestBeforeAuto = true;
                }
                const before = this.members(product).reduce((s, x) => s + this.stockOf(x.id), 0);
                if (!d.inventory[id]) {
                    d.inventory[id] = {};
                }
                if (next === 0) {
                    delete d.inventory[id][loc];
                } else {
                    d.inventory[id][loc] = next;
                }
                this.updateBatches(id, loc, delta, next, date, auto);
                const historyId = this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta,

                    ...(['move', 'stocktake', 'spoiled'].includes(cmd.kind) ? { kind: cmd.kind } : {}),
                    u: snapshot,
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                });
                const members = this.members(product);
                const min = Math.max(0, ...members.map(x => Number(x.minStock) || 0));
                const after = members.reduce((s, x) => s + this.stockOf(x.id), 0);
                // a move is a take-out followed by a stock in: the household total stays, the shopping list too
                const watched = min > 0 && cmd.kind !== 'move';
                const reorder = watched && before > min && after <= min ? this.listNameOf(product) : '';
                const restock = watched && before <= min && after > min ? this.listNameOf(product) : '';
                // further drops while already at or below the minimum: only the amount that was taken out
                const lower = watched && before <= min && after < before ? this.listNameOf(product) : '';
                const qty = reorder ? Math.ceil(min - after) || 1 : lower ? Math.ceil(before - after) : 0;
                return {
                    changed: ['inventory', 'batches', 'history'],
                    total: next,
                    reorder,
                    restock,
                    historyId,
                    lower,
                    qty,
                };
            }
            case 'openUnit': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                assert(d.locations[loc], 'Location not found');
                const per = product.type === 'count' ? 1 : unitAmount(product);
                assert(per > 0, 'Package size missing');
                const have = Number(d.inventory[id]?.[loc] || 0);
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const opened = list.filter(b => b.o).reduce((s, b) => s + b.q, 0);
                const amount = Math.min(per, Math.round((have - opened) * 1000) / 1000);
                assert(amount > 0, 'Nothing left to open');
                const snapshot = this.snapshot(id, loc);
                let need = amount;
                let from = '';
                for (const b of list.filter(x => !x.o).sort((a, b) => a.d.localeCompare(b.d))) {
                    const take = Math.min(b.q, need);
                    if (take > 0 && !from) {
                        from = b.d;
                    }
                    b.q = Math.round((b.q - take) * 1000) / 1000;
                    need = Math.round((need - take) * 1000) / 1000;
                }
                const openLife = this.openedDaysOf(product);
                const limit = openLife > 0 ? addDays(openLife) : '';
                const date = limit && from ? (limit < from ? limit : from) : limit || from;
                const target = this.openTarget(loc);
                const snapshot2 = target ? this.snapshot(id, target) : null;
                const addOpened = batches => {
                    const same = batches.find(
                        b => b.o && b.d === date && (b.f || '') === from && (b.s || '') === (target ? loc : ''),
                    );
                    if (same) {
                        same.q = Math.round((same.q + amount) * 1000) / 1000;
                    } else {
                        batches.push({
                            d: date,
                            q: amount,
                            o: 1,
                            ...(from ? { f: from } : {}),
                            ...(target ? { s: loc } : {}),
                        });
                    }
                };
                if (!target) {
                    addOpened(list);
                }
                const kept = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                if (!d.batches[id]) {
                    d.batches[id] = {};
                }
                d.batches[id][loc] = kept;
                if (target) {
                    // the opened package moves on, for example from the freezer to the fridge
                    const there = (d.batches[id][target] || []).map(b => ({ ...b }));
                    addOpened(there);
                    d.batches[id][target] = there.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                    const left = Math.round((have - amount) * 1000) / 1000;
                    if (left > 0) {
                        d.inventory[id][loc] = left;
                    } else {
                        delete d.inventory[id][loc];
                    }
                    d.inventory[id][target] = Math.round((Number(d.inventory[id][target] || 0) + amount) * 1000) / 1000;
                }
                const historyId = this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: product.name,
                    locationId: loc,
                    delta: 0,
                    kind: 'open',
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                    ...(target ? { to: target, u2: { l: target, ...snapshot2 } } : {}),
                    u: snapshot,
                });
                return {
                    changed: ['batches', 'history'],
                    productId: id,
                    locationId: loc,
                    opened: amount,
                    until: date,
                    movedTo: target,
                    historyId,
                };
            }
            case 'closeUnit': {
                const id = clean(cmd.productId);
                const loc = clean(cmd.locationId);
                const product = d.products[id];
                assert(product, 'Product not found');
                const list = (d.batches[id]?.[loc] || []).map(b => ({ ...b }));
                const open = list.find(b => b.o);
                assert(open, 'Nothing opened here');
                const per = product.type === 'count' ? 1 : unitAmount(product) || open.q;
                const amount = Math.min(per, open.q);
                const back = open.f || '';
                // a package that was moved on when opened (e.g. freezer -> fridge) goes back to where it came from
                const home = open.s && open.s !== loc && d.locations[open.s] ? open.s : '';
                open.q = Math.round((open.q - amount) * 1000) / 1000;
                const rest = list.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                d.batches[id][loc] = rest;
                const dest = home ? (d.batches[id][home] || []).map(b => ({ ...b })) : list;
                const target = dest.find(b => !b.o && b.d === back);
                if (target) {
                    target.q = Math.round((target.q + amount) * 1000) / 1000;
                } else {
                    dest.push({ d: back, q: amount });
                }
                if (home) {
                    d.batches[id][home] = dest.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                    const left = Math.round((Number(d.inventory[id]?.[loc] || 0) - amount) * 1000) / 1000;
                    if (left > 0) {
                        d.inventory[id][loc] = left;
                    } else if (d.inventory[id]) {
                        delete d.inventory[id][loc];
                    }
                    d.inventory[id][home] = Math.round((Number(d.inventory[id][home] || 0) + amount) * 1000) / 1000;
                } else {
                    d.batches[id][loc] = dest.filter(b => b.q > 0).sort((a, b) => a.d.localeCompare(b.d));
                }
                return {
                    changed: ['batches'],
                    productId: id,
                    locationId: loc,
                    closed: amount,
                    ...(home ? { movedTo: home } : {}),
                };
            }
            case 'undo': {
                // entries that were taken back already do not count, so several undos go further back
                let at = d.history.length - 1;
                while (at >= 0 && (d.history[at].kind === 'undo' || d.history[at].undone)) {
                    at--;
                }
                const last = d.history[at];
                assert(last && last.u && !last.undone && last.kind !== 'undo', 'Nothing to undo');
                assert(!cmd.historyId || cmd.historyId === last.id, 'The last booking has changed');
                assert(!['move', 'stocktake'].includes(last.kind), 'Moves and stocktakes cannot be undone');
                assert(d.products[last.productId] && d.locations[last.locationId], 'Product or location is gone');
                const { productId: id, locationId: loc } = last;
                if (typeof last.u.p === 'string') {
                    d.products[id].bestBefore = last.u.p;
                    delete d.products[id].bestBeforeAuto;
                }
                if (last.u.s > 0) {
                    d.inventory[id] = { ...d.inventory[id], [loc]: last.u.s };
                } else if (d.inventory[id]) {
                    delete d.inventory[id][loc];
                }
                if (d.inventory[id] && !Object.keys(d.inventory[id]).length) {
                    delete d.inventory[id];
                }
                if (last.u.b.length) {
                    d.batches[id] = { ...d.batches[id], [loc]: last.u.b };
                } else if (d.batches[id]) {
                    delete d.batches[id][loc];
                    if (!Object.keys(d.batches[id]).length) {
                        delete d.batches[id];
                    }
                }
                if (last.u2 && d.locations[last.u2.l]) {
                    const t = last.u2.l;
                    if (last.u2.s > 0) {
                        d.inventory[id] = { ...d.inventory[id], [t]: last.u2.s };
                    } else if (d.inventory[id]) {
                        delete d.inventory[id][t];
                    }
                    if (last.u2.b.length) {
                        d.batches[id] = { ...d.batches[id], [t]: last.u2.b };
                    } else if (d.batches[id]) {
                        delete d.batches[id][t];
                    }
                }
                last.undone = true;
                delete last.u;
                delete last.u2;
                this.logHistory({
                    id: `h-${uuid()}`,
                    time: new Date().toISOString(),
                    productId: id,
                    name: last.name,
                    locationId: loc,
                    delta: -Number(last.delta || 0),
                    kind: 'undo',
                    undoOf: last.id,
                    ...(clean(cmd.device, 60) ? { device: clean(cmd.device, 60) } : {}),
                });
                return {
                    changed: ['inventory', 'batches', 'history'],
                    productId: id,
                    locationId: loc,
                    undone: { name: last.name, delta: last.delta, kind: last.kind || '' },
                };
            }
            case 'deleteProduct': {
                const id = clean(cmd.productId);
                assert(d.products[id], 'Product not found');
                delete d.products[id];
                delete d.inventory[id];
                delete d.batches[id];
                return { changed: ['products', 'inventory'] };
            }
            case 'deleteLocation': {
                const id = clean(cmd.locationId);
                assert(d.locations[id], 'Location not found');
                for (const inv of Object.values(d.inventory)) {
                    assert(!(Number(inv?.[id] || 0) > 0), 'Location still contains stock');
                }
                for (const inv of Object.values(d.inventory)) {
                    if (inv && id in inv) {
                        delete inv[id];
                    }
                }
                for (const b of Object.values(d.batches)) {
                    if (b && id in b) {
                        delete b[id];
                    }
                }
                delete d.locations[id];
                return { changed: ['locations', 'inventory'] };
            }
            case 'setHints': {
                d.hints = Inventory.normalizeHints(cmd.hints);
                return { changed: ['hints'] };
            }
            case 'saveArea': {
                const name = clean(cmd.name, 80);
                const old = clean(cmd.oldName, 80);
                assert(name, 'Area name missing');
                const n = s =>
                    String(s || '')
                        .trim()
                        .toLocaleLowerCase('de');
                assert(!d.areas.some(a => a !== old && n(a) === n(name)), 'Area already exists');
                if (old) {
                    const i = d.areas.indexOf(old);
                    if (i >= 0) {
                        d.areas[i] = name;
                    } else {
                        d.areas.push(name);
                    }
                    for (const l of Object.values(d.locations)) {
                        if (l.group === old) {
                            l.group = name;
                        }
                    }
                } else {
                    d.areas.push(name);
                }
                return { changed: ['areas', 'locations'] };
            }
            case 'deleteArea': {
                const name = clean(cmd.name, 80);
                assert(!Object.values(d.locations).some(l => l.group === name), 'Area still contains locations');
                d.areas = d.areas.filter(a => a !== name);
                return { changed: ['areas'] };
            }
            case 'suggestGroups': {
                const clusters = {};
                for (const p of Object.values(d.products)) {
                    const key = nameKey(p.name, p.brand);
                    if (key) {
                        (clusters[`${key}|${p.type}`] ||= []).push(p);
                    }
                }
                const suggestions = Object.entries(clusters)
                    .filter(
                        ([, list]) => list.length > 1 && !(list[0].group && list.every(x => x.group === list[0].group)),
                    )
                    .map(([key, list]) => {
                        const existing = list.find(x => x.group)?.group;
                        const word = String(list.slice().sort((a, b) => a.name.length - b.name.length)[0].name)
                            .replace(/[([{].*$/, '')
                            .split(/\s[-–—]\s|,/)[0]
                            .trim();
                        return {
                            key,
                            group: existing || clean(word || key, 60),
                            products: list.map(x => ({ id: x.id, name: x.name, group: x.group || '' })),
                        };
                    })
                    .sort((a, b) => a.group.localeCompare(b.group));
                return { changed: [], suggestions };
            }
            case 'resetData': {
                this.data = Inventory.normalize(defaultData(this.lang));
                this.addExample();
                return { changed: ['products', 'inventory', 'batches', 'locations', 'history', 'areas'] };
            }
            case 'importData': {
                const src = cmd.data;
                const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
                assert(isObj(src) && isObj(src.products) && isObj(src.locations), 'Not a ShelfMate backup');
                const next = Inventory.normalize(src);
                for (const [id, p] of Object.entries(next.products)) {
                    assert(isObj(p) && clean(p.name), 'Backup contains a product without a name');
                    p.id = id;
                }
                for (const [id, l] of Object.entries(next.locations)) {
                    assert(isObj(l) && clean(l.name) && clean(l.group), 'Backup contains an incomplete location');
                    l.id = id;
                }
                this.data = next;
                return {
                    changed: ['products', 'inventory', 'batches', 'locations', 'history', 'areas'],
                    products: Object.keys(next.products).length,
                };
            }
            default:
                throw new Error(`Unknown action: ${clean(cmd.action, 40)}`);
        }
    }
}

module.exports = { Inventory, clean, listName, uuid, assert };
