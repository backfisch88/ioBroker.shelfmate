'use strict';

const {
    fetchKauflandStores: fetchKaufland,
    cleanStores: cleanKauflandStores,
    updateArchive: kauflandArchive,
} = require('./shopKaufland');
const {
    fetchReweMarkets: fetchRewe,
    cleanMarkets: cleanReweMarkets,
    updateArchive: reweArchive,
} = require('./shopRewe');
const {
    fetchPickup,
    cleanPostcode,
    pickupWeek,
    pickupOffersOf,
    withoutPickup,
    addToCertificate,
    MAX_COOLDOWN_MS,
} = require('./shopRewePickup');
const { berlinDay } = require('./shopKaufland');
const { emptyWeek } = require('./shopRewe');
const { fetchLidl, cleanStores, updateArchive: lidlArchive } = require('./shopLidl');
const { fetchEdeka, cleanMarkets, updateArchive: edekaArchive } = require('./shopEdeka');
const { fetchPenny, cleanMarkets: cleanPennyMarkets, updateArchive: pennyArchive } = require('./shopPenny');
const { fetchHit, cleanMarkets: cleanHitMarkets, updateArchive: hitArchive } = require('./shopHit');
const { fetchAldi, cleanStores: cleanAldiStores, updateArchive: aldiArchive } = require('./shopAldi');

/**
 * @param {Record<string, unknown>} c native settings
 * @param {string[]} names the names of the three fields of a chain
 * @returns {string} the values of the three fields, separated by comma (the first field can also hold a list)
 */
function listOf(c, names) {
    return names
        .map(n => String(c[n] || '').trim())
        .filter(Boolean)
        .join(',');
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the PENNY markets of all three fields
 */
function pennyMarkets(c) {
    return listOf(c, ['offersPennyMarket', 'offersPennyMarket2', 'offersPennyMarket3']);
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the HIT markets of all three fields
 */
function hitMarkets(c) {
    return listOf(c, ['offersHitMarket', 'offersHitMarket2', 'offersHitMarket3']);
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the ALDI stores (ALDI SÜD and ALDI Nord) of all three fields
 */
function aldiStores(c) {
    return listOf(c, ['offersAldiMarket', 'offersAldiMarket2', 'offersAldiMarket3']);
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the Kaufland stores of all three fields
 */
function kauflandStores(c) {
    return listOf(c, ['offersKauflandStore', 'offersKauflandStore2', 'offersKauflandStore3']);
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the REWE markets of all three fields
 */
function reweMarkets(c) {
    return listOf(c, ['offersReweMarket', 'offersReweMarket2', 'offersReweMarket3']);
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {'certificate' | 'pickup' | 'both'} where the REWE offers come from (without a valid choice: certificate)
 */
function reweMode(c) {
    const m = String(c.offersReweMode || '');
    return m === 'pickup' || m === 'both' ? m : 'certificate';
}

/**
 * @param {Record<string, unknown>} c native settings
 * @param {{ cert: string, key: string }} rewe certificate and key
 * @returns {string[]} what is missing for the chosen REWE source (empty when everything is there)
 */
function reweMissing(c, rewe) {
    const mode = reweMode(c);
    const missing = [];
    if (!cleanReweMarkets(reweMarkets(c)).length) {
        missing.push('the market number');
    }
    if (mode !== 'pickup' && !(rewe.cert && rewe.key)) {
        missing.push('the certificate and the key (the text, not a file path)');
    }
    if (mode !== 'certificate' && !cleanPostcode(c.offersReweZip)) {
        missing.push('the postcode of the market (five digits)');
    }
    return missing;
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the stores of all three store fields, separated by comma (the first field can also hold a list)
 */
function lidlStores(c) {
    return [c.offersLidlStore, c.offersLidlStore2, c.offersLidlStore3]
        .map(x => String(x || '').trim())
        .filter(Boolean)
        .join(',');
}

/**
 * @param {Record<string, unknown>} c native settings
 * @returns {string} the markets of all three market fields, separated by comma (the first field can also hold a list)
 */
function edekaMarkets(c) {
    return [c.offersEdekaMarket, c.offersEdekaMarket2, c.offersEdekaMarket3]
        .map(x => String(x || '').trim())
        .filter(Boolean)
        .join(',');
}
const { readArchive, archiveDocument } = require('./shopArchive');
const { certificateOf, keyOf } = require('./pem');
const { storeNames } = require('./storeFinder');
const { joinMarkets, FIELD_OF } = require('./shopMarkets');

/**
 * Reads the offers of the shops that are switched on in the settings and keeps them in data points of the
 * instance (this week, next week, archive). ShelfMate reads these data points like the saved offers of any script.
 *
 * Schedule: once a day at a time that is a bit different for every installation, so that not all installations
 * ask the shops at the same minute. REWE is read a few more times, because it names a late start (for example a
 * Thursday offer) only in advance.
 */

const MIN = 60 * 1000;
const START_DELAY_MS = 20 * 1000;
const FRESH_MS = 6 * 60 * MIN;

/** Times of the day (Germany) at which a shop is read: days 0 = Sunday ... 6, hour. */
const SLOTS = {
    kaufland: [{ hour: 8 }],
    rewe: [
        { hour: 7 },
        { days: [0], hour: 9 },
        { days: [0], hour: 13 },
        { days: [0], hour: 18 },
        { days: [1, 4], hour: 6 },
        { days: [3], hour: 13 },
    ],
    // Lidl: once a day, on Sundays and Mondays a few more times, because the new week shows up late
    lidl: [{ hour: 8 }, { days: [0], hour: 12 }, { days: [0], hour: 18 }, { days: [1], hour: 6 }],
    // EDEKA: once a day, Sundays and Mondays once more (EDEKA gives no start of an offer, so it is checked sparingly)
    edeka: [{ hour: 8 }, { days: [0], hour: 18 }, { days: [1], hour: 6 }],
    // PENNY: like EDEKA, one read asks about 25 pages one after the other, so it is checked sparingly
    penny: [{ hour: 8 }, { days: [0], hour: 18 }, { days: [1], hour: 6 }],
    // HIT: one small request per market; on Sundays the page may already show the new week
    hit: [{ hour: 8 }, { days: [0], hour: 12 }, { days: [0], hour: 18 }, { days: [1], hour: 6 }],
    // ALDI: one read of ALDI SÜD asks about 12 days one after the other, so it is checked sparingly
    aldi: [{ hour: 8 }, { days: [0], hour: 18 }, { days: [1], hour: 6 }],
};

const LABELS = {
    kaufland: 'Kaufland',
    rewe: 'REWE',
    lidl: 'Lidl',
    edeka: 'EDEKA',
    penny: 'PENNY',
    hit: 'HIT',
    aldi: 'ALDI',
};

/**
 * @param {Date} now time
 * @returns {{ day: string, weekday: number, hour: number, minute: number }} time in Germany
 */
function berlinParts(now) {
    const p = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/Berlin',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        weekday: 'short',
        hourCycle: 'h23',
    }).formatToParts(now);
    const v = k => p.find(x => x.type === k).value;
    return {
        day: `${v('year')}-${v('month')}-${v('day')}`,
        weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(v('weekday')),
        hour: Number(v('hour')),
        minute: Number(v('minute')),
    };
}

/**
 * Reads the shops and keeps their offers in data points.
 */
class OfferFetcher {
    /**
     * @param {object} adapter the adapter
     * @param {() => void} [onChange] called when new offers were saved
     * @param {{ fetchKaufland?: (o: object) => Promise<object>, fetchRewe?: (o: object, old: object) => Promise<object>, fetchPickup?: (o: object) => Promise<object>, fetchLidl?: (o: object) => Promise<object>, fetchEdeka?: (o: object) => Promise<object>, fetchPenny?: (o: object) => Promise<object>, fetchHit?: (o: object) => Promise<object>, fetchAldi?: (o: object) => Promise<object> }} [deps] readers of the shops, for tests
     */
    constructor(adapter, onChange, deps) {
        this.adapter = adapter;
        this.onChange = onChange || (() => {});
        this.deps = {
            fetchKaufland,
            fetchRewe,
            fetchPickup,
            fetchLidl,
            fetchEdeka,
            fetchPenny,
            fetchHit,
            fetchAldi,
            // without the injected readers (tests) no store search is asked for the names
            storeNames: deps ? async () => ({}) : storeNames,
            ...(deps || {}),
        };
        const c = adapter.config || {};
        this.shops = [];
        if (c.offersFetchKaufland && cleanKauflandStores(kauflandStores(c)).length) {
            this.shops.push('kaufland');
        }
        this.rewe = { cert: certificateOf(c.offersReweCert), key: keyOf(c.offersReweKey) || keyOf(c.offersReweCert) };
        if (c.offersFetchRewe && !reweMissing(c, this.rewe).length) {
            this.shops.push('rewe');
        }
        if (c.offersFetchLidl && cleanStores(lidlStores(c)).length) {
            this.shops.push('lidl');
        }
        if (c.offersFetchEdeka && cleanMarkets(edekaMarkets(c)).length) {
            this.shops.push('edeka');
        }
        if (c.offersFetchPenny && cleanPennyMarkets(pennyMarkets(c)).length) {
            this.shops.push('penny');
        }
        if (c.offersFetchHit && cleanHitMarkets(hitMarkets(c)).length) {
            this.shops.push('hit');
        }
        if (c.offersFetchAldi && cleanAldiStores(aldiStores(c)).length) {
            this.shops.push('aldi');
        }
        this.chain = Promise.resolve();
        this.pickupPause = 0;
        this.timer = null;
        this.stopped = false;
        this.sleepers = new Set();
        this.done = new Set();
        // a minute between 0 and 29 that stays the same until the adapter is restarted
        this.minute = Math.floor(Math.random() * 30);
    }

    /**
     * @param {string} shop "kaufland" or "rewe"
     * @param {string} name data point of the shop
     * @returns {string} full id
     */
    id(shop, name) {
        return `${this.adapter.namespace}.offers.${shop}.${name}`;
    }

    /**
     * @returns {{ id: string, label: string }[]} the data points that Offers reads
     */
    sources() {
        const out = [];
        for (const shop of this.shops) {
            const label = LABELS[shop];
            for (const name of ['current', 'next', 'archive']) {
                out.push({ id: this.id(shop, name), label });
            }
        }
        return out;
    }

    /**
     * Creates the data points of the shops that are switched on.
     */
    async createObjects() {
        if (!this.shops.length) {
            return;
        }
        const a = this.adapter;
        // the sample of the raw REWE data is gone again
        await a.delObjectAsync('offers.rewe.rawSample').catch(() => {});
        await a.setObjectNotExistsAsync('offers', { type: 'channel', common: { name: 'Offers' }, native: {} });
        for (const shop of this.shops) {
            await a.setObjectNotExistsAsync(`offers.${shop}`, {
                type: 'channel',
                common: { name: `${LABELS[shop]} offers` },
                native: {},
            });
            const names = {
                current: 'Offers of this week (JSON)',
                next: 'Offers of next week (JSON)',
                archive: 'Archive of the offers of the last 12 months (JSON)',
                status: 'Result of the last read',
                ...(shop === 'rewe' ? { past: 'Offers of the last week that ended (JSON)' } : {}),
            };
            for (const [name, label] of Object.entries(names)) {
                await a.setObjectNotExistsAsync(`offers.${shop}.${name}`, {
                    type: 'state',
                    common: {
                        name: label,
                        type: 'string',
                        role: name === 'status' ? 'text' : 'json',
                        read: true,
                        write: false,
                    },
                    native: {},
                });
            }
        }
    }

    /**
     * Starts the schedule. A shop whose data are old is read shortly after the start.
     */
    async start() {
        const c = this.adapter.config || {};
        if (c.offersFetchKaufland && !this.shops.includes('kaufland')) {
            this.adapter.log.warn('Kaufland offers: please enter a valid store number (for example DE1234)');
        }
        if (c.offersFetchRewe && !this.shops.includes('rewe')) {
            this.adapter.log.warn(`REWE offers: please enter ${reweMissing(c, this.rewe).join(' and ')}`);
        }
        if (c.offersFetchLidl && !this.shops.includes('lidl')) {
            this.adapter.log.warn('Lidl offers: please enter a valid store number (for example DE1234)');
        }
        if (c.offersFetchEdeka && !this.shops.includes('edeka')) {
            this.adapter.log.warn('EDEKA offers: please enter a valid market number (digits only, for example 54321)');
        }
        if (c.offersFetchPenny && !this.shops.includes('penny')) {
            this.adapter.log.warn('PENNY offers: please enter a valid market number (digits only, for example 230009)');
        }
        if (c.offersFetchHit && !this.shops.includes('hit')) {
            this.adapter.log.warn(
                'HIT offers: please enter a valid market (the name from the address, for example langen)',
            );
        }
        if (c.offersFetchAldi && !this.shops.includes('aldi')) {
            this.adapter.log.warn('ALDI offers: please choose a store in the settings (ALDI SÜD or ALDI Nord)');
        }
        if (!this.shops.length) {
            return;
        }
        await this.createObjects();
        this.timer = this.adapter.setInterval(() => {
            this.tick().catch(e => this.adapter.log.debug(`Offers: ${e.message}`));
        }, MIN);
        for (const shop of this.shops) {
            const status = await this.status(shop);
            if (!status || !status.at || Date.now() - Date.parse(status.at) > FRESH_MS || !status.ok) {
                this.later(shop, START_DELAY_MS + Math.floor(Math.random() * 40000));
            } else if (await this.needsMarkets(shop)) {
                this.later(shop, START_DELAY_MS + Math.floor(Math.random() * 40000));
            }
        }
    }

    /**
     * With several markets chosen the saved offers have to say which markets have them. Offers saved before that
     * was possible do not, so they are read again at the start.
     *
     * @param {string} shop shop
     * @returns {Promise<boolean>} true when the saved offers lack the names of the markets
     */
    async needsMarkets(shop) {
        const chosen = joinMarkets(this.adapter.config[FIELD_OF[shop]]).split(',').filter(Boolean);
        if (chosen.length < 2) {
            return false;
        }
        const saved = await this.json(shop, 'current');
        return !(saved && saved.filialeNamen);
    }

    /**
     * @param {string} shop shop
     * @param {number} ms delay
     */
    later(shop, ms) {
        this.adapter.setTimeout(() => {
            if (!this.stopped) {
                this.read(shop).catch(e => this.adapter.log.warn(`Offers (${shop}): ${e.message}`));
            }
        }, ms);
    }

    /**
     * Pause between two requests of a shop. Ends with an error when the adapter stops, so no further
     * requests are sent while it unloads.
     *
     * @param {number} ms milliseconds
     */
    sleep(ms) {
        return new Promise((resolve, reject) => {
            if (this.stopped) {
                reject(new Error('Adapter stopped'));
                return;
            }
            const entry = { reject, handle: null };
            entry.handle = this.adapter.setTimeout(() => {
                this.sleepers.delete(entry);
                resolve();
            }, ms);
            this.sleepers.add(entry);
        });
    }

    /**
     * Reads the shops whose time has come. Called every minute.
     *
     * @param {Date} [now] time, for tests
     */
    async tick(now = new Date()) {
        const t = berlinParts(now);
        for (const shop of this.shops) {
            for (const slot of SLOTS[shop]) {
                const key = `${shop}|${t.day}|${slot.hour}`;
                if (
                    t.hour === slot.hour &&
                    t.minute >= this.minute &&
                    (!slot.days || slot.days.includes(t.weekday)) &&
                    !this.done.has(key)
                ) {
                    this.done.add(key);
                    if (this.done.size > 200) {
                        this.done.delete(this.done.values().next().value);
                    }
                    await this.read(shop);
                }
            }
        }
    }

    /**
     * @param {string} shop shop
     * @returns {Promise<{ ok: boolean, at: string, text: string } | null>} the result of the last read
     */
    async status(shop) {
        try {
            const s = await this.adapter.getStateAsync(`offers.${shop}.status`);
            return s && s.val ? JSON.parse(String(s.val)) : null;
        } catch {
            return null;
        }
    }

    /**
     * @param {string} shop shop
     * @param {boolean} ok result
     * @param {string} text what happened
     */
    async setStatus(shop, ok, text) {
        await this.adapter.setStateAsync(
            `offers.${shop}.status`,
            JSON.stringify({ ok, at: new Date().toISOString(), text }),
            true,
        );
    }

    /**
     * @param {string} shop shop
     * @param {string} name data point
     * @returns {Promise<object | null>} parsed content or null
     */
    async json(shop, name) {
        try {
            const s = await this.adapter.getStateAsync(`offers.${shop}.${name}`);
            return s && s.val ? JSON.parse(String(s.val)) : null;
        } catch {
            return null;
        }
    }

    /**
     * @param {string} shop shop
     * @param {string} name data point
     * @param {object} value content
     */
    async write(shop, name, value) {
        await this.adapter.setStateAsync(`offers.${shop}.${name}`, JSON.stringify(value), true);
    }

    /**
     * Adds the names of the chosen markets to the head of the data points, so the offers can say which market they
     * are from. It is only needed when more than one market is chosen. A name that cannot be found now is taken from
     * the data point that was saved before.
     *
     * @param {string} shop shop
     * @param {{ filialeNamen?: Record<string, string> }} head head of the data point, the names are added to it
     * @param {string[]} ids the markets that were read
     */
    async addNames(shop, head, ids) {
        if (ids.length < 2) {
            return;
        }
        const c = this.adapter.config;
        const zip = String(c[`offers${shop[0].toUpperCase()}${shop.slice(1)}Zip`] || '').trim();
        let found = {};
        try {
            found = await this.deps.storeNames(shop, zip, ids, { lang: this.adapter.lang });
        } catch {
            found = {};
        }
        const saved = await this.json(shop, 'current');
        const before = (saved && saved.filialeNamen) || {};
        const names = {};
        for (const id of ids) {
            const name = found[id] || before[id];
            if (name) {
                names[id] = name;
            }
        }
        if (Object.keys(names).length) {
            head.filialeNamen = names;
        }
    }

    /**
     * Reads one shop and saves the offers. A failed read keeps the old offers.
     *
     * @param {string} shop "kaufland" or "rewe"
     * @returns {Promise<boolean>} true when new offers were saved
     */
    read(shop) {
        const run = this.chain.then(() => this.readNow(shop));
        this.chain = run.catch(() => {});
        return run;
    }

    /**
     * @param {string} shop "kaufland" or "rewe"
     * @returns {Promise<boolean>} true when new offers were saved
     */
    async readNow(shop) {
        if (!this.shops.includes(shop)) {
            return false;
        }
        const c = this.adapter.config;
        try {
            if (shop === 'kaufland') {
                const r = await this.deps.fetchKaufland({ stores: kauflandStores(c) });
                const stores = r.stores || cleanKauflandStores(kauflandStores(c));
                const head = { datumBasis: 'salesFrom/salesTo', filiale: stores.join(',') };
                await this.addNames(shop, head, stores);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(kauflandArchive(old, r.all, r.today), 365));
                const errors = r.errors || [];
                const text = `${r.current.length} current, ${r.next.length} next week, ${stores.length === 1 ? 'store' : 'stores'} ${stores.join(', ')}`;
                await this.setStatus(shop, true, errors.length ? `${text}; failed: ${errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: Kaufland ${stores.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (errors.length) {
                    this.adapter.log.warn(`Offers (kaufland) not read for every store: ${errors.join('; ')}`);
                }
            } else if (shop === 'edeka') {
                const r = await this.deps.fetchEdeka({ markets: edekaMarkets(c) });
                const head = { datumBasis: 'gueltig_bis (EDEKA nennt keinen Start)', filiale: r.markets.join(',') };
                await this.addNames(shop, head, r.markets);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(edekaArchive(old, r.all, r.today), 365));
                const text = `${r.current.length} current, ${r.next.length} next week, ${r.markets.length === 1 ? 'market' : 'markets'} ${r.markets.join(', ')}`;
                await this.setStatus(shop, true, r.errors.length ? `${text}; failed: ${r.errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: EDEKA ${r.markets.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (r.errors.length) {
                    this.adapter.log.warn(`Offers (edeka) not read for every market: ${r.errors.join('; ')}`);
                }
            } else if (shop === 'penny') {
                const r = await this.deps.fetchPenny({ markets: pennyMarkets(c), pause: ms => this.sleep(ms) });
                const markets = r.markets || cleanPennyMarkets(pennyMarkets(c));
                const head = {
                    datumBasis: 'aus der Tagesrubrik der Angebotsseite abgeleitet (PENNY nennt keine Daten je Angebot)',
                    filiale: markets.join(','),
                };
                await this.addNames(shop, head, markets);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(pennyArchive(old, r.all, r.today), 365));
                const errors = r.errors || [];
                const text = `${r.current.length} current, ${r.next.length} next week, ${markets.length === 1 ? 'market' : 'markets'} ${markets.join(', ')}`;
                await this.setStatus(shop, true, errors.length ? `${text}; failed: ${errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: PENNY ${markets.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (errors.length) {
                    this.adapter.log.warn(`Offers (penny) not read for every market: ${errors.join('; ')}`);
                }
            } else if (shop === 'hit') {
                const r = await this.deps.fetchHit({ markets: hitMarkets(c) });
                const markets = r.markets || cleanHitMarkets(hitMarkets(c));
                const head = { datumBasis: 'validFrom/validTo', filiale: markets.join(',') };
                await this.addNames(shop, head, markets);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(hitArchive(old, r.all, r.today), 365));
                const errors = r.errors || [];
                const text = `${r.current.length} current, ${r.next.length} next week, ${markets.length === 1 ? 'market' : 'markets'} ${markets.join(', ')}`;
                await this.setStatus(shop, true, errors.length ? `${text}; failed: ${errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: HIT ${markets.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (errors.length) {
                    this.adapter.log.warn(`Offers (hit) not read for every market: ${errors.join('; ')}`);
                }
            } else if (shop === 'aldi') {
                const r = await this.deps.fetchAldi({ stores: aldiStores(c), pause: ms => this.sleep(ms) });
                const stores = r.stores || cleanAldiStores(aldiStores(c));
                const head = { datumBasis: 'validFrom/validUntil', filiale: stores.join(',') };
                await this.addNames(shop, head, stores);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(aldiArchive(old, r.all, r.today), 365));
                const errors = r.errors || [];
                const text = `${r.current.length} current, ${r.next.length} next week, ${stores.length === 1 ? 'store' : 'stores'} ${stores.join(', ')}`;
                await this.setStatus(shop, true, errors.length ? `${text}; failed: ${errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: ALDI ${stores.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (errors.length) {
                    this.adapter.log.warn(`Offers (aldi) not read completely: ${errors.join('; ')}`);
                }
            } else if (shop === 'lidl') {
                const r = await this.deps.fetchLidl({ stores: lidlStores(c) });
                const head = { datumBasis: 'startValidityDate/endValidityDate', filiale: r.stores.join(',') };
                await this.addNames(shop, head, r.stores);
                await this.write(shop, 'current', { produkte: r.current, ...head });
                await this.write(shop, 'next', { produkte: r.next, ...head });
                const old = readArchive(await this.json(shop, 'archive'));
                await this.write(shop, 'archive', archiveDocument(lidlArchive(old, r.all, r.today), 365));
                const text = `${r.current.length} current, ${r.next.length} next week, ${r.stores.length === 1 ? 'store' : 'stores'} ${r.stores.join(', ')}`;
                await this.setStatus(shop, true, r.errors.length ? `${text}; failed: ${r.errors.join('; ')}` : text);
                this.adapter.log.info(
                    `Offers read: Lidl ${r.stores.join(', ')}: ${r.current.length} current, ${r.next.length} next week`,
                );
                if (r.errors.length) {
                    this.adapter.log.warn(`Offers (lidl) not read for every store: ${r.errors.join('; ')}`);
                }
            } else {
                await this.readRewe(c);
            }
            this.onChange();
            return true;
        } catch (e) {
            if (this.stopped) {
                // the adapter is unloading: no status, no warning
                return false;
            }
            await this.setStatus(shop, false, e.message).catch(() => {});
            this.adapter.log.warn(`Offers (${shop}) could not be read, the old offers stay: ${e.message}`);
            return false;
        }
    }

    /**
     * Reads the pickup shop of REWE. Once a day is enough, so a second read on the same day (the schedule reads
     * REWE several times) uses what was saved. After HTTP 403/429 the shop is left alone for a while.
     *
     * @param {Record<string, unknown>} c native settings
     * @param {object | null} saved the saved current week
     * @param {string} today YYYY-MM-DD
     * @param {boolean} reuse true: when the read fails, the saved offers of the shop are used again
     * @returns {Promise<{ offers: object[], meta: object, fresh: boolean, note: string }>} the offers of the shop
     */
    async readPickup(c, saved, today, reuse) {
        const market = cleanReweMarkets(reweMarkets(c))[0];
        const postcode = cleanPostcode(c.offersReweZip);
        const old = pickupOffersOf(saved);
        const meta = saved && saved.pickup;
        const same = Boolean(old.length && meta && meta.markt === market && meta.plz === postcode);
        if (same && meta.stand === today) {
            return { offers: old, meta, fresh: false, note: '' };
        }
        let failure = '';
        if (Date.now() < this.pickupPause) {
            failure = `the pickup shop is left alone until ${new Date(this.pickupPause).toISOString()}`;
        } else {
            try {
                const r = await this.deps.fetchPickup({ market, postcode, pause: ms => this.sleep(ms) });
                return { offers: r.offers, meta: r.meta, fresh: true, note: '' };
            } catch (e) {
                failure = e.message;
                if (e.cooldownMs) {
                    this.pickupPause = Date.now() + Math.min(MAX_COOLDOWN_MS, e.cooldownMs);
                }
            }
        }
        if (reuse && same) {
            return { offers: old, meta: { ...meta, veraltet: true }, fresh: false, note: failure };
        }
        throw new Error(`REWE pickup shop: ${failure}`);
    }

    /**
     * Reads REWE: with the certificate (leaflet of the store), from the pickup shop, or both. In the combined
     * mode the certificate always wins: its offers stay as they are, the shop only adds offers.
     *
     * @param {Record<string, unknown>} c native settings
     */
    async readRewe(c) {
        const shop = 'rewe';
        const mode = reweMode(c);
        const today = berlinDay();
        const saved = {
            current: await this.json(shop, 'current'),
            next: await this.json(shop, 'next'),
            past: await this.json(shop, 'past'),
        };
        const errors = [];
        let cert = null;
        if (mode !== 'pickup') {
            try {
                const old = {
                    current: withoutPickup(saved.current),
                    next: withoutPickup(saved.next),
                    past: withoutPickup(saved.past),
                };
                cert = await this.deps.fetchRewe({ markets: reweMarkets(c), ...this.rewe }, old);
            } catch (e) {
                if (mode === 'certificate') {
                    throw e;
                }
                errors.push(`certificate: ${e.message}`);
            }
        }
        let pick = null;
        if (mode !== 'certificate') {
            try {
                pick = await this.readPickup(c, saved.current, today, mode === 'both');
                if (pick.note) {
                    errors.push(`pickup: ${pick.note}`);
                }
            } catch (e) {
                if (mode === 'pickup' || !cert) {
                    throw new Error([...errors, e.message].join('; '));
                }
                errors.push(`pickup: ${e.message}`);
            }
        }
        if (!cert && !pick) {
            throw new Error(errors.join('; '));
        }
        const pw = pick ? pickupWeek(pick.offers, today, pick.meta) : null;
        let weeks;
        if (mode === 'pickup') {
            weeks = { current: pw, next: emptyWeek(), past: withoutPickup(saved.past) || emptyWeek() };
        } else {
            // without a fresh certificate the last certificate offers stay (the status says so)
            const base = cert
                ? cert.weeks
                : {
                      current: withoutPickup(saved.current) || emptyWeek(),
                      next: withoutPickup(saved.next) || emptyWeek(),
                      past: withoutPickup(saved.past) || emptyWeek(),
                  };
            weeks = {
                ...base,
                current:
                    pw && pw.produkte.length ? addToCertificate(base.current, pw.produkte, pw.pickup) : base.current,
            };
        }
        const markets = (cert && cert.markets) || cleanReweMarkets(reweMarkets(c));
        const head = { filiale: markets.join(',') };
        if (mode !== 'pickup') {
            await this.addNames(shop, head, markets);
        }
        await this.write(shop, 'current', mode === 'pickup' ? weeks.current : { ...weeks.current, ...head });
        await this.write(shop, 'next', mode === 'pickup' ? weeks.next : { ...weeks.next, ...head });
        if (mode !== 'pickup') {
            await this.write(shop, 'past', weeks.past);
        }
        // the shop has far more offers than the leaflet, so its offers go to the archive only when it is the only source
        const fresh = [...(cert ? cert.fresh : []), ...(mode === 'pickup' && pick && pick.fresh ? [pw] : [])];
        if (fresh.length) {
            const archive = readArchive(await this.json(shop, 'archive'));
            await this.write(shop, 'archive', archiveDocument(reweArchive(archive, fresh, today), 365));
        }
        const certErrors = (cert && cert.errors) || [];
        const parts = [
            `${weeks.current.produkte.length} current, ${weeks.next.produkte.length} next week`,
            mode === 'pickup'
                ? `pickup shop market ${cleanReweMarkets(reweMarkets(c))[0]}`
                : `${markets.length === 1 ? 'market' : 'markets'} ${markets.join(', ')}`,
        ];
        if (mode === 'both' && weeks.current.pickup) {
            parts.push(`pickup shop added ${weeks.current.pickup.ergaenzt || 0}`);
        }
        const failed = [...errors, ...certErrors];
        await this.setStatus(
            shop,
            true,
            failed.length ? `${parts.join(', ')}; failed: ${failed.join('; ')}` : parts.join(', '),
        );
        this.adapter.log.info(`Offers read: REWE (${mode}) ${parts.join(', ')}`);
        if (failed.length) {
            this.adapter.log.warn(`Offers (rewe) not read completely: ${failed.join('; ')}`);
        }
    }

    /**
     * Stops the schedule.
     */
    stop() {
        this.stopped = true;
        if (this.timer) {
            this.adapter.clearInterval(this.timer);
            this.timer = null;
        }
        for (const entry of this.sleepers) {
            this.adapter.clearTimeout(entry.handle);
            entry.reject(new Error('Adapter stopped'));
        }
        this.sleepers.clear();
    }
}

module.exports = { OfferFetcher, berlinParts, SLOTS };
