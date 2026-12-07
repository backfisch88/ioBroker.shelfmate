'use strict';

const { listName } = require('./core');
const { BringSpecial } = require('./bringSpecial');
const { BringDirect } = require('./bringDirect');

/**
 * Shopping list connector. Mode "off" does nothing, mode "script" writes the item name to any
 * foreign state (for example a script or another adapter) and optionally reads the list from another
 * state, mode "bringDirect" talks to Bring! itself (e-mail and password) and, when "add up quantities" is on,
 * merges quantities into the note of an item that is already on the list.
 */
class Shopping {
    /**
     * @param {ioBroker.Adapter} adapter the adapter
     */
    constructor(adapter) {
        this.adapter = adapter;
        const c = adapter.config;
        const mode = c.shoppingMode === 'datapoint' ? 'script' : c.shoppingMode;
        if (mode === 'bring' || mode === 'bringSpecial') {
            adapter.log.warn(
                'The shopping list modes "Bring! adapter" and "Bring Spezial" are gone - choose "Bring! directly" or "Script" in the settings',
            );
        }
        this.mode = ['script', 'bringDirect'].includes(mode) ? mode : 'off';
        this.special = null;
        this.direct = null;
        this.sleepers = new Set();
        this.addId = '';
        this.removeId = '';
        this.removeOnRestock = !!c.removeOnRestock;
        this.removeOnUncheck = c.removeOnUncheck !== false;
        this.contentId = '';
        this.listBase = '';
        if (this.mode === 'script') {
            this.addId = String(c.shoppingAddItemId || '').trim();
            this.contentId = String(c.shoppingContentId || '').trim();
            this.removeId = String(c.shoppingRemoveItemId || '').trim();
        }
        if (this.mode === 'bringDirect') {
            // the list of Bring! is not a data point of ioBroker: these ids only name it
            this.listBase = 'bringDirect.list';
            this.addId = `${this.listBase}.saveItem`;
            this.contentId = `${this.listBase}.contentWithAttributes`;
            this.removeId = `${this.listBase}.removeItem`;
            this.direct = new BringDirect({
                mail: String(c.bringMail || '').trim(),
                password: String(c.bringPassword || ''),
                list: String(c.bringDirectList || '').trim(),
                log: (level, msg) => adapter.log[level](msg),
                setTimer: (fn, ms) => adapter.setTimeout(fn, ms),
                clearTimer: h => adapter.clearTimeout(h),
                sleep: ms => this.sleep(ms),
            });
        }
        if (this.mode !== 'off' && !this.addId) {
            adapter.log.warn(
                'Shopping list mode is enabled but no target state is configured - shopping list disabled',
            );
            this.mode = 'off';
        }
        if (this.direct && c.bringMerge !== false) {
            // every write is read back and verified, so the list is always current: nothing to wait for
            this.special = new BringSpecial({
                read: async () => ({ items: await this.content(), ts: Number.MAX_SAFE_INTEGER }),
                save: text => this.direct.enqueue(() => this.direct.saveText(text.replace(/%2B/gi, '+'))),
                log: (level, msg) => adapter.log[level](msg),
                sleep: ms => this.sleep(ms),
            });
        }
    }

    /**
     * Sleep that ends early when the shopping list connector is stopped.
     *
     * @param {number} ms milliseconds
     */
    sleep(ms) {
        return new Promise(resolve => {
            const entry = { resolve, handle: null };
            entry.handle = this.adapter.setTimeout(() => {
                this.sleepers.delete(entry);
                resolve();
            }, ms);
            this.sleepers.add(entry);
        });
    }

    /**
     * Stop waiting work.
     */
    stop() {
        this.special?.stop();
        this.direct?.stop();
        for (const entry of this.sleepers) {
            this.adapter.clearTimeout(entry.handle);
            entry.resolve();
        }
        this.sleepers.clear();
    }

    /**
     * @returns {string[]} foreign state ids that must be subscribed
     */
    subscriptions() {
        return this.contentId && !this.direct ? [this.contentId] : [];
    }

    /**
     * Mode "bringDirect": starts reading the list of Bring!.
     *
     * @param {(items: object[]) => void} onChange called when the list has changed
     */
    start(onChange) {
        if (this.direct) {
            this.direct.o.onChange = onChange;
            this.direct.start().catch(() => {});
        }
    }

    /**
     * Current list content as stored by the source (Bring! JSON array of objects with a name).
     */
    async content() {
        if (this.direct) {
            try {
                return await this.direct.itemsNow();
            } catch (e) {
                this.adapter.log.warn(`Bring!: ${e.message}`);
                return this.direct.items();
            }
        }
        if (!this.contentId) {
            return [];
        }
        const state = await this.adapter.getForeignStateAsync(this.contentId);
        try {
            const arr = JSON.parse(String(state?.val ?? '[]'));
            return Array.isArray(arr) ? arr : [];
        } catch {
            return [];
        }
    }

    /**
     * Find the list entry for one of the names. Without a readable list (script mode without a list state)
     * the first name is used as it is.
     *
     * @param {string[]} names candidate names
     * @returns {Promise<{name: string} | null>} entry or null
     */
    async findItem(names) {
        const wanted = names.map(n => listName(n).toLowerCase()).filter(Boolean);
        if (!wanted.length) {
            return null;
        }
        if (!this.contentId) {
            return { name: listName(names[0]) };
        }
        const items = await this.content();
        return items.find(x => wanted.includes(listName(x && x.name).toLowerCase())) || null;
    }

    /**
     * Remove an item from the shopping list after the stock was refilled (only if enabled and the item is on the list).
     *
     * @param {string} rawName item name
     * @returns {Promise<boolean>} true when a removal was requested
     */
    async remove(rawName) {
        if (!this.removeOnRestock || !this.removeId) {
            return false;
        }
        const item = await this.findItem([rawName]);
        if (!item) {
            return false;
        }
        this.special?.forget(item.name);
        await this.takeOff(item.name);
        return true;
    }

    /**
     * Remove an item on request of the user (tap in the app). Needs a remove target (Bring! directly, or script mode with a remove state).
     *
     * @param {string[]} names candidate names, the first one found on the list is removed
     * @returns {Promise<{ok: boolean, removed: boolean}>} result
     */
    async removeNow(names) {
        if (!this.removeId || !this.removeOnUncheck) {
            return { ok: true, removed: false };
        }
        const item = await this.findItem(names);
        if (!item) {
            return { ok: true, removed: false };
        }
        this.special?.forget(item.name);
        await this.takeOff(item.name);
        return { ok: true, removed: true };
    }

    /**
     * Takes an item from the list.
     *
     * @param {string} name name of the item as it is on the list
     */
    async takeOff(name) {
        if (this.direct) {
            await this.direct.enqueue(() => this.direct.remove(name));
            return;
        }
        await this.adapter.setForeignStateAsync(this.removeId, { val: String(name), ack: false });
    }

    /**
     * Add an item unless it is already on the list.
     *
     * @param {string} rawName item name
     * @param {{ note?: string, labels?: { discounted?: boolean, urgent?: boolean }, offers?: object[], image?: string }} [extra] what a script gets besides the text: the full note, the labels, the offers and the picture link
     * @returns {Promise<{ok: boolean, added?: boolean, name?: string, error?: string}>} result
     */
    async add(rawName, extra) {
        const [first, ...rest] = String(rawName ?? '').split(/,(?!\d)/);
        const name = listName(first);
        if (!name) {
            return { ok: false, error: 'Empty name' };
        }
        if (this.mode === 'off') {
            return { ok: false, error: 'Shopping list is disabled in the adapter settings' };
        }
        if (this.special) {
            // "Cherrytomaten, bunt, 500g": the parts after the name are merged into the specification
            this.special.enqueue([name, ...rest.map(x => x.trim()).filter(Boolean)].join(', '));
            return { ok: true, added: true, name };
        }
        const spec = rest.map(x => x.trim()).filter(Boolean);
        if (
            this.mode === 'script' &&
            spec.length &&
            (this.adapter.config.shoppingQuantity || this.adapter.config.scriptNotes)
        ) {
            // the script receives "Name, amount" or "Name, note" every time and adds the amounts up itself
            await this.adapter.setForeignStateAsync(this.addId, { val: [name, ...spec].join(', '), ack: false });
            await this.publishItem(name, spec, extra);
            return { ok: true, added: true, name };
        }
        const wanted = name.toLowerCase();
        const existing = (await this.content()).some(x => listName(x && x.name).toLowerCase() === wanted);
        if (existing) {
            return { ok: true, added: false, name };
        }
        if (this.direct) {
            // quantities are not added up: the item goes on the list once, with the note it came with
            await this.direct.enqueue(() => this.direct.save({ name, specification: spec.join(', ') }));
            return { ok: true, added: true, name };
        }
        await this.adapter.setForeignStateAsync(this.addId, { val: name, ack: false });
        await this.publishItem(name, spec, extra);
        return { ok: true, added: true, name };
    }

    /**
     * Script mode: the last item as JSON in an own data point, so a script needs no text splitting. Offers add the full note, the labels, the offers and the picture link.
     *
     * @param {string} name item name
     * @param {string[]} spec parts after the name ("2", "500 g")
     * @param {{ note?: string, labels?: object, offers?: object[], image?: string }} [extra] full note, labels, offers and picture link of an offer
     */
    async publishItem(name, spec, extra) {
        if (this.mode !== 'script' || typeof this.adapter.setStateAsync !== 'function') {
            return;
        }
        const text = spec.join(', ');
        const m = /^(\d+(?:[.,]\d+)?)\s*([^\d\s,][^,]*)?$/.exec(spec[0] || '');
        const item = {
            name,
            quantity: m ? Number(m[1].replace(',', '.')) : null,
            unit: m && m[2] ? m[2].trim() : '',
            text,
            ...(extra && extra.note !== undefined ? { note: String(extra.note) } : {}),
            ...(extra && extra.labels ? { labels: extra.labels } : {}),
            ...(extra && extra.offers ? { offers: extra.offers } : {}),
            ...(extra && extra.image ? { image: extra.image } : {}),
        };
        await this.adapter.setStateAsync('shopping.lastItem', { val: JSON.stringify(item), ack: true });
    }
}

module.exports = { Shopping };
