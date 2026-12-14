'use strict';

const { composeNote, offerParts, isOfferSegment, norm, shopOf, SEP } = require('./offerNote');
const { imageUrl } = require('./offerImage');

const SAVE_TIMEOUT_MS = 60000;
const ITEM_VISIBLE_MS = 15000;
const IMAGE_TIMEOUT_MS = 45000;
const MAX_IMAGES_PER_RUN = 10;
const MAX_LISTED = 6;

/**
 * @param {object} o offer
 * @returns {string} identifies the offer
 */
const offerKey = o => [o.store, o.product, o.from || '', o.until || '', o.price ?? ''].join('|');

/**
 * @param {object} o offer
 * @returns {string} identifies the offer for the app: shop, price and end ("rewe|5.99|2026-12-19")
 */
const shortKey = o => `${String(o.store || '').toLowerCase()}|${o.price ?? ''}|${o.until || ''}`;

/**
 * @param {object | undefined} entry what ShelfMate remembers about an item
 * @returns {boolean} true when the item consists of the offers the user chose one by one (no products, nothing is added on updates)
 */
const explicitEntry = entry =>
    Boolean(
        entry && !(entry.products && entry.products.length) && (entry.only || (entry.listed && entry.listed.length)),
    );

/**
 * @param {object[]} offers offers
 * @param {string[] | undefined} excluded keys (shortKey) of the offers the user took from the item
 * @returns {object[]} the offers without those
 */
const without = (offers, excluded) =>
    excluded && excluded.length ? (offers || []).filter(o => !excluded.includes(shortKey(o))) : offers || [];

/**
 * @param {object[]} base offers of the products
 * @param {object[]} listed offers the user put on the list from the list of all offers
 * @param {string} today YYYY-MM-DD
 * @returns {object[]} both, an offer that is in both counts once, ended offers are left out of the listed ones
 */
function mergeOffers(base, listed, today) {
    const out = [...(base || [])];
    const seen = new Set(out.map(offerKey));
    for (const o of listed || []) {
        if (o && !(o.until && today && String(o.until) < today) && !seen.has(offerKey(o))) {
            seen.add(offerKey(o));
            // "starts later" can have come true since the offer was put on the list
            out.push({ ...o, upcoming: Boolean(o.from && today && String(o.from) > today) });
        }
    }
    return out;
}

/**
 * Takes what one offer put into the note away again: the pieces of its own note and everything that names its brand.
 * The offer parts of the note are not looked at, they are written again afterwards.
 *
 * @param {string} spec note that is on the list now
 * @param {string[]} personal notes the offer put on the list ("oder Frischkäsezubereitung · BRESSO")
 * @param {string} [brand] brand of the offer
 * @returns {{ note: string, removed: boolean }} what is left of the own notes, and whether something of the offer was in it
 */
function stripOffer(spec, personal, brand) {
    const drop = new Set(
        (personal || [])
            .flatMap(t => String(t).split(/[,;]|\s+(?:\||·|•)\s+/))
            .map(norm)
            .filter(Boolean),
    );
    const b = norm(brand);
    let removed = false;
    const segs = [];
    for (const seg of String(spec || '')
        .split(/\s+(?:\||·|•)\s+/)
        .map(x => x.trim())
        .filter(x => x && !isOfferSegment(x))) {
        const keep = seg
            .split(',')
            .map(x => x.trim())
            .filter(Boolean)
            .filter(piece => {
                const n = norm(piece);
                const hit = drop.has(n) || (b && ` ${n} `.includes(` ${b} `));
                removed ||= Boolean(hit);
                return !hit;
            });
        if (keep.length) {
            segs.push(keep.join(', '));
        }
    }
    return { note: segs.join(SEP), removed };
}

/**
 * Writes items with the offer note (and the offer picture) to a Bring! list. It works through the virtual data
 * points of BringDirect (saveItem with a requestId, saveItemLastResult, saveItemImage, imageLastResult,
 * contentWithAttributes).
 *
 * - An item gets on the list only when the user puts it there (put). The offers of items that are on the list
 *   are kept up to date (refresh). An item that is not on the list any more (ticked off) is never added again.
 * - What the user wrote in the note stays, only the offer parts are replaced.
 */
class OfferBring {
    /**
     * @param {object} o options
     * @param {string} o.base id of the list channel, for example "bring.0.<list id>"
     * @param {{ getState: (id: string) => Promise<{ val: unknown, ts?: number } | null>, exists: (id: string) => Promise<boolean>, setState: (id: string, val: string) => Promise<void>, sleep: (ms: number) => Promise<void>, now?: () => number }} o.io access to the data points
     * @param {(level: string, msg: string) => void} o.log logger
     * @param {Record<string, object>} o.ledger what ShelfMate has put on the list (is saved by saveLedger)
     * @param {() => Promise<void>} o.saveLedger saves the ledger
     * @param {boolean} [o.images] take over the offer picture
     * @param {(name: string, url: string) => Promise<{ command: object, cleanup: () => Promise<void> }>} o.prepareImage picture for Bring!
     * @param {() => Promise<void>} [o.idle] waits until other writes to the list are done
     */
    constructor(o) {
        this.o = o;
        this.io = o.io;
        this.now = o.io.now || Date.now;
        const b = o.base;
        this.ids = {
            content: `${b}.contentWithAttributes`,
            save: `${b}.saveItem`,
            result: `${b}.saveItemLastResult`,
            image: `${b}.saveItemImage`,
            imageResult: `${b}.imageLastResult`,
        };
        this.chain = Promise.resolve();
        this.seq = 0;
        this.supportedCache = null;
    }

    /**
     * @returns {Promise<boolean>} true when the data points for JSON items
     */
    async supported() {
        if (this.supportedCache === null) {
            this.supportedCache = (await this.io.exists(this.ids.result)) && (await this.io.exists(this.ids.content));
        }
        return this.supportedCache;
    }

    /**
     * @returns {Promise<object[] | null>} items of the list, null when the list cannot be read
     */
    async items() {
        const s = await this.io.getState(this.ids.content);
        try {
            const a = JSON.parse(String(s && s.val));
            return Array.isArray(a) ? a : null;
        } catch {
            return null;
        }
    }

    /**
     * @param {object[]} items list
     * @param {string} name item name
     * @returns {object[]} items with this name
     */
    find(items, name) {
        const k = norm(name);
        return items.filter(x => norm(x && (x.name || x.itemId)) === k);
    }

    /**
     * @param {object} it item of the list
     * @returns {string} note of the item
     */
    spec(it) {
        return String((it && (it.specification ?? it.spec ?? (it.details && it.details.specification))) || '').trim();
    }

    /**
     * @param {object} it item of the list
     * @returns {string} link of the picture
     */
    pic(it) {
        return (
            [it && it.imageUrl, it && it.details && it.details.imageUrl, it && it.detail && it.detail.imageUrl].find(
                x => typeof x === 'string' && x.startsWith('https://'),
            ) || ''
        );
    }

    /**
     * Writes an item and waits for the answer of the adapter.
     *
     * @param {string} name item name
     * @param {string} note note
     * @param {Record<string, boolean>} flags labels that are set (urgent, discounted)
     */
    async save(name, note, flags) {
        const requestId = `ShelfMate-${this.now()}-${++this.seq}`;
        await this.io.setState(this.ids.save, JSON.stringify({ name, specification: note, ...flags, requestId }));
        const until = this.now() + SAVE_TIMEOUT_MS;
        while (this.now() < until) {
            const s = await this.io.getState(this.ids.result);
            let r = null;
            try {
                r = JSON.parse(String(s && s.val));
            } catch {
                // not an answer yet
            }
            if (r && r.requestId === requestId) {
                if (r.ok !== true) {
                    throw new Error(`Bring! saveItem: ${r.error || 'unknown error'}`);
                }
                return;
            }
            await this.io.sleep(400);
        }
        throw new Error(`Bring! did not answer for "${name}"`);
    }

    /**
     * @param {string} name item name
     * @returns {Promise<object | null>} the item as soon as it is on the list
     */
    async waitItem(name) {
        const until = this.now() + ITEM_VISIBLE_MS;
        while (this.now() < until) {
            const items = await this.items();
            const m = items ? this.find(items, name) : [];
            if (m.length === 1) {
                return m[0];
            }
            await this.io.sleep(650);
        }
        return null;
    }

    /**
     * The picture belongs to the offer the note shows first. The offers of the other shop follow as a fallback.
     *
     * @param {object[]} offers offers of the item
     * @param {string} today YYYY-MM-DD
     * @returns {{ shop: string, url: string, product: string }[]} pictures to try, the lead offer first
     */
    candidates(offers, today) {
        const list = (offers || []).filter(o => o && !(o.until && today && String(o.until) < today));
        const out = [];
        const seen = new Set();
        const skipped = [];
        for (const o of offerParts(list, today).shown) {
            const shop = shopOf(o.store);
            const url = imageUrl(o.image, shop);
            if (url && !seen.has(url)) {
                seen.add(url);
                out.push({ shop, url, product: o.product });
            } else if (!url) {
                skipped.push(`${shop}: ${o.image ? String(o.image).slice(0, 90) : 'no picture link'}`);
            }
        }
        out.skipped = skipped;
        return out;
    }

    /**
     * Logs a message once per kind until the next restart, so a skipped picture is visible without flooding the log.
     *
     * @param {string} key kind of message
     * @param {string} msg message
     */
    once(key, msg) {
        this.said = this.said || new Set();
        if (!this.said.has(key)) {
            this.said.add(key);
            this.o.log('info', msg);
        }
    }

    /**
     * Puts the offer picture on the item unless it was done before and the picture is still there.
     *
     * @param {string} name item name
     * @param {object} item the item as it is on the list now
     * @param {{ shop: string, url: string, product: string }[]} cands pictures to try
     * @param {{ count: number }} counter number of pictures of this run
     */
    async attachImage(name, item, cands, counter) {
        if (!this.o.images) {
            this.once('off', 'Bring: offer pictures are switched off in the settings');
            return;
        }
        if (counter.count >= MAX_IMAGES_PER_RUN) {
            return;
        }
        if (!cands.length) {
            this.once(
                `none|${norm(name)}`,
                `Bring: no usable offer picture for "${name}" (${(cands.skipped || []).join('; ') || 'no offer'})`,
            );
            return;
        }
        if (!(await this.io.exists(this.ids.image)) || !(await this.io.exists(this.ids.imageResult))) {
            this.once('points', 'Bring: no picture data points (saveItemImage, imageLastResult)');
            return;
        }
        const entry = this.o.ledger[norm(name)] || (this.o.ledger[norm(name)] = { name });
        const have = this.pic(item);
        for (const c of cands) {
            const key = `${c.shop}|${c.url}`;
            const proof = entry.image;
            if (proof && proof.key === key && proof.bringUrl && have === proof.bringUrl) {
                this.once(`have|${norm(name)}|${key}`, `Bring: "${name}" already has the picture of "${c.product}"`);
                return;
            }
            counter.count++;
            const started = this.now();
            let prepared = null;
            try {
                prepared = await this.o.prepareImage(name, c.url);
                await this.io.setState(this.ids.image, JSON.stringify(prepared.command));
                const until = this.now() + IMAGE_TIMEOUT_MS;
                let result = null;
                while (this.now() < until && !result) {
                    const s = await this.io.getState(this.ids.imageResult);
                    let v = null;
                    try {
                        v = JSON.parse(String(s && s.val));
                    } catch {
                        // not an answer yet
                    }
                    if (v && v.name === name && v.timestamp && Date.parse(v.timestamp) >= started - 1000) {
                        result = v;
                    } else {
                        await this.io.sleep(650);
                    }
                }
                if (!result) {
                    throw new Error('no answer from Bring!');
                }
                if (
                    result.ok !== true ||
                    result.status !== 'verified' ||
                    !(result.imageCheck && result.imageCheck.ok)
                ) {
                    throw new Error(`picture not verified: ${JSON.stringify(result).slice(0, 200)}`);
                }
                entry.image = { key, bringUrl: String(result.imageUrl || ''), at: new Date(this.now()).toISOString() };
                await this.o.saveLedger();
                this.o.log('info', `Bring: picture of "${c.product}" put on "${name}"`);
                return;
            } catch (e) {
                this.o.log('warn', `Bring: picture for "${name}" (${c.shop}): ${e.message}`);
            } finally {
                if (prepared) {
                    await prepared.cleanup().catch(() => {});
                }
            }
        }
    }

    /**
     * @param {object} deal short Thursday offer or null
     * @returns {string} identifies the offer
     */
    campaign(deal) {
        return deal ? [deal.store, deal.product, deal.from, deal.until, deal.price].join('|') : '';
    }

    /**
     * Writes the item and updates the labels. The core of put and refresh.
     *
     * @param {string} name item name
     * @param {object | null} existing the item as it is on the list now
     * @param {string[]} personal notes of the products
     * @param {object[]} offers offers of the products
     * @param {string} today YYYY-MM-DD
     * @returns {Promise<'created' | 'updated' | 'unchanged'>} what was done
     */
    async write(name, existing, personal, offers, today) {
        const key = norm(name);
        const entry = this.o.ledger[key] || (this.o.ledger[key] = { name });
        entry.name = name;
        const r = composeNote(this.spec(existing), personal, offers, today);
        const flags = {};
        if ((existing && existing.discounted === true) || r.discounted) {
            flags.discounted = true;
        }
        if (existing && existing.convenient === true) {
            flags.convenient = true;
        }
        const camp = this.campaign(r.deal);
        const prev = entry.urgent;
        const sameCampaign = Boolean(prev && camp && prev.campaign === camp);
        // the user took the label away: do not set it again for the same offer
        const removed = Boolean(existing && sameCampaign && prev.managed && existing.urgent !== true);
        if ((existing && existing.urgent === true) || (r.deal && !removed && !(sameCampaign && prev.muted))) {
            flags.urgent = true;
        }
        const changed =
            !existing ||
            this.spec(existing) !== r.note ||
            (flags.urgent && existing.urgent !== true) ||
            (flags.discounted && existing.discounted !== true);
        if (!changed) {
            return 'unchanged';
        }
        await this.save(name, r.note, flags);
        if (r.deal && flags.urgent && !(existing && existing.urgent === true)) {
            // "pending": set for an offer that starts later, the label goes away when the day is reached
            entry.urgent = {
                campaign: camp,
                from: r.deal.from,
                until: r.deal.until,
                managed: true,
                pending: String(r.deal.from) > today,
            };
        } else if (removed) {
            entry.urgent = { campaign: camp, until: prev.until, managed: false, muted: true };
        }
        await this.o.saveLedger();
        return existing ? 'updated' : 'created';
    }

    /**
     * Puts a product on the list (the user tapped the cart). Without an item on the list it is created.
     *
     * @param {{ name: string, personal: string[], offers: object[], today: string }} p item
     * @returns {Promise<{ ok: boolean, action?: string, error?: string }>} result
     */
    put(p) {
        const run = this.chain.then(() => this.putNow(p));
        // the picture takes seconds: the answer does not wait for it, but the next write waits for it
        this.chain = run
            .then(r => (r.image ? r.image() : undefined))
            .catch(e => this.o.log('warn', `Bring: picture failed: ${e && e.message}`));
        return run.then(({ image: _image, ...r }) => r);
    }

    /**
     * @param {{ name: string, personal: string[], offers: object[], today: string, listed?: boolean, shops?: string[], products?: string[] }} p item, shops: the markets the user chose (the updates keep to them), listed: one offer was chosen (only this offer, no updates with others)
     * @returns {Promise<{ ok: boolean, action?: string, error?: string, image?: () => Promise<void> }>} result
     */
    async putNow(p) {
        if (this.o.idle) {
            await this.o.idle();
        }
        const items = await this.items();
        if (!items) {
            return { ok: false, error: 'The Bring! list cannot be read' };
        }
        const m = this.find(items, p.name);
        if (m.length > 1) {
            return { ok: false, error: `"${p.name}" is on the Bring! list more than once` };
        }
        let offers = p.offers;
        {
            const entry = this.o.ledger[norm(p.name)] || (this.o.ledger[norm(p.name)] = { name: p.name });
            const shops = cleanShops(p.shops);
            if (!m[0]) {
                // the item is not on the list (any more): nothing of an earlier time counts
                for (const k of ['listed', 'excluded', 'only', 'products', 'shops', 'urgent']) {
                    delete entry[k];
                }
            }
            if (p.listed && entry.products && entry.products.length) {
                // the item is on the list with its products: the offer joins them, the products stay
                entry.excluded = (entry.excluded || []).filter(x => !(p.offers || []).some(o => shortKey(o) === x));
                if (!entry.excluded.length) {
                    delete entry.excluded;
                }
            } else if (p.listed) {
                // one offer was chosen: exactly this offer goes on the list, the updates add no others
                entry.only = { personal: p.personal };
                delete entry.shops;
                delete entry.products;
                delete entry.excluded;
            } else {
                delete entry.only;
                delete entry.excluded;
                // the products that were tapped: the updates take the offers and notes of these only
                const ids = Array.isArray(p.products) ? p.products.filter(x => typeof x === 'string' && x) : [];
                if (ids.length) {
                    entry.products = [...new Set([...(entry.products || []), ...ids])].slice(0, 30);
                } else {
                    delete entry.products;
                }
                if (shops.length) {
                    entry.shops = shops;
                } else {
                    delete entry.shops;
                }
            }
        }
        if (p.listed) {
            // an offer from the list of all offers belongs to no product: ShelfMate remembers it for the updates
            const entry = this.o.ledger[norm(p.name)] || (this.o.ledger[norm(p.name)] = { name: p.name });
            entry.listed = mergeOffers(p.offers, entry.listed, p.today).slice(0, MAX_LISTED);
            offers =
                entry.products && entry.products.length
                    ? mergeOffers(without(p.base, entry.excluded), entry.listed, p.today)
                    : entry.listed;
        }
        const action = await this.write(p.name, m[0] || null, p.personal, offers, p.today);
        const image = async () => {
            const item = (await this.waitItem(p.name)) || m[0];
            if (item) {
                await this.attachImage(p.name, item, this.candidates(offers, p.today), { count: 0 });
            }
        };
        return { ok: true, action, image };
    }

    /**
     * The user takes one offer from the list again. What the other offers and products put on the item stays.
     *
     * @param {{ name: string, personal: string[], offer: object, base?: object[], today: string }} p the offer and the item it was put on
     * @returns {Promise<{ ok: boolean, action?: 'part' | 'all', error?: string }>} part: the note was cut back, all: nothing of the item is left, the caller takes it from the list
     */
    takeOffer(p) {
        const run = this.chain.then(() => this.takeOfferNow(p));
        this.chain = run.catch(() => {});
        return run;
    }

    /**
     * @param {{ name: string, personal: string[], offer: object, base?: object[], today: string }} p the offer and the item
     * @returns {Promise<{ ok: boolean, action?: 'part' | 'all', error?: string }>} result
     */
    async takeOfferNow(p) {
        if (this.o.idle) {
            await this.o.idle();
        }
        const items = await this.items();
        if (!items) {
            return { ok: false, error: 'The Bring! list cannot be read' };
        }
        const m = this.find(items, p.name);
        if (m.length !== 1) {
            return { ok: true, action: 'all' };
        }
        const existing = m[0];
        const entry = this.o.ledger[norm(p.name)];
        if (entry && entry.products && entry.products.length) {
            // the item is there for its products: this offer is left out, the updates keep it out
            const key = shortKey(p.offer);
            const own = (entry.listed || []).filter(o => shortKey(o) !== key);
            const excluded = [...new Set([...(entry.excluded || []), key])].slice(-100);
            const offers = mergeOffers(without(p.base, excluded), own, p.today);
            if (!offers.length) {
                return { ok: true, action: 'all' };
            }
            const kept = stripOffer(this.spec(existing), p.personal || [], p.offer && p.offer.brand);
            const out = composeNote(kept.note, [], offers, p.today);
            entry.listed = own;
            entry.excluded = excluded;
            await this.o.saveLedger();
            if (out.note !== this.spec(existing)) {
                const keepUrgent = existing.urgent === true && !(entry.urgent && entry.urgent.managed && !out.deal);
                await this.save(p.name, out.note, {
                    ...(out.discounted ? { discounted: true } : {}),
                    ...(existing.convenient === true ? { convenient: true } : {}),
                    ...(keepUrgent ? { urgent: true } : {}),
                });
            }
            return { ok: true, action: 'part' };
        }
        // an item of single offers has no other offers: nothing comes back from the products
        const base = explicitEntry(entry) ? [] : p.base;
        const mine = offerKey(p.offer);
        const before = (entry && entry.listed) || [];
        const listed = before.filter(o => offerKey(o) !== mine);
        const cut = stripOffer(this.spec(existing), p.personal, p.offer && p.offer.brand);
        if (!cut.removed && listed.length === before.length) {
            // nothing of this offer is on the item (it counted as the same product): the item goes as a whole
            return { ok: true, action: 'all' };
        }
        if (!cut.note && !listed.length) {
            return { ok: true, action: 'all' };
        }
        const offers = mergeOffers(base, listed, p.today);
        const r = composeNote(cut.note, [], offers, p.today);
        if (entry) {
            entry.listed = listed;
            await this.o.saveLedger();
        }
        if (r.note !== this.spec(existing)) {
            const keepUrgent = existing.urgent === true && !(entry && entry.urgent && entry.urgent.managed && !r.deal);
            await this.save(p.name, r.note, {
                ...(r.discounted || (existing.discounted === true && !offers.length) ? { discounted: true } : {}),
                ...(existing.convenient === true ? { convenient: true } : {}),
                ...(keepUrgent ? { urgent: true } : {}),
            });
        }
        return { ok: true, action: 'part' };
    }

    /**
     * The user takes one product from the list again. The other products that were put on the same item stay on it.
     *
     * @param {{ name: string, productId: string, personal: string[], base: object[], today: string }} p the item, the product, the notes of the products that stay and their offers
     * @returns {Promise<{ ok: boolean, action?: 'part' | 'all', error?: string }>} part: the note was cut back, all: nothing is left, the caller takes the item from the list
     */
    takeProduct(p) {
        const run = this.chain.then(() => this.takeProductNow(p));
        this.chain = run.catch(() => {});
        return run;
    }

    /**
     * @param {{ name: string, productId: string, personal: string[], base: object[], today: string, removedNotes?: string[] }} p see takeProduct
     * @returns {Promise<{ ok: boolean, action?: 'part' | 'all', error?: string }>} result
     */
    async takeProductNow(p) {
        const entry = this.o.ledger[norm(p.name)];
        const rest = ((entry && entry.products) || []).filter(x => x !== p.productId);
        if (!entry || !(entry.products || []).includes(p.productId) || !rest.length) {
            return { ok: true, action: 'all' };
        }
        if (this.o.idle) {
            await this.o.idle();
        }
        const items = await this.items();
        if (!items) {
            return { ok: false, error: 'The Bring! list cannot be read' };
        }
        const m = this.find(items, p.name);
        if (m.length !== 1) {
            return { ok: true, action: 'all' };
        }
        const existing = m[0];
        const cut = stripOffer(this.spec(existing), p.removedNotes || [], '');
        const offers = mergeOffers(without(p.base, entry.excluded), entry.listed || [], p.today);
        const r = composeNote(cut.note, p.personal, offers, p.today);
        entry.products = rest;
        await this.o.saveLedger();
        if (r.note !== this.spec(existing)) {
            const keepUrgent = existing.urgent === true && !(entry.urgent && entry.urgent.managed && !r.deal);
            await this.save(p.name, r.note, {
                ...(r.discounted || (existing.discounted === true && !offers.length) ? { discounted: true } : {}),
                ...(existing.convenient === true ? { convenient: true } : {}),
                ...(keepUrgent ? { urgent: true } : {}),
            });
        }
        return { ok: true, action: 'part' };
    }

    /**
     * Brings the notes of the items on the list up to date. Items that are not on the list are not added, the
     * ledger forgets them. A label "urgent" that was set for an offer that has ended is taken away.
     *
     * @param {(name: string, ids?: string[]) => { personal: string[], offers: object[] } | null} describe offers and notes of an item
     * @param {string} today YYYY-MM-DD
     * @returns {Promise<{ updated: string[], dropped: string[] }>} result
     */
    refresh(describe, today) {
        const run = this.chain.then(() => this.refreshNow(describe, today));
        this.chain = run.catch(() => {});
        return run;
    }

    /**
     * @param {(name: string, ids?: string[]) => { personal: string[], offers: object[] } | null} describe offers and notes of an item
     * @param {string} today YYYY-MM-DD
     * @returns {Promise<{ updated: string[], dropped: string[] }>} result
     */
    async refreshNow(describe, today) {
        const out = { updated: [], dropped: [] };
        const keys = Object.keys(this.o.ledger);
        if (!keys.length) {
            return out;
        }
        if (this.o.idle) {
            await this.o.idle();
        }
        const items = await this.items();
        if (!items) {
            return out;
        }
        const counter = { count: 0 };
        for (const key of keys) {
            const entry = this.o.ledger[key];
            const m = this.find(items, entry.name);
            if (m.length !== 1) {
                // ticked off or removed: never put it back
                if (!m.length) {
                    delete this.o.ledger[key];
                    out.dropped.push(entry.name);
                }
                continue;
            }
            const listed = (entry.listed || []).filter(o => !(o.until && o.until < today));
            if (entry.listed && listed.length !== entry.listed.length) {
                entry.listed = listed;
            }
            const found = explicitEntry(entry) ? null : describe(entry.name, entry.products);
            if (found && entry.shops && entry.shops.length) {
                found.offers = byShops(found.offers, entry.shops);
            }
            if (found && entry.excluded && entry.excluded.length) {
                found.offers = without(found.offers, entry.excluded);
            }
            const d = explicitEntry(entry)
                ? { personal: (entry.only && entry.only.personal) || [], offers: [] }
                : found || (listed.length ? { personal: [], offers: [] } : null);
            if (!d) {
                continue;
            }
            d.offers = mergeOffers(d.offers, listed, today);
            try {
                let item = m[0];
                const action = await this.write(entry.name, item, d.personal, d.offers, today);
                if (action !== 'unchanged') {
                    item = (await this.waitItem(entry.name)) || item;
                    out.updated.push(entry.name);
                }
                const up = this.o.ledger[key] && this.o.ledger[key].urgent;
                const ended = Boolean(up && up.until && up.until < today);
                // the label was set for a later offer: it goes away on the day the offer starts
                const start = up ? up.from || String(up.campaign || '').split('|')[2] || '' : '';
                const started = Boolean(
                    up && up.pending !== false && /^\d{4}-\d\d-\d\d$/.test(start) && start <= today,
                );
                if (up && up.managed && (ended || started) && item.urgent === true) {
                    await this.save(entry.name, this.spec(item), {
                        urgent: false,
                        ...(item.discounted ? { discounted: true } : {}),
                    });
                    // a running offer must not get the label again, the entry stays until the offer is over
                    if (ended) {
                        delete this.o.ledger[key].urgent;
                    } else {
                        this.o.ledger[key].urgent = { ...up, managed: false, muted: true, pending: false };
                    }
                } else if (ended) {
                    delete this.o.ledger[key].urgent;
                }
                await this.attachImage(entry.name, item, this.candidates(d.offers, today), counter);
            } catch (e) {
                this.o.log('warn', `Bring: update of "${entry.name}" failed: ${e.message}`);
            }
        }
        await this.o.saveLedger();
        return out;
    }

    /**
     * The user took the item from the list in the app: ShelfMate forgets it.
     *
     * @param {string} name item name
     */
    async forget(name) {
        if (this.o.ledger[norm(name)]) {
            delete this.o.ledger[norm(name)];
            await this.o.saveLedger();
        }
    }
}

/**
 * @param {unknown} shops names of markets
 * @returns {string[]} the names, trimmed, without doubles (at most 30)
 */
function cleanShops(shops) {
    const out = [];
    for (const x of Array.isArray(shops) ? shops : []) {
        const t = typeof x === 'string' ? x.trim().slice(0, 60) : '';
        if (t && !out.some(y => norm(y) === norm(t)) && out.length < 30) {
            out.push(t);
        }
    }
    return out;
}

/**
 * @param {{ store?: string }[]} offers offers
 * @param {string[]} shops the markets that were chosen, none = all
 * @returns {object[]} the offers of these markets
 */
function byShops(offers, shops) {
    const set = new Set(cleanShops(shops).map(x => norm(x)));
    return set.size ? offers.filter(o => set.has(norm(o.store || ''))) : offers;
}

module.exports = { OfferBring, mergeOffers, stripOffer, byShops, cleanShops, shortKey, explicitEntry };
