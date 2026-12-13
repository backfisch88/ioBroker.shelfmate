const crypto = require('node:crypto');
const { buildLines, mergeBlock, cleanOfferRule } = require('./offerRules');
const { readRawOffers, previewMatches, matchOffers, makeMatcher } = require('./offerMatch');
const { browse, suggestQuery, addQuery } = require('./offerBrowse');
const { imageUrl, Thumbnails } = require('./offerImage');

/**
 * Connection to the offer scripts (REWE, Kaufland). ShelfMate does not search for offers in the shops, the
 * scripts do. Both parts are optional and switched on in the instance settings:
 *
 * - write:   ShelfMate writes the search rules of its products into the "Suchregeln" data points of the scripts
 * - saved offers: the data points in which the scripts keep the offers they have read (current week, next week,
 *            past weeks, archive). With them ShelfMate checks a search while it is typed (preview) and finds
 *            the offers of every product that has a search: what is on offer today, what starts later and when
 *            it was on offer last. Nothing is written there.
 *
 * Format of the saved offers: { "produkte": [ { "name", "beschreibung", "kategorien": [], "preisEuro",
 *   "gueltigVon", "gueltigBis", "einheit", "rabattProzent" } ] }.
 */

const SYNC_DELAY_MS = 2000;
const REFRESH_DELAY_MS = 3000;
const MAX_PICTURES = 20000;

/**
 * @param {unknown} v text
 * @param {number} max length
 * @returns {string} trimmed text
 */
function text(v, max) {
    return String(v === undefined || v === null ? '' : v)
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

/**
 * @returns {string} today as YYYY-MM-DD in the time zone of the system
 */
function today() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Reads offers and writes search rules, see the description of the file.
 */
class Offers {
    /**
     * @param {ioBroker.Adapter} adapter the adapter
     * @param {(product: object) => string} nameOf name of a product on the shopping list
     * @param {(product: object) => string[]} [noteOf] notes of a product
     * @param {{ id: string, label: string }[]} [builtin] data points of the offers that ShelfMate reads itself
     */
    constructor(adapter, nameOf, noteOf, builtin) {
        this.adapter = adapter;
        this.nameOf = nameOf;
        this.noteOf = noteOf;
        const c = adapter.config;
        const rows = c.offersWrite && Array.isArray(c.offersRuleIds) ? c.offersRuleIds : [];
        this.targets = [...new Set(rows.map(r => text(r && r.id, 200)).filter(Boolean))];
        const pv = c.offersPreview && Array.isArray(c.offersPreviewIds) ? c.offersPreviewIds : [];
        const seen = new Set();
        this.previewSources = pv
            .map(r => ({ id: text(r && r.id, 200), label: text(r && r.label, 40) }))
            .filter(r => r.id && !seen.has(r.id) && seen.add(r.id))
            .map(r => ({ id: r.id, label: r.label || r.id.split('.').pop() }));
        for (const b of builtin || []) {
            if (b.id && !seen.has(b.id)) {
                seen.add(b.id);
                this.previewSources.push({ id: b.id, label: b.label });
            }
        }
        this.sources = [];
        this.stamps = '';
        this.updated = '';
        this.timer = null;
        this.refreshTimer = null;
        this.reported = new Set();
        this.pictures = new Map();
        this.thumbs = new Thumbnails();
    }

    /**
     * Gives an offer picture a short id, so the app asks for the small picture by id and never names an address.
     *
     * @param {unknown} raw picture link of the offer
     * @param {string} shop shop of the offer
     * @returns {string} id, empty when the offer has no picture of an allowed server
     */
    pictureId(raw, shop) {
        const url = imageUrl(raw, shop);
        if (!url) {
            return '';
        }
        const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
        if (!this.pictures.has(id)) {
            if (this.pictures.size >= MAX_PICTURES) {
                this.pictures.clear();
            }
            this.pictures.set(id, url);
        }
        return id;
    }

    /**
     * @param {unknown} id id from pictureId
     * @returns {string} the picture link of the id, empty when it is not known
     */
    pictureUrl(id) {
        return this.pictures.get(String(id)) || '';
    }

    /**
     * @param {string} id id from pictureId
     * @returns {Promise<{ bytes: Buffer, type: string } | null>} the small picture
     */
    async image(id) {
        const url = this.pictures.get(id);
        return url ? this.thumbs.get(url) : null;
    }

    /**
     * @returns {boolean} true when reading or writing is switched on
     */
    enabled() {
        return this.previewSources.length > 0 || this.targets.length > 0;
    }

    /**
     * @returns {string[]} states to subscribe to
     */
    subscriptions() {
        return [...this.previewSources.map(s => s.id), ...this.targets];
    }

    /**
     * @param {string} id state id
     * @returns {boolean} true when the state is a data point with saved offers
     */
    isOfferState(id) {
        return this.previewSources.some(s => s.id === id);
    }

    /**
     * @param {string} id state id
     * @returns {boolean} true when the state is a "Suchregeln" data point ShelfMate writes to
     */
    isRuleState(id) {
        return this.targets.includes(id);
    }

    /**
     * Reads the data points with the saved offers again.
     *
     * @returns {Promise<boolean>} true when something changed
     */
    async refresh() {
        if (!this.previewSources.length) {
            return false;
        }
        const sources = [];
        const stamps = [];
        const counts = [];
        for (const src of this.previewSources) {
            const state = await this.adapter.getForeignStateAsync(src.id);
            stamps.push(state ? `${state.ts}:${state.lc}` : '-');
            const offers = state ? readRawOffers(state.val) : [];
            // offers of the pickup shop are shown as their own shop: their price is the price of the shop
            sources.push({
                label: src.label,
                offers: offers.filter(o => !o.pickup),
                names: offers.names || {},
                marketCount: offers.marketCount || 0,
            });
            const pickup = offers.filter(o => o.pickup);
            if (pickup.length) {
                sources.push({ label: `${src.label} Pickup`, offers: pickup });
            }
            const pics = offers.filter(o => o.image).length;
            counts.push(
                `${src.id}: ${offers.length} offers, ${pics} with picture${state ? '' : ' (data point missing)'}`,
            );
        }
        const key = stamps.join('|');
        const changed = key !== this.stamps || !this.updated;
        if (changed) {
            this.adapter.log.info(`Offers read: ${counts.join('; ')}`);
        }
        this.sources = sources;
        this.stamps = key;
        this.updated = new Date().toISOString();
        return changed;
    }

    /**
     * Reads the offers shortly after the last change, the scripts write several data points one after the other.
     *
     * @param {() => void} done called when the offers changed
     */
    scheduleRefresh(done) {
        if (this.refreshTimer) {
            this.adapter.clearTimeout(this.refreshTimer);
        }
        this.refreshTimer = this.adapter.setTimeout(() => {
            this.refreshTimer = null;
            this.refresh()
                .then(changed => changed && done())
                .catch(e => this.adapter.log.debug(`Offers update failed: ${e.message}`));
        }, REFRESH_DELAY_MS);
    }

    /**
     * The offers of every product that has a search.
     *
     * @param {Record<string, { offerRule?: unknown }>} products products by id
     * @returns {object | null} for the app: offers by product id, null when the saved offers are off
     */
    snapshot(products) {
        if (!this.previewSources.length) {
            return null;
        }
        const day = today();
        // the same offers and the same searches give the same result: every command of the app asks for it twice
        const searches = Object.entries(products || {})
            .filter(([, p]) => p && p.offerRule)
            .map(([id, p]) => `${id}:${JSON.stringify(p.offerRule)}`)
            .join('\n');
        const memo = `${day}|${this.updated}|${searches}`;
        if (this.snapMemo && this.snapMemo.key === memo) {
            return this.snapMemo.value;
        }
        const value = this.snapshotNow(products, day);
        this.snapMemo = { key: memo, value };
        return value;
    }

    /**
     * @param {Record<string, { offerRule?: unknown }>} products products by id
     * @param {string} day today
     * @returns {object} the offers of every product that has a search
     */
    snapshotNow(products, day) {
        const byProduct = {};
        for (const [id, p] of Object.entries(products || {})) {
            if (!p || !p.offerRule) {
                continue;
            }
            let rule;
            try {
                rule = cleanOfferRule(p.offerRule);
            } catch {
                continue;
            }
            const r = matchOffers(rule, this.sources, day);
            if (r.ok && (r.current.length || r.upcoming.length || r.last)) {
                const shown = (h, upcoming) => ({
                    store: h.label,
                    product: h.product,
                    price: h.price,
                    card: h.card,
                    cardOnly: !!h.cardOnly,
                    bonus: h.bonus || null,
                    from: h.from,
                    until: h.until,
                    unit: h.unit,
                    pic: this.pictureId(h.image, h.label),
                    limited: !!h.limited,
                    upcoming,
                    late: !!h.late,
                    multi: !!h.multi,
                    ...(h.markets && h.markets.length ? { markets: h.markets } : {}),
                    ...(h.allMarkets ? { allMarkets: true } : {}),
                });
                byProduct[id] = {
                    offers: [...r.current.map(h => shown(h, false)), ...r.upcoming.map(h => shown(h, true))],
                    last: r.last ? shown(r.last, false) : null,
                };
            }
        }
        return { updated: this.updated, today: day, byProduct };
    }

    /**
     * All offers of all shops, for the list "All offers" in the app.
     *
     * @param {Record<string, { name?: string, offerRule?: unknown }>} products products by id
     * @returns {Promise<object>} the list, see browse
     */
    async list(products) {
        if (!this.updated) {
            await this.refresh();
        }
        const matchers = [];
        for (const [id, p] of Object.entries(products || {})) {
            if (!p || !p.offerRule) {
                continue;
            }
            try {
                matchers.push({ id, fits: makeMatcher(cleanOfferRule(p.offerRule)) });
            } catch {
                // a broken search finds nothing
            }
        }
        const r = browse(this.sources, today(), matchers);
        for (const o of r.offers) {
            o.pic = this.pictureId(o.image, o.store);
            delete o.image;
        }
        return { updated: this.updated, ...r, brands: this.brands() };
    }

    /**
     * @returns {string[]} the brands the shops name for their offers (at most 3000), to tell brand and product apart in names without a brand
     */
    brands() {
        const out = new Set();
        for (const s of this.sources) {
            for (const o of s.offers) {
                if (o.brand && out.size < 3000) {
                    out.add(o.brand);
                }
            }
        }
        return [...out];
    }

    /**
     * The search text for linking an offer to a product, and what the product would search for afterwards.
     *
     * @param {{ name?: string, description?: string }} offer the offer
     * @param {string} [current] the search of the product now
     * @returns {{ q: string, result: string }} suggestion and the search of the product with it, empty when the offer has no usable words
     */
    suggest(offer, current) {
        const q = suggestQuery({
            name: text(offer && offer.name, 200),
            description: text(offer && offer.description, 300),
        });
        return { q, result: q ? addQuery(current, q) : '' };
    }

    /**
     * Checks a search against the saved offers. Nothing is written.
     *
     * @param {{ q?: string, category?: string, groups?: string[], shops?: string[] }} rule search, category or groups, and shops
     * @returns {Promise<object>} hits, see previewMatches
     */
    async preview(rule) {
        if (!this.updated) {
            await this.refresh();
        }
        return previewMatches(
            {
                q: text(rule && rule.q, 700),
                category: text(rule && rule.category, 80),
                groups: Array.isArray(rule && rule.groups) ? rule.groups.map(x => text(x, 20)).filter(Boolean) : [],
                shops: Array.isArray(rule && rule.shops) ? rule.shops.map(x => text(x, 40)).filter(Boolean) : [],
            },
            this.sources,
            today(),
        );
    }

    /**
     * Writes the search rules of the products into the data points of the scripts.
     *
     * @param {Record<string, object>} products products by id
     * @returns {Promise<number>} number of data points that were changed
     */
    async sync(products) {
        if (!this.targets.length) {
            return 0;
        }
        const { lines, errors } = buildLines(products, this.nameOf, this.noteOf);
        for (const e of errors) {
            const msg = `Offer search of "${e.name}" is not used: ${e.error}`;
            if (!this.reported.has(msg)) {
                this.reported.add(msg);
                this.adapter.log.warn(msg);
            }
        }
        let changed = 0;
        for (const id of this.targets) {
            const state = await this.adapter.getForeignStateAsync(id);
            if (!state) {
                if (!this.reported.has(id)) {
                    this.reported.add(id);
                    this.adapter.log.warn(`Search rules: data point ${id} does not exist`);
                }
                continue;
            }
            const current = String(state.val === undefined || state.val === null ? '' : state.val);
            const next = mergeBlock(current, lines);
            if (next !== current) {
                await this.adapter.setForeignStateAsync(id, { val: next, ack: false });
                this.adapter.log.info(`Search rules: ${lines.length} lines written to ${id}`);
                changed++;
            }
        }
        return changed;
    }

    /**
     * Writes the rules shortly after the last change, so a series of edits makes one write.
     *
     * @param {() => Record<string, object>} getProducts gives the current products
     */
    scheduleSync(getProducts) {
        if (!this.targets.length) {
            return;
        }
        if (this.timer) {
            this.adapter.clearTimeout(this.timer);
        }
        this.timer = this.adapter.setTimeout(() => {
            this.timer = null;
            this.sync(getProducts()).catch(e => this.adapter.log.warn(`Search rules: ${e.message}`));
        }, SYNC_DELAY_MS);
    }

    /**
     * Stops a write or a read that waits.
     */
    stop() {
        if (this.timer) {
            this.adapter.clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.refreshTimer) {
            this.adapter.clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }
    }
}

/**
 * An offer sent by the app for the shopping list, reduced to what the note needs.
 *
 * @param {object} o offer { store, product, unit, price, card, cardOnly, bonus, from, until, upcoming, pic }
 * @returns {object | null} the offer, null when shop or name are missing
 */
function offerForList(o) {
    const src = o && typeof o === 'object' ? o : {};
    const num = v => {
        const x = Number(v);
        return v !== null && v !== '' && Number.isFinite(x) && x >= 0 ? x : undefined;
    };
    const day = v => (/^\d{4}-\d\d-\d\d$/.test(String(v)) ? String(v) : undefined);
    const r = {
        store: text(src.store, 60),
        product: text(src.product, 120),
        unit: text(src.unit, 60),
        price: num(src.price),
        card: num(src.card),
        cardOnly: src.cardOnly === true,
        bonus: num(src.bonus),
        from: day(src.from),
        until: day(src.until),
        upcoming: src.upcoming === true,
        limited: src.limited === true,
    };
    const brand = text(src.brand, 60);
    const group = text(src.group, 20);
    if (group) {
        r.group = group;
    }
    if (brand) {
        r.brand = brand;
    }
    const pic = /^[0-9a-f]{16}$/.test(String(src.pic)) ? String(src.pic) : '';
    if (pic) {
        r.pic = pic;
    }
    return r.store && r.product ? r : null;
}

module.exports = { Offers, offerForList };
