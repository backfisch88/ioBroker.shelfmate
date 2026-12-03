'use strict';

const { expect } = require('chai');
const { Inventory } = require('./core');
const { parseItems, checkItems } = require('./pantryCheck');

describe('pantryCheck', () => {
    it('reads amounts in front of and behind the name and between commas', () => {
        const r = parseItems(
            '200 g Mehl\nZucker 1 kg\n3 Eier\n0,5 l Milch\nSalz, 0.5 tl\nZwiebeln, rot, 1\nCherrytomaten, bunt, 500g\nBasilikum',
        );
        expect(r.map(x => [x.name, x.amount, x.kind])).to.deep.equal([
            ['Mehl', 200, 'g'],
            ['Zucker', 1000, 'g'],
            ['Eier', 3, 'count'],
            ['Milch', 500, 'ml'],
            ['Salz', 0, ''],
            ['Zwiebeln', 1, 'count'],
            ['Cherrytomaten', 500, 'g'],
            ['Basilikum', 0, ''],
        ]);
        expect(r[4].lines).to.deep.equal(['Salz, 0.5 tl']);
        expect(r[6].lines).to.deep.equal(['Cherrytomaten, bunt, 500g']);
    });
    it('adds up the same ingredient and keeps the original lines', () => {
        const r = parseItems('Cherrytomaten, bunt, 500g;Cherrytomaten, bunt, 500g');
        expect(r).to.have.length(1);
        expect(r[0].amount).to.equal(1000);
        expect(r[0].lines).to.deep.equal(['Cherrytomaten, bunt, 500g', 'Cherrytomaten, bunt, 500g']);
        expect(
            parseItems('[{"name":"Butter","amount":50,"unit":"g"},"2 EL Öl"]').map(x => [x.name, x.amount]),
        ).to.deep.equal([
            ['Butter', 50],
            ['Öl', 0],
        ]);
    });
    it('compares with the stock', () => {
        const inv = new Inventory(undefined, 'de');
        const loc = Object.keys(inv.data.locations)[0];
        const mehl = inv.handle({
            action: 'saveProduct',
            product: { name: 'Weizenmehl', group: 'Mehl', type: 'weight', packageSize: '1 kg' },
        }).productId;
        inv.handle({ action: 'changeStock', productId: mehl, locationId: loc, delta: 500 });
        const eier = inv.handle({ action: 'saveProduct', product: { name: 'Eier', type: 'count' } }).productId;
        inv.handle({ action: 'changeStock', productId: eier, locationId: loc, delta: 2 });
        const r = checkItems(inv.data, parseItems('200 g Mehl\n700 g Mehl\n3 Eier\nSalz\nEier'));
        expect(r.map(x => [x.name, x.ok])).to.deep.equal([
            ['Mehl', false],
            ['Eier', false],
            ['Salz', false],
            ['Eier', true],
        ]);
        expect(r[0].missing).to.equal(400);
        expect(checkItems(inv.data, parseItems('200 g Mehl'))[0].ok).to.equal(true);
    });

    it('keeps the lines of what is missing as they came', () => {
        const inv = new Inventory(undefined, 'de');
        const loc = Object.keys(inv.data.locations)[0];
        const mehl = inv.handle({
            action: 'saveProduct',
            product: { name: 'Mehl', type: 'weight', packageSize: '1 kg' },
        }).productId;
        inv.handle({ action: 'changeStock', productId: mehl, locationId: loc, delta: 1000 });
        inv.handle({ action: 'saveProduct', product: { name: 'Zucker', type: 'weight', packageSize: '1 kg' } });
        const r = checkItems(inv.data, parseItems('Mehl, 500g\nMilch\nCherrytomaten, bunt, 500g + 500g\nZucker'));
        expect(r.filter(x => !x.ok).flatMap(x => x.lines)).to.deep.equal([
            'Milch',
            'Cherrytomaten, bunt, 500g + 500g',
            'Zucker',
        ]);
    });

    it('does not take a compound word for its last part, but follows the group', () => {
        const inv = new Inventory(undefined, 'de');
        const loc = Object.keys(inv.data.locations)[0];
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Eiertomaten', group: 'Tomaten', type: 'weight', packageSize: '400 g' },
        }).productId;
        inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 1200 });
        expect(checkItems(inv.data, parseItems('Cherrytomaten, bunt, 500g'))[0].ok).to.equal(false);
        expect(checkItems(inv.data, parseItems('Tomaten, 500g'))[0].ok).to.equal(true);
        inv.handle({
            action: 'saveProduct',
            product: { id, name: 'Eiertomaten', group: 'Cherrytomaten', type: 'weight', packageSize: '400 g' },
        });
        expect(checkItems(inv.data, parseItems('Cherrytomaten, bunt, 500g'))[0].ok).to.equal(true);
    });
});

describe('product named like the ingredient', () => {
    it('wins over products that only share the group', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name, group) => {
            d.products[id] = { id, name, group, type: 'weight', packageSize: '1 kg', tags: [] };
            d.inventory[id] = { l: 1 };
        };
        add('a', 'Zucker', 'Zucker');
        add('b', 'Vanillinzucker', 'Zucker');
        const r = checkItems(d, parseItems('Zucker'))[0];
        expect(r.products).to.deep.equal(['Zucker']);
    });
});

describe('tags are not used', () => {
    it('does not count products that only carry the tag', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name, group, tags, n) => {
            d.products[id] = { id, name, group, type: 'count', packageSize: '', tags };
            d.inventory[id] = { l: n };
        };
        add('a', 'Philadelphia', 'Frischkäse', ['Frischkäse'], 3);
        add('b', 'Buko Sahnige', '', ['Frischkäse'], 1);
        const r = checkItems(d, parseItems('Frischkäse, 4'))[0];
        expect(r.products).to.deep.equal(['Philadelphia']);
        expect(r.have).to.equal(3);
        const k = checkItems(d, parseItems('Milch, 200 ml'))[0];
        expect(k.ok).to.equal(false);
    });

    it('counts what is written, not a product that merely ends with it', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name, group) => {
            d.products[id] = { id, name, group, type: 'count', packageSize: '', tags: [] };
            d.inventory[id] = { l: 1 };
        };
        add('a', 'Kartoffel Rösti 440 g', '');
        add('b', 'Kartoffel-Puffer', '');
        add('c', 'Bio Kartoffeln', '');
        add('d', 'Kartoffeln 1 kg', '');
        const r = checkItems(d, parseItems('Kartoffeln, 1 kg'))[0];
        expect(r.products).to.deep.equal(['Kartoffeln 1 kg']);
    });

    it('does not mix up processed forms, neither by name nor by group', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name, group, n) => {
            d.products[id] = { id, name, group, type: 'count', packageSize: '', tags: [] };
            d.inventory[id] = { l: n };
        };
        add('a', 'Getrocknete Tomaten in Öl', 'Getrocknete Tomaten', 2);
        add('b', 'Passierte Tomaten Klein', 'Passierte Tomaten', 1);
        add('c', 'Tomaten fein gehackt', 'Dosentomaten', 1);
        add('d', 'Pommes Frites', '', 1);
        const r = checkItems(d, parseItems('Tomaten, 1'))[0];
        expect(r.products).to.deep.equal([]);
        expect(r.ok).to.equal(false);
        expect(r.lines).to.deep.equal(['Tomaten, 1']);
        expect(checkItems(d, parseItems('Pommes'))[0].products).to.deep.equal([]);
        expect(checkItems(d, parseItems('Passierte Tomaten'))[0].products).to.deep.equal(['Passierte Tomaten Klein']);
        add('e', 'Tomaten', '', 3);
        expect(checkItems(d, parseItems('Tomaten, 1'))[0].products).to.deep.equal(['Tomaten']);
    });

    it('never takes a dish for one of its ingredients', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name) => {
            d.products[id] = { id, name, group: '', type: 'count', packageSize: '220 g', tags: [] };
            d.inventory[id] = { l: 1 };
        };
        add('a', 'Karotten mit Kartoffeln & Bio-Rind');
        add('b', 'Reis mit Karotten und Bio-Pute (ab 8. Monat)');
        add('c', 'Bio Reis mit Karotten');
        for (const w of ['Kartoffeln', 'Karotten', 'Reis', 'Rind']) {
            expect(checkItems(d, parseItems(w))[0].products, w).to.deep.equal([]);
        }
    });

    it('ignores sizes and percentages, but not words of other products', () => {
        const d = { products: {}, inventory: {} };
        const add = (id, name, tags) => {
            d.products[id] = { id, name, group: '', type: 'count', packageSize: '', tags };
            d.inventory[id] = { l: 1 };
        };
        add('a', 'Bio Milchreis mit Apfel', ['Milch']);
        add('b', 'Banane Kokosmilch in Apfel', ['Milch']);
        add('c', 'Milch 3,5 % Fett', []);
        const r = checkItems(d, parseItems('Milch'))[0];
        expect(r.products).to.deep.equal(['Milch 3,5 % Fett']);
    });

    it('finds a differently named product through its group', () => {
        const d = { products: {}, inventory: {} };
        d.products.a = {
            id: 'a',
            name: 'Vanillinzucker',
            group: 'Vanillezucker',
            type: 'count',
            packageSize: '',
            tags: [],
        };
        d.inventory.a = { l: 1 };
        expect(checkItems(d, parseItems('Vanillezucker, 1 Päckchen'))[0].products).to.deep.equal(['Vanillinzucker']);
    });
});

describe('shopping amount', () => {
    it('is wanted minus stock plus minimum stock', () => {
        const inv = new Inventory(undefined, 'de');
        const loc = Object.keys(inv.data.locations)[0];
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Zucker', type: 'weight', packageSize: '1 kg', minStock: 1000 },
        }).productId;
        inv.handle({ action: 'changeStock', productId: id, locationId: loc, delta: 2000 });
        const r = checkItems(inv.data, parseItems('Zucker, 3000 g'))[0];
        expect(r.missing).to.equal(2000);
        expect(r.lines).to.deep.equal(['Zucker, 2000g']);
    });
});

describe('minimum stock on an empty product of the same name', () => {
    it('still counts, in packs', () => {
        const inv = new Inventory(undefined, 'de');
        const loc = Object.keys(inv.data.locations)[0];
        const a = inv.handle({
            action: 'saveProduct',
            product: { name: 'Zucker', group: 'Zucker', type: 'count', packageSize: '1kg' },
        }).productId;
        inv.handle({
            action: 'saveProduct',
            product: { name: 'Zucker', group: 'Zucker', type: 'count', packageSize: '1kg', minStock: 1 },
        });
        inv.handle({ action: 'changeStock', productId: a, locationId: loc, delta: 2 });
        const r = checkItems(inv.data, parseItems('Zucker, 3000 g'))[0];
        expect(r.lines).to.deep.equal(['Zucker, 2000g']);
    });
});
