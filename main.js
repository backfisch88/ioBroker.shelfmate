'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const utils = require('@iobroker/adapter-core');
const { WebServer } = require('@iobroker/webserver');
const { createCertificate, NAMES } = require('./lib/cert');
const { Inventory, clean } = require('./lib/core');
const { Shopping } = require('./lib/shopping');
const { BringDirect } = require('./lib/bringDirect');
const { loadCatalog } = require('./lib/bringCatalog');
const { Offers, offerForList } = require('./lib/offers');
const { regroup } = require('./lib/offerBrowse');
const { prepareBytes } = require('./lib/offerImage');
const { OfferFetcher } = require('./lib/offerFetch');
const { OfferBring, byShops, cleanShops, shortKey, explicitEntry } = require('./lib/offerBring');
const { SectionCache } = require('./lib/snapshotCache');
const { norm: offerNorm, offerParts, composeNote } = require('./lib/offerNote');
const { parseItems, checkItems } = require('./lib/pantryCheck');
const { texts } = require('./lib/i18n');
const {
    NOTIFY_ADAPTERS,
    TEXT: NOTIFY_TEXT,
    lowText,
    skippedText,
    expiryText,
    formatDate,
    msUntil,
    deliver,
    parseNotifyDays,
} = require('./lib/notify');
const { ShelfMateServer } = require('./lib/server');
const { ScanEngine } = require('./lib/scanner');
const { OwnDb, mergeOwnProducts, isOwnEan } = require('./lib/ownDb');
const { scanCode, pluOf, parseUser, findPlu } = require('./lib/plu');
const { lookupBarcode } = require('./lib/offLookup');
const { bookLookup } = require('./lib/books');
const { lookupOrder, SOURCES } = require('./lib/lookupOrder');
const { findStores } = require('./lib/storeFinder');
const { migrateMarkets, flattenMarkets, FIELD_OF } = require('./lib/shopMarkets');
const codes = require('./www/scanCodes');
const { splitOfferName, catalogGroup } = require('./www/offerName');
const { webLookup, nameImages, pharmacyLookup } = require('./lib/webLookup');
const { InputReader, listDevices } = require('./lib/inputDevice');

// time a scan of the reader needs until the engine sees it (lines are joined for 300 ms), added to the wait for the next scan
const SCAN_LAG_MS = 700;

const DATA_FILE = 'shelfmate.json';
const SAVE_DELAY_MS = 500;

/**
 * @param {string} v text
 */
const esc = v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/**
 * @param {object[]} items inventory list
 * @param {Record<string, string>} t texts
 */
function inventoryHtml(items, t) {
    const rows = items
        .map(
            i =>
                `<tr><td>${esc(i.name)}</td><td>${i.amount} ${esc(i.unit)}</td><td>${esc(i.places.map(x => `${x.place} (${x.amount})`).join(', '))}</td></tr>`,
        )
        .join('');
    return `<table><thead><tr><th>${esc(t.product)}</th><th>${esc(t.amount)}</th><th>${esc(t.location)}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * @param {object[]} items expiring products
 * @param {Record<string, string>} t texts
 * @param {string} [dateFormat] date format from the system settings
 */
function expiringHtml(items, t, dateFormat) {
    const rows = items
        .map(
            i =>
                `<tr><td>${esc(i.name)}</td><td>${esc(formatDate(i.date, dateFormat))}</td><td>${i.expired ? esc(t.expired) : `${i.days} ${esc(t.days)}`}</td><td>${i.amount}</td><td>${esc(i.place)}</td></tr>`,
        )
        .join('');
    return `<table><thead><tr><th>${esc(t.product)}</th><th>${esc(t.bestBefore)}</th><th>${esc(t.remaining)}</th><th>${esc(t.amount)}</th><th>${esc(t.location)}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * One line of the consumables text data point.
 *
 * @param {{amount: number, unit: string, name: string, opened: number, bestBefore?: string, expiring: boolean}} x item
 * @param {string} lang system language
 * @param {string} [dateFormat] date format from the system settings
 * @returns {string} line
 */
function consumableLine(x, lang, dateFormat) {
    const t = texts(lang);
    const extra = [];
    if (x.opened > 0) {
        extra.push(`${x.opened} ${t.opened}`);
    }
    if (x.bestBefore && x.expiring) {
        extra.push(`${t.bestBefore} ${formatDate(x.bestBefore, dateFormat)}`);
    }
    return `${x.amount} ${x.unit} ${x.name}${extra.length ? ` (${extra.join(', ')})` : ''}`;
}

class Shelfmate extends utils.Adapter {
    /**
     * The settings of the first versions with the order of the product sources lack the medicines: when the list is
     * still one of the former standards it gets the new one (the adapter restarts once with it).
     *
     * @returns {Promise<boolean>} true when the settings were changed
     */
    async upgradeLookupOrder() {
        const now = Array.isArray(this.config.lookupOrder)
            ? this.config.lookupOrder.map(x => x && x.source).join()
            : '';
        const former = ['books,food,drogerie,pet,household', 'food,drogerie,pet,household,books'];
        if (!former.includes(now)) {
            return false;
        }
        try {
            await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, {
                native: { lookupOrder: SOURCES.map(source => ({ source })) },
            });
            return true;
        } catch (e) {
            this.log.debug(`Could not update the order of the product sources: ${e.message}`);
            return false;
        }
    }

    /**
     * The settings of the markets of the shops changed from one field per market to one list. A restart follows
     * when the settings were saved in the new form.
     *
     * @returns {Promise<boolean>} true when the settings were changed
     */
    async upgradeMarkets() {
        const patch = migrateMarkets(this.config);
        if (!patch) {
            return false;
        }
        try {
            await this.extendForeignObjectAsync(`system.adapter.${this.namespace}`, { native: patch });
            this.log.info('Settings of the markets of the shops moved to one list per shop');
            return true;
        } catch (e) {
            this.log.debug(`Could not update the markets of the shops: ${e.message}`);
            return false;
        }
    }

    /**
     * @param {Partial<utils.AdapterOptions>} [options] adapter options
     */
    constructor(options) {
        super({ ...options, name: 'shelfmate' });
        this.inv = new Inventory();
        this.dataVersion = 0;
        this.sentRevs = {};
        this.sections = new SectionCache();
        this.dataPath = '';
        this.saveTimer = null;
        this.dirty = false;
        this.queue = Promise.resolve();
        this.seen = new Map();
        this.shopping = null;
        this.offers = null;
        this.fetcher = null;
        this.lastCheck = [];
        this.web = null;
        this.httpServer = null;
        this.closing = false;
        this.on('ready', this.onReady.bind(this));
        this.on('stateChange', this.onStateChange.bind(this));
        this.on('message', this.onMessage.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    async onReady() {
        await this.setState('info.connection', false, true);
        await this.createObjects();
        try {
            const sys = await this.getForeignObjectAsync('system.config');
            this.lang = (sys && sys.common && sys.common.language) || 'en';
        } catch {
            this.lang = 'en';
        }

        if (await this.upgradeLookupOrder()) {
            return;
        }
        if (await this.upgradeMarkets()) {
            return;
        }
        flattenMarkets(this.config);

        const port = Number(this.config.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
            this.log.error(`Invalid port "${this.config.port}" - please check the instance settings`);
            return;
        }

        const dir = utils.getAbsoluteInstanceDataDir(this);
        await fs.promises.mkdir(dir, { recursive: true });
        this.dataPath = path.join(dir, DATA_FILE);
        await this.loadData();

        this.ownDb = new OwnDb({
            config: this.config,
            builtin: `${this.namespace}.ownDb.data`,
            readState: async id => (await this.getForeignStateAsync(id))?.val,
            warn: msg => this.log.warn(msg),
        });
        this.shopping = new Shopping(this);
        for (const id of this.shopping.subscriptions()) {
            await this.subscribeForeignStatesAsync(id);
        }
        // mode "Bring! directly": the list is read from Bring! and the app is told when it changes
        this.shopping.start(items => this.web?.broadcast('bring', this.markBring(items)));
        // offer scripts: reading their saved offers and writing the searches, each only when switched on
        this.fetcher = new OfferFetcher(this, () => this.offersChanged());
        await this.fetcher.createObjects();
        this.offers = new Offers(
            this,
            product => this.inv.listNameOf(product),
            product => this.inv.bringNotesOf(product),
            this.fetcher.sources(),
        );
        for (const id of this.offers.subscriptions()) {
            await this.subscribeForeignStatesAsync(id);
        }
        if (this.offers.enabled()) {
            await this.offers.refresh().catch(e => this.log.warn(`Offers: ${e.message}`));
            this.offers.scheduleSync(() => this.inv.data.products);
        }
        await this.initOfferBring();
        this.loadBringCatalog().catch(e => this.log.warn(`Bring! catalog: ${e.message}`));
        await this.fetcher.start();
        await this.subscribeStatesAsync('shopping.addItem');
        await this.subscribeStatesAsync('check.request');
        await this.subscribeStatesAsync('check.addMissing');
        await this.subscribeStatesAsync('scanner.input');
        await this.subscribeStatesAsync('scanner.active');
        if ((await this.getStateAsync('scanner.active')) === null) {
            await this.setState('scanner.active', false, true);
        }
        const scanWait = Number(this.config.scannerTimeout);
        const win = Number(this.config.scanWindow);
        this.scanEngine = new ScanEngine(this.inv, {
            timeoutMs: (Number.isFinite(scanWait) && scanWait >= 3 && scanWait <= 120 ? scanWait : 10) * 1000,
            windowMs: (Number.isFinite(win) && win >= 1 && win <= 30 ? win : 3) * 1000,
            rules: this.config.scanRules,
            countMode: this.config.scanMode === 'count',
            defaultLocation: this.config.scanDefaultLocation,
            lang: this.lang,
            run: cmd => this.scanBook(cmd),
        });
        this.startScannerDevice();
        await this.updateStats();
        // expiry changes with the date, not only with bookings
        this.setInterval(() => this.updateStats().catch(e => this.log.debug(`Statistics: ${e.message}`)), 3600000);

        this.scheduleNotify();

        this.web = new ShelfMateServer({
            wwwDir: path.join(__dirname, 'www'),
            accessKey: this.config.accessKey ? String(this.config.accessKey) : '',
            snapshot: have => this.snapshotText(have),
            image: id => SectionCache.image(id, this.inv.data.products),
            offerImage: id => (this.offers ? this.offers.image(id) : null),
            exportData: () => JSON.stringify({ exportedAt: new Date().toISOString(), ...this.inv.data }, null, 2),
            command: cmd => this.runCommand(cmd),
            addToList: name => this.addToList(name),
            removeFromList: names => this.removeFromList(names),
            certificate: () => this.deviceCertificate(),
            log: this.log,
        });
        if (this.closing) {
            return;
        }
        this.web.start((fn, ms) => this.setInterval(fn, ms));

        // the web server library logs the complete certificate collection including the private key on debug: hide that
        const realLog = this.log;
        const safeLog = new Proxy(realLog, {
            get: (t, k) =>
                typeof t[k] === 'function'
                    ? (msg, ...a) =>
                          t[k](
                              typeof msg === 'string' && msg.startsWith('Loaded custom certificates')
                                  ? 'Loaded custom certificates (content hidden)'
                                  : msg,
                              ...a,
                          )
                    : t[k],
        });
        const adapterView = new Proxy(this, {
            get: (t, k) => {
                if (k === 'log') {
                    return safeLog;
                }
                const v = t[k];
                return typeof v === 'function' ? v.bind(t) : v;
            },
        });
        const webserver = new WebServer({
            adapter: adapterView,
            app: this.web.handler,
            secure: !!this.config.secure,
            http2: false,
            usedResources: false,
        });
        try {
            this.httpServer = await webserver.init();
        } catch (e) {
            this.log.error(`Cannot create the web server: ${e.message}`);
            return;
        }
        this.httpServer.on('error', e => {
            this.log.error(
                `Web server error: ${e.code === 'EADDRINUSE' ? `port ${port} is already in use` : e.message}`,
            );
            this.setState('info.connection', false, true);
        });
        const bind = String(this.config.bind || '0.0.0.0');
        this.httpServer.listen(port, bind, () => {
            this.log.info(
                `ShelfMate is running on ${this.config.secure ? 'https' : 'http'}://${bind}:${port}/ (${Object.keys(this.inv.data.products).length} products)`,
            );
            this.connectionUp = true;
            this.setState('info.connection', true, true);
        });
    }

    async createObjects() {
        const states = [
            ['stats.products', 'Number of products', 'number', 'value', false],
            ['stats.locations', 'Number of storage locations', 'number', 'value', false],
            ['stats.lowStockCount', 'Products at or below minimum stock', 'number', 'value', false],
            ['stats.lowStockList', 'Names at or below minimum stock (JSON)', 'string', 'json', false],
            ['stats.inventory', 'Everything in stock (JSON)', 'string', 'json', false],
            ['stats.inventoryHtml', 'Everything in stock (HTML table for VIS)', 'string', 'html', false],
            ['stats.inventoryReminderStart', 'Start of the stocktaking reminder interval', 'number', 'date', false],
            ['stats.lastInventoryReminder', 'Time of the last stocktaking reminder', 'number', 'date', false],
            ['stats.consumption', 'Consumption of the last 30 days (JSON)', 'string', 'json', false],
            ['stats.expiringCount', 'Products expired or expiring soon', 'number', 'value', false],
            ['stats.expiring', 'Products expired or expiring soon (JSON)', 'string', 'json', false],
            ['stats.expiringHtml', 'Products expired or expiring soon (HTML table for VIS)', 'string', 'html', false],
            ['stats.consumables', 'Stock of locations marked as consumables (JSON)', 'string', 'json', false],
            [
                'stats.consumablesText',
                'Stock of locations marked as consumables (one line each)',
                'string',
                'text',
                false,
            ],
            ['history.last24h', 'Everything booked in the last 24 hours, newest first (JSON)', 'string', 'json', false],
            ['history.last24hCount', 'Number of bookings in the last 24 hours', 'number', 'value', false],
            ['shopping.addItem', 'Add an item to the shopping list', 'string', 'text', true],
            [
                'shopping.offerLedger',
                'Items with offers that ShelfMate put on the Bring! list (JSON)',
                'string',
                'json',
                false,
            ],
            [
                'shopping.bringCatalog',
                'Item names of the Bring! catalog (JSON, kept for a week)',
                'string',
                'json',
                false,
            ],
            [
                'shopping.lastItem',
                'Script mode: last item put on the list as JSON (name, quantity, unit, text)',
                'string',
                'json',
                false,
            ],
            ['check.request', 'Ingredients to check against the stock (one per line, or JSON)', 'string', 'text', true],
            ['check.result', 'Result of the last check per ingredient (JSON)', 'string', 'json', false],
            ['check.available', 'Ingredients that are in stock (one line each, as they came)', 'string', 'text', false],
            [
                'check.missing',
                'Ingredients that are missing or not enough (one line each, as they came)',
                'string',
                'text',
                false,
            ],
            ['check.allAvailable', 'Everything of the last check is in stock', 'boolean', 'indicator', false],
            [
                'check.addMissing',
                'Put the missing ingredients of the last check on the shopping list',
                'boolean',
                'button',
                true,
            ],
            [
                'ownDb.data',
                'Own product database (JSON list); products with own barcodes are added automatically',
                'string',
                'json',
                true,
            ],
            [
                'plu.data',
                'Own produce numbers (PLU) as JSON, for example {"4238": "Banana organic"}; they win over the built-in list',
                'string',
                'json',
                true,
            ],
            ['scanner.input', 'Scanned code (write a code here to simulate a scan)', 'string', 'text', true],
            ['scanner.lastCode', 'Last scanned code', 'string', 'text', false],
            ['scanner.lastAction', 'Last action triggered by a repeated scan (rule)', 'string', 'text', false],
            ['scanner.result', 'Result of the last scan in scanner mode', 'string', 'text', false],
            ['scanner.active', 'Scanner mode: bookings by scanned codes without the app', 'boolean', 'switch', true],
        ];
        await this.setObjectNotExistsAsync('stats', { type: 'channel', common: { name: 'Statistics' }, native: {} });
        await this.setObjectNotExistsAsync('history', { type: 'channel', common: { name: 'Bookings' }, native: {} });
        await this.setObjectNotExistsAsync('shopping', {
            type: 'channel',
            common: { name: 'Shopping list' },
            native: {},
        });
        await this.setObjectNotExistsAsync('check', {
            type: 'channel',
            common: { name: 'Ingredient check' },
            native: {},
        });
        await this.setObjectNotExistsAsync('scanner', { type: 'channel', common: { name: 'Scanner' }, native: {} });
        await this.setObjectNotExistsAsync('plu', {
            type: 'channel',
            common: { name: 'Produce numbers (PLU)' },
            native: {},
        });
        await this.setObjectNotExistsAsync('ownDb', {
            type: 'channel',
            common: { name: 'Own product database' },
            native: {},
        });
        await Promise.all(
            states.map(([id, name, type, role, write]) =>
                this.setObjectNotExistsAsync(id, {
                    type: 'state',
                    common: { name, type, role, read: role !== 'button', write },
                    native: {},
                }),
            ),
        );
    }

    /**
     * Load the data file. Without a data file the adapter starts with the default areas and location.
     */
    async loadData() {
        try {
            const raw = await fs.promises.readFile(this.dataPath, 'utf8');
            this.inv = new Inventory(JSON.parse(raw), this.lang);
            this.dataVersion++;
            return;
        } catch (e) {
            if (e.code !== 'ENOENT') {
                this.log.error(`Data file is damaged (${e.message}) - keeping a copy and starting empty`);
                await fs.promises.copyFile(this.dataPath, `${this.dataPath}.damaged`).catch(() => {});
            }
            this.inv = new Inventory(undefined, this.lang);
            this.dataVersion++;
        }
    }

    scheduleSave() {
        this.dataVersion++;
        this.dirty = true;
        if (!this.saveTimer) {
            this.saveTimer = this.setTimeout(() => {
                this.saveTimer = null;
                this.saveNow().catch(e => this.log.error(`Saving data failed: ${e.message}`));
            }, SAVE_DELAY_MS);
        }
    }

    async saveNow() {
        if (this.saveTimer) {
            this.clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        this.dirty = false;
        const tmp = `${this.dataPath}.tmp`;
        await fs.promises.writeFile(tmp, JSON.stringify(this.inv.data));
        await fs.promises.rename(tmp, this.dataPath);
    }

    /**
     * Data for the app as JSON text. Only the sections that differ from the revisions the app sent are included.
     *
     * @param {Record<string, string>} [have] revisions the app has
     * @param {boolean} [remember] true for a message to all apps: remember what was sent
     * @returns {Promise<string>} JSON text
     */
    async snapshotText(have, remember = false) {
        const small = await this.snapshotSmall();
        this.sections.refresh(this.inv.data, this.dataVersion);
        const extra = Object.entries(small).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`);
        const sent = this.sections.parts(remember ? this.sentRevs : have, extra);
        if (remember) {
            this.sentRevs = this.sections.revs();
        }
        return sent.text;
    }

    /**
     * Everything the app needs besides the stored data.
     *
     * @returns {Promise<object>} state of the shopping list, offers and settings
     */
    async snapshotSmall() {
        await this.ownDb?.refresh();
        let bring = [];
        try {
            bring = this.shopping ? this.markBring(await this.shopping.content()) : [];
        } catch (e) {
            this.log.debug(`Shopping list unavailable: ${e.message}`);
        }
        return {
            ready: true,
            bring,
            offers: this.offers ? this.offers.snapshot(this.inv.data.products) : null,
            shopping: !!this.shopping && this.shopping.mode !== 'off',
            config: {
                ...this.bestBeforeConfig(),
                shopping: !!this.shopping && this.shopping.mode !== 'off',
                lang: this.lang || 'en',
                labelButtons: this.labelButtons(),
                autoShelfLife: this.autoShelfMode() !== 'off',
                autoShelfMode: this.autoShelfMode(),
                autoShelfScope: this.config.autoShelfScope === 'dry' ? 'dry' : 'all',
                freezeDefaultDays: this.freezeDefaultDays(),
                dateFormat: ['dmy', 'slash', 'iso'].includes(this.config.dateFormat) ? this.config.dateFormat : 'dmy',
                inventoryDays: this.inventoryDays(),
                listByGroup: this.config.listByGroup !== false,
                bringCatalog: this.config.listCatalog !== false ? this.catalogNames || [] : [],
                listCatalogRest: this.config.listCatalogRest !== false,
                listCatalogProducts: this.config.listCatalogProducts !== false,
                listSplitBrand: this.config.listSplitBrand !== false,
                webLookup: this.config.webLookup !== false,
                // the search field is there when the offers are read (built-in shops or saved offers) or the rules are written
                offerSearch: !!this.offers && (this.offers.targets.length > 0 || this.offers.previewSources.length > 0),
                offerPreview: !!this.offers && this.offers.previewSources.length > 0,
                offerShops: this.offers ? [...new Set(this.offers.previewSources.map(s => s.label))] : [],
                ownDbMode: this.ownDb ? this.ownDb.mode : 'off',
                lookupOrder: lookupOrder(this.config.lookupOrder),
            },
        };
    }

    /**
     * Search the web for a barcode no product database knows (button in the product editor, never automatic).
     *
     * @param {object} cmd command with the barcode
     * @returns {Promise<object>} result for the app
     */
    async findOnWeb(cmd) {
        const id = clean(cmd.id, 100);
        const ean = String(cmd.ean || '').trim();
        if (this.config.webLookup === false) {
            return { id, ok: true, product: null, reason: 'disabled' };
        }
        if (!/^\d{8,14}$/.test(ean)) {
            return { id, ok: false, error: 'Invalid barcode' };
        }
        // the language of the app decides the search sites and the language the names should have
        const lang = /^[a-z]{2}(?:-[a-z]{2})?$/i.test(String(cmd.lang || '')) ? String(cmd.lang).toLowerCase() : 'de';
        const given = String(cmd.name || '').trim();
        if (given.length >= 3) {
            // the editor has a name already: only pictures for it are wanted
            let n;
            try {
                n = await nameImages(given, { ean, lang });
            } catch (e) {
                n = { trace: `error: ${e.message}`, images: [] };
            }
            this.log.debug(`Picture search for "${given.slice(0, 60)}": ${n.images.length} found (${n.trace})`);
            const product = n.images.length
                ? {
                      name: given,
                      brand: '',
                      packageSize: '',
                      image: n.images[0].url,
                      images: n.images,
                      source: n.images[0].source,
                      url: '',
                  }
                : null;
            return { id, ok: true, product, reason: product ? '' : 'none', trace: n.trace };
        }
        if (['isbn', 'ismn', 'issn'].includes(codes.kindOf(ean))) {
            const book = await this.findBook({ id, ean });
            if (book.product) {
                return { id, ok: true, product: book.product, reason: '', trace: 'book catalogue' };
            }
        }
        this.webCache ||= new Map();
        const cacheKey = `${ean}|${lang}|${cmd.dmOnly ? 'dm' : ''}${cmd.dmDeep ? 'deep' : ''}`;
        const cached = this.webCache.get(cacheKey);
        if (cached && Date.now() - cached.at < 600000) {
            return { id, ok: true, ...cached.r };
        }
        let r;
        try {
            // medicines are asked for by their PZN, the shops do not know the barcode number
            r = await webLookup(codes.pznOfNtin(ean) || ean, {
                dmOnly: !!cmd.dmOnly,
                dmDeep: !!cmd.dmDeep,
                lang,
            });
        } catch (e) {
            this.log.debug(`Web search failed: ${e.message}`);
            r = { reached: false, trace: `error: ${e.message}`, product: null };
        }
        const out = {
            product: r.product,
            reason: r.product ? '' : r.reached ? 'none' : 'unreachable',
            trace: r.trace || '',
        };
        this.log.debug(
            `Web search for ${ean}: ${r.product ? `found at ${r.product.source}` : 'nothing'} (${r.trace || 'no details'})`,
        );
        if (r.product) {
            if (this.webCache.size > 50) {
                this.webCache.clear();
            }
            this.webCache.set(cacheKey, { at: Date.now(), r: out });
        }
        return { id, ok: true, ...out };
    }

    /**
     * Look a book, magazine or piece of sheet music up by its barcode (Open Library, German National Library).
     *
     * @param {object} cmd command with the barcode
     * @returns {Promise<object>} result for the app
     */
    async findBook(cmd) {
        const id = clean(cmd.id, 100);
        const ean = String(cmd.ean || '').trim();
        if (!['isbn', 'ismn', 'issn'].includes(codes.kindOf(ean))) {
            return { id, ok: true, product: null, reason: 'none' };
        }
        let product = null;
        const trace = [];
        try {
            product = await bookLookup(ean, { ...this.bookTimers(), lang: this.lang, note: m => trace.push(m) });
        } catch (e) {
            this.log.debug(`Book lookup failed: ${e.message}`);
        }
        this.log.debug(
            `Book lookup for ${ean}: ${product ? `found at ${product.source}` : 'nothing'}${trace.length ? ` (${trace.join('; ')})` : ''}`,
        );
        return { id, ok: true, product, reason: product ? '' : 'none', trace: trace.join('; ') };
    }

    /**
     * Ask dm for a barcode (the same quick question the app asks, nothing else).
     *
     * @param {string} ean barcode
     * @returns {Promise<object | null>} product data, null when dm does not know it
     */
    async dmProduct(ean) {
        if (this.config.webLookup === false || !/^\d{8,14}$/.test(ean)) {
            return null;
        }
        try {
            const r = await webLookup(ean, { dmOnly: true, lang: this.lang });
            return r && r.product ? { ...r.product } : null;
        } catch (e) {
            this.log.debug(`dm lookup failed: ${e.message}`);
            return null;
        }
    }

    /**
     * Timer functions of the adapter for the book lookup (time limit of the cover search).
     *
     * @returns {{ setTimeout: (fn: () => void, ms: number) => unknown, clearTimeout: (h: unknown) => void }} timers
     */
    bookTimers() {
        return {
            setTimeout: (fn, ms) => this.setTimeout(fn, ms),
            clearTimeout: h => h && this.clearTimeout(h),
        };
    }

    /**
     * Look an article up in the pharmacy shops by its PZN or barcode (Shop Apotheke, vitality-fit).
     *
     * @param {string} ean PZN, the barcode of a medicine or any other barcode
     * @param {(msg: string) => void} [note] told what happened, for the trace
     * @returns {Promise<object | null>} product data, null when no shop knows it
     */
    async pharmacyProduct(ean, note) {
        if (this.config.webLookup === false || !/^\d{8,14}$/.test(ean)) {
            return null;
        }
        const pzn = codes.pznOfNtin(ean) || (codes.kindOf(ean) === 'pzn' ? ean : '');
        try {
            return await pharmacyLookup(pzn || ean, { strict: !pzn, medicine: !!pzn, note });
        } catch (e) {
            this.log.debug(`Pharmacy lookup failed: ${e.message}`);
            return null;
        }
    }

    /**
     * Answer the app: product fields from the pharmacy shops.
     *
     * @param {object} cmd command with the barcode
     * @returns {Promise<object>} result for the app
     */
    async findPharmacy(cmd) {
        const id = clean(cmd.id, 100);
        const trace = [];
        const product = await this.pharmacyProduct(String(cmd.ean || '').trim(), m => trace.push(m));
        return { id, ok: true, product, reason: product ? '' : 'none', trace: trace.join('; ') };
    }

    /**
     * Look a produce number (PLU) up: own entries in plu.data first, then the built-in list.
     *
     * @param {string} code number
     * @returns {Promise<object | null>} product fields, null when unknown
     */
    async pluProduct(code) {
        let user = new Map();
        try {
            user = parseUser((await this.getStateAsync('plu.data'))?.val);
        } catch (e) {
            this.log.debug(`PLU data point: ${e.message}`);
        }
        return findPlu(code, { lang: this.lang, user });
    }

    /**
     * Answer the app: product fields for a produce number.
     *
     * @param {object} cmd command with the number
     */
    async findPlu(cmd) {
        const id = clean(cmd.id, 100);
        const ean = String(cmd.ean || '').trim();
        if (!pluOf(ean)) {
            return { id, ok: false, error: 'Invalid number' };
        }
        return { id, ok: true, product: await this.pluProduct(ean) };
    }

    /**
     * Look a barcode up in the own product database (data point, file or web address).
     *
     * @param {object} cmd command with the barcode
     * @returns {Promise<object>} result for the app
     */
    async findInOwnDb(cmd) {
        const id = clean(cmd.id, 100);
        const ean = String(cmd.ean || '').trim();
        if (!/^\d{8,14}$/.test(ean)) {
            return { id, ok: false, error: 'Invalid barcode' };
        }
        try {
            const product = await this.ownDb.find(ean);
            return { id, ok: true, product, mode: this.ownDb.mode };
        } catch (e) {
            this.log.debug(`Own database: ${e.message}`);
            return { id, ok: true, product: null, mode: this.ownDb.mode };
        }
    }

    /**
     * Products with a barcode ShelfMate made up are kept in the own database, so they get the same barcode again.
     */
    async syncOwnDb() {
        const state = await this.getStateAsync('ownDb.data');
        const current = typeof state?.val === 'string' ? state.val : '';
        const out = mergeOwnProducts(current, Object.values(this.inv.data.products));
        if (out === null) {
            if (current.trim()) {
                try {
                    if (!Array.isArray(JSON.parse(current))) {
                        throw new Error('not a list');
                    }
                } catch {
                    if (!this.ownDbWarned) {
                        this.ownDbWarned = true;
                        this.log.warn('ownDb.data is not a JSON list: products with own barcodes are not added to it');
                    }
                }
            }
            return;
        }
        this.ownDbWarned = false;
        await this.setState('ownDb.data', out, true);
        const count = Object.values(this.inv.data.products).filter(p => isOwnEan(p.ean)).length;
        this.log[this.ownDbLogged ? 'debug' : 'info'](`Own barcodes saved in ownDb.data: ${count} products`);
        this.ownDbLogged = true;
    }

    /**
     * Run a command from the web app. Commands run one after another and are idempotent per id.
     *
     * @param {object} cmd command
     */
    runCommand(cmd) {
        if (cmd && cmd.action === 'ownLookup') {
            return this.findInOwnDb(cmd);
        }
        if (cmd && cmd.action === 'pluLookup') {
            return this.findPlu(cmd);
        }
        if (cmd && cmd.action === 'bookLookup') {
            return this.findBook(cmd);
        }
        if (cmd && cmd.action === 'pharmacyLookup') {
            return this.findPharmacy(cmd);
        }
        if (cmd && cmd.action === 'offerPreview') {
            // only reads saved offers and changes no data: it does not wait for the bookings
            const id = clean(cmd.id, 100);
            if (!this.offers || !this.offers.previewSources.length) {
                return { id, ok: false, error: 'Preview is switched off' };
            }
            return this.offers.preview(cmd).then(
                r => ({ id, ...r }),
                e => ({ id, ok: false, error: e.message }),
            );
        }
        if (cmd && cmd.action === 'offerBrowse') {
            // all offers of all shops for the list "All offers": only reads, changes no data
            const id = clean(cmd.id, 100);
            if (!this.offers || !this.offers.previewSources.length) {
                return { id, ok: false, error: 'Saved offers are switched off' };
            }
            return this.offers.list(this.inv.data.products).then(
                r => ({
                    id,
                    ok: true,
                    // second look: a word of the name that stands alone in the Bring! catalog ("Feine Butter") tells the group
                    ...(this.config.listCatalog !== false && this.catalogNames && this.catalogNames.length
                        ? regroup(r, name => catalogGroup(name, this.catalogNames))
                        : r),
                }),
                e => ({ id, ok: false, error: e.message }),
            );
        }
        if (cmd && cmd.action === 'linkOffer') {
            // links an offer to a product: the words of the offer name become (another) search of the product
            const id = clean(cmd.id, 100);
            const product = this.inv.data.products[clean(cmd.productId, 100)];
            if (!this.offers || !product) {
                return { id, ok: false, error: 'Product not found' };
            }
            const s = this.offers.suggest(cmd.offer, product.offerRule && product.offerRule.q);
            if (!s.q) {
                return { id, ok: false, error: 'No search text can be made from this offer' };
            }
            const run = this.queue.then(() =>
                this.execute({ id, action: 'setOfferRule', productId: product.id, q: s.result }),
            );
            this.queue = run.catch(() => {});
            return run.then(r => ({ ...r, q: s.q, search: s.result }));
        }
        if (cmd && cmd.action === 'listOffer') {
            // puts an offer of the list "All offers" on the shopping list with shop and price
            return this.listOffer(cmd);
        }
        if (cmd && cmd.action === 'unlistOffer') {
            // takes an offer of the list "All offers" from the shopping list, other parts of the item stay
            return this.unlistOffer(cmd);
        }
        if (cmd && cmd.action === 'unlistProduct') {
            // takes a product from the shopping list; other products on the same item stay on it
            return this.unlistProduct(cmd);
        }
        if (cmd && cmd.action === 'listProduct') {
            // puts a product on the shopping list with name, note and offers; the stock does not change
            return this.listProduct(cmd);
        }
        if (cmd && cmd.action === 'webLookup') {
            // a search on the web takes seconds and changes no data: it does not wait for the bookings
            return this.findOnWeb(cmd);
        }
        const run = this.queue.then(() => this.execute(cmd));
        this.queue = run.catch(() => {});
        return run;
    }

    /**
     * Writes a stock booking or a new product made in the app (phone, browser) to the log, like the scanner does
     *
     * @param {object} cmd command
     * @param {object} r result of the command
     * @param {boolean} isNew a product was created
     */
    logBooking(cmd, r, isNew) {
        try {
            const d = this.inv.data;
            const device = clean(cmd.device, 60);
            const from = device ? `App (${device})` : 'App';
            if (isNew && r.productId && d.products[r.productId]) {
                this.log.info(`${from}: new product "${d.products[r.productId].name}"`);
            } else if (cmd.action === 'changeStock' && d.products[cmd.productId] && d.locations[cmd.locationId]) {
                const delta = Number(cmd.delta);
                const what =
                    cmd.kind === 'spoiled'
                        ? 'spoiled'
                        : cmd.kind === 'stocktake'
                          ? 'counted'
                          : cmd.kind === 'move'
                            ? delta > 0
                                ? 'moved in'
                                : 'moved out'
                            : delta > 0
                              ? 'stocked in'
                              : 'taken out';
                this.log.info(
                    `${from}: "${d.products[cmd.productId].name}" ×${Math.abs(delta)} ${what} ${delta > 0 ? 'at' : 'from'} ${d.locations[cmd.locationId].name} (${r.total} in total)`,
                );
            }
        } catch (e) {
            this.log.debug(`Booking log: ${e.message}`);
        }
    }

    /**
     * @param {object} cmd command
     */
    async execute(cmd) {
        const id = clean(cmd && cmd.id, 100);
        if (id && this.seen.has(id)) {
            return this.seen.get(id);
        }
        const before = SectionCache.checkpoint(this.inv.data);
        if (cmd && (cmd.action === 'importData' || cmd.action === 'resetData')) {
            await this.saveNow().catch(() => {});
            await fs.promises.copyFile(this.dataPath, `${this.dataPath}.bak`).catch(() => {});
        }
        let result;
        try {
            this.inv.bbMode = this.bestBeforeConfig().bestBeforeMode;
            this.applyAuto(true);
            const isNew = cmd.action === 'saveProduct' && !this.inv.data.products[clean(cmd.product && cmd.product.id)];
            const r = this.inv.handle(cmd);
            this.logBooking(cmd, r, isNew);
            this.scheduleSave();
            if (Array.isArray(r.changed) && r.changed.includes('products')) {
                this.offers?.scheduleSync(() => this.inv.data.products);
            }
            result = {
                id,
                ok: true,
                changed: r.changed,
                productId: r.productId,
                locationId: r.locationId,
                total: r.total,
                suggestions: r.suggestions,
                report: r.report,
            };
            this.afterChange(r.reorder, r.restock, r.lower, r.qty).catch(e =>
                this.log.warn(`Post-processing failed: ${e.message}`),
            );
        } catch (e) {
            this.inv = new Inventory(SectionCache.restore(before), this.lang);
            this.dataVersion++;
            result = { id, ok: false, error: e.message || String(e) };
            this.log.debug(`${clean(cmd && cmd.action, 40) || 'command'}: ${result.error}`);
        }
        if (id) {
            this.seen.set(id, result);
            if (this.seen.size > 500) {
                this.seen.delete(this.seen.keys().next().value);
            }
        }
        return result;
    }

    /**
     * Shopping list entry, event stream and statistics after a successful change.
     *
     * @param {string} reorder name to put on the shopping list, may be empty
     * @param {string} [restock] name to take off the shopping list again, may be empty
     * @param {string} [lower] name whose stock dropped further while already at or below the minimum
     * @param {number} [qty] amount to put on the list when the quantity option is on
     */
    async afterChange(reorder, restock, lower, qty) {
        const withQty = !!this.config.shoppingQuantity && qty > 0;
        const target = reorder || (withQty ? lower : '');
        if (reorder && this.config.notifyLow) {
            this.notify(lowText(this.lang, reorder), 'info');
        }
        if (target) {
            try {
                const notes = this.inv.notesForListName(target);
                const added = await this.shopping?.add([target, ...(withQty ? [qty] : []), ...notes].join(', '));
                if (added && added.added) {
                    this.log.info(`Minimum stock reached - "${added.name}" added to the shopping list`);
                }
            } catch (e) {
                this.log.warn(`Could not add "${target}" to the shopping list: ${e.message}`);
            }
        }
        if (restock) {
            try {
                if (await this.shopping?.remove(restock)) {
                    this.log.info(`Stock refilled - "${restock}" removed from the shopping list`);
                }
            } catch (e) {
                this.log.warn(`Could not remove "${restock}" from the shopping list: ${e.message}`);
            }
        }
        this.web?.broadcastText('data', await this.snapshotText(undefined, true));
        await this.updateStats();
    }

    /**
     * Compare a list of ingredients with the stock and publish the result.
     *
     * @param {string} request ingredients
     */
    async runCheck(request) {
        const result = checkItems(this.inv.data, parseItems(request));
        this.lastCheck = result;
        const text = r => r.flatMap(x => x.lines || [x.name]).join('\n');
        await this.setState('check.result', JSON.stringify(result), true);
        await this.setState('check.available', text(result.filter(x => x.ok)), true);
        await this.setState('check.missing', text(result.filter(x => !x.ok)), true);
        await this.setState('check.allAvailable', result.length > 0 && result.every(x => x.ok), true);
        if (this.config.checkAddMissing) {
            await this.addMissingToList();
            if (this.config.checkNotifySkipped) {
                this.notify(
                    skippedText(
                        this.lang,
                        result.filter(x => x.ok),
                    ),
                    'info',
                );
            }
        }
    }

    /**
     * Put the ingredients of the last check that are missing on the shopping list.
     */
    async addMissingToList() {
        for (const x of this.lastCheck || []) {
            if (!x.ok) {
                for (const line of x.lines || [x.name]) {
                    const r = await this.addToList(line);
                    if (!r.ok) {
                        this.log.warn(`Ingredient check: ${x.name} not added: ${r.error}`);
                        return;
                    }
                }
            }
        }
    }

    /**
     * @param {string} name item name
     */
    async addToList(name) {
        if (!this.shopping) {
            return { ok: false, error: 'Not ready' };
        }
        try {
            if (!String(name).includes(',')) {
                const r = await this.putWithOffers(String(name), []);
                if (r) {
                    return r;
                }
            }
            return await this.shopping.add(name);
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { ok: false, error: e.message };
        }
    }

    /**
     * The app puts a product on the list: name of the group or the Bring name, its notes and its offers.
     *
     * @param {{ productId?: string, shops?: string[] }} cmd command, shops: the markets chosen in the app
     * @returns {Promise<{ ok: boolean, name?: string, offers?: boolean, error?: string }>} result
     */
    async listProduct(cmd) {
        const id = clean(cmd && cmd.id, 100);
        const p = this.inv.data.products[clean(cmd && cmd.productId, 100)];
        if (!p || !this.shopping) {
            return { id, ok: false, error: 'Product not found' };
        }
        const name = this.inv.listNameOf(p);
        const notes = this.inv.bringNotesOf(p);
        try {
            const r = await this.putWithOffers(name, notes, cmd && cmd.shops, p.id);
            if (r) {
                return { id, ...r, name };
            }
            const out = await this.shopping.add([name, ...notes].join(', '));
            return { id, ...out, name, offers: false };
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { id, ok: false, error: e.message };
        }
    }

    /**
     * Script mode: the item goes to the script as text and as JSON (data point shopping.lastItem) with the note, the
     * labels (discounted, urgent), the offers and the link of the picture, the same that Bring! gets. The script does
     * the rest.
     *
     * @param {string} name list name
     * @param {string[]} personal notes of the user
     * @param {object[]} offers offers of the item
     * @param {string} day today (YYYY-MM-DD)
     * @param {string} picture link of the picture of the offer
     * @returns {Promise<{ ok: boolean, added?: boolean, error?: string }>} result
     */
    async scriptPut(name, personal, offers, day, picture) {
        const r = composeNote('', personal, offers, day);
        const text = [name, r.note.replace(/(\d),(\d)/g, '$1.$2')].filter(Boolean).join(', ');
        const compact = offers.map(o => ({
            store: o.store,
            product: o.product,
            price: o.price,
            from: o.from,
            until: o.until,
            upcoming: !!o.upcoming,
            limited: !!o.limited,
        }));
        return await this.shopping.add(text, {
            note: r.note,
            labels: { discounted: r.discounted, urgent: !!r.deal },
            offers: compact,
            image: this.config.offersBringImages !== false ? picture : '',
        });
    }

    /**
     * The app puts an offer on the list: the name of the offer, shop and price in the note, marked as an offer.
     *
     * @param {{ id?: string, offer?: object }} cmd command
     * @returns {Promise<{ ok: boolean, name?: string, offers?: boolean, error?: string }>} result
     */
    async listOffer(cmd) {
        const id = clean(cmd && cmd.id, 100);
        const offer = offerForList(cmd && cmd.offer);
        if (!offer || !this.shopping) {
            return { id, ok: false, error: 'Offer not found' };
        }
        // the app knows the picture by an id: the picture link is taken over for Bring!
        const picture = offer.pic && this.offers ? this.offers.pictureUrl(offer.pic) : '';
        delete offer.pic;
        if (picture) {
            offer.image = picture;
        }
        const { name, personal } = this.offerListParts(offer, cmd && cmd.productId);
        const d = new Date();
        const p = n => String(n).padStart(2, '0');
        const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
        try {
            if (this.offerBring && (await this.offerBring.supported())) {
                const r = await this.offerBring.put({
                    name,
                    personal,
                    offers: [offer],
                    today: day,
                    listed: true,
                    base: this.itemOffers(name),
                });
                return r.ok ? { id, ok: true, name, offers: true } : { id, ok: false, error: r.error };
            }
            if (this.shopping.mode === 'script') {
                const out = await this.scriptPut(name, personal, [offer], day, picture);
                return { id, ...out, name, offers: true };
            }
            const parts = offerParts([offer], day, true);
            // the list takes a comma as the end of a note: 1,29 becomes 1.29
            const notes = [...parts.current, ...parts.lead].map(t => t.replace(/(\d),(\d)/g, '$1.$2'));
            const out = await this.shopping.add([name, ...personal, ...notes].join(', '));
            return { id, ...out, name, offers: false };
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { id, ok: false, error: e.message };
        }
    }

    /**
     * @param {{ product: string, brand?: string }} offer offer of the list of all offers
     * @param {string} [productId] product the offer is linked to
     * @returns {{ name: string, personal: string[] }} the name of the item and the note it gets ("K-PURLAND Hähnchen »Pollo Fino«": the name goes on the list, brand and label into the note)
     */
    offerListParts(offer, productId) {
        // an offer that is linked to a product goes on the list like the product: with its Bring name and note
        const linked = productId ? this.inv.data.products[clean(productId, 100)] : null;
        if (linked) {
            return { name: this.inv.listNameOf(linked), personal: this.inv.bringNotesOf(linked) };
        }
        const split = splitOfferName(
            offer.product,
            offer.brand,
            [...Object.values(this.inv.data.products).map(p => p.brand), ...(this.offers ? this.offers.brands() : [])],
            this.config.listCatalog !== false ? this.catalogNames : null,
            {
                brand: this.config.listSplitBrand !== false,
                rest: this.config.listCatalogRest !== false,
                group: offer.group,
            },
        );
        const oneLine = t =>
            String(t)
                .replace(/[,;\n]+/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();
        return {
            name: oneLine(split.name).slice(0, 80),
            personal: split.note ? [oneLine(split.note).slice(0, 60)] : [],
        };
    }

    /**
     * @param {string} name name of an item on the list
     * @returns {object[]} the offers of the products that were put on this item (none when it was made of single offers)
     */
    itemOffers(name) {
        const entry = this.offerBring && this.offerBring.o.ledger[offerNorm(name)];
        if (!entry || !entry.products || !entry.products.length || !this.offers) {
            return [];
        }
        const snap = this.offers.snapshot(this.inv.data.products);
        const found = snap && this.describeList(snap)(name, entry.products);
        return found ? byShops(found.offers, entry.shops) : [];
    }

    /**
     * The app takes a product from the shopping list. When other products were put on the same item, only the part of this product goes.
     *
     * @param {{ id?: string, productId?: string }} cmd command
     * @returns {Promise<{ ok: boolean, partial: boolean, error?: string }>} partial: only a part of the item was taken, otherwise the app takes the whole item as before
     */
    async unlistProduct(cmd) {
        const id = clean(cmd && cmd.id, 100);
        const p = this.inv.data.products[clean(cmd && cmd.productId, 100)];
        if (!p || !this.offerBring || !this.offers) {
            return { id, ok: true, partial: false };
        }
        try {
            if (!(await this.offerBring.supported())) {
                return { id, ok: true, partial: false };
            }
            const name = this.inv.listNameOf(p);
            const entry = this.offerBring.o.ledger[offerNorm(name)];
            const rest = ((entry && entry.products) || []).filter(x => x !== p.id && this.inv.data.products[x]);
            if (!entry || !(entry.products || []).includes(p.id) || !rest.length) {
                return { id, ok: true, partial: false };
            }
            const snap = this.offers.snapshot(this.inv.data.products);
            const found = (snap && this.describeList(snap)(name, rest)) || { personal: [], offers: [] };
            const personal = rest.flatMap(x => this.inv.bringNotesOf(this.inv.data.products[x]));
            const d = new Date();
            const pad = n => String(n).padStart(2, '0');
            const r = await this.offerBring.takeProduct({
                name,
                productId: p.id,
                personal,
                removedNotes: this.inv.bringNotesOf(p).filter(n => !personal.includes(n)),
                base: byShops(found.offers, entry.shops),
                today: snap ? snap.today : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
            });
            if (!r.ok) {
                return { id, ok: false, partial: false, error: r.error };
            }
            return { id, ok: true, partial: r.action === 'part' };
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { id, ok: false, partial: false, error: e.message };
        }
    }

    /**
     * Takes an offer of the list of all offers from the shopping list again. Other offers and products that are on the same item stay on it.
     *
     * @param {{ id?: string, offer?: object }} cmd command
     * @returns {Promise<object>} result
     */
    async unlistOffer(cmd) {
        const id = clean(cmd && cmd.id, 100);
        const offer = offerForList(cmd && cmd.offer);
        if (!offer || !this.shopping) {
            return { id, ok: false, error: 'Offer not found' };
        }
        delete offer.pic;
        const { name, personal } = this.offerListParts(offer, cmd && cmd.productId);
        try {
            if (this.offerBring && (await this.offerBring.supported())) {
                const d = new Date();
                const p = n => String(n).padStart(2, '0');
                const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
                const snap = this.offers ? this.offers.snapshot(this.inv.data.products) : null;
                const entry = this.offerBring.o.ledger[offerNorm(name)];
                const found = snap && this.describeList(snap)(name, entry && entry.products);
                // the notes of a product that is on the item for its own stay when one of its offers goes
                const own = Boolean(
                    entry &&
                    entry.products &&
                    cmd &&
                    cmd.productId &&
                    entry.products.includes(clean(cmd.productId, 100)),
                );
                const r = await this.offerBring.takeOffer({
                    name,
                    personal: own ? [] : personal,
                    offer,
                    base: found ? byShops(found.offers, entry && entry.shops) : [],
                    today: day,
                });
                if (!r.ok) {
                    return { id, ok: false, error: r.error };
                }
                if (r.action === 'part') {
                    return { id, ok: true, removed: false, partial: true, name };
                }
            }
            const r = await this.removeFromList([...new Set([name, offer.product].filter(Boolean))]);
            return { id, ...r, name };
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { id, ok: false, error: e.message };
        }
    }

    /**
     * Tells the app what ShelfMate put on an item: the products (sm.p) or the offers chosen one by one (sm.o, "shop|price|until"),
     * so a product with the same list name does not look as if it was on the list too.
     *
     * @param {object[]} items the items of the list
     * @returns {object[]} the items, those that ShelfMate put on the list with "sm"
     */
    markBring(items) {
        const ledger = this.offerBring && this.offerBring.o && this.offerBring.o.ledger;
        if (!ledger || !Array.isArray(items)) {
            return items;
        }
        return items.map(it => {
            const e = it && typeof it.name === 'string' ? ledger[offerNorm(it.name)] : null;
            if (e && ((e.products && e.products.length) || explicitEntry(e))) {
                const o = (e.listed || []).map(shortKey);
                const sm = explicitEntry(e) ? { o } : { p: e.products, ...(o.length ? { o } : {}) };
                if (e.excluded && e.excluded.length) {
                    sm.x = e.excluded;
                }
                if (!explicitEntry(e) && e.shops && e.shops.length) {
                    sm.s = e.shops.map(x => String(x).toLowerCase());
                }
                return { ...it, sm };
            }
            return it;
        });
    }

    /**
     * Writes an item with the offers of its products when it has offers and the Bring! adapter can take them.
     *
     * @param {string} name list name
     * @param {string[]} notes notes of the product that was tapped
     * @param {unknown} [shops] the markets the user chose in the app, none = all: only their offers go on the list
     * @param {string} [productId] the product that was tapped: only its offers and notes go on the list, not those of other products with the same list name
     * @returns {Promise<{ ok: boolean, offers?: boolean, error?: string } | null>} result, null when the normal way is to be used
     */
    async putWithOffers(name, notes, shops, productId) {
        const script = this.shopping && this.shopping.mode === 'script' && this.offers;
        if (!script && (!this.offerBring || !(await this.offerBring.supported()))) {
            return null;
        }
        const snap = this.offers.snapshot(this.inv.data.products);
        const d = snap && this.describeList(snap)(name, productId ? [productId] : undefined);
        const chosen = cleanShops(shops);
        if (d) {
            d.offers = byShops(d.offers, chosen);
        }
        if (!d || !d.offers.length) {
            return null;
        }
        if (script) {
            const first = d.offers.find(o => o.pic || o.image);
            const picture = first ? first.image || this.offers.pictureUrl(first.pic) || '' : '';
            return await this.scriptPut(name, [...notes, ...d.personal], d.offers, snap.today, picture);
        }
        const r = await this.offerBring.put({
            name,
            personal: [...notes, ...d.personal],
            offers: d.offers,
            today: snap.today,
            shops: chosen,
            products: productId ? [productId] : [],
        });
        return r.ok ? { ok: true, offers: true } : { ok: false, error: r.error };
    }

    /**
     * @param {{ byProduct: Record<string, { offers: object[] }> }} snap offers by product
     * @returns {(name: string, ids?: string[]) => { personal: string[], offers: object[] } | null} the offers and notes of the products of a list item, of the products with these ids only when given
     */
    describeList(snap) {
        return (name, ids) => {
            const key = offerNorm(name);
            const only = Array.isArray(ids) && ids.length ? new Set(ids) : null;
            const mine = Object.values(this.inv.data.products).filter(p =>
                only ? only.has(p.id) : offerNorm(this.inv.listNameOf(p)) === key,
            );
            const withOffers = mine.filter(p => snap.byProduct[p.id] && snap.byProduct[p.id].offers.length);
            return {
                personal: withOffers.flatMap(p => this.inv.bringNotesOf(p)),
                offers: withOffers.flatMap(p => snap.byProduct[p.id].offers),
            };
        };
    }

    /**
     * Passes the settings for the names on the shopping list to the inventory.
     */
    applyCatalog() {
        const on = this.config.listCatalog !== false;
        this.inv.catalog = on ? this.catalogNames || [] : [];
        this.inv.catalogRest = this.config.listCatalogRest !== false;
        this.inv.catalogProducts = on && this.config.listCatalogProducts !== false;
    }

    /**
     * The names of the Bring! catalog, to name offers like Bring! does ("Hackfleisch gemischt" becomes the item
     * "Hackfleisch" with the note "gemischt"). Read once a week, kept in a data point.
     */
    async loadBringCatalog() {
        if (!this.shopping || this.shopping.mode === 'off' || this.config.listCatalog === false) {
            return;
        }
        let names = [];
        let ts = 0;
        try {
            const s = await this.getStateAsync('shopping.bringCatalog');
            const v = s && s.val ? JSON.parse(String(s.val)) : null;
            if (v && Array.isArray(v.names)) {
                names = v.names.map(String);
                ts = Number(v.ts) || 0;
            }
        } catch {
            names = [];
        }
        if (!names.length || Date.now() - ts > 7 * 86400000) {
            try {
                names = await loadCatalog();
                await this.setState('shopping.bringCatalog', JSON.stringify({ ts: Date.now(), names }), true);
            } catch (e) {
                this.log.warn(`Bring! catalog could not be read, offers keep their names: ${e.message}`);
            }
        }
        this.catalogNames = names;
        this.applyCatalog();
        this.log.debug(`Bring! catalog: ${names.length} items`);
    }

    /**
     * Sets up the offers on the Bring! list: only with a Bring! list and saved offers.
     */
    async initOfferBring() {
        this.offerBring = null;
        const sh = this.shopping;
        if (!sh || !sh.direct || !this.offers || !this.offers.previewSources.length) {
            return;
        }
        let ledger = {};
        try {
            const s = await this.getStateAsync('shopping.offerLedger');
            const v = s && s.val ? JSON.parse(String(s.val)) : {};
            ledger = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
        } catch {
            ledger = {};
        }
        this.offerBring = new OfferBring({
            base: sh.listBase,
            io: { ...sh.direct.io(sh.listBase).io, sleep: ms => sh.sleep(ms) },
            // the picture goes to Bring! as it is, no file and no folder
            prepareImage: async (name, url) => {
                const p = await prepareBytes(url);
                return {
                    command: { name, imageBase64: p.bytes.toString('base64'), overwrite: true },
                    cleanup: async () => {},
                };
            },
            log: (level, msg) => this.log[level](msg),
            ledger,
            saveLedger: () => this.setState('shopping.offerLedger', JSON.stringify(ledger), true).then(() => undefined),
            images: this.config.offersBringImages !== false,
            idle: () => (sh.special ? sh.special.idle() : Promise.resolve()),
        });
        // offers change during the day: bring the notes of the items on the list up to date
        this.setInterval(() => this.refreshListOffers(), 3600000);
        this.setTimeout(() => this.refreshListOffers(), 60000);
    }

    /**
     * Brings the notes of items with offers that are on the Bring! list up to date.
     */
    async refreshListOffers() {
        if (!this.offerBring || this.closing) {
            return;
        }
        try {
            if (!(await this.offerBring.supported())) {
                return;
            }
            const snap = this.offers.snapshot(this.inv.data.products);
            if (!snap) {
                return;
            }
            const r = await this.offerBring.refresh(this.describeList(snap), snap.today);
            if (r.updated.length) {
                this.log.info(`Bring: offers updated for ${r.updated.join(', ')}`);
            }
        } catch (e) {
            this.log.warn(`Bring: offers could not be updated: ${e.message}`);
        }
    }

    /**
     * @param {string[]} names candidate item names
     */
    async removeFromList(names) {
        if (!this.shopping) {
            return { ok: false, error: 'Not ready' };
        }
        try {
            const r = await this.shopping.removeNow(names);
            for (const n of names) {
                await this.offerBring?.forget(n);
            }
            return r;
        } catch (e) {
            this.log.warn(`Shopping list: ${e.message}`);
            return { ok: false, error: e.message };
        }
    }

    /**
     * When the standard shelf life is filled in automatically.
     *
     * @returns {'always' | 'headless' | 'off'} mode
     */
    autoShelfMode() {
        return ['always', 'headless', 'off'].includes(this.config.autoShelfMode) ? this.config.autoShelfMode : 'always';
    }

    /**
     * Shelf life in a freezer location for products without their own value.
     *
     * @returns {number} days, 0 if switched off
     */
    freezeDefaultDays() {
        const v = this.config.freezeDefaultDays;
        if (v === undefined || v === null || v === '') {
            return 180;
        }
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n > 0 ? Math.min(n, 3650) : 0;
    }

    /**
     * Switches the automatic shelf life on or off for the next booking.
     *
     * @param {boolean} fromApp booking comes from the app (someone can type a date)
     */
    applyAuto(fromApp) {
        const mode = this.autoShelfMode();
        this.inv.autoShelf = mode !== 'off';
        this.inv.autoDate = fromApp ? mode === 'always' : mode !== 'off';
        this.inv.autoScope = this.config.autoShelfScope === 'dry' ? 'dry' : 'all';
        this.inv.listByGroup = this.config.listByGroup !== false;
        this.applyCatalog();
        this.inv.freezeDefault = this.freezeDefaultDays();
    }

    /**
     * Best-before settings, validated.
     *
     * @returns {{bestBeforeMode: 'off' | 'product' | 'batch', bestBeforeWarnDays: number}} settings
     */
    bestBeforeConfig() {
        const mode = ['product', 'batch'].includes(this.config.bestBeforeMode) ? this.config.bestBeforeMode : 'off';
        const days = Math.floor(Number(this.config.bestBeforeWarnDays));
        return {
            bestBeforeMode: mode,
            bestBeforeWarnDays: Number.isFinite(days) && days >= 0 && days <= 365 ? days : 7,
        };
    }

    /**
     * Label buttons chosen in the settings.
     *
     * @returns {string[]} names of the enabled buttons
     */
    labelButtons() {
        const known = ['ean', 'qr', 'qrOnly', 'shelf', 'box', 'opened', 'freezer', 'eanProduct', 'freezerEan'];
        const a = Array.isArray(this.config.labelButtons) ? this.config.labelButtons : ['ean', 'qr'];
        return a.filter(x => known.includes(x));
    }

    async updateStats() {
        await this.syncOwnDb().catch(e => this.log.warn(`Own database: ${e.message}`));
        this.inv.listByGroup = this.config.listByGroup !== false;
        const low = this.inv.lowStockNames();
        const items = this.inv.inventoryList();
        const bb = this.bestBeforeConfig();
        const expiring = this.inv.expiryList(bb.bestBeforeMode, bb.bestBeforeWarnDays);
        const cons = this.inv.consumablesList(bb.bestBeforeMode, bb.bestBeforeWarnDays);
        const recent = this.inv.recentHistory(24);
        await Promise.all([
            this.setState('stats.consumables', JSON.stringify(cons), true),
            this.setState(
                'stats.consumablesText',
                cons.map(x => consumableLine(x, this.lang, this.config.dateFormat)).join('\n'),
                true,
            ),
            this.setState('history.last24h', JSON.stringify(recent), true),
            this.setState('history.last24hCount', recent.length, true),
            this.setState('stats.products', Object.keys(this.inv.data.products).length, true),
            this.setState('stats.locations', Object.keys(this.inv.data.locations).length, true),
            this.setState('stats.lowStockCount', low.length, true),
            this.setState('stats.lowStockList', JSON.stringify(low), true),
            this.setState('stats.inventory', JSON.stringify(items), true),
            this.setState('stats.inventoryHtml', inventoryHtml(items, texts(this.lang)), true),
            this.setState('stats.consumption', JSON.stringify(this.inv.consumption(30)), true),
            this.setState('stats.expiringCount', expiring.length, true),
            this.setState('stats.expiring', JSON.stringify(expiring), true),
            this.setState('stats.expiringHtml', expiringHtml(expiring, texts(this.lang), this.config.dateFormat), true),
        ]);
    }

    /**
     * Certificate that devices have to trust, as DER for the .cer download.
     *
     * @returns {Promise<Buffer | null>} certificate or null
     */
    async deviceCertificate() {
        if (!this.config.secure) {
            return null;
        }
        try {
            const res = await this.getCertificatesAsync(
                this.config.certPublic || 'defaultPublic',
                this.config.certPrivate || 'defaultPrivate',
                this.config.certChained || '',
            );
            const certs = res && res[0];
            const pem = String((certs && (certs.ca || certs.cert)) || '');
            const blocks = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
            if (!blocks || !blocks.length) {
                return null;
            }
            return new crypto.X509Certificate(blocks[blocks.length - 1]).raw;
        } catch (e) {
            this.log.debug(`No device certificate: ${e.message}`);
            return null;
        }
    }

    /**
     * @param {string} id state id
     * @param {ioBroker.State | null | undefined} state state
     */
    async onStateChange(id, state) {
        if (!state || this.closing) {
            return;
        }
        const own = id.startsWith(`${this.namespace}.`);
        if (own) {
            if (id === `${this.namespace}.scanner.input` && !state.ack) {
                await this.handleScan(String(state.val ?? ''));
                await this.setState('scanner.input', state.val, true);
            } else if (id === `${this.namespace}.scanner.active` && !state.ack) {
                if (!state.val) {
                    this.scanEngine.handle('SM:CANCEL');
                    this.clearTimeout(this.scanTimer);
                }
                await this.setState('scanner.active', !!state.val, true);
            }
            if (id === `${this.namespace}.check.request` && !state.ack) {
                await this.runCheck(String(state.val ?? ''));
                await this.setState('check.request', '', true);
            } else if (id === `${this.namespace}.check.addMissing` && !state.ack) {
                await this.addMissingToList();
            }
            if (id === `${this.namespace}.shopping.addItem` && !state.ack) {
                const r = await this.addToList(String(state.val ?? ''));
                if (r.ok) {
                    await this.setState('shopping.addItem', state.val, true);
                }
            }
            return;
        }
        if (this.offers && this.offers.isOfferState(id)) {
            this.offersChanged();
        } else if (this.offers && this.offers.isRuleState(id)) {
            this.offers.scheduleSync(() => this.inv.data.products);
        }
        if (this.shopping && id === this.shopping.contentId && state.ack) {
            try {
                this.web?.broadcast('bring', this.markBring(await this.shopping.content()));
            } catch (e) {
                this.log.debug(`Shopping list update failed: ${e.message}`);
            }
        }
    }

    /**
     * New saved offers: read them, show them in the app and bring the Bring! list up to date.
     */
    offersChanged() {
        if (!this.offers || this.closing) {
            return;
        }
        this.offers.scheduleRefresh(() => {
            this.web?.broadcast('offers', this.offers.snapshot(this.inv.data.products));
            this.refreshListOffers().catch(() => {});
        });
    }

    /**
     * Booking made by the scanner mode: same follow-up as a booking from the app.
     *
     * @param {object} cmd command
     */
    scanBook(cmd) {
        this.inv.bbMode = this.bestBeforeConfig().bestBeforeMode;
        this.applyAuto(false);
        const r = this.inv.handle(cmd);
        this.scheduleSave();
        this.afterChange(r.reorder, r.restock, r.lower, r.qty).catch(e =>
            this.log.warn(`Post-processing failed: ${e.message}`),
        );
        return r;
    }

    /**
     * @param {string} code scanned code
     * @param {number} [at] time of the scan in ms (reading and joining the lines takes a moment)
     */
    async handleScan(code, at = Date.now()) {
        const text = code.trim().slice(0, 400);
        if (!text) {
            return;
        }
        await this.setState('scanner.lastCode', text, true);
        if ((await this.getStateAsync('scanner.active'))?.val !== true) {
            this.log.debug(`Scanner is off, ignoring code: ${text}`);
            return;
        }
        this.log.debug(`Scanned code: ${text}`);
        this.scanEngine.inv = this.inv;
        // a barcode nobody knows yet is created first (Open Food Facts), then booked like any other
        // a label of a scale (GS1 data matrix) is reduced to its article number, produce numbers (PLU) included
        // a medicine pack (data matrix) is reduced to its barcode number, the best-before date on it is booked with the stock
        const info = codes.info(text);
        const scanned = info.code || scanCode(text);
        this.scanEngine.dateHint = info.expiry;
        const made =
            this.scanEngine.isNewBarcode(scanned) || this.scanEngine.isNewPlu(scanned)
                ? await this.createScannedProduct(scanned)
                : null;
        const r = this.scanEngine.handle(scanned, at);
        this.scanEngine.dateHint = '';
        if (made) {
            r.text = this.scanEngine.say(made.incomplete ? 'createdIncomplete' : 'created', made.name) + r.text;
        }
        await this.publishScan(r);
        this.armScanTimer();
    }

    /**
     * New product from a scanned barcode: data from Open Food Facts, otherwise an incomplete placeholder
     * that shows up as a hint in the app.
     *
     * @param {string} ean barcode
     * @returns {Promise<{name: string, incomplete: boolean} | null>} the new product, null when it could not be saved
     */
    async createScannedProduct(ean) {
        if (pluOf(ean)) {
            // a number that is on no list (a store's own number on a scale label) gets a placeholder to be renamed once
            const plu = (await this.pluProduct(ean)) || {
                name: `${this.lang === 'de' ? 'Neues Produkt' : 'New product'} ${ean}`,
                category: 'Lebensmittel',
                type: 'count',
                incomplete: true,
            };
            if (this.closing) {
                return null;
            }
            try {
                this.scanBook({ action: 'saveProduct', product: { incomplete: false, ...plu, ean, source: 'plu' } });
                return { name: plu.name, incomplete: !!plu.incomplete };
            } catch (e) {
                this.log.warn(`Could not create product for PLU ${ean}: ${e.message}`);
                return null;
            }
        }
        let found = null;
        let own = null;
        // a code of letters and digits (Amazon FNSKU, shop article number) is in no public database
        const text = !/^\d+$/.test(ean);
        try {
            own = await this.ownDb.find(ean);
        } catch (e) {
            this.log.debug(`Own database lookup failed: ${e.message}`);
        }
        if (own) {
            found = { ...own, incomplete: false };
        }
        try {
            if (!found && !text && this.ownDb.mode !== 'only') {
                // books and the pharmacy shops have catalogues of their own: the one that the settings put first is
                // asked first, the other one after the food databases (the shops also know ordinary barcodes)
                const order = lookupOrder(this.config.lookupOrder);
                const kind = codes.kindOf(ean);
                const isBook = ['isbn', 'ismn', 'issn'].includes(kind);
                const own1 = isBook ? 'books' : 'pharmacy';
                // the catalogue that belongs to the code (books for an ISBN, pharmacy shops for a PZN) is always asked first
                const first = isBook || kind === 'pzn' ? true : order[0] === own1;
                const ask = async () => {
                    const r = isBook
                        ? await bookLookup(ean, { ...this.bookTimers(), lang: this.lang })
                        : await this.pharmacyProduct(ean);
                    return r ? { ...r } : null;
                };
                if (first) {
                    found = await ask();
                }
                if (!found) {
                    // the same chain as in the app: the Open Facts databases, dm right after the first one
                    found = await lookupBarcode(ean, {
                        lang: this.lang,
                        order,
                        afterFirst: isBook ? undefined : () => this.dmProduct(ean),
                    });
                }
                if (!found && !first) {
                    found = await ask();
                }
            }
        } catch (e) {
            this.log.debug(`Open Food Facts lookup failed: ${e.message}`);
        }
        if (this.closing) {
            return null;
        }
        const product = found
            ? { ...found, ean, source: own ? 'own' : found.source || 'off', incomplete: false }
            : {
                  name: `${this.lang === 'de' ? 'Neues Produkt' : 'New product'} ${ean}`,
                  ean,
                  incomplete: true,
                  ...(codes.kindOf(ean) === 'pzn' ? { category: 'Medikamente' } : {}),
              };
        try {
            this.scanBook({ action: 'saveProduct', product });
            return { name: product.name, incomplete: product.incomplete };
        } catch (e) {
            this.log.warn(`Could not create product for ${ean}: ${e.message}`);
            return null;
        }
    }

    /**
     * @param {{text: string, ok: boolean, earlier?: object}} r result of the scan engine
     */
    async publishScan(r) {
        if (r.earlier) {
            await this.publishScan(r.earlier);
        }
        if (r.text) {
            this.log.info(
                `Scanner: ${String(r.text)
                    .replace(/\s*\n\s*/g, ' ')
                    .trim()}`,
            );
        }
        await this.setState('scanner.result', r.text, true);
        if (r.rule) {
            await this.setState('scanner.lastAction', r.text, true);
        }
        if (r.shop) {
            if (r.shop.op === 'add') {
                await this.addToList(r.shop.name);
            } else {
                await this.removeFromList(r.shop.names.filter(Boolean));
            }
        }
    }

    /** Reads the keyboard-like scanner chosen in the settings. */
    startScannerDevice() {
        const path = String(this.config.scannerDevice || '').trim();
        if (!path || !(path.startsWith('/dev/input/') || path.startsWith('name:'))) {
            return;
        }
        this.reader = new InputReader({
            path,
            prefix: String(this.config.scannerPrefix || ''),
            suffix: String(this.config.scannerSuffix || ''),
            layout: this.config.scannerLayout === 'de' ? 'de' : 'us',
            setTimeout: (fn, ms) => this.setTimeout(fn, ms),
            clearTimeout: h => h && this.clearTimeout(h),
            log: this.log,
            onScan: text => {
                if (this.closing) {
                    return;
                }
                // a QR code with several lines (group + name) arrives as separate scans a split second apart: join them
                // barcodes and control codes are scans of their own: never join them with a neighbouring line
                const single = l => /^\d{6,14}$/.test(l) || /^SM:/i.test(l);
                if (this.lineBuf && (single(text) || single(this.lineBuf))) {
                    this.flushScanLine();
                }
                if (!this.lineBuf) {
                    // the time of the scan itself counts for the repeated-scan window, not the time it has been processed
                    this.lineAt = Date.now();
                }
                this.lineBuf = this.lineBuf ? `${this.lineBuf}\n${text}` : text;
                this.clearTimeout(this.lineTimer);
                this.lineTimer = this.setTimeout(() => this.flushScanLine(), 300);
            },
        });
        this.reader.start();
    }

    /** Hands the waiting scan line over to the booking. */
    flushScanLine() {
        this.clearTimeout(this.lineTimer);
        const joined = this.lineBuf;
        if (!joined) {
            return;
        }
        const at = this.lineAt || Date.now();
        this.lineBuf = '';
        this.lineAt = 0;
        // one scan after the other, a lookup of a new barcode must not overtake the next scan
        this.scanChain = (this.scanChain || Promise.resolve())
            .then(() => this.handleScan(joined, at))
            .catch(e => this.log.warn(`Scan failed: ${e.message}`));
    }

    armScanTimer() {
        this.clearTimeout(this.scanTimer);
        const at = this.scanEngine.deadline;
        if (!at || this.closing) {
            return;
        }
        this.scanTimer = this.setTimeout(
            async () => {
                this.scanEngine.inv = this.inv;
                const r = this.scanEngine.flush(Date.now());
                if (r) {
                    await this.publishScan(r);
                }
            },
            // the next scan needs a moment to be read and joined before the engine sees it: wait for it
            Math.max(0, at - Date.now()) + 50 + SCAN_LAG_MS,
        );
    }

    /**
     * Creates a self-signed certificate and stores it in the ioBroker certificate collection.
     *
     * @returns {Promise<object>} answer for the admin UI
     */
    async makeCertificate() {
        try {
            const r = createCertificate();
            const obj = await this.getForeignObjectAsync('system.certificates');
            if (!obj) {
                return { error: 'Certificate collection not found' };
            }
            obj.native = obj.native || {};
            obj.native.certificates = obj.native.certificates || {};
            obj.native.certificates[NAMES.pub] = r.cert;
            obj.native.certificates[NAMES.priv] = r.key;
            await this.setForeignObjectAsync('system.certificates', obj);
            this.log.info(`Self-signed certificate created, valid until ${r.notAfter.toISOString().slice(0, 10)}`);
            return {
                result: `OK ${r.notAfter.toISOString().slice(0, 10)}: ${r.names.join(', ')}`,
                native: { secure: true, certPublic: NAMES.pub, certPrivate: NAMES.priv, certChained: '' },
            };
        } catch (e) {
            this.log.error(`Cannot create the certificate: ${e.message}`);
            return { error: e.message };
        }
    }

    /**
     * Answers the admin UI: list of the Bring! lists found in this installation.
     *
     * @param {ioBroker.Message} obj message
     */
    async onMessage(obj) {
        if (obj && obj.command === 'createCertificate' && obj.callback) {
            this.sendTo(obj.from, obj.command, await this.makeCertificate(), obj.callback);
            return;
        }
        if (obj && obj.command === 'getNotifAdapters' && obj.callback) {
            let adapters = [];
            try {
                const view = await this.getObjectViewAsync('system', 'instance', {
                    startkey: 'system.adapter.',
                    endkey: 'system.adapter.\u9999',
                });
                adapters = (view.rows || [])
                    .map(r => r.id.replace('system.adapter.', ''))
                    .filter(id => NOTIFY_ADAPTERS.some(n => id.startsWith(n)) || id.startsWith('telegrammenu2'))
                    .map(id => ({ label: id, value: id }));
            } catch (e) {
                this.log.warn(`Could not read the notification adapters: ${e.message}`);
            }
            this.sendTo(obj.from, obj.command, adapters, obj.callback);
            return;
        }
        if (obj && obj.command === 'testNotification' && obj.callback) {
            const msg = obj.message || {};
            if (!msg.notifyAdapter) {
                this.sendTo(obj.from, obj.command, { error: 'No notification adapter selected' }, obj.callback);
                return;
            }
            const clean = v => (v && v !== 'undefined' ? String(v) : '');
            deliver(
                this,
                { instance: String(msg.notifyAdapter), target: clean(msg.target), area: clean(msg.area) },
                (NOTIFY_TEXT[this.lang] || NOTIFY_TEXT.en).test,
            );
            this.sendTo(obj.from, obj.command, { result: 'OK' }, obj.callback);
            return;
        }
        if (obj && obj.command === 'getCertCollections' && obj.callback) {
            let collections = [];
            try {
                const certs = await this.getForeignObjectAsync('system.certificates');
                collections = Object.keys((certs && certs.native && certs.native.collections) || {}).map(name => ({
                    label: name,
                    value: name,
                }));
            } catch (e) {
                this.log.warn(`Could not read the certificate collections: ${e.message}`);
            }
            this.sendTo(obj.from, obj.command, collections, obj.callback);
            return;
        }
        if (obj && obj.command === 'findStores' && obj.callback) {
            const msg = obj.message || {};
            let list = [];
            try {
                list = await findStores(String(msg.chain || ''), String(msg.zip || ''), {
                    lang: this.lang,
                    // one list per shop: the chosen markets stay in the list and every market can be taken off again
                    emptyEntry: false,
                    keep: this.config[FIELD_OF[String(msg.chain || '')]],
                });
            } catch (e) {
                this.log.warn(`Store search for ${String(msg.chain).slice(0, 20)} failed: ${e.message}`);
            }
            this.sendTo(obj.from, obj.command, list, obj.callback);
            return;
        }
        if (obj && obj.command === 'getBringLists' && obj.callback) {
            this.sendTo(obj.from, obj.command, await this.bringLists(obj.message), obj.callback);
            return;
        }
        if (obj && obj.command === 'getLocations' && obj.callback) {
            const list = Object.values(this.inv.data.locations || {}).map(l => ({
                label: l.group ? `${l.group} · ${l.name}` : l.name,
                value: l.id,
            }));
            this.sendTo(obj.from, obj.command, list, obj.callback);
            return;
        }
        if (obj && obj.command === 'getInputDevices' && obj.callback) {
            this.sendTo(obj.from, obj.command, listDevices(), obj.callback);
            return;
        }
    }

    /**
     * The lists of a Bring! account for the drop-down in the settings. The e-mail and password that are typed in
     * the settings are tried first (they may not be saved yet), then the saved ones.
     *
     * @param {unknown} msg message of the settings page
     * @returns {Promise<{ label: string, value: string }[]>} lists
     */
    async bringLists(msg) {
        const m = msg && typeof msg === 'object' ? msg : {};
        const typed = { mail: String(m.mail || '').trim(), password: String(m.password || '') };
        const saved = {
            mail: String(this.config.bringMail || '').trim(),
            password: String(this.config.bringPassword || ''),
        };
        const tries = [typed, saved].filter(
            (t, i) => t.mail && t.password && (i === 0 || t.password !== typed.password),
        );
        let lastError = '';
        for (const t of tries) {
            try {
                const bring = new BringDirect({ ...t, list: '', log: () => {}, sleep: ms => this.delay(ms) });
                return (await bring.lists())
                    .filter(l => l && l.name)
                    .map(l => ({ label: String(l.name), value: String(l.name) }));
            } catch (e) {
                lastError = e.message;
            }
        }
        if (lastError) {
            this.log.warn(`Could not read the Bring! lists: ${lastError}`);
        }
        return [];
    }

    /**
     * Send a message through the selected notification adapter.
     *
     * @param {string} message text
     * @param {'info' | 'warn' | 'error'} severity telegrammenu2 message type
     */
    notify(message, severity = 'info') {
        const instance = String(this.config.notifyAdapter || '');
        if (!instance || !message) {
            return;
        }
        try {
            deliver(
                this,
                {
                    instance,
                    target: String(this.config.notifyTarget || ''),
                    area: String(this.config.notifyArea || ''),
                },
                message,
                severity,
            );
        } catch (e) {
            this.log.warn(`Could not send the notification: ${e.message}`);
        }
    }

    /**
     * Plan the daily message about expired and expiring products.
     */
    scheduleNotify() {
        if (this.notifyTimer) {
            this.clearTimeout(this.notifyTimer);
            this.notifyTimer = null;
        }
        const bb = this.bestBeforeConfig();
        const expiry = !!this.config.notifyExpiry && bb.bestBeforeMode !== 'off';
        if (!this.config.notifyAdapter || (!expiry && this.inventoryDays() <= 0)) {
            return;
        }
        this.notifyTimer = this.setTimeout(
            () => {
                this.notifyTimer = null;
                if (expiry) {
                    // with a list of days (e.g. 7,4,3,2,1,0) a message goes out only on exactly these days
                    const days = parseNotifyDays(this.config.notifyDays);
                    const list = this.inv
                        .expiryList(
                            bb.bestBeforeMode,
                            days.length ? Math.max(bb.bestBeforeWarnDays, ...days) : bb.bestBeforeWarnDays,
                        )
                        .filter(x => !days.length || days.includes(x.days));
                    const wording = k =>
                        String(this.config[k] || '')
                            .trim()
                            .slice(0, 300);
                    const message = expiryText(this.lang, list, {
                        line: wording('notifyExpiryLine'),
                        expiredTitle: wording('notifyExpiredTitle'),
                        soonTitle: wording('notifySoonTitle'),
                        dateFormat: this.config.dateFormat,
                    });
                    this.notify(message, list.some(x => x.expired) ? 'warn' : 'info');
                }
                this.inventoryReminder().catch(e => this.log.debug(`Stocktaking reminder: ${e.message}`));
                if (!this.closing) {
                    this.scheduleNotify();
                }
            },
            msUntil(String(this.config.notifyTime || '08:00')),
        );
    }

    /**
     * Days between stocktaking reminders, 0 = off.
     *
     * @returns {number} days
     */
    inventoryDays() {
        const n = Math.floor(Number(this.config.notifyInventoryDays));
        return Number.isFinite(n) && n > 0 && n <= 365 ? n : 0;
    }

    /**
     * Remind about a stocktaking when the last one (or the last reminder) is older than the configured interval.
     */
    async inventoryReminder() {
        const days = this.inventoryDays();
        if (!days) {
            return;
        }
        const now = Date.now();
        const lastStock = Math.max(
            0,
            ...this.inv.data.history.filter(h => h.kind === 'stocktake').map(h => Date.parse(h.time)),
            ...Object.values(this.inv.data.locations).map(l => Date.parse(l.stocktake || '') || 0),
        );
        let start = Number((await this.getStateAsync('stats.inventoryReminderStart'))?.val) || 0;
        if (!start) {
            start = now;
            await this.setState('stats.inventoryReminderStart', start, true);
        }
        const due = (lastStock || start) + days * 86400000 - 3600000;
        const sent = Number((await this.getStateAsync('stats.lastInventoryReminder'))?.val) || 0;
        // one message per due stocktaking: nothing more until a stocktaking has been done
        if (now >= due && sent < due) {
            this.notify((NOTIFY_TEXT[this.lang] || NOTIFY_TEXT.en).inventory, 'info');
            await this.setState('stats.lastInventoryReminder', now, true);
        }
    }

    /**
     * @param {() => void} callback completion callback
     */
    async onUnload(callback) {
        try {
            this.closing = true;
            this.shopping?.stop();
            this.offers?.stop();
            this.fetcher?.stop();
            this.reader?.stop();
            if (this.notifyTimer) {
                this.clearTimeout(this.notifyTimer);
            }
            if (this.scanTimer) {
                this.clearTimeout(this.scanTimer);
            }
            if (this.lineTimer) {
                this.clearTimeout(this.lineTimer);
            }
            this.web?.stop(h => this.clearInterval(h));
            if (this.httpServer) {
                this.httpServer.close();
                this.httpServer.closeAllConnections?.();
            }
            if (this.dirty && this.dataPath) {
                await this.saveNow();
            }
            // a second process that was started at the same time and stops itself must not reset the state of the one that runs
            if (this.connectionUp) {
                await this.setState('info.connection', false, true);
            }
        } catch (e) {
            this.log.error(`Error during unload: ${e.message}`);
        }
        callback();
    }
}

if (require.main !== module) {
    module.exports = options => new Shelfmate(options);
} else {
    new Shelfmate();
}
