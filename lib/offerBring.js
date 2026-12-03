'use strict';

const { composeNote, offerParts, norm, shopOf } = require('./offerNote');
const { imageUrl, prepare } = require('./offerImage');

const SAVE_TIMEOUT_MS = 60000;
const ITEM_VISIBLE_MS = 15000;
const IMAGE_TIMEOUT_MS = 45000;
const MAX_IMAGES_PER_RUN = 10;

/**
 * Writes items with the offer note (and the offer picture) to a Bring! list. It uses the data points of the
 * Bring! adapter that take the whole item as JSON (saveItem with a requestId, saveItemLastResult, saveItemImage,
 * imageLastResult, contentWithAttributes), the same as the former BringManager script.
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
     * @param {string} [o.imageDir] folder for pictures that were made smaller
     * @param {(name: string, url: string) => Promise<{ command: object, cleanup: () => Promise<void> }>} [o.prepareImage] picture for Bring!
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
     * @returns {Promise<boolean>} true when the Bring! adapter has the data points for JSON items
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
            this.once(
                'points',
                'Bring: the Bring! adapter has no picture data points (saveItemImage, imageLastResult)',
            );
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
                prepared = await (this.o.prepareImage || ((n, u) => prepare(n, u, this.o.imageDir)))(name, c.url);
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
                    throw new Error('no answer of the Bring! adapter');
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
            entry.urgent = { campaign: camp, until: r.deal.until, managed: true };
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
     * @param {{ name: string, personal: string[], offers: object[], today: string }} p item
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
        const action = await this.write(p.name, m[0] || null, p.personal, p.offers, p.today);
        const image = async () => {
            const item = (await this.waitItem(p.name)) || m[0];
            if (item) {
                await this.attachImage(p.name, item, this.candidates(p.offers, p.today), { count: 0 });
            }
        };
        return { ok: true, action, image };
    }

    /**
     * Brings the notes of the items on the list up to date. Items that are not on the list are not added, the
     * ledger forgets them. A label "urgent" that was set for an offer that has ended is taken away.
     *
     * @param {(name: string) => { personal: string[], offers: object[] } | null} describe offers and notes of an item
     * @param {string} today YYYY-MM-DD
     * @returns {Promise<{ updated: string[], dropped: string[] }>} result
     */
    refresh(describe, today) {
        const run = this.chain.then(() => this.refreshNow(describe, today));
        this.chain = run.catch(() => {});
        return run;
    }

    /**
     * @param {(name: string) => { personal: string[], offers: object[] } | null} describe offers and notes of an item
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
            const d = describe(entry.name);
            if (!d) {
                continue;
            }
            try {
                let item = m[0];
                const action = await this.write(entry.name, item, d.personal, d.offers, today);
                if (action !== 'unchanged') {
                    item = (await this.waitItem(entry.name)) || item;
                    out.updated.push(entry.name);
                }
                const up = this.o.ledger[key] && this.o.ledger[key].urgent;
                if (up && up.managed && up.until && up.until < today && item.urgent === true) {
                    await this.save(entry.name, this.spec(item), {
                        urgent: false,
                        ...(item.discounted ? { discounted: true } : {}),
                    });
                    delete this.o.ledger[key].urgent;
                } else if (up && up.until && up.until < today) {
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

module.exports = { OfferBring };
