'use strict';

const assert = require('node:assert');
const { Inventory } = require('./core');
const { ScanEngine, unitAmount, shortId } = require('./scanner');

/**
 * @param {string} lang language
 */
function setup(lang = 'en') {
    const inv = new Inventory(undefined, 'en');
    for (const [id, name, qr] of [
        ['a', 'Shelf A', 'Home\nShelfA'],
        ['b', 'Shelf B', ''],
    ]) {
        const r = inv.handle({ action: 'saveLocation', location: { group: 'Home', name, qr } });
        inv.data.locations[id] = { ...inv.data.locations[r.locationId], id };
        delete inv.data.locations[r.locationId];
    }
    const pa = inv.handle({ action: 'saveProduct', product: { name: 'Pasta', ean: '4000000000017', type: 'count' } });
    const fl = inv.handle({
        action: 'saveProduct',
        product: { name: 'Flour', ean: '4000000000024', type: 'weight', packageSize: '1 kg' },
    });
    const sc = new ScanEngine(inv, { timeoutMs: 10000, lang });
    return { inv, sc, pasta: pa.productId, flour: fl.productId };
}

describe('ScanEngine', () => {
    it('finds a location by the short id code of a barcode label', () => {
        const { inv, sc, pasta } = setup();
        const r = inv.handle({ action: 'saveLocation', location: { group: 'Home', name: 'Box' } });
        sc.handle('4000000000017', 1000);
        const res = sc.handle(`SM:L:${shortId(r.locationId)}`, 2000);
        assert.ok(res.ok, res.text);
        assert.strictEqual(inv.data.inventory[pasta][r.locationId], 1);
    });

    it('stocks in: product, then location', () => {
        const { inv, sc, pasta } = setup();
        assert.strictEqual(sc.handle('4000000000017', 0).action, 'wait');
        const r = sc.handle('Home\nShelfA', 1000);
        assert.strictEqual(r.ok, true);
        assert.strictEqual(r.action, 'in');
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
        assert.strictEqual(inv.data.history.slice(-1)[0].device, 'scanner');
    });

    it('recognises a location whose lines were joined', () => {
        const { inv, sc, pasta } = setup();
        sc.handle('4000000000017', 0);
        sc.handle('Home ShelfA', 100);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
    });

    it('takes out after two scans of the product at the location', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 3 });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 3 });
        sc.handle('4000000000017', 0);
        sc.handle('4000000000017', 500);
        const r = sc.handle('sm:l:b', 900);
        assert.strictEqual(r.action, 'out');
        assert.strictEqual(inv.data.inventory[pasta].b, 2);
        assert.strictEqual(inv.data.inventory[pasta].a, 3);
    });

    it('takes out automatically after the time from the location with the nearest best-before date', () => {
        const { inv, sc, pasta } = setup();
        inv.data.config = { ...inv.data.config, bestBeforeMode: 'batch' };
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2, bestBefore: '2027-05-01' });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 5, bestBefore: '2027-01-01' });
        sc.handle('4000000000017', 0);
        sc.handle('4000000000017', 100);
        assert.strictEqual(sc.flush(5000), null);
        const r = sc.flush(20000);
        assert.strictEqual(r.action, 'out');
        assert.strictEqual(inv.data.inventory[pasta].b, 4);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
    });

    it('takes out from the biggest stock without best-before dates', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2 });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 5 });
        sc.handle('4000000000017', 0);
        sc.handle('4000000000017', 100);
        sc.flush(20000);
        assert.strictEqual(inv.data.inventory[pasta].b, 4);
    });

    it('discards a single scan after the time', () => {
        const { inv, sc, pasta } = setup();
        sc.handle('4000000000017', 0);
        const r = sc.flush(20000);
        assert.strictEqual(r.action, 'timeout');
        assert.deepStrictEqual(inv.data.inventory[pasta] || {}, {});
    });

    it('uses the quantity code once and uses packages for weight', () => {
        const { inv, sc, pasta, flour } = setup();
        assert.strictEqual(sc.handle('SM:QTY:5', 0).action, 'qty');
        sc.handle('4000000000017', 100);
        sc.handle('Home\nShelfA', 200);
        assert.strictEqual(inv.data.inventory[pasta].a, 5);
        sc.handle('4000000000024', 300);
        sc.handle('Home\nShelfA', 400);
        assert.strictEqual(inv.data.inventory[flour].a, 1000);
        sc.handle('4000000000017', 500);
        sc.handle('Home\nShelfA', 600);
        assert.strictEqual(inv.data.inventory[pasta].a, 6);
    });

    it('cancels and rejects unknown codes', () => {
        const { sc } = setup('de');
        assert.strictEqual(sc.handle('123', 0).ok, false);
        sc.handle('4000000000017', 0);
        assert.strictEqual(sc.handle('SM:CANCEL', 10).action, 'cancel');
        assert.strictEqual(sc.deadline, 0);
    });

    it('stocking mode: location, products, same location again', () => {
        const { inv, sc, pasta, flour } = setup();
        assert.strictEqual(sc.handle('Home\nShelfA', 0).action, 'sessionStart');
        sc.handle('4000000000017', 1);
        sc.handle('4000000000017', 2);
        sc.handle('SM:QTY:3', 3);
        sc.handle('4000000000017', 4);
        sc.handle('4000000000024', 5);
        assert.strictEqual(inv.data.inventory[pasta].a, 5);
        assert.strictEqual(inv.data.inventory[flour].a, 1000);
        const r = sc.handle('Home\nShelfA', 6);
        assert.strictEqual(r.action, 'sessionEnd');
        assert.match(r.text, /6 items/);
        assert.strictEqual(sc.deadline, 0);
    });

    it('stocking mode ends by time, by another location and by cancel', () => {
        const { inv, sc, pasta } = setup();
        sc.handle('Home\nShelfA', 0);
        sc.handle('4000000000017', 1);
        assert.ok(sc.deadline > 100000);
        assert.strictEqual(sc.flush(400000).action, 'sessionEnd');
        sc.handle('Home\nShelfA', 500000);
        const r = sc.handle('SM:L:b', 500001);
        assert.strictEqual(r.action, 'sessionStart');
        assert.strictEqual(r.earlier.action, 'sessionEnd');
        sc.handle('4000000000017', 500002);
        assert.strictEqual(inv.data.inventory[pasta].b, 1);
        assert.strictEqual(sc.handle('SM:CANCEL', 500003).action, 'cancel');
        assert.strictEqual(sc.handle('4000000000017', 500004).action, 'wait');
    });

    it('does not take out more than there is at the chosen location', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 1 });
        sc.handle('SM:QTY:2', 0);
        sc.handle('4000000000017', 1);
        sc.handle('4000000000017', 2);
        const r = sc.handle('Home\nShelfA', 3);
        assert.strictEqual(r.ok, false);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
    });

    it('derives amounts from the package size', () => {
        assert.strictEqual(unitAmount({ type: 'count' }), 1);
        assert.strictEqual(unitAmount({ type: 'weight', packageSize: '500 g' }), 500);
        assert.strictEqual(unitAmount({ type: 'volume', packageSize: '1,5 l' }), 1500);
        assert.strictEqual(unitAmount({ type: 'weight', packageSize: '1 l' }), 0);
        assert.strictEqual(unitAmount({ type: 'weight', packageSize: '' }), 0);
    });

    it('undoes the last scan with SM:UNDO', () => {
        const { inv, sc, pasta } = setup();
        sc.handle('4000000000017', 0);
        sc.handle('Home\nShelfA', 1);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
        const r = sc.handle('SM:UNDO', 2);
        assert.ok(r.ok, r.text);
        assert.deepStrictEqual(inv.data.inventory[pasta] || {}, {});
        assert.strictEqual(sc.handle('SM:UNDO', 3).ok, false);
    });

    it('undoes an automatic take-out over several locations in one step', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 1 });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 1 });
        sc.handle('SM:QTY:2', 0);
        sc.handle('4000000000017', 1);
        sc.handle('4000000000017', 2);
        assert.ok(sc.flush(20000).ok);
        assert.strictEqual(Object.keys(inv.data.inventory[pasta] || {}).length, 0);
        assert.ok(sc.handle('SM:UNDO', 20001).ok);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
        assert.strictEqual(inv.data.inventory[pasta].b, 1);
    });

    it('does not undo a booking that was made elsewhere in between', () => {
        const { inv, sc, pasta } = setup();
        sc.handle('4000000000017', 0);
        sc.handle('Home\nShelfA', 1);
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 1 });
        const r = sc.handle('SM:UNDO', 2);
        assert.strictEqual(r.ok, false);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
    });

    it('books a spoiled take-out with SM:SPOIL', () => {
        const { inv, sc, pasta } = setup('de');
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2 });
        sc.handle('SM:SPOIL', 0);
        sc.handle('4000000000017', 1);
        sc.handle('4000000000017', 2);
        const r = sc.flush(20000);
        assert.match(r.text, /verdorben/);
        assert.strictEqual(inv.data.history[inv.data.history.length - 1].kind, 'spoiled');
        sc.handle('4000000000017', 30000);
        sc.handle('4000000000017', 30001);
        sc.flush(60000);
        assert.strictEqual(inv.data.history[inv.data.history.length - 1].kind, undefined);
    });

    it('marks a package as opened with SM:OPEN', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({
            action: 'saveProduct',
            product: { id: pasta, name: 'Pasta', ean: '4000000000017', openedDays: 5 },
        });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2 });
        assert.ok(sc.handle('SM:OPEN', 0).ok);
        const r = sc.handle('4000000000017', 1);
        assert.strictEqual(r.action, 'open');
        assert.ok(r.ok, r.text);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
        assert.ok(inv.data.batches[pasta].a.some(b => b.o));
        assert.strictEqual(sc.deadline, 0);
        assert.ok(sc.handle('SM:UNDO', 2).ok);
        assert.strictEqual(inv.data.batches[pasta], undefined);
    });

    it('takes out the opened package first, even when it is in another location than sealed stock', () => {
        const { inv, sc, pasta } = setup();
        inv.data.locations.a.freezer = true;
        inv.data.locations.a.openMove = 'b';
        inv.handle({
            action: 'saveProduct',
            product: { id: pasta, name: 'Pasta', ean: '4000000000017', openedDays: 2 },
        });
        const soon = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 3, bestBefore: soon });
        assert.ok(sc.handle('SM:OPEN', 0).ok);
        assert.ok(sc.handle('4000000000017', 1).ok);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
        assert.strictEqual(inv.data.inventory[pasta].b, 1);
        assert.ok(sc.handle('SM:OUT', 2).ok);
        assert.ok(sc.handle('4000000000017', 3).ok);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
        assert.strictEqual(inv.data.inventory[pasta].b, undefined);
    });

    it('dates all unopened stock with SM:DATE and can undo it', () => {
        const { inv, sc, pasta } = setup();
        inv.bbMode = 'batch';
        inv.autoShelf = false;
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 3 });
        assert.ok(sc.handle('SM:DATE:7', 0).ok);
        const r = sc.handle('4000000000017', 1);
        assert.strictEqual(r.action, 'date');
        assert.ok(r.ok, r.text);
        assert.deepStrictEqual(
            inv.data.batches[pasta].a.map(b => b.q),
            [3],
        );
        assert.match(inv.data.batches[pasta].a[0].d, /^\d{4}-\d\d-\d\d$/);
        assert.ok(sc.handle('SM:UNDO', 2).ok);
        assert.strictEqual(inv.data.batches[pasta], undefined);
        sc.handle('SM:DATE:7', 3);
        sc.handle('4000000000017', 4);
        sc.handle('SM:DATE:0', 5);
        assert.ok(sc.handle('4000000000017', 6).ok);
        assert.strictEqual(inv.data.batches[pasta], undefined);
    });
});

describe('ScanEngine new barcodes', () => {
    it('recognizes only unknown barcodes as new', () => {
        const { sc } = setup();
        assert.strictEqual(sc.isNewBarcode('4067517001728'), true);
        assert.strictEqual(sc.isNewBarcode('4000000000017'), false);
        assert.strictEqual(sc.isNewBarcode('SM:UNDO'), false);
        assert.strictEqual(sc.isNewBarcode('123'), false);
    });
});

describe('ScanEngine rules for repeated scans', () => {
    const rules = [
        { count: 3, action: 'stockLast' },
        { count: 4, action: 'empty' },
        { count: 5, action: 'shopAdd', value: '2' },
        { count: 6, action: 'stockQty', value: '6' },
        { count: 7, action: 'shopRemove' },
    ];
    /**
     * @param {number} n scans
     * @param {number} [gap] ms between scans
     */
    function scans(n, gap = 500) {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'b', delta: 2 });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 1 });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'b', delta: -1 });
        let last;
        for (let i = 0; i < n; i++) {
            last = sc.handle('4000000000017', 1000 + i * gap);
        }
        return { ...t, sc, last, end: 1000 + n * gap + 4000 };
    }

    it('stocks in at the last stocked location after three scans', () => {
        const { inv, sc, pasta, end } = scans(3);
        const r = sc.flush(end);
        assert.strictEqual(r.rule, 3);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
    });

    it('stocks in at a scanned location', () => {
        const { inv, sc, pasta } = scans(3);
        const r = sc.handle('Home Shelf B', 3000);
        assert.strictEqual(r.rule, 3);
        assert.strictEqual(inv.data.inventory[pasta].b, 2);
    });

    it('empties the stock after four scans', () => {
        const { inv, sc, pasta, end } = scans(4);
        assert.strictEqual(sc.flush(end).rule, 4);
        assert.deepStrictEqual(inv.data.inventory[pasta] || {}, {});
    });

    it('asks the shopping list with the value after five scans', () => {
        const { sc, end } = scans(5);
        const r = sc.flush(end);
        assert.deepStrictEqual([r.shop.op, r.shop.name], ['add', 'Pasta, 2']);
    });

    it('stocks in several after six scans and removes from the list after seven', () => {
        const a = scans(6);
        a.sc.flush(a.end);
        assert.strictEqual(a.inv.data.inventory[a.pasta].a, 7);
        const b = scans(7);
        assert.strictEqual(b.sc.flush(b.end).shop.op, 'remove');
    });

    it('counts a slow third scan as a new first scan', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 5 });
        sc.handle('4000000000017', 0);
        sc.handle('4000000000017', 500);
        const r = sc.handle('4000000000017', 6000);
        assert.ok(r.earlier && r.earlier.action === 'out');
        assert.strictEqual(t.inv.data.inventory[t.pasta].a, 4);
    });

    it('keeps the old behaviour without a rule for the number', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules: [] });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 5 });
        for (let i = 0; i < 3; i++) {
            sc.handle('4000000000017', i * 5000);
        }
        sc.flush(30000);
        assert.strictEqual(t.inv.data.inventory[t.pasta].a, 4);
    });

    it('runs a rule for two scans (open) and for three scans (take out), one scan stays stock in', () => {
        const mk = () => {
            const t = setup();
            const sc = new ScanEngine(t.inv, {
                timeoutMs: 10000,
                windowMs: 3000,
                rules: [
                    { count: 2, action: 'open' },
                    { count: 3, action: 'takeOut' },
                ],
            });
            t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 5 });
            return { ...t, sc };
        };
        const two = mk();
        two.sc.handle('4000000000017', 0);
        const wait = two.sc.handle('4000000000017', 300);
        assert.ok(/2x/.test(wait.text));
        const open = two.sc.flush(5000);
        assert.strictEqual(open.action, 'open');
        assert.strictEqual(two.inv.data.inventory[two.pasta].a, 5);
        const three = mk();
        for (let i = 0; i < 3; i++) {
            three.sc.handle('4000000000017', i * 300);
        }
        const out = three.sc.flush(5000);
        assert.strictEqual(out.action, 'out');
        assert.strictEqual(three.inv.data.inventory[three.pasta].a, 4);
    });

    it('treats a row "two scans = take out" like no row, with the long wait for a location', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, {
            timeoutMs: 10000,
            windowMs: 3000,
            rules: [
                { count: 2, action: 'takeOut' },
                { count: 3, action: 'open' },
            ],
        });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 5 });
        sc.handle('4000000000017', 0);
        const w = sc.handle('4000000000017', 300);
        assert.ok(!/2x/.test(w.text));
        assert.strictEqual(sc.flush(5000), null);
        const r = sc.flush(20000);
        assert.strictEqual(r.action, 'out');
        assert.strictEqual(t.inv.data.inventory[t.pasta].a, 4);
    });

    it('creates a product for a code of letters and digits, then books it', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules: [] });
        assert.strictEqual(sc.isNewBarcode('X001R86CKT'), true);
        assert.strictEqual(sc.isNewBarcode('SM:OUT'), false);
        t.inv.handle({ action: 'saveProduct', product: { name: 'Wasserfilter', ean: 'X001R86CKT', type: 'count' } });
        assert.strictEqual(sc.isNewBarcode('X001R86CKT'), false);
        assert.strictEqual(sc.handle('X001R86CKT', 0).ok, true);
    });

    it('takes out after two scans as before when no rule is set for two', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules: [{ count: 3, action: 'open' }] });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 5 });
        sc.handle('4000000000017', 0);
        sc.handle('4000000000017', 300);
        const r = sc.flush(20000);
        assert.strictEqual(r.action, 'out');
        assert.strictEqual(t.inv.data.inventory[t.pasta].a, 4);
    });

    it('opens a package with the open rule and closes it with the same code again', () => {
        const t = setup();
        const sc = new ScanEngine(t.inv, { timeoutMs: 10000, windowMs: 3000, rules: [{ count: 3, action: 'open' }] });
        t.inv.handle({ action: 'changeStock', productId: t.pasta, locationId: 'a', delta: 2 });
        const three = at => {
            for (let i = 0; i < 3; i++) {
                sc.handle('4000000000017', at + i * 300);
            }
            return sc.flush(at + 5000);
        };
        const open = three(0);
        assert.strictEqual(open.action, 'open');
        assert.ok(t.inv.data.batches[t.pasta].a.some(b => b.o));
        const close = three(20000);
        assert.strictEqual(close.action, 'close');
        assert.ok(!t.inv.data.batches[t.pasta].a.some(b => b.o));
    });

    describe('ScanEngine best-before date block and copy', () => {
        const day = n => {
            const t = new Date(Date.now() + n * 86400000);
            return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        };
        const fresh = () => {
            const t = setup();
            t.inv.bbMode = 'batch';
            return t;
        };

        it('gives every product stocked in after SM:DATE the date', () => {
            const { inv, sc, pasta, flour } = fresh();
            sc.handle('Home Shelf A', 0);
            assert.strictEqual(sc.handle('SM:DATE:7', 100).action, 'mark');
            sc.handle('4000000000017', 200);
            sc.handle('4000000000024', 300);
            assert.strictEqual(inv.data.batches[pasta].a[0].d, day(7));
            assert.strictEqual(inv.data.batches[flour].a[0].d, day(7));
            sc.handle('SM:DATE:0', 400);
            sc.handle('4000000000017', 500);
            assert.strictEqual(inv.data.batches[pasta].a.find(b => b.d === day(7)).q, 1);
        });

        it('copies the date of a product to the following ones', () => {
            const { inv, sc, pasta, flour } = fresh();
            inv.handle({
                action: 'changeStock',
                productId: flour,
                locationId: 'b',
                delta: 1000,
                bestBefore: '2031-02-03',
            });
            sc.handle('Home Shelf A', 0);
            assert.strictEqual(sc.handle('SM:COPY', 100).action, 'mark');
            assert.strictEqual(sc.handle('4000000000024', 200).action, 'copy');
            sc.handle('4000000000017', 300);
            assert.strictEqual(inv.data.batches[pasta].a[0].d, '2031-02-03');
        });

        it('copies a date onto existing stock outside the stocking mode', () => {
            const { inv, sc, pasta, flour } = fresh();
            inv.handle({
                action: 'changeStock',
                productId: flour,
                locationId: 'b',
                delta: 1000,
                bestBefore: '2031-02-03',
            });
            inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2 });
            sc.handle('SM:COPY', 0);
            sc.handle('4000000000024', 100);
            const r = sc.handle('4000000000017', 200);
            assert.strictEqual(r.action, 'date');
            assert.strictEqual(inv.data.batches[pasta].a[0].d, '2031-02-03');
        });

        it('says so when the source product has no date', () => {
            const { sc } = fresh();
            sc.handle('SM:COPY', 0);
            assert.strictEqual(sc.handle('4000000000017', 100).ok, false);
        });
    });
});

describe('ScanEngine counting mode', () => {
    /**
     * @param {object} [opt] options
     */
    function counting(opt = {}) {
        const t = setup();
        t.sc = new ScanEngine(t.inv, { timeoutMs: 10000, countMode: true, ...opt });
        return t;
    }

    it('stocks in one piece per scan at the last location', () => {
        const { inv, sc, pasta } = counting();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'b', delta: 1 });
        for (let i = 0; i < 3; i++) {
            const r = sc.handle('4000000000017', i * 1000);
            assert.strictEqual(r.ok, true, r.text);
            assert.strictEqual(r.action, 'in');
        }
        assert.strictEqual(inv.data.inventory[pasta].b, 4);
        assert.strictEqual(sc.deadline, 0);
    });

    it('uses the default location, by id or name, for a product that was never stocked in', () => {
        for (const defaultLocation of ['a', 'Shelf A']) {
            const { inv, sc, pasta } = counting({ defaultLocation });
            assert.strictEqual(sc.handle('4000000000017', 0).ok, true);
            assert.strictEqual(inv.data.inventory[pasta].a, 1);
        }
    });

    it('takes the only location there is when no default is set', () => {
        const { inv, sc, pasta } = counting();
        for (const id of Object.keys(inv.data.locations)) {
            if (id !== 'a') {
                delete inv.data.locations[id];
            }
        }
        assert.strictEqual(sc.handle('4000000000017', 0).ok, true);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
    });

    it('asks for a default location when none is known', () => {
        const { inv, sc, pasta } = counting();
        const r = sc.handle('4000000000017', 0);
        assert.strictEqual(r.ok, false);
        assert.match(r.text, /default location/);
        assert.strictEqual(inv.data.inventory[pasta], undefined);
    });

    it('takes the quantity code into account and can be undone per scan', () => {
        const { inv, sc, pasta } = counting({ defaultLocation: 'a' });
        sc.handle('SM:QTY:5', 0);
        sc.handle('4000000000017', 100);
        assert.strictEqual(inv.data.inventory[pasta].a, 5);
        sc.handle('SM:UNDO', 200);
        assert.ok(!inv.data.inventory[pasta]?.a);
    });

    it('still stocks in at a chosen location when its code is scanned first', () => {
        const { inv, sc, pasta } = counting({ defaultLocation: 'a' });
        sc.handle('Home Shelf B', 0);
        sc.handle('4000000000017', 100);
        assert.strictEqual(inv.data.inventory[pasta].b, 1);
    });
});

describe('ScanEngine SM:OUT', () => {
    it('takes out every product until the code is scanned again', () => {
        const { inv, sc, pasta } = setup();
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 5 });
        assert.strictEqual(sc.handle('SM:OUT', 0).action, 'outStart');
        assert.strictEqual(sc.deadline > 0, true);
        for (let i = 1; i <= 2; i++) {
            const r = sc.handle('4000000000017', i * 1000);
            assert.strictEqual(r.action, 'out');
            assert.strictEqual(r.ok, true, r.text);
        }
        assert.strictEqual(inv.data.inventory[pasta].a, 3);
        const end = sc.handle('SM:OUT', 4000);
        assert.strictEqual(end.action, 'outEnd');
        assert.match(end.text, /2 items/);
        // the next scan waits for a location again
        assert.strictEqual(sc.handle('4000000000017', 5000).action, 'wait');
    });

    it('works in counting mode and ends by time or SM:CANCEL', () => {
        const { inv, pasta } = setup();
        const sc = new ScanEngine(inv, { timeoutMs: 10000, countMode: true, defaultLocation: 'a' });
        inv.handle({ action: 'changeStock', productId: pasta, locationId: 'a', delta: 2 });
        sc.handle('SM:OUT', 0);
        sc.handle('4000000000017', 1000);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
        assert.strictEqual(sc.flush(1000 + 400000).action, 'outEnd');
        // back to stocking in
        sc.handle('4000000000017', 500000);
        assert.strictEqual(inv.data.inventory[pasta].a, 2);
        sc.handle('SM:OUT', 600000);
        assert.strictEqual(sc.handle('SM:CANCEL', 601000).action, 'cancel');
        sc.handle('4000000000017', 602000);
        assert.strictEqual(inv.data.inventory[pasta].a, 3);
    });
});

describe('ScanEngine: default location of a category', () => {
    /**
     * @returns {object} engine with a shelf that is the default for the category Bücher
     */
    function books() {
        const t = setup();
        t.inv.data.locations.b.defaultFor = ['Bücher'];
        const r = t.inv.handle({
            action: 'saveProduct',
            product: { name: 'Roman', ean: '9783458646266', category: 'Bücher' },
        });
        t.book = r.productId;
        return t;
    }

    it('stocks in at the default location when nothing else follows a single scan', () => {
        const { inv, sc, book } = books();
        const r = sc.handle('9783458646266', 0);
        assert.strictEqual(r.action, 'wait');
        assert.ok(/Shelf B/.test(r.text), r.text);
        const done = sc.flush(11000);
        assert.ok(done.ok, done.text);
        assert.strictEqual(inv.data.inventory[book].b, 1);
    });

    it('still takes a second scan as taking out, and a scanned location wins for the pair', () => {
        const { inv, sc, book } = books();
        inv.handle({ action: 'changeStock', productId: book, locationId: 'a', delta: 2 });
        sc.handle('9783458646266', 0);
        sc.handle('9783458646266', 500);
        sc.flush(11000);
        assert.strictEqual(inv.data.inventory[book].a, 1);
        sc.handle('9783458646266', 20000);
        const r = sc.handle('Home\nShelfA', 21000);
        assert.ok(r.ok, r.text);
        assert.strictEqual(inv.data.inventory[book].a, 2);
    });

    it('lets the location of a stocking session win over the default of the category', () => {
        const { inv, sc, book, pasta } = books();
        sc.handle('Home\nShelfA', 0);
        sc.handle('9783458646266', 1000);
        sc.handle('4000000000017', 2000);
        assert.strictEqual(inv.data.inventory[book].a, 1);
        assert.strictEqual(inv.data.inventory[pasta].a, 1);
    });

    it('prefers the last location of a product in counting mode, then the category', () => {
        const { inv, book } = books();
        const sc = new ScanEngine(inv, { timeoutMs: 10000, countMode: true });
        sc.handle('9783458646266', 0);
        assert.strictEqual(inv.data.inventory[book].b, 1);
        inv.handle({ action: 'changeStock', productId: book, locationId: 'a', delta: 1 });
        sc.handle('9783458646266', 5000);
        assert.strictEqual(inv.data.inventory[book].a, 2);
    });
});
