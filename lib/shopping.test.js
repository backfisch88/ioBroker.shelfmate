'use strict';

const { expect } = require('chai');
const { Shopping } = require('./shopping');
const { fakeBring } = require('../test/fakeBring');

function fakeAdapter(config, content) {
    const writes = [];
    return {
        writes,
        config,
        log: { warn() {}, info() {}, error() {}, debug() {} },
        getForeignStateAsync: async () => (content === undefined ? null : { val: content, ts: 1 }),
        setForeignStateAsync: async (id, state) => writes.push([id, state.val, state.ack]),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: h => clearTimeout(h),
    };
}

describe('Shopping script mode', () => {
    it('adds an item and skips one that is already on the list', async () => {
        const a = fakeAdapter(
            { shoppingMode: 'script', shoppingAddItemId: 'x.add', shoppingContentId: 'x.content' },
            '[{"name":"Mehl"}]',
        );
        const s = new Shopping(a);
        expect((await s.add('Zucker')).added).to.equal(true);
        expect((await s.add('mehl')).added).to.equal(false);
        expect(a.writes).to.deep.equal([['x.add', 'Zucker', false]]);
    });

    it('removes through the configured remove state', async () => {
        const a = fakeAdapter(
            {
                shoppingMode: 'script',
                shoppingAddItemId: 'x.add',
                shoppingContentId: 'x.content',
                shoppingRemoveItemId: 'x.remove',
            },
            '[{"name":"Mehl"}]',
        );
        const s = new Shopping(a);
        expect((await s.removeNow(['mehl'])).removed).to.equal(true);
        expect((await s.removeNow(['Reis'])).removed).to.equal(false);
        expect(a.writes).to.deep.equal([['x.remove', 'Mehl', false]]);
    });

    it('removes by the given name when no list state is configured', async () => {
        const a = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add', shoppingRemoveItemId: 'x.remove' });
        const s = new Shopping(a);
        expect((await s.removeNow(['Reis (1kg)'])).removed).to.equal(true);
        expect(a.writes).to.deep.equal([['x.remove', 'Reis 1kg', false]]);
    });

    it('does nothing without a remove state', async () => {
        const a = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add' });
        expect((await new Shopping(a).removeNow(['Reis'])).removed).to.equal(false);
    });

    it('sends name and specification on to the merge logic in direct mode, only the name to a script', async () => {
        const a = fakeAdapter({ shoppingMode: 'bringDirect', bringMail: 'a@b.c', bringPassword: 'x' }, '[]');
        const s = new Shopping(a);
        const seen = [];
        s.special = { enqueue: x => seen.push(x), stop() {} };
        await s.add('Cherrytomaten, bunt, 500g');
        await s.add('Salz, 0.5 tl');
        expect(seen).to.deep.equal(['Cherrytomaten, bunt, 500g', 'Salz, 0.5 tl']);
        s.stop();
        const b = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add' }, '[]');
        await new Shopping(b).add('Cherrytomaten, bunt, 500g');
        expect(b.writes).to.deep.equal([['x.add', 'Cherrytomaten', false]]);
    });

    it('publishes the last item as JSON with quantity and unit', async () => {
        const a = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add', shoppingQuantity: true });
        const sets = [];
        a.setStateAsync = async (id, st) => sets.push([id, JSON.parse(st.val)]);
        const s = new Shopping(a);
        await s.add('Milch, 2');
        await s.add('Mehl, 500 g');
        await s.add('Salz');
        expect(sets).to.deep.equal([
            ['shopping.lastItem', { name: 'Milch', quantity: 2, unit: '', text: '2' }],
            ['shopping.lastItem', { name: 'Mehl', quantity: 500, unit: 'g', text: '500 g' }],
            ['shopping.lastItem', { name: 'Salz', quantity: null, unit: '', text: '' }],
        ]);
    });
});

describe('Shopping Bring! direct mode', () => {
    const make = () => {
        const f = fakeBring();
        const a = fakeAdapter({
            shoppingMode: 'bringDirect',
            bringMail: 'a@b.c',
            bringPassword: 'secret',
            bringDirectList: 'Einkauf',
        });
        const s = new Shopping(a);
        s.direct.fetch = f.fetchFn;
        s.direct.sleep = async () => {};
        s.special.gapMs = 0;
        return { f, a, s };
    };

    it('needs no data points and merges quantities into the note', async () => {
        const { f, a, s } = make();
        expect(s.subscriptions()).to.deep.equal([]);
        expect((await s.add('Tomaten, bunt, 400g')).added).to.equal(true);
        await s.special.idle();
        expect(f.state.items[0]).to.include({ itemId: 'Tomaten', specification: 'bunt 400g' });
        await s.add('Tomaten, bunt, 400g');
        await s.special.idle();
        expect(f.state.items[0].specification).to.equal('bunt 400g + 400g');
        expect(f.state.items[0].specification).to.not.contain('%2B');
        expect(a.writes).to.deep.equal([]);
        s.stop();
    });

    it('takes an item from the list on request', async () => {
        const { f, s } = make();
        f.state.items.push({ itemId: 'Reis', uuid: 'r1', attributes: [] });
        expect((await s.removeNow(['reis'])).removed).to.equal(true);
        expect(f.state.items).to.have.length(0);
        s.stop();
    });

    it('puts an item on the list only once when quantities are not added up', async () => {
        const f = fakeBring();
        const a = fakeAdapter({
            shoppingMode: 'bringDirect',
            bringMail: 'a@b.c',
            bringPassword: 'secret',
            bringDirectList: 'Einkauf',
            bringMerge: false,
        });
        const s = new Shopping(a);
        s.direct.fetch = f.fetchFn;
        s.direct.sleep = async () => {};
        expect(s.special).to.equal(null);
        expect((await s.add('Tomaten, 400g')).added).to.equal(true);
        expect((await s.add('Tomaten, 400g')).added).to.equal(false);
        expect(f.state.items).to.have.length(1);
        expect(f.state.items[0].specification).to.equal('400g');
        s.stop();
    });

    it('does not run in the former adapter modes', () => {
        const warns = [];
        const a = fakeAdapter({ shoppingMode: 'bringSpecial', bringListId: 'bring.0.x' });
        a.log.warn = m => warns.push(m);
        const s = new Shopping(a);
        expect(s.mode).to.equal('off');
        expect(warns[0]).to.contain('Bring! directly');
    });

    it('gives a script the note, labels, offers and picture of an offer', async () => {
        const a = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add', scriptNotes: true });
        const sets = [];
        a.setStateAsync = async (id, st) => sets.push([id, JSON.parse(st.val)]);
        const s = new Shopping(a);
        const extra = {
            note: 'gemischt · REWE 2,49 €',
            labels: { discounted: true, urgent: false },
            offers: [{ store: 'REWE', price: 2.49 }],
            image: 'https://img/x.jpg',
        };
        await s.add('Hackfleisch, gemischt · REWE 2.49 €', extra);
        expect(a.writes).to.deep.equal([['x.add', 'Hackfleisch, gemischt · REWE 2.49 €', false]]);
        expect(sets[0][1]).to.include({
            name: 'Hackfleisch',
            note: 'gemischt · REWE 2,49 €',
            image: 'https://img/x.jpg',
        });
        expect(sets[0][1].labels).to.deep.equal({ discounted: true, urgent: false });
        expect(sets[0][1].offers).to.have.length(1);
    });

    it('sends only the name to a script without the note option', async () => {
        const a = fakeAdapter({ shoppingMode: 'script', shoppingAddItemId: 'x.add' }, '[]');
        await new Shopping(a).add('Hackfleisch, gemischt');
        expect(a.writes).to.deep.equal([['x.add', 'Hackfleisch', false]]);
    });
});
