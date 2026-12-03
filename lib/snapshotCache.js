'use strict';

const crypto = require('node:crypto');

/**
 * Keeps the data of the app as text per section (products, inventory, ...), so that a change only has to be
 * serialised and sent for the sections that changed. Uploaded product pictures are not part of the text: the
 * app gets a link ("/api/img/<id>?v=<hash>") and the browser keeps the picture.
 */
class SectionCache {
    /** Creates an empty cache. */
    constructor() {
        this.base = Date.now().toString(36);
        this.n = 0;
        this.sections = new Map();
        this.hashes = new Map();
        this.version = -1;
    }

    /**
     * @param {string} id product id
     * @param {string} image uploaded picture (data URL)
     * @returns {string} link for the app
     */
    imageLink(id, image) {
        let c = this.hashes.get(id);
        if (!c || c.src !== image) {
            c = { src: image, hash: crypto.createHash('md5').update(image).digest('hex').slice(0, 10) };
            this.hashes.set(id, c);
        }
        return `/api/img/${encodeURIComponent(id)}?v=${c.hash}`;
    }

    /**
     * @param {object} products products of the data
     * @returns {object} the same products, pictures replaced by links
     */
    stripImages(products) {
        const out = {};
        const seen = new Set();
        for (const [id, p] of Object.entries(products || {})) {
            seen.add(id);
            out[id] =
                p && typeof p.image === 'string' && p.image.startsWith('data:')
                    ? { ...p, image: this.imageLink(id, p.image) }
                    : p;
        }
        for (const id of this.hashes.keys()) {
            if (!seen.has(id)) {
                this.hashes.delete(id);
            }
        }
        return out;
    }

    /**
     * Serialises the sections of the data again when the data changed since the last call.
     *
     * @param {object} data data of the inventory
     * @param {number} version counter that grows with every change of the data
     */
    refresh(data, version) {
        if (version === this.version) {
            return;
        }
        this.version = version;
        for (const key of Object.keys(data)) {
            const text = JSON.stringify(key === 'products' ? this.stripImages(data.products) : data[key]);
            const old = this.sections.get(key);
            if (!old || old.text !== text) {
                this.n++;
                this.sections.set(key, { text, rev: `${this.base}.${this.n}` });
            }
        }
        for (const key of [...this.sections.keys()]) {
            if (!(key in data)) {
                this.sections.delete(key);
            }
        }
    }

    /**
     * @returns {Record<string, string>} revision of every section
     */
    revs() {
        return Object.fromEntries([...this.sections].map(([k, v]) => [k, v.rev]));
    }

    /**
     * Text of an object that holds the sections that differ from the ones the app has, and all revisions.
     *
     * @param {Record<string, string>} [have] revisions the app has
     * @param {string[]} [extra] already serialised members ("\"config\":{...}") that are always sent
     * @returns {{ text: string, changed: string[] }} JSON text and the names of the sections in it
     */
    parts(have, extra = []) {
        const known = have && typeof have === 'object' ? have : {};
        const changed = [];
        const members = [];
        for (const [key, c] of this.sections) {
            if (known[key] !== c.rev) {
                changed.push(key);
                members.push(`${JSON.stringify(key)}:${c.text}`);
            }
        }
        members.push(...extra, `"rev":${JSON.stringify(this.revs())}`);
        return { text: `{${members.join(',')}}`, changed };
    }

    /**
     * Copy of the data to go back to when a command fails. The uploaded pictures are not copied (they are
     * strings that nobody changes), so this is much cheaper than serialising everything.
     *
     * @param {object} data data of the inventory
     * @returns {{ text: string, images: Map<string, string> }} the copy
     */
    static checkpoint(data) {
        const images = new Map();
        const products = {};
        for (const [id, p] of Object.entries(data.products || {})) {
            if (p && typeof p.image === 'string' && p.image.startsWith('data:')) {
                images.set(id, p.image);
                products[id] = { ...p, image: '' };
            } else {
                products[id] = p;
            }
        }
        return { text: JSON.stringify({ ...data, products }), images };
    }

    /**
     * @param {{ text: string, images: Map<string, string> }} point result of checkpoint
     * @returns {object} the data as it was
     */
    static restore(point) {
        const data = JSON.parse(point.text);
        for (const [id, image] of point.images) {
            if (data.products && data.products[id]) {
                data.products[id].image = image;
            }
        }
        return data;
    }

    /**
     * @param {string} id product id
     * @param {object} products products of the data
     * @returns {Buffer | null} the uploaded picture
     */
    static image(id, products) {
        const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(
            (products && products[id] && products[id].image) || '',
        );
        return m ? Buffer.from(m[1], 'base64') : null;
    }
}

module.exports = { SectionCache };
