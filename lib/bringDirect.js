'use strict';

const API = 'https://api.getbring.com/rest/v2/';
const API_KEY = 'cof4Nc6D8saplXjE3h3HXqHH8m7VU2i1Gs0g85Sp';
const POSITION = { accuracy: '0.0', altitude: '0.0', latitude: '0.0', longitude: '0.0' };
const LABELS = ['discounted', 'urgent', 'convenient'];
const SESSION_MS = 25 * 60 * 1000;
const REQUEST_MS = 20000;
const UPLOAD_MS = 30000;
const MIN_POLL_MS = 10000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * @param {unknown} v name
 * @returns {string} name for comparing
 */
const key = v =>
    String(v ?? '')
        .trim()
        .toLocaleLowerCase('de-DE');

/**
 * Talks to Bring! directly: login, the list with labels and pictures, writing and removing items, item pictures.
 * No other adapter is needed. The calls are the ones of the Bring! app (the same as the Bring! adapter makes).
 *
 * It also offers the list and the commands as data points in the form of the Bring! adapter (see io), so the
 * code that puts offers on the list works with both without a change.
 */
class BringDirect {
    /**
     * @param {object} o options
     * @param {string} o.mail e-mail of the Bring! account
     * @param {string} o.password password of the Bring! account
     * @param {string} [o.list] name or id of the list, empty for the first list
     * @param {(level: string, msg: string) => void} o.log logger
     * @param {typeof fetch} [o.fetch] fetch
     * @param {(ms: number) => Promise<void>} [o.sleep] sleep of the adapter, without it nothing waits
     * @param {() => number} [o.now] clock
     * @param {(fn: () => void, ms: number) => unknown} [o.setTimer] timer of the adapter, without it the list is not polled
     * @param {(handle: unknown) => void} [o.clearTimer] stops a timer
     * @param {(items: object[]) => void} [o.onChange] the list has changed
     * @param {number} [o.pollMs] how often the list is read
     */
    constructor(o) {
        this.o = o;
        this.fetch = o.fetch || fetch;
        this.now = o.now || Date.now;
        this.sleep = o.sleep || (async () => {});
        this.pollMs = Math.max(MIN_POLL_MS, Number(o.pollMs) || 30000);
        this.session = null;
        this.loginPromise = null;
        this.listId = '';
        this.listName = '';
        this.cache = [];
        this.cacheText = '';
        this.updated = 0;
        this.timer = null;
        this.stopped = false;
        this.queue = Promise.resolve();
        this.results = { save: null, image: null };
        this.warned = new Set();
    }

    /**
     * @param {boolean} [force] log in again
     * @returns {Promise<{ headers: Record<string, string>, uuid: string }>} session
     */
    login(force = false) {
        if (!force && this.session && this.now() < this.session.until) {
            return Promise.resolve(this.session);
        }
        if (this.loginPromise) {
            return this.loginPromise;
        }
        const run = (async () => {
            if (!this.o.mail || !this.o.password) {
                throw new Error('Bring! e-mail or password is missing in the settings');
            }
            const res = await this.fetch(`${API}bringauth`, {
                method: 'POST',
                headers: { 'X-BRING-API-KEY': API_KEY },
                body: new URLSearchParams({ email: this.o.mail, password: this.o.password }),
                signal: AbortSignal.timeout(REQUEST_MS),
            });
            if (!res.ok) {
                throw new Error(`Bring! login failed (HTTP ${res.status})`);
            }
            const data = await res.json();
            if (!data || !data.uuid || !data.access_token) {
                throw new Error('Bring! login failed (incomplete answer)');
            }
            const headers = {
                Authorization: `${data.token_type || 'Bearer'} ${data.access_token}`,
                'X-BRING-API-KEY': API_KEY,
                'X-BRING-CLIENT': 'android',
                'X-BRING-APPLICATION': 'bring',
                'X-BRING-COUNTRY': 'DE',
                'X-BRING-USER-UUID': data.uuid,
            };
            if (data.publicUuid) {
                headers['X-BRING-PUBLIC-USER-UUID'] = data.publicUuid;
            }
            this.session = { headers, uuid: data.uuid, until: this.now() + SESSION_MS };
            return this.session;
        })();
        this.loginPromise = run;
        const done = () => {
            if (this.loginPromise === run) {
                this.loginPromise = null;
            }
        };
        run.then(done, done);
        return run;
    }

    /**
     * A call with the session. An expired session is renewed once.
     *
     * @param {string} path path below the API
     * @param {{ method?: string, body?: unknown, json?: boolean, form?: boolean, timeout?: number, headers?: Record<string, string> }} [opt] options
     * @returns {Promise<object | string>} answer as an object, or the text
     */
    async api(path, opt = {}) {
        for (let attempt = 0; attempt < 2; attempt++) {
            const s = await this.login(attempt > 0);
            const headers = { ...s.headers, ...(opt.headers || {}) };
            let body = opt.body;
            if (opt.json) {
                headers['Content-Type'] = 'application/json';
                body = JSON.stringify(opt.body);
            }
            const res = await this.fetch(`${API}${path}`, {
                method: opt.method || 'GET',
                headers,
                body,
                signal: AbortSignal.timeout(opt.timeout || REQUEST_MS),
            });
            if (res.status === 401 && attempt === 0) {
                this.session = null;
                continue;
            }
            if (!res.ok) {
                const text = (await res.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ');
                throw new Error(
                    `Bring! ${opt.method || 'GET'} ${path.split('/')[0]} HTTP ${res.status}${text ? `: ${text}` : ''}`,
                );
            }
            const text = await res.text();
            if (!text) {
                return '';
            }
            try {
                return JSON.parse(text);
            } catch {
                return text;
            }
        }
        throw new Error('Bring! session could not be renewed');
    }

    /**
     * @returns {Promise<{ listUuid: string, name: string }[]>} the lists of the account
     */
    async lists() {
        const s = await this.login();
        const data = await this.api(`bringusers/${encodeURIComponent(s.uuid)}/lists`);
        return Array.isArray(data && data.lists) ? data.lists : [];
    }

    /**
     * Finds the list: the one named in the settings, otherwise the first one.
     *
     * @returns {Promise<string>} id of the list
     */
    async listUuid() {
        if (this.listId) {
            return this.listId;
        }
        const lists = await this.lists();
        const want = key(this.o.list);
        const found =
            (want && lists.find(l => key(l.listUuid) === want || key(l.name) === want)) || (!want && lists[0]);
        if (!found || !found.listUuid) {
            const names = lists.map(l => l.name).join(', ');
            throw new Error(
                want
                    ? `Bring! list "${this.o.list}" not found (lists: ${names || 'none'})`
                    : 'Bring! account has no list',
            );
        }
        this.listId = found.listUuid;
        this.listName = String(found.name || '');
        return this.listId;
    }

    /**
     * @param {object} item item of the list
     * @param {Map<string, object>} byUuid details by id
     * @param {Map<string, object | null>} byName details by name (null when not unique)
     * @returns {object} item in the form of the Bring! adapter
     */
    describe(item, byUuid, byName) {
        const attrs = Array.isArray(item.attributes) ? item.attributes : [];
        const label = (attrs.find(a => a && a.type === 'PURCHASE_CONDITIONS') || {}).content || {};
        const detail = (item.uuid && byUuid.get(item.uuid)) || byName.get(key(item.itemId)) || null;
        return {
            ...item,
            name: item.itemId,
            itemId: item.itemId,
            specification: item.specification || '',
            uuid: item.uuid || null,
            discounted: label.discounted === true,
            urgent: label.urgent === true,
            convenient: label.convenient === true,
            attributes: attrs,
            imageUrl: (detail && detail.imageUrl) || null,
            userIconItemId: (detail && detail.userIconItemId) || null,
            userSectionId: (detail && detail.userSectionId) || null,
            details: detail ? { ...detail } : null,
        };
    }

    /**
     * @returns {Promise<{ purchase: object[], details: object[] }>} the open items and the details (pictures)
     */
    async readRaw() {
        const id = await this.listUuid();
        const list = await this.api(`bringlists/${encodeURIComponent(id)}`);
        if (!list || !list.items || !Array.isArray(list.items.purchase)) {
            throw new Error('Bring! list answer is not as expected');
        }
        let details = [];
        try {
            const d = await this.api(`bringlists/${encodeURIComponent(id)}/details`);
            details = Array.isArray(d) ? d : [];
        } catch (e) {
            this.once('details', `Bring! pictures could not be read: ${e.message}`);
        }
        return { purchase: list.items.purchase, details };
    }

    /**
     * Reads the list and tells when it has changed.
     *
     * @returns {Promise<object[]>} items of the list
     */
    async refresh() {
        const { purchase, details } = await this.readRaw();
        const byUuid = new Map();
        const byName = new Map();
        for (const d of details) {
            if (d && d.uuid) {
                byUuid.set(d.uuid, d);
            }
            if (d && d.itemId) {
                // two details of one name: no picture is guessed
                byName.set(key(d.itemId), byName.has(key(d.itemId)) ? null : d);
            }
        }
        const items = purchase.map(p => this.describe(p, byUuid, byName));
        const text = JSON.stringify(items);
        this.updated = this.now();
        if (text !== this.cacheText) {
            this.cacheText = text;
            this.cache = items;
            if (this.o.onChange) {
                this.o.onChange(items);
            }
        }
        return items;
    }

    /**
     * @returns {object[]} the list as it was read last
     */
    items() {
        return this.cache;
    }

    /**
     * @returns {Promise<object[]>} the list, read now when it was never read
     */
    async itemsNow() {
        if (!this.updated) {
            return this.refresh();
        }
        return this.cache;
    }

    /**
     * Logs a message once per kind.
     *
     * @param {string} k kind
     * @param {string} msg message
     */
    once(k, msg) {
        if (!this.warned.has(k)) {
            this.warned.add(k);
            this.o.log('warn', msg);
        }
    }

    /**
     * Starts reading the list now and then.
     */
    start() {
        this.stopped = false;
        const tick = async () => {
            try {
                await this.refresh();
                this.warned.delete('poll');
            } catch (e) {
                this.once('poll', `Bring!: ${e.message}`);
            }
            if (!this.stopped && this.o.setTimer) {
                this.timer = this.o.setTimer(tick, this.pollMs);
            }
        };
        return tick();
    }

    /**
     * Stops reading the list.
     */
    stop() {
        this.stopped = true;
        if (this.timer) {
            (this.o.clearTimer || clearTimeout)(this.timer);
            this.timer = null;
        }
    }

    /**
     * @param {object[]} changes changes of the list
     */
    async write(changes) {
        const id = await this.listUuid();
        await this.api(`bringlists/${encodeURIComponent(id)}/items`, {
            method: 'PUT',
            json: true,
            body: { changes, sender: '' },
        });
    }

    /**
     * @param {string} name item name
     * @returns {Promise<object[]>} items with this name, read from Bring! now
     */
    async find(name) {
        const { purchase } = await this.readRaw();
        return purchase.filter(p => p.itemId === name);
    }

    /**
     * Writes an item with a note and labels. Labels that are not given stay as they are. The item is read back until
     * Bring! shows what was written.
     *
     * @param {{ name: string, specification?: string, urgent?: boolean, discounted?: boolean, convenient?: boolean }} data item
     */
    async save(data) {
        const name = String(data.name || '').trim();
        if (!name || name.length > 200) {
            throw new Error('Missing or invalid name');
        }
        const hasSpec = Object.prototype.hasOwnProperty.call(data, 'specification');
        const spec = hasSpec ? String(data.specification ?? '') : '';
        if (spec.length > 500) {
            throw new Error('The note is too long (maximum 500 characters)');
        }
        const given = LABELS.filter(k => typeof data[k] === 'boolean');
        const matches = await this.find(name);
        if (matches.length > 1) {
            throw new Error(`"${name}" is on the Bring! list more than once`);
        }
        const before = matches.length
            ? ((matches[0].attributes || []).find(a => a.type === 'PURCHASE_CONDITIONS') || {}).content
            : null;
        const labels = {};
        for (const k of LABELS) {
            labels[k] = typeof data[k] === 'boolean' ? data[k] : Boolean(before && before[k] === true);
        }
        if (!matches.length) {
            await this.write([{ ...POSITION, itemId: name, spec, uuid: null, operation: 'TO_PURCHASE' }]);
        } else if (hasSpec && (matches[0].specification || '') !== spec) {
            await this.write([
                { ...POSITION, itemId: matches[0].itemId, uuid: matches[0].uuid, spec, operation: 'TO_PURCHASE' },
            ]);
        }
        let item = null;
        for (let i = 0; i < 6 && !item; i++) {
            const now = await this.find(name);
            if (now.length > 1) {
                throw new Error(`"${name}" is on the Bring! list more than once`);
            }
            if (now.length === 1 && now[0].uuid && (!hasSpec || (now[0].specification || '') === spec)) {
                item = now[0];
            } else {
                await this.sleep(450);
            }
        }
        if (!item) {
            throw new Error(`"${name}" could not be verified on the Bring! list`);
        }
        if (given.length || (hasSpec && before)) {
            await this.write([
                {
                    ...POSITION,
                    uuid: item.uuid,
                    itemId: item.itemId,
                    spec: item.specification || '',
                    operation: 'ATTRIBUTE_UPDATE',
                    attribute: { type: 'PURCHASE_CONDITIONS', content: labels },
                },
            ]);
            let ok = false;
            for (let i = 0; i < 6 && !ok; i++) {
                const now = await this.find(name);
                const got = ((now[0] && now[0].attributes) || []).find(a => a.type === 'PURCHASE_CONDITIONS');
                const c = (got && got.content) || {};
                ok =
                    now.length === 1 &&
                    LABELS.every(k => (c[k] === true) === labels[k]) &&
                    (!hasSpec || (now[0].specification || '') === spec);
                if (!ok) {
                    await this.sleep(450);
                }
            }
            if (!ok) {
                throw new Error(`The labels of "${name}" could not be verified`);
            }
        }
        await this.refresh().catch(() => {});
    }

    /**
     * Writes an item from a line "Name, note": the part up to the first comma is the name.
     *
     * @param {string} text line
     */
    async saveText(text) {
        const line = String(text ?? '');
        const idx = line.indexOf(',');
        await this.save({
            name: (idx < 0 ? line : line.slice(0, idx)).trim(),
            specification: idx < 0 ? '' : line.slice(idx + 1).trim(),
        });
    }

    /**
     * Takes an item from the list (it goes to the recently used ones, as a tick in the app does).
     *
     * @param {string} name item name
     */
    async remove(name) {
        const id = await this.listUuid();
        await this.api(`bringlists/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: new URLSearchParams({
                purchase: '',
                recently: '',
                specification: '',
                remove: String(name),
                sender: 'null',
            }),
        });
        await this.refresh().catch(() => {});
    }

    /**
     * Puts a picture on an item. A missing item detail is created first.
     *
     * @param {{ name: string, bytes: Buffer, mime?: string, overwrite?: boolean }} p picture
     * @returns {Promise<{ imageUrl: string }>} the address of the picture
     */
    async uploadImage(p) {
        const name = String(p.name || '').trim();
        if (!name || !Buffer.isBuffer(p.bytes) || p.bytes.length < 10 || p.bytes.length > MAX_IMAGE_BYTES) {
            throw new Error('No usable picture');
        }
        const id = await this.listUuid();
        const items = await this.find(name);
        if (items.length !== 1 || !items[0].uuid) {
            throw new Error(`"${name}" is not on the Bring! list exactly once`);
        }
        const detailOf = async () => {
            const d = await this.api(`bringlists/${encodeURIComponent(id)}/details`);
            const m = (Array.isArray(d) ? d : []).filter(x => x && x.itemId === name);
            if (m.length > 1) {
                throw new Error(`"${name}" has several item details`);
            }
            return m[0] || null;
        };
        let detail = await detailOf();
        if (!detail) {
            detail = await this.createDetail(id, name, items[0]);
        }
        if (detail.imageUrl && p.overwrite === false) {
            throw new Error('The item has a picture already');
        }
        const mime = p.mime || (p.bytes[0] === 0x89 ? 'image/png' : 'image/jpeg');
        const form = new FormData();
        form.append(
            'imageData',
            new Blob([p.bytes], { type: mime }),
            mime === 'image/png' ? 'produkt.png' : 'produkt.jpg',
        );
        const answer = await this.api(`bringlistitemdetails/${encodeURIComponent(detail.uuid)}/image`, {
            method: 'PUT',
            body: form,
            timeout: UPLOAD_MS,
        });
        let url = (answer && typeof answer === 'object' && answer.imageUrl) || '';
        for (let i = 0; i < 5; i++) {
            const after = await detailOf();
            if (after && after.imageUrl && after.imageUrl !== detail.imageUrl) {
                url = after.imageUrl;
                break;
            }
            await this.sleep(550);
        }
        if (!url) {
            throw new Error('Bring! did not show the new picture');
        }
        await this.refresh().catch(() => {});
        return { imageUrl: url };
    }

    /**
     * Creates the detail of an item (it carries the picture).
     *
     * @param {string} listId list
     * @param {string} name item name
     * @param {object} item the item on the list
     * @returns {Promise<{ uuid: string, imageUrl?: string }>} the detail
     */
    async createDetail(listId, name, item) {
        const fields = {
            listUuid: listId,
            itemId: name,
            userIconItemId: String(item.userIconItemId ?? ''),
            userSectionId: String(item.userSectionId ?? ''),
            assignedTo: '',
        };
        if (
            Array.from(`${name}`).some(c => c.codePointAt(0) > 255) ||
            Object.values(fields).some(v => /[\r\n]/.test(v))
        ) {
            throw new Error(`"${name}" cannot be given a picture (special characters)`);
        }
        const boundary = `----shelfmate-${this.now()}`;
        const parts = [];
        for (const [k, v] of Object.entries(fields)) {
            parts.push(
                Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n`, 'ascii'),
                Buffer.from(v, 'latin1'),
                Buffer.from('\r\n', 'ascii'),
            );
        }
        parts.push(Buffer.from(`--${boundary}--\r\n`, 'ascii'));
        await this.api('bringlistitemdetails/', {
            method: 'POST',
            body: Buffer.concat(parts),
            headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        });
        for (let i = 0; i < 8; i++) {
            const d = await this.api(`bringlists/${encodeURIComponent(listId)}/details`);
            const m = (Array.isArray(d) ? d : []).filter(x => x && x.itemId === name);
            if (m.length === 1 && m[0].uuid) {
                return m[0];
            }
            await this.sleep(450);
        }
        throw new Error(`The item detail of "${name}" was accepted but cannot be read`);
    }

    /**
     * Runs jobs one after the other.
     *
     * @template T
     * @param {() => Promise<T>} job job
     * @returns {Promise<T>} result
     */
    enqueue(job) {
        const run = this.queue.then(job);
        this.queue = run.catch(() => {});
        return run;
    }

    /**
     * The list and the commands as data points in the form of the Bring! adapter, so the code for offers works the same.
     *
     * @param {string} base id of the list channel
     * @returns {{ ids: Record<string, string>, io: object }} ids and access
     */
    io(base) {
        const ids = {
            content: `${base}.contentWithAttributes`,
            save: `${base}.saveItem`,
            result: `${base}.saveItemLastResult`,
            image: `${base}.saveItemImage`,
            imageResult: `${base}.imageLastResult`,
        };
        const io = {
            now: this.now,
            sleep: ms => this.sleep(ms),
            exists: async () => true,
            getState: async id => {
                if (id === ids.content) {
                    return { val: JSON.stringify(await this.itemsNow()), ts: this.updated };
                }
                if (id === ids.result) {
                    return this.results.save ? { val: JSON.stringify(this.results.save), ts: this.now() } : null;
                }
                if (id === ids.imageResult) {
                    return this.results.image ? { val: JSON.stringify(this.results.image), ts: this.now() } : null;
                }
                return null;
            },
            setState: async (id, val) => {
                let cmd = null;
                try {
                    cmd = JSON.parse(String(val));
                } catch {
                    throw new Error('JSON expected');
                }
                if (id === ids.save) {
                    this.enqueue(async () => {
                        try {
                            await this.save(cmd);
                            this.results.save = { requestId: cmd.requestId, ok: true };
                        } catch (e) {
                            this.results.save = { requestId: cmd.requestId, ok: false, error: e.message };
                        }
                    });
                } else if (id === ids.image) {
                    this.enqueue(async () => {
                        const stamp = () => new Date(this.now()).toISOString();
                        try {
                            const bytes = Buffer.from(String(cmd.imageBase64 || ''), 'base64');
                            const r = await this.uploadImage({
                                name: cmd.name,
                                bytes,
                                overwrite: cmd.overwrite !== false,
                            });
                            this.results.image = {
                                ok: true,
                                status: 'verified',
                                name: cmd.name,
                                timestamp: stamp(),
                                imageUrl: r.imageUrl,
                                imageCheck: { ok: true },
                            };
                        } catch (e) {
                            this.results.image = { ok: false, name: cmd.name, timestamp: stamp(), error: e.message };
                        }
                    });
                }
            },
        };
        return { ids, io };
    }
}

module.exports = { BringDirect, key };
