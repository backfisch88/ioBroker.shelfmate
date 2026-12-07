'use strict';

const { expect } = require('chai');
const { Inventory, listName } = require('./core');

function setup() {
    const inv = new Inventory();
    const loc = inv.handle({
        action: 'saveLocation',
        location: { group: 'Wohnung', name: 'Box 1', qr: 'Wohnung\nBox 1' },
    });
    return { inv, loc: loc.locationId };
}

describe('barcodes of products', () => {
    it('accepts EAN, produce numbers (also own numbers of a store) and codes of letters and digits', () => {
        const inv = new Inventory(undefined, 'de');
        for (const ean of ['4006381333931', '4238', '2806', '94238', 'X001R86CKT']) {
            const r = inv.handle({ action: 'saveProduct', product: { name: `P ${ean}`, ean } });
            expect(inv.data.products[r.productId].ean).to.equal(ean);
        }
        expect(() => inv.handle({ action: 'saveProduct', product: { name: 'Bad', ean: '12' } })).to.throw(
            'Invalid barcode',
        );
        expect(() => inv.handle({ action: 'saveProduct', product: { name: 'Bad', ean: 'SM:OUT' } })).to.throw(
            'Invalid barcode',
        );
    });
});

describe('offer search of products', () => {
    const save = (inv, product) => inv.handle({ action: 'saveProduct', product });

    it('keeps a search, changes it and removes it', () => {
        const inv = new Inventory(undefined, 'de');
        const { productId: id } = save(inv, {
            name: 'Spaghetti',
            offerRule: { q: 'Barilla Spaghetti !!Sauce', category: 'Kochen' },
        });
        expect(inv.data.products[id].offerRule).to.deep.equal({ q: 'Barilla Spaghetti !!Sauce', category: 'Kochen' });
        save(inv, { id, name: 'Spaghetti 500 g' });
        expect(inv.data.products[id].offerRule.q).to.equal('Barilla Spaghetti !!Sauce');
        save(inv, { id, name: 'Spaghetti', offerRule: 'Barilla|De Cecco Spaghetti' });
        expect(inv.data.products[id].offerRule).to.deep.equal({ q: 'Barilla|De Cecco Spaghetti', category: '' });
        for (const empty of [null, '', '  ', { q: '' }, {}]) {
            save(inv, { id, name: 'Spaghetti', offerRule: 'Milch' });
            save(inv, { id, name: 'Spaghetti', offerRule: empty });
            expect(inv.data.products[id]).to.not.have.property('offerRule');
        }
    });
    it('refuses a broken search and keeps the product as it was', () => {
        const inv = new Inventory(undefined, 'de');
        const { productId: id } = save(inv, { name: 'Milch', offerRule: 'Milch' });
        expect(() => save(inv, { id, name: 'Milch', offerRule: 'Milch, haltbar' })).to.throw('comma');
        expect(() => save(inv, { id, name: 'Milch', offerRule: 'regex:/(/i' })).to.throw();
        expect(inv.data.products[id].offerRule.q).to.equal('Milch');
    });
});

describe('Inventory', () => {
    it('keeps the barcode of Open Food Facts products', () => {
        const { inv } = setup();
        const r = inv.handle({
            action: 'saveProduct',
            product: { name: 'Mehl', ean: '4006363114947', source: 'off' },
        });
        const id = r.productId;
        expect(() =>
            inv.handle({ action: 'saveProduct', product: { id, name: 'Mehl', ean: '4006363114948' } }),
        ).to.throw('cannot be changed');
        inv.handle({ action: 'saveProduct', product: { id, name: 'Mehl 405', ean: '4006363114947' } });
        expect(inv.data.products[id].source).to.equal('off');
        const own = inv.handle({ action: 'saveProduct', product: { name: 'Marmelade', ean: '2045891539893' } });
        inv.handle({ action: 'saveProduct', product: { id: own.productId, name: 'Marmelade', ean: '2045891539894' } });
        expect(inv.data.products[own.productId].ean).to.equal('2045891539894');
        const legacy = inv.handle({
            action: 'saveProduct',
            product: { name: 'Nudeln', ean: '4001234567890', image: 'https://images.openfoodfacts.org/x.jpg' },
        });
        expect(() =>
            inv.handle({
                action: 'saveProduct',
                product: { id: legacy.productId, name: 'Nudeln', ean: '4001234567891' },
            }),
        ).to.throw('cannot be changed');
    });

    it('resets all data to the state of a new installation', () => {
        const { inv, loc } = setup();
        const r = inv.handle({ action: 'saveProduct', product: { name: 'Mehl', ean: '4006363114947' } });
        inv.handle({ action: 'changeStock', productId: r.productId, locationId: loc, delta: 2 });
        inv.handle({ action: 'resetData' });
        expect(Object.values(inv.data.products).map(p => p.name)).to.deep.equal(['Fusilli No. 98']);
        expect(inv.data.history).to.have.length(0);
        expect(inv.data.locations['speisekammer-regal-1']).to.be.an('object');
    });

    it('accepts a small uploaded jpeg and rejects other data urls', () => {
        const { inv } = setup();
        const ok = `data:image/jpeg;base64,${'A'.repeat(100)}`;
        const r = inv.handle({ action: 'saveProduct', product: { name: 'Bild', ean: '', image: ok } });
        expect(inv.data.products[r.productId].image).to.equal(ok);
        expect(() =>
            inv.handle({ action: 'saveProduct', product: { name: 'X', image: 'data:image/svg+xml;base64,AAAA' } }),
        ).to.throw('HTTPS');
        expect(() =>
            inv.handle({
                action: 'saveProduct',
                product: { name: 'Y', image: `data:image/jpeg;base64,${'A'.repeat(50000)}` },
            }),
        ).to.throw('too large');
    });

    it('cleans names for the shopping list', () => {
        expect(listName('Mehl - Type/405 (1kg)!')).to.equal('Mehl Type 405 1kg');
    });

    it('rejects invalid barcodes and duplicate barcodes', () => {
        const { inv } = setup();
        expect(() => inv.handle({ action: 'saveProduct', product: { name: 'A', ean: '12' } })).to.throw(
            'Invalid barcode',
        );
        inv.handle({ action: 'saveProduct', product: { name: 'A', ean: '4001234567890' } });
        expect(() => inv.handle({ action: 'saveProduct', product: { name: 'B', ean: '4001234567890' } })).to.throw(
            'already belongs',
        );
    });

    it('books stock in and out and refuses to go below zero', () => {
        const { inv, loc } = setup();
        const { productId } = inv.handle({ action: 'saveProduct', product: { name: 'Salz' } });
        inv.handle({ action: 'changeStock', productId, locationId: loc, delta: 3 });
        expect(inv.stockOf(productId)).to.equal(3);
        expect(() => inv.handle({ action: 'changeStock', productId, locationId: loc, delta: -4 })).to.throw(
            'Not enough',
        );
        expect(() => inv.handle({ action: 'changeStock', productId, locationId: loc, delta: 0.5 })).to.throw('whole');
    });

    it('lists the bookings of the last 24 hours with names, newest first', () => {
        const { inv, loc } = setup();
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Mehl' } }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 2 });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -1 });
        const old = inv.data.history[0];
        old.time = new Date(Date.now() - 30 * 3600000).toISOString();
        const r = inv.recentHistory(24);
        expect(r).to.have.length(1);
        expect(r[0]).to.include({ name: 'Mehl', delta: -1, action: 'out' });
        expect(r[0]).to.not.have.property('u');
        expect(r[0].location).to.be.a('string').and.not.equal('');
        expect(inv.recentHistory(48)).to.have.length(2);
    });

    it('puts the first empty product of the group on the list when listByGroup is off', () => {
        const { inv, loc } = setup();
        inv.listByGroup = false;
        const a = inv.handle({
            action: 'saveProduct',
            product: { name: 'Mehl 405', group: 'Mehl', minStock: 1 },
        }).productId;
        const b = inv.handle({ action: 'saveProduct', product: { name: 'Mehl 550', group: 'Mehl' } }).productId;
        const c = inv.handle({ action: 'saveProduct', product: { name: 'Salz' } }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 1 });
        inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: 2 });
        const r = inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -1 });
        expect(r.reorder).to.equal('');
        const r2 = inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: -1 });
        expect(r2.reorder).to.equal('Mehl 405');
        expect(inv.lowStockNames()).to.deep.equal(['Mehl 405']);
        expect(inv.listNameOf(inv.data.products[c])).to.equal('Salz');
        inv.listByGroup = true;
        expect(inv.lowStockNames()).to.deep.equal(['Mehl']);
    });

    it('triggers reorder exactly when crossing the minimum stock, summing a group', () => {
        const { inv, loc } = setup();
        const a = inv.handle({
            action: 'saveProduct',
            product: { name: 'Mehl A', group: 'Mehl', minStock: 1 },
        }).productId;
        const b = inv.handle({ action: 'saveProduct', product: { name: 'Mehl B', group: 'Mehl' } }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 1 });
        inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: 2 });
        const r1 = inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -1 });
        expect(r1.reorder).to.equal('');
        expect(inv.lowStockNames()).to.deep.equal([]);
        const r2 = inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: -1 });
        expect(r2.reorder).to.equal('Mehl');
        expect(inv.lowStockNames()).to.deep.equal(['Mehl']);
        const r3 = inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: 1 });
        expect(r3.reorder).to.equal('');
        expect(r3.restock).to.equal('Mehl');
        expect(inv.handle({ action: 'changeStock', productId: b, locationId: loc, delta: 1 }).restock).to.equal('');
    });

    it('computes the consumption without moves and tags the device', () => {
        const { inv, loc } = setup();
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Reis' } }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 10 });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -3, device: 'iPhone von Henrik' });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -1, kind: 'move' });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -2, kind: 'stocktake' });
        const list = inv.consumption(30);
        expect(list).to.have.length(1);
        expect(list[0].used).to.equal(3);
        expect(list[0].perWeek).to.equal(0.7);
        expect(list[0].suggestedMin).to.equal(1);
        expect(inv.data.history.filter(h => h.device === 'iPhone von Henrik')).to.have.length(1);
    });

    it('suggests products that belong in one group', () => {
        const { inv } = setup();
        const save = (name, extra = {}) => inv.handle({ action: 'saveProduct', product: { name, ...extra } });
        save('Mehl');
        save('Mehl (Typ 405)');
        save('Mehl - Bio Dinkel');
        save('Zucker');
        save('Reis (Basmati)');
        save('Reis', { type: 'weight' });
        const r = inv.handle({ action: 'suggestGroups' });
        expect(r.suggestions).to.have.length(1);
        expect(r.suggestions[0].group).to.equal('Mehl');
        expect(r.suggestions[0].products).to.have.length(3);
        for (const x of r.suggestions[0].products) {
            inv.handle({ action: 'saveProduct', product: { ...inv.data.products[x.id], group: 'Mehl' } });
        }
        expect(inv.handle({ action: 'suggestGroups' }).suggestions).to.have.length(0);
    });

    it('does not group products only because both start with "Mini"', () => {
        const { inv } = setup();
        const save = name => inv.handle({ action: 'saveProduct', product: { name } });
        save('Mini-Pancakes');
        save('Mini-Mozzarella');
        save('Mini Pancakes Schoko');
        const r = inv.handle({ action: 'suggestGroups' });
        expect(r.suggestions).to.have.length(1);
        expect(r.suggestions[0].products.map(x => x.name).sort()).to.deep.equal([
            'Mini Pancakes Schoko',
            'Mini-Pancakes',
        ]);
    });

    it('puts several products in a group with one command', () => {
        const { inv } = setup();
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Bacon Scheiben' } }).productId;
        const b = inv.handle({ action: 'saveProduct', product: { name: 'Baconstreifen' } }).productId;
        const r = inv.handle({ action: 'setGroup', productIds: [a, b], group: 'Bacon' });
        expect(r.updated).to.equal(2);
        expect(inv.data.products[a].group).to.equal('Bacon');
        expect(inv.data.products[b].group).to.equal('Bacon');
    });

    it('marks a stocktaking and keeps the mark when the location is edited', () => {
        const { inv, loc } = setup();
        inv.handle({ action: 'markStocktake', locationId: loc });
        const t = inv.data.locations[loc].stocktake;
        expect(t).to.be.a('string');
        inv.handle({
            action: 'saveLocation',
            location: { id: loc, group: 'Wohnung', name: 'Box 1', qr: 'Wohnung\nBox 1' },
        });
        expect(inv.data.locations[loc].stocktake).to.equal(t);
        expect(() => inv.handle({ action: 'markStocktake', locationId: 'x' })).to.throw('Location not found');
    });

    it('lists everything in stock', () => {
        const inv = new Inventory();
        const loc = Object.keys(inv.data.locations)[0];
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Zucker', minStock: 1 } }).productId;
        inv.handle({ action: 'saveProduct', product: { name: 'Leer' } });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 2 });
        const list = inv.inventoryList().filter(x => x.name === 'Zucker');
        expect(list).to.have.length(1);
        expect(list[0].amount).to.equal(2);
        expect(list[0].places).to.have.length(1);
    });

    it('tracks best-before batches and uses the oldest first', () => {
        const inv = new Inventory();
        const loc = Object.keys(inv.data.locations)[0];
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Milch' } }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 2, bestBefore: '2026-11-10' });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 3, bestBefore: '2026-11-01' });
        expect(inv.data.batches[a][loc]).to.deep.equal([
            { d: '2026-11-01', q: 3 },
            { d: '2026-11-10', q: 2 },
        ]);
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -4 });
        expect(inv.data.batches[a][loc]).to.deep.equal([{ d: '2026-11-10', q: 1 }]);
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: -1 });
        expect(inv.data.batches[a]).to.equal(undefined);
        expect(() =>
            inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 1, bestBefore: 'soon' }),
        ).to.throw('Invalid best-before date');
    });

    it('lists expired and expiring products per mode', () => {
        const inv = new Inventory();
        const loc = Object.keys(inv.data.locations)[0];
        const a = inv.handle({
            action: 'saveProduct',
            product: { name: 'Joghurt', bestBefore: '2026-10-12' },
        }).productId;
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 2, bestBefore: '2026-10-30' });
        const now = new Date(2026, 9, 14);
        expect(inv.expiryList('off', 7, now)).to.deep.equal([]);
        const byProduct = inv.expiryList('product', 7, now);
        expect(byProduct).to.have.length(1);
        expect(byProduct[0].expired).to.equal(true);
        expect(inv.expiryList('batch', 7, now)).to.deep.equal([]);
        expect(inv.expiryList('batch', 20, now)[0].days).to.equal(16);
    });

    it('refuses to delete locations that still hold stock', () => {
        const { inv, loc } = setup();
        const { productId } = inv.handle({ action: 'saveProduct', product: { name: 'Reis' } });
        inv.handle({ action: 'changeStock', productId, locationId: loc, delta: 1 });
        expect(() => inv.handle({ action: 'deleteLocation', locationId: loc })).to.throw('still contains');
    });

    it('starts with an example area, location and product in the system language', () => {
        const inv = new Inventory(undefined, 'de');
        expect(inv.data.areas).to.deep.equal(['Speisekammer']);
        expect(inv.data.locations['speisekammer-regal-1'].qr).to.equal('Speisekammer\nRegal 1');
        expect(Object.values(inv.data.products)[0].group).to.equal('Nudeln');
        const en = new Inventory(undefined, 'en');
        expect(en.data.areas).to.deep.equal(['Pantry']);
        expect(en.handle({ action: 'resetData' }).changed).to.include('products');
        expect(en.data.locations['speisekammer-regal-1'].name).to.equal('Shelf 1');
    });

    it('imports a backup and rejects invalid files', () => {
        const { inv, loc } = setup();
        const backup = JSON.parse(JSON.stringify(inv.data));
        backup.products = { x1: { name: 'Zucker', type: 'count', ean: '' } };
        backup.exportedAt = 'now';
        const r = inv.handle({ action: 'importData', data: backup });
        expect(r.products).to.equal(1);
        expect(inv.data.products.x1.id).to.equal('x1');
        expect(inv.data.locations[loc]).to.not.equal(undefined);
        expect(() => inv.handle({ action: 'importData', data: { products: [] } })).to.throw('Not a ShelfMate backup');
        expect(() => inv.handle({ action: 'importData', data: { products: { a: {} }, locations: {} } })).to.throw(
            'without a name',
        );
    });

    it('survives garbage stored data', () => {
        const inv = new Inventory({ products: [], areas: 5, history: 'x' });
        expect(inv.data.areas.length).to.equal(1);
        expect(inv.data.history).to.deep.equal([]);
        expect(() => inv.handle({ action: 'nope' })).to.throw('Unknown action');
        expect(() => inv.handle(null)).to.throw('Invalid request');
    });

    it('keeps the incomplete flag until a product is saved as complete', () => {
        const inv = new Inventory(undefined, 'en');
        const r = inv.handle({ action: 'saveProduct', product: { name: 'Unknown', incomplete: true } });
        expect(inv.data.products[r.productId].incomplete).to.equal(true);
        inv.handle({ action: 'saveProduct', product: { id: r.productId, name: 'Unknown 2' } });
        expect(inv.data.products[r.productId].incomplete).to.equal(true);
        inv.handle({ action: 'saveProduct', product: { id: r.productId, name: 'Known', incomplete: false } });
        expect(inv.data.products[r.productId].incomplete).to.equal(false);
    });

    describe('shelf life, undo, spoiled and opened', () => {
        const setup = (extra = {}) => {
            const inv = new Inventory(undefined, 'en');
            const loc = Object.keys(inv.data.locations)[0];
            const r = inv.handle({ action: 'saveProduct', product: { name: 'Pasta', type: 'count', ...extra } });
            return { inv, loc, id: r.productId };
        };
        const ymd = days => {
            const t = new Date();
            const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() + days);
            return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
        };

        it('uses the standard shelf life when stocking in without a date', () => {
            const { inv, loc, id } = setup({ shelfLifeDays: 365 });
            inv.bbMode = 'batch';
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2 });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: ymd(365), q: 2, a: 1 }]);
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: '2030-01-01' });
            expect(inv.data.batches[id][loc].map(b => b.d)).to.deep.equal([ymd(365), '2030-01-01'].sort());
        });

        it('does not add a date in other modes or for moves', () => {
            const { inv, loc, id } = setup({ shelfLifeDays: 30 });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(inv.data.batches[id]).to.equal(undefined);
            inv.bbMode = 'batch';
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, kind: 'move' });
            expect(inv.data.batches[id]).to.equal(undefined);
        });

        it('undoes the last booking with stock and batches', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 3, bestBefore: '2030-01-01' });
            const before = JSON.stringify([inv.data.inventory, inv.data.batches]);
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -2 });
            expect(inv.data.inventory[id][loc]).to.equal(1);
            const r = inv.handle({ action: 'undo' });
            expect(r.undone.delta).to.equal(-2);
            expect(JSON.stringify([inv.data.inventory, inv.data.batches])).to.equal(before);
            const h = inv.data.history;
            expect(h[h.length - 2].undone).to.equal(true);
            expect(h[h.length - 1].kind).to.equal('undo');
            expect(inv.consumption(30)).to.deep.equal([]);
            // a second undo goes one booking further back
            inv.handle({ action: 'undo' });
            expect(inv.data.inventory[id]).to.equal(undefined);
            expect(() => inv.handle({ action: 'undo' })).to.throw('Nothing to undo');
        });

        it('refuses to undo a move or a changed last booking', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2 });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1, kind: 'move' });
            expect(() => inv.handle({ action: 'undo' })).to.throw('cannot be undone');
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(() => inv.handle({ action: 'undo', historyId: 'h-other' })).to.throw('has changed');
        });

        it('books spoiled stock outside of the consumption', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 4 });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1, kind: 'spoiled' });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1 });
            expect(inv.consumption(30)[0].used).to.equal(1);
            expect(inv.spoiled(30)).to.deep.equal([{ name: 'Pasta', unit: 'Stück', n: 1 }]);
            expect(() =>
                inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, kind: 'spoiled' }),
            ).to.throw('spoiled');
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1, kind: 'spoiled' });
            inv.handle({ action: 'undo' });
            expect(inv.spoiled(30)[0].n).to.equal(1);
        });

        it('opens a package with the shorter shelf life and takes it out first', () => {
            const { inv, loc, id } = setup({ openedDays: 3 });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 3, bestBefore: '2030-01-01' });
            const r = inv.handle({ action: 'openUnit', productId: id, locationId: loc });
            expect(r.opened).to.equal(1);
            expect(inv.data.inventory[id][loc]).to.equal(3);
            expect(inv.data.batches[id][loc]).to.deep.equal(
                [
                    { d: ymd(3), q: 1, o: 1, f: '2030-01-01' },
                    { d: '2030-01-01', q: 2 },
                ].sort((a, b) => a.d.localeCompare(b.d)),
            );
            inv.bbMode = 'batch';
            expect(inv.expiryList('batch', 5).map(e => e.opened)).to.deep.equal([true]);
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1 });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
            inv.handle({ action: 'undo' });
            expect(inv.data.batches[id][loc].some(b => b.o)).to.equal(true);
        });

        it('opens undated stock without a date and only what is left unopened', () => {
            const { inv, loc, id } = setup();
            inv.autoShelf = false;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            inv.handle({ action: 'openUnit', productId: id, locationId: loc });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '', q: 1, o: 1 }]);
            expect(inv.expiryList('batch', 9999)).to.deep.equal([]);
            expect(() => inv.handle({ action: 'openUnit', productId: id, locationId: loc })).to.throw('Nothing left');
        });

        it('closes an opened unit again and restores its date', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2, bestBefore: '2030-01-01' });
            inv.handle({ action: 'openUnit', productId: id, locationId: loc });
            inv.handle({ action: 'closeUnit', productId: id, locationId: loc });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
            expect(() => inv.handle({ action: 'closeUnit', productId: id, locationId: loc })).to.throw(
                'Nothing opened',
            );
        });
    });
    describe('product groups', () => {
        const mk = (inv, name, extra = {}) => inv.handle({ action: 'saveProduct', product: { name, ...extra } });

        it('puts a new product into the group that its name already belongs to', () => {
            const inv = new Inventory(undefined, 'en');
            mk(inv, 'Oregano', { brand: 'Ostmann', group: 'Oregano' });
            const r = mk(inv, 'Oregano gerebelt', { brand: 'Fuchs' });
            expect(r.autoGroup).to.equal('Oregano');
            expect(inv.data.products[r.productId].group).to.equal('Oregano');
        });

        it('ignores the brand when it comes first in the name', () => {
            const inv = new Inventory(undefined, 'en');
            mk(inv, 'Zimt gemahlen', { brand: 'Ostmann', group: 'Zimt' });
            const r = mk(inv, 'Fuchs Zimt Stangen', { brand: 'Fuchs' });
            expect(inv.data.products[r.productId].group).to.equal('Zimt');
        });

        it('does not guess when the name fits several groups or a different stock type', () => {
            const inv = new Inventory(undefined, 'en');
            mk(inv, 'Milch 1', { group: 'Milch A' });
            mk(inv, 'Milch 2', { group: 'Milch B' });
            expect(mk(inv, 'Milch 3').autoGroup).to.equal(undefined);
            mk(inv, 'Mehl', { group: 'Mehl', type: 'weight' });
            expect(mk(inv, 'Mehl Type 405', { type: 'count' }).autoGroup).to.equal(undefined);
        });

        it('keeps an explicit group and does not change existing products on save', () => {
            const inv = new Inventory(undefined, 'en');
            mk(inv, 'Pfeffer', { group: 'Pfeffer' });
            const r = mk(inv, 'Pfeffer bunt', { group: 'Gewürze' });
            expect(inv.data.products[r.productId].group).to.equal('Gewürze');
            const lone = mk(inv, 'Pfeffer schwarz').productId;
            inv.handle({ action: 'saveProduct', product: { ...inv.data.products[lone], group: '' } });
            expect(inv.data.products[lone].group).to.equal('');
        });

        it('sets, renames and removes a group for several products at once', () => {
            const inv = new Inventory(undefined, 'en');
            const a = mk(inv, 'Paprika edelsüß').productId;
            const b = mk(inv, 'Paprika rosenscharf').productId;
            expect(inv.handle({ action: 'setGroup', productIds: [a, b, 'nope'], group: 'Paprika' }).updated).to.equal(
                2,
            );
            expect(inv.data.products[b].group).to.equal('Paprika');
            expect(inv.handle({ action: 'setGroup', productIds: [a], group: '' }).updated).to.equal(1);
            expect(inv.data.products[a].group).to.equal('');
            expect(() => inv.handle({ action: 'setGroup', productIds: [], group: 'x' })).to.throw(
                'No products selected',
            );
        });
    });

    describe('setMinStock', () => {
        it('sets the minimum stock of several products at once and ignores unknown ids', () => {
            const inv = new Inventory(undefined, 'en');
            const mk = name => inv.handle({ action: 'saveProduct', product: { name, minStock: 3 } }).productId;
            const a = mk('Pepper');
            const b = mk('Paprika');
            const c = mk('Milk');
            const r = inv.handle({ action: 'setMinStock', productIds: [a, b, b, 'nope'], minStock: 1 });
            expect(r.updated).to.equal(2);
            expect(inv.data.products[a].minStock).to.equal(1);
            expect(inv.data.products[b].minStock).to.equal(1);
            expect(inv.data.products[c].minStock).to.equal(3);
            expect(inv.handle({ action: 'setMinStock', productIds: [a], minStock: 0 }).updated).to.equal(1);
            expect(inv.data.products[a].minStock).to.equal(0);
        });

        it('rejects an empty selection and invalid numbers', () => {
            const inv = new Inventory(undefined, 'en');
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Salt' } }).productId;
            expect(() => inv.handle({ action: 'setMinStock', productIds: [], minStock: 1 })).to.throw(
                'No products selected',
            );
            for (const bad of [-1, 'x', 100001, undefined]) {
                expect(() => inv.handle({ action: 'setMinStock', productIds: [id], minStock: bad })).to.throw(
                    'Invalid minimum stock',
                );
            }
        });
    });
    describe('resetStats', () => {
        it('drops earlier bookings from the consumption but keeps the history', () => {
            const inv = new Inventory(undefined, 'en');
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Pasta', type: 'count' } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 5 });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -2 });
            expect(inv.consumption(30)).to.have.length(1);
            inv.handle({ action: 'resetStats' });
            expect(inv.consumption(30)).to.have.length(0);
            expect(inv.data.history).to.have.length(2);
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -1 });
            expect(inv.consumption(30)[0].used).to.equal(1);
        });
    });

    describe('suggested shelf life', () => {
        const setup = () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            return { inv, loc };
        };
        it('sets a date for dry goods without an own shelf life, not for fresh goods', () => {
            const { inv, loc } = setup();
            const pasta = inv.handle({
                action: 'saveProduct',
                product: { name: 'Fusilli', category: 'Teigwaren' },
            }).productId;
            const yog = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt natur' } }).productId;
            inv.handle({ action: 'changeStock', productId: pasta, locationId: loc, delta: 1 });
            inv.handle({ action: 'changeStock', productId: yog, locationId: loc, delta: 1 });
            expect(inv.data.batches[pasta][loc][0].d).to.match(/^\d{4}-\d{2}-\d{2}$/);
            expect(inv.data.batches[yog]?.[loc]?.[0]?.d || '').to.equal('');
        });
        it('prefers the own value and can be switched off', () => {
            const { inv, loc } = setup();
            inv.autoShelf = false;
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Nudeln' } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(inv.data.batches[id]?.[loc]?.[0]?.d || '').to.equal('');
            expect(inv.shelfDays({ name: 'Nudeln', shelfLifeDays: 10 })).to.equal(10);
        });
    });

    describe('fillShelfLife', () => {
        it('fills products without a value and keeps existing ones', () => {
            const inv = new Inventory(undefined, 'en');
            const a = inv.handle({ action: 'saveProduct', product: { name: 'Nudeln' } }).productId;
            const b = inv.handle({ action: 'saveProduct', product: { name: 'Reis', shelfLifeDays: 10 } }).productId;
            const c = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt' } }).productId;
            expect(inv.handle({ action: 'fillShelfLife' }).filled).to.be.at.least(1);
            expect(inv.data.products[a].shelfLifeDays).to.equal(365);
            expect(inv.data.products[b].shelfLifeDays).to.equal(10);
            expect(inv.data.products[c].shelfLifeDays).to.equal(0);
        });
    });

    describe('fillShelfLife dating', () => {
        it('dates existing stock with the stocking day plus the shelf life', () => {
            const inv = new Inventory(undefined, 'en');
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Nudeln' } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 3 });
            inv.data.history[inv.data.history.length - 1].time = '2026-01-10T10:00:00.000Z';
            inv.bbMode = 'batch';
            const r = inv.handle({ action: 'fillShelfLife' });
            expect(r.dated).to.equal(1);
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2027-01-10', q: 3, a: 1 }]);
            expect(inv.handle({ action: 'fillShelfLife' }).dated).to.equal(0);
        });
    });

    describe('fillShelfLife refresh', () => {
        it('re-estimates automatic values and re-dates automatic batches', () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Hipp Gläschen' } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2 });
            inv.data.history[inv.data.history.length - 1].time = '2026-01-10T10:00:00.000Z';
            inv.data.products[id].shelfLifeDays = 365;
            inv.data.products[id].shelfLifeAuto = true;
            inv.data.batches[id] = { [loc]: [{ d: '2027-01-10', q: 2, a: 1 }] };
            inv.handle({ action: 'fillShelfLife' });
            expect(inv.data.products[id].shelfLifeDays).to.equal(120);
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2026-05-10', q: 2, a: 1 }]);
        });
    });

    describe('shelfRules', () => {
        it('own rules win over the defaults and are normalized', () => {
            const inv = new Inventory(undefined, 'en');
            inv.handle({
                action: 'setHints',
                hints: {
                    shelfRules: [
                        { words: 'Joghurt, Quark', shelf: 14, opened: 4 },
                        { words: '', shelf: 3 },
                    ],
                },
            });
            expect(inv.data.hints.shelfRules).to.deep.equal([{ words: 'Joghurt, Quark', shelf: 14, opened: 4 }]);
            expect(inv.shelfDays({ name: 'Joghurt natur' })).to.equal(14);
            inv.handle({ action: 'setHints', hints: {} });
            expect(inv.shelfDays({ name: 'Joghurt natur' })).to.equal(0);
        });
    });

    describe('setBatchDate', () => {
        const setup = () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt' } }).productId;
            return { inv, loc, id };
        };
        it('adds a date to stock without one, also for a part of it', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 3 });
            inv.handle({
                action: 'setBatchDate',
                productId: id,
                locationId: loc,
                from: '',
                to: '2030-05-01',
                quantity: 2,
            });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-05-01', q: 2 }]);
            inv.handle({ action: 'setBatchDate', productId: id, locationId: loc, from: '', to: '2030-04-01' });
            expect(inv.data.batches[id][loc]).to.deep.equal([
                { d: '2030-04-01', q: 1 },
                { d: '2030-05-01', q: 2 },
            ]);
        });
        it('changes and removes dates, merges equal dates and can be undone', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: '2030-01-01' });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: '2030-02-01' });
            inv.handle({
                action: 'setBatchDate',
                productId: id,
                locationId: loc,
                from: '2030-01-01',
                to: '2030-02-01',
            });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-02-01', q: 2 }]);
            inv.handle({ action: 'setBatchDate', productId: id, locationId: loc, from: '2030-02-01', to: '' });
            expect(inv.data.batches[id]).to.equal(undefined);
            expect(inv.data.inventory[id][loc]).to.equal(2);
            inv.handle({ action: 'undo' });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-02-01', q: 2 }]);
            expect(() =>
                inv.handle({ action: 'setBatchDate', productId: id, locationId: loc, from: '2031-01-01', to: '' }),
            ).to.throw('Batch not found');
        });
    });

    describe('shelfDays', () => {
        it('takes the value of a product in the same group when it has none', () => {
            const inv = new Inventory(undefined, 'en');
            inv.autoShelf = false;
            inv.handle({ action: 'saveProduct', product: { name: 'Mehl A', group: 'Mehl', shelfLifeDays: 500 } });
            const b = inv.handle({ action: 'saveProduct', product: { name: 'Mehl B', group: 'Mehl' } }).productId;
            expect(inv.shelfDays(inv.data.products[b])).to.equal(500);
            const c = inv.handle({ action: 'saveProduct', product: { name: 'Reis', group: 'Reis' } }).productId;
            expect(inv.shelfDays(inv.data.products[c])).to.equal(0);
        });
    });

    describe('shelf life in per-product mode', () => {
        it('sets the best-before date of the product on the first stocking', () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'product';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Mehl', shelfLifeDays: 100 } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            const first = inv.data.products[id].bestBefore;
            expect(first).to.match(/^\d{4}-\d\d-\d\d$/);
            inv.handle({ action: 'undo' });
            expect(inv.data.products[id].bestBefore).to.equal('');
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            inv.data.products[id].bestBefore = '2031-01-01';
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(inv.data.products[id].bestBefore).to.equal('2031-01-01');
        });
    });

    describe('automatic dates', () => {
        it('marks batches and product dates that were filled in automatically', () => {
            const inv = new Inventory(undefined, 'en');
            inv.autoShelf = true;
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Nutella', shelfLifeDays: 30 } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(inv.data.batches[id][loc][0].a).to.equal(1);
            const date = inv.data.batches[id][loc][0].d;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: date });
            expect(inv.data.batches[id][loc][0].a).to.equal(undefined);
            inv.bbMode = 'product';
            const p = inv.handle({ action: 'saveProduct', product: { name: 'Honig', shelfLifeDays: 30 } }).productId;
            inv.handle({ action: 'changeStock', productId: p, locationId: loc, delta: 1 });
            expect(inv.data.products[p].bestBeforeAuto).to.equal(true);
            inv.handle({ action: 'saveProduct', product: { ...inv.data.products[p], bestBefore: '2031-01-01' } });
            expect(inv.data.products[p].bestBeforeAuto).to.equal(undefined);
        });
    });

    describe('autoDate switch', () => {
        it('does not fill in a date when switched off', () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            inv.autoDate = false;
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Nutella', shelfLifeDays: 30 } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1 });
            expect(inv.data.batches[id]).to.equal(undefined);
        });
    });

    describe('autoScope dry', () => {
        it('enters only list suggestions, not own values', () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            inv.autoScope = 'dry';
            const loc = Object.keys(inv.data.locations)[0];
            const own = inv.handle({ action: 'saveProduct', product: { name: 'Brot', shelfLifeDays: 5 } }).productId;
            const dry = inv.handle({ action: 'saveProduct', product: { name: 'Spaghetti Nudeln' } }).productId;
            inv.handle({ action: 'changeStock', productId: own, locationId: loc, delta: 1 });
            inv.handle({ action: 'changeStock', productId: dry, locationId: loc, delta: 1 });
            expect(inv.data.batches[own]).to.equal(undefined);
            expect(inv.data.batches[dry][loc][0].a).to.equal(1);
        });
    });

    describe('fillShelfLife marks earlier automatic dates', () => {
        it('flags batches that are exactly stocking day plus shelf life', () => {
            const ymd = days => {
                const t = new Date();
                const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() + days);
                return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
            };
            const inv = new Inventory(undefined, 'en');
            inv.autoShelf = false;
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Nutella', shelfLifeDays: 30 } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: ymd(30) });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1, bestBefore: ymd(40) });
            inv.handle({ action: 'fillShelfLife' });
            const list = inv.data.batches[id][loc];
            expect(list.find(b => b.d === ymd(30)).a).to.equal(1);
            expect(list.find(b => b.d === ymd(40)).a).to.equal(undefined);
        });
    });

    describe('openedDaysOf', () => {
        it('uses the own value, then the group, then the suggestion', () => {
            const inv = new Inventory(undefined, 'en');
            inv.autoShelf = true;
            inv.handle({ action: 'saveProduct', product: { name: 'Honig', group: 'Aufstrich', openedDays: 20 } });
            const b = inv.handle({
                action: 'saveProduct',
                product: { name: 'Marmelade', group: 'Aufstrich' },
            }).productId;
            expect(inv.openedDaysOf(inv.data.products[b])).to.equal(20);
            const n = inv.handle({ action: 'saveProduct', product: { name: 'Nutella' } }).productId;
            expect(inv.openedDaysOf(inv.data.products[n])).to.equal(90);
            inv.autoShelf = false;
            expect(inv.openedDaysOf(inv.data.products[n])).to.equal(0);
        });
    });

    describe('setUnitDates', () => {
        it('sets a date for every single unit and can be undone', () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            inv.autoShelf = false;
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt' } }).productId;
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 3 });
            const items = [
                { d: '2030-01-01', q: 1 },
                { d: '', q: 1 },
                { d: '2030-01-01', q: 1 },
            ];
            inv.handle({ action: 'setUnitDates', productId: id, locationId: loc, items });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
            expect(() =>
                inv.handle({
                    action: 'setUnitDates',
                    productId: id,
                    locationId: loc,
                    items: [...items, { d: '', q: 1 }],
                }),
            ).to.throw();
            inv.handle({ action: 'undo' });
            expect(inv.data.batches[id]).to.equal(undefined);
        });
    });

    describe('setAllDates', () => {
        const setup = () => {
            const inv = new Inventory(undefined, 'en');
            inv.bbMode = 'batch';
            const loc = Object.keys(inv.data.locations)[0];
            const id = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt' } }).productId;
            return { inv, loc, id };
        };
        it('dates all unopened stock at once, keeps opened units and can be undone', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2, bestBefore: '2030-01-01' });
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2 });
            inv.handle({ action: 'setAllDates', productId: id, locationId: loc, to: '2030-05-01' });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-05-01', q: 4 }]);
            inv.handle({ action: 'undo' });
            expect(inv.data.batches[id][loc]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
        });
        it('removes the dates and rejects stock that is all opened', () => {
            const { inv, loc, id } = setup();
            inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2, bestBefore: '2030-01-01' });
            inv.handle({ action: 'setAllDates', productId: id, locationId: loc, to: '' });
            expect(inv.data.batches[id]).to.equal(undefined);
            expect(inv.data.inventory[id][loc]).to.equal(2);
        });
    });

    it('stores dismissed suggestions as shared hints', () => {
        const inv = new Inventory(undefined, 'de');
        inv.handle({
            action: 'setHints',
            hints: { minIgnore: { a: 3, b: 'x' }, grpIgnore: ['p1+p2', ''], grpExcl: ['k|p'], invIgnore: '123' },
        });
        expect(inv.data.hints).to.deep.equal({
            minIgnore: { a: 3 },
            grpIgnore: ['p1+p2'],
            grpExcl: ['k|p'],
            invIgnore: '123',
            shelfRules: [],
        });
        expect(new Inventory(JSON.parse(JSON.stringify(inv.data)), 'de').data.hints.grpExcl).to.deep.equal(['k|p']);
    });
});

describe('hints with long group keys', () => {
    it('keeps the key of a big group whole so the dismissal still matches', () => {
        const key = Array.from(
            { length: 12 },
            (_, i) => `p-${String(i).padStart(2, '0')}0e8400-e29b-41d4-a716-446655440000`,
        ).join('+');
        expect(key.length).to.be.greaterThan(200);
        const h = Inventory.normalizeHints({ grpIgnore: [key] });
        expect(h.grpIgnore).to.deep.equal([key]);
    });
});

describe('Inventory shopping quantity', () => {
    it('reports the missing amount on crossing and the difference on further drops', () => {
        const { inv, loc } = setup();
        const id = inv.handle({ action: 'saveProduct', product: { name: 'Mehl', minStock: 5 } }).productId;
        inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 8 });
        const a = inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -3 });
        expect(a.reorder).to.equal('Mehl');
        expect(a.qty).to.equal(1);
        const b = inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: -2 });
        expect(b.reorder).to.equal('');
        expect(b.lower).to.equal('Mehl');
        expect(b.qty).to.equal(2);
    });
});

describe('Inventory consumables', () => {
    it('lists only stock at locations marked as consumables', () => {
        const { inv, loc } = setup();
        const id = inv.handle({ action: 'saveProduct', product: { name: 'Parmesan' } }).productId;
        inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2 });
        expect(inv.consumablesList()).to.deep.equal([]);
        const l = inv.data.locations[loc];
        inv.handle({ action: 'saveLocation', location: { id: loc, group: l.group, name: l.name, consumable: true } });
        const list = inv.consumablesList();
        expect(list).to.have.length(1);
        expect(list[0].name).to.equal('Parmesan');
        expect(list[0].amount).to.equal(2);
    });

    it('adds opened amount and nearest best before date', () => {
        const { inv, loc } = setup();
        const id = inv.handle({ action: 'saveProduct', product: { name: 'Joghurt' } }).productId;
        inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2, bestBefore: '2026-10-25' });
        const l = inv.data.locations[loc];
        inv.handle({ action: 'saveLocation', location: { id: loc, group: l.group, name: l.name, consumable: true } });
        const x = inv.consumablesList('batch', 7, new Date(2026, 9, 23))[0];
        expect(x.bestBefore).to.equal('2026-10-25');
        expect(x.expiring).to.equal(true);
        expect(x.opened).to.equal(0);
    });

    it('dates only some packages with dateUnits', () => {
        const inv = new Inventory(undefined, 'en');
        const l = inv.handle({
            action: 'saveLocation',
            location: { group: 'K', name: 'Fridge', needsDate: true },
        }).locationId;
        const p = inv.handle({ action: 'saveProduct', product: { name: 'Parmesan', type: 'count' } }).productId;
        inv.handle({ action: 'changeStock', productId: p, locationId: l, delta: 3 });
        inv.handle({ action: 'dateUnits', productId: p, locationId: l, units: 2, to: '2031-02-03' });
        expect(inv.data.batches[p][l]).to.deep.equal([{ d: '2031-02-03', q: 2 }]);
        inv.handle({ action: 'dateUnits', productId: p, locationId: l, units: 1, to: '2031-03-01' });
        expect(inv.data.batches[p][l].map(b => [b.d, b.q])).to.deep.equal([
            ['2031-02-03', 2],
            ['2031-03-01', 1],
        ]);
        expect(() =>
            inv.handle({ action: 'dateUnits', productId: p, locationId: l, units: 1, to: '2031-04-01' }),
        ).to.throw();
        expect(inv.data.locations[l].needsDate).to.equal(true);
    });

    it('skips the date only for the chosen packages', () => {
        const inv = new Inventory(undefined, 'en');
        const l = inv.handle({
            action: 'saveLocation',
            location: { group: 'K', name: 'Fridge', needsDate: true },
        }).locationId;
        const p = inv.handle({ action: 'saveProduct', product: { name: 'Frischkaese', type: 'count' } }).productId;
        inv.handle({ action: 'changeStock', productId: p, locationId: l, delta: 3 });
        inv.handle({ action: 'skipDate', productId: p, locationId: l, units: 1 });
        expect(inv.data.batches[p][l]).to.deep.equal([{ d: '', q: 1, nd: 1 }]);
        // the other two can still get a date, the skipped one stays out
        inv.handle({ action: 'dateUnits', productId: p, locationId: l, units: 2, to: '2031-02-03' });
        expect(inv.data.batches[p][l].map(b => [b.d, b.q])).to.deep.equal([
            ['', 1],
            ['2031-02-03', 2],
        ]);
        expect(() => inv.handle({ action: 'skipDate', productId: p, locationId: l, units: 1 })).to.throw();
    });
});

describe('Freezer locations', () => {
    const ymd = days => {
        const t = new Date();
        const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() + days);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    const setup = (product = {}) => {
        const inv = new Inventory(undefined, 'de');
        const normal = Object.keys(inv.data.locations)[0];
        const freezer = inv.handle({
            action: 'saveLocation',
            location: { group: 'Keller', name: 'Truhe', freezer: true },
        }).locationId;
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Aufschnitt', type: 'count', ...product },
        }).productId;
        return { inv, normal, freezer, id };
    };

    it('keeps the freezer flag and the product values', () => {
        const { inv, freezer, id } = setup({ freezeDays: 90, frozenProduct: true });
        expect(inv.data.locations[freezer].freezer).to.equal(true);
        expect(inv.data.products[id].freezeDays).to.equal(90);
        expect(inv.data.products[id].frozenProduct).to.equal(true);
    });

    it('uses the default frozen shelf life, or the own one, when stocking into a freezer', () => {
        const { inv, freezer, id } = setup({ shelfLifeDays: 7 });
        inv.bbMode = 'batch';
        inv.handle({ action: 'changeStock', productId: id, locationId: freezer, delta: 1 });
        expect(inv.data.batches[id][freezer][0].d).to.equal(ymd(180));
        const b = setup({ shelfLifeDays: 7, freezeDays: 90 });
        b.inv.bbMode = 'batch';
        b.inv.handle({ action: 'changeStock', productId: b.id, locationId: b.freezer, delta: 1 });
        expect(b.inv.data.batches[b.id][b.freezer][0].d).to.equal(ymd(90));
    });

    it('keeps the normal shelf life for products bought frozen', () => {
        const { inv, freezer, id } = setup({ shelfLifeDays: 365, frozenProduct: true });
        inv.bbMode = 'batch';
        inv.handle({ action: 'changeStock', productId: id, locationId: freezer, delta: 1 });
        expect(inv.data.batches[id][freezer][0].d).to.equal(ymd(365));
    });

    it('sets a new date when moving into a freezer and keeps it when moving back', () => {
        const { inv, normal, freezer, id } = setup({ shelfLifeDays: 7 });
        inv.bbMode = 'batch';
        inv.handle({ action: 'changeStock', productId: id, locationId: normal, delta: 1, bestBefore: '2030-01-01' });
        inv.handle({ action: 'changeStock', productId: id, locationId: normal, delta: -1, kind: 'move' });
        inv.handle({
            action: 'changeStock',
            productId: id,
            locationId: freezer,
            delta: 1,
            bestBefore: '2030-01-01',
            kind: 'move',
            fromLocationId: normal,
        });
        expect(inv.data.batches[id][freezer][0].d).to.equal(ymd(180));
    });

    it('works in product mode as well', () => {
        const { inv, normal, freezer, id } = setup({ freezeDays: 60 });
        inv.bbMode = 'product';
        inv.handle({ action: 'changeStock', productId: id, locationId: normal, delta: 1 });
        inv.handle({ action: 'changeStock', productId: id, locationId: normal, delta: -1, kind: 'move' });
        inv.handle({
            action: 'changeStock',
            productId: id,
            locationId: freezer,
            delta: 1,
            kind: 'move',
            fromLocationId: normal,
        });
        expect(inv.data.products[id].bestBefore).to.equal(ymd(60));
    });
});

describe('Opening in a freezer', () => {
    const ymd = days => {
        const t = new Date();
        const x = new Date(t.getFullYear(), t.getMonth(), t.getDate() + days);
        return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    };
    const setup = () => {
        const inv = new Inventory(undefined, 'de');
        const fridge = Object.keys(inv.data.locations)[0];
        const freezer = inv.handle({
            action: 'saveLocation',
            location: { group: 'Keller', name: 'Truhe', freezer: true, openMove: fridge },
        }).locationId;
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Aufschnitt', type: 'count', openedDays: 3 },
        }).productId;
        inv.bbMode = 'batch';
        inv.handle({ action: 'changeStock', productId: id, locationId: freezer, delta: 2, bestBefore: '2030-01-01' });
        return { inv, fridge, freezer, id };
    };

    it('only keeps the target for a freezer that exists', () => {
        const { inv, fridge, freezer } = setup();
        expect(inv.data.locations[freezer].openMove).to.equal(fridge);
        const plain = inv.handle({ action: 'saveLocation', location: { group: 'A', name: 'B', openMove: fridge } });
        expect(inv.data.locations[plain.locationId].openMove).to.equal(undefined);
        inv.handle({
            action: 'saveLocation',
            location: { id: freezer, group: 'Keller', name: 'Truhe', freezer: true, openMove: freezer },
        });
        expect(inv.data.locations[freezer].openMove).to.equal(undefined);
    });

    it('moves the opened package to the target location', () => {
        const { inv, fridge, freezer, id } = setup();
        const r = inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        expect(r.movedTo).to.equal(fridge);
        expect(inv.data.inventory[id][freezer]).to.equal(1);
        expect(inv.data.inventory[id][fridge]).to.equal(1);
        expect(inv.data.batches[id][fridge]).to.deep.equal([{ d: ymd(3), q: 1, o: 1, f: '2030-01-01', s: freezer }]);
        expect(inv.data.batches[id][freezer]).to.deep.equal([{ d: '2030-01-01', q: 1 }]);
    });

    it('takes the move back with the undo', () => {
        const { inv, fridge, freezer, id } = setup();
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        inv.handle({ action: 'undo' });
        expect(inv.data.inventory[id][freezer]).to.equal(2);
        expect(inv.data.inventory[id][fridge]).to.equal(undefined);
        expect(inv.data.batches[id][fridge]).to.equal(undefined);
        expect(inv.data.batches[id][freezer]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
    });

    it('empties the freezer entry when the last package is opened', () => {
        const { inv, fridge, freezer, id } = setup();
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        expect(inv.data.inventory[id][freezer]).to.equal(undefined);
        expect(inv.data.inventory[id][fridge]).to.equal(2);
    });

    it('keeps the package where it is without a target', () => {
        const { inv, freezer, id } = setup();
        inv.handle({
            action: 'saveLocation',
            location: { id: freezer, group: 'Keller', name: 'Truhe', freezer: true },
        });
        const r = inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        expect(r.movedTo).to.equal('');
        expect(inv.data.inventory[id][freezer]).to.equal(2);
    });
    it('puts a closed package back into the freezer it came from', () => {
        const { inv, fridge, freezer, id } = setup();
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        const r = inv.handle({ action: 'closeUnit', productId: id, locationId: fridge });
        expect(r.movedTo).to.equal(freezer);
        expect(inv.data.inventory[id][freezer]).to.equal(2);
        expect(inv.data.inventory[id][fridge]).to.equal(undefined);
        expect(inv.data.batches[id][fridge]).to.deep.equal([]);
        expect(inv.data.batches[id][freezer]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
    });

    it('closes a package in place when it was not moved on opening', () => {
        const { inv, fridge, freezer, id } = setup();
        inv.handle({
            action: 'saveLocation',
            location: { id: freezer, group: 'Keller', name: 'Truhe', freezer: true },
        });
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        const r = inv.handle({ action: 'closeUnit', productId: id, locationId: freezer });
        expect(r.movedTo).to.equal(undefined);
        expect(inv.data.inventory[id][freezer]).to.equal(2);
        expect(inv.data.inventory[id][fridge]).to.equal(undefined);
        expect(inv.data.batches[id][freezer]).to.deep.equal([{ d: '2030-01-01', q: 2 }]);
    });

    it('records the target in the history entry', () => {
        const { inv, fridge, freezer, id } = setup();
        inv.handle({ action: 'openUnit', productId: id, locationId: freezer });
        const h = inv.data.history[inv.data.history.length - 1];
        expect(h.kind).to.equal('open');
        expect(h.locationId).to.equal(freezer);
        expect(h.to).to.equal(fridge);
    });
});

describe('books without a best-before date', () => {
    it('drops dates, shelf life and stock type for the category Bücher', () => {
        const { inv, loc } = setup();
        inv.bbMode = 'batch';
        const r = inv.handle({
            action: 'saveProduct',
            product: {
                name: 'Meine ersten Wörter',
                category: 'Bücher',
                type: 'weight',
                unit: 'Packung',
                packageSize: '500 g',
                bestBefore: '2030-01-01',
                shelfLifeDays: 365,
                openedDays: 3,
                freezeDays: 30,
                frozenProduct: true,
            },
        });
        const p = inv.data.products[r.productId];
        expect(p.type).to.equal('count');
        expect(p.unit).to.equal('Stück');
        expect(p.packageSize).to.equal('500 g');
        expect(p.bestBefore).to.equal('');
        expect(p.shelfLifeDays).to.equal(0);
        expect(p.openedDays).to.equal(0);
        expect(p).to.not.have.property('freezeDays');
        expect(p).to.not.have.property('frozenProduct');
        inv.handle({
            action: 'changeStock',
            productId: r.productId,
            locationId: loc,
            delta: 1,
            bestBefore: '2030-01-01',
        });
        const list = inv.data.batches[r.productId]?.[loc] || [];
        expect(list.some(b => b.d)).to.equal(false);
        expect(inv.expiryList('batch', 7).some(x => x.name === 'Meine ersten Wörter')).to.equal(false);
        expect(inv.shelfDays(p)).to.equal(0);
    });

    it('keeps the dates of every other category', () => {
        const { inv } = setup();
        const r = inv.handle({
            action: 'saveProduct',
            product: { name: 'Joghurt', category: 'Lebensmittel', shelfLifeDays: 14, packageSize: '500 g' },
        });
        const p = inv.data.products[r.productId];
        expect(p.shelfLifeDays).to.equal(14);
        expect(p.packageSize).to.equal('500 g');
    });
});

describe('default location of a category', () => {
    it('belongs to one location at a time and survives saving the location again', () => {
        const { inv } = setup();
        const a = inv.handle({
            action: 'saveLocation',
            location: {
                group: 'Wohnung',
                name: 'Bücherschrank',
                qr: 'Wohnung\nBücherschrank',
                defaultFor: ['Bücher', 'Bücher'],
            },
        });
        expect(inv.data.locations[a.locationId].defaultFor).to.deep.equal(['Bücher']);
        const b = inv.handle({
            action: 'saveLocation',
            location: { group: 'Wohnung', name: 'Regal', qr: 'Wohnung\nRegal', defaultFor: ['Bücher', 'Drogerie'] },
        });
        expect(inv.data.locations[a.locationId]).to.not.have.property('defaultFor');
        expect(inv.data.locations[b.locationId].defaultFor).to.deep.equal(['Bücher', 'Drogerie']);
        // saved again without the field: it stays
        inv.handle({
            action: 'saveLocation',
            location: { id: b.locationId, group: 'Wohnung', name: 'Regal', qr: 'Wohnung\nRegal' },
        });
        expect(inv.data.locations[b.locationId].defaultFor).to.deep.equal(['Bücher', 'Drogerie']);
        inv.handle({
            action: 'saveLocation',
            location: { id: b.locationId, group: 'Wohnung', name: 'Regal', qr: 'Wohnung\nRegal', defaultFor: [] },
        });
        expect(inv.data.locations[b.locationId]).to.not.have.property('defaultFor');
    });
});

describe('name and note for the shopping list', () => {
    const save = (inv, product) => inv.handle({ action: 'saveProduct', product });

    it('uses the title without a Bring name and the Bring name when there is one', () => {
        const inv = new Inventory(undefined, 'de');
        const { productId: id } = save(inv, { name: 'Vollmilch' });
        expect(inv.listNameOf(inv.data.products[id])).to.equal('Vollmilch');
        save(inv, { id, name: 'Vollmilch', bringName: 'Milch', bringNote: 'Weihenstephan; frisch' });
        const p = inv.data.products[id];
        expect(inv.listNameOf(p)).to.equal('Milch');
        expect(inv.bringNotesOf(p)).to.deep.equal(['Weihenstephan', 'frisch']);
        expect(p.bringNote).to.equal('Weihenstephan, frisch');
        save(inv, { id, name: 'Vollmilch', bringName: '', bringNote: '' });
        expect(inv.listNameOf(inv.data.products[id])).to.equal('Vollmilch');
        expect(inv.data.products[id]).to.not.have.property('bringName');
    });

    it('shares the Bring name with the whole group', () => {
        const inv = new Inventory(undefined, 'de');
        const a = save(inv, { name: 'Spaghetti', group: 'Nudeln' }).productId;
        const b = save(inv, { name: 'Penne', group: 'Nudeln' }).productId;
        save(inv, { id: a, name: 'Spaghetti', group: 'Nudeln', bringName: 'Pasta' });
        expect(inv.listNameOf(inv.data.products[b])).to.equal('Pasta');
        expect(inv.data.products[b].bringName).to.equal('Pasta');
        save(inv, { id: b, name: 'Penne', group: 'Nudeln', bringName: '' });
        expect(inv.listNameOf(inv.data.products[a])).to.equal('Nudeln');
    });

    it('takes name and note of an old search rule until the product has its own', () => {
        const inv = new Inventory(undefined, 'de');
        const { productId: id } = save(inv, {
            name: 'Spaghetti',
            offerRule: { q: 'Barilla Spaghetti', bring: 'Nudeln', note: 'Barilla' },
        });
        let p = inv.data.products[id];
        expect(inv.listNameOf(p)).to.equal('Nudeln');
        expect(inv.bringNotesOf(p)).to.deep.equal(['Barilla']);
        save(inv, { id, name: 'Spaghetti', offerRule: { q: 'Barilla Spaghetti' }, bringName: 'Pasta', bringNote: '' });
        p = inv.data.products[id];
        expect(inv.listNameOf(p)).to.equal('Pasta');
        expect(p.offerRule).to.deep.equal({ q: 'Barilla Spaghetti', category: '' });
        expect(inv.bringNotesOf(p)).to.deep.equal([]);
    });
});

describe('Uploaded product pictures', () => {
    const jpeg = `data:image/jpeg;base64,${Buffer.from('abc').toString('base64')}`;

    it('keeps the picture when the app sends back the link', () => {
        const inv = new Inventory();
        const id = inv.handle({ action: 'saveProduct', product: { name: 'Butter', image: jpeg } }).productId;
        inv.handle({
            action: 'saveProduct',
            product: { id, name: 'Butter 2', image: `/api/img/${id}?v=abc123&key=x` },
        });
        expect(inv.data.products[id].name).to.equal('Butter 2');
        expect(inv.data.products[id].image).to.equal(jpeg);
    });

    it('copies the picture of another product from its link', () => {
        const inv = new Inventory();
        const a = inv.handle({ action: 'saveProduct', product: { name: 'Butter', image: jpeg } }).productId;
        const b = inv.handle({
            action: 'saveProduct',
            product: { name: 'Margarine', image: `/api/img/${a}?v=1` },
        }).productId;
        expect(inv.data.products[b].image).to.equal(jpeg);
    });

    it('does not take over a link to a picture that does not exist', () => {
        const inv = new Inventory();
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Butter', image: '/api/img/gone?v=1' },
        }).productId;
        expect(inv.data.products[id].image).to.equal('');
    });
});

describe('names like the Bring! catalog', () => {
    const save = (inv, product) => inv.handle({ action: 'saveProduct', product });
    const make = () => {
        const inv = new Inventory(undefined, 'de');
        inv.catalog = ['Hackfleisch', 'Milch'];
        return inv;
    };

    it('uses the catalog name and puts the rest of the name first into the notes', () => {
        const inv = make();
        const { productId: id } = save(inv, { name: 'Hackfleisch gemischt', bringNote: 'Metzger' });
        const p = inv.data.products[id];
        expect(inv.listNameOf(p)).to.equal('Hackfleisch');
        expect(inv.bringNotesOf(p)).to.deep.equal(['gemischt', 'Metzger']);
        expect(inv.notesForListName('hackfleisch')).to.deep.equal(['gemischt', 'Metzger']);
    });

    it('keeps a name the user gave and ignores the catalog when it is off for products', () => {
        const inv = make();
        const { productId: id } = save(inv, { name: 'Hackfleisch gemischt', bringName: 'Gehacktes' });
        expect(inv.listNameOf(inv.data.products[id])).to.equal('Gehacktes');
        save(inv, { id, name: 'Hackfleisch gemischt', bringName: '' });
        inv.catalogProducts = false;
        expect(inv.listNameOf(inv.data.products[id])).to.equal('Hackfleisch gemischt');
    });

    it('uses the catalog only for a whole match without the rest option', () => {
        const inv = make();
        inv.catalogRest = false;
        const { productId: a } = save(inv, { name: 'Hackfleisch gemischt' });
        const { productId: b } = save(inv, { name: 'Milch' });
        expect(inv.listNameOf(inv.data.products[a])).to.equal('Hackfleisch gemischt');
        expect(inv.listNameOf(inv.data.products[b])).to.equal('Milch');
    });
});
