'use strict';

const { expect } = require('chai');
const { BringDirect } = require('./bringDirect');
const { OfferBring } = require('./offerBring');
const { fakeBring } = require('../test/fakeBring');

const make = (opts = {}, extra = {}) => {
    const f = fakeBring(opts);
    const logs = [];
    const bring = new BringDirect({
        mail: 'a@b.c',
        password: 'secret',
        list: 'Einkauf',
        log: (l, m) => logs.push(`${l}: ${m}`),
        fetch: f.fetchFn,
        sleep: async () => {},
        ...extra,
    });
    return { ...f, bring, logs };
};

const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3]);

describe('Bring! direct', () => {
    it('finds the list by name and reads items with labels and pictures', async () => {
        const f = make();
        f.state.items.push({
            itemId: 'Butter',
            uuid: 'x1',
            specification: 'Kerrygold',
            attributes: [{ type: 'PURCHASE_CONDITIONS', content: { urgent: true, discounted: true } }],
        });
        f.state.details.push({ uuid: 'dx', itemId: 'Butter', imageUrl: 'https://img.example/b.jpg' });
        const items = await f.bring.refresh();
        expect(items).to.have.length(1);
        expect(items[0]).to.include({ name: 'Butter', urgent: true, discounted: true, convenient: false });
        expect(items[0].imageUrl).to.equal('https://img.example/b.jpg');
        expect(f.bring.listName).to.equal('Einkauf');
    });

    it('says which lists exist when the list is not found', async () => {
        const f = make({}, { list: 'Garten' });
        let err = null;
        await f.bring.refresh().catch(e => (err = e));
        expect(err.message).to.contain('Garten').and.to.contain('Baumarkt');
    });

    it('does not put the password in an error', async () => {
        const f = make();
        f.bring.fetch = async () => new Response('no', { status: 400 });
        let err = null;
        await f.bring.refresh().catch(e => (err = e));
        expect(err.message).to.contain('login failed');
        expect(err.message).to.not.contain('secret');
    });

    it('logs in again when the session has expired', async () => {
        const f = make({ expireOnce: true });
        await f.bring.refresh();
        expect(f.state.logins).to.equal(2);
    });

    it('writes a new item with note and labels and keeps the labels when only the note changes', async () => {
        const f = make();
        await f.bring.save({ name: 'Mineralwasser', specification: 'Azur', discounted: true, urgent: true });
        expect(f.state.items[0].specification).to.equal('Azur');
        expect(f.state.items[0].attributes[0].content).to.deep.equal({
            discounted: true,
            urgent: true,
            convenient: false,
        });
        await f.bring.save({ name: 'Mineralwasser', specification: 'Azur, 2 Kästen' });
        expect(f.state.items[0].specification).to.equal('Azur, 2 Kästen');
        expect(f.state.items[0].attributes[0].content.urgent).to.equal(true);
    });

    it('writes "Name, note" from a line and takes an item from the list', async () => {
        const f = make();
        await f.bring.saveText('Cherrytomaten, bunt, 500 g');
        expect(f.state.items[0]).to.include({ itemId: 'Cherrytomaten', specification: 'bunt, 500 g' });
        await f.bring.remove('Cherrytomaten');
        expect(f.state.items).to.have.length(0);
        expect(f.bring.items()).to.have.length(0);
    });

    it('refuses a name that is on the list twice', async () => {
        const f = make();
        f.state.items.push(
            { itemId: 'Milch', uuid: 'a', attributes: [] },
            { itemId: 'Milch', uuid: 'b', attributes: [] },
        );
        let err = null;
        await f.bring.save({ name: 'Milch', specification: 'x' }).catch(e => (err = e));
        expect(err.message).to.contain('more than once');
    });

    it('tells when the list has changed', async () => {
        const seen = [];
        const f = make({}, { onChange: items => seen.push(items.length) });
        await f.bring.refresh();
        await f.bring.refresh();
        f.state.items.push({ itemId: 'Brot', uuid: 'z', attributes: [] });
        await f.bring.refresh();
        expect(seen).to.deep.equal([0, 1]);
    });

    it('puts a picture on an item and creates the item detail when it is missing', async () => {
        const f = make();
        await f.bring.save({ name: 'Mineralwasser', specification: 'Azur' });
        const r = await f.bring.uploadImage({ name: 'Mineralwasser', bytes: jpeg });
        expect(r.imageUrl).to.match(/^https:\/\/img\.example\//);
        expect(f.state.calls.filter(c => c === 'POST bringlistitemdetails/')).to.have.length(1);
        expect(f.bring.items()[0].imageUrl).to.equal(r.imageUrl);
    });

    it('works for the offer code: note, labels and picture through the data points', async () => {
        const f = make();
        const { ids, io } = f.bring.io('direct.L1');
        const ledger = {};
        const offers = new OfferBring({
            base: 'direct.L1',
            io,
            log: () => {},
            ledger,
            saveLedger: async () => {},
            images: true,
            prepareImage: async name => ({
                command: { name, imageBase64: jpeg.toString('base64'), overwrite: true },
                cleanup: async () => {},
            }),
        });
        expect(ids.content).to.equal('direct.L1.contentWithAttributes');
        const deal = {
            store: 'REWE',
            product: 'Azur Mineralwasser',
            price: 9.98,
            from: '2026-12-10',
            until: '2026-12-12',
            upcoming: true,
            limited: true,
            image: 'https://img.rewe-static.de/x/y.jpg',
        };
        const r = await offers.put({
            name: 'Mineralwasser',
            personal: ['Azur'],
            offers: [deal],
            today: '2026-12-07',
            listed: true,
        });
        await offers.chain;
        expect(r.ok).to.equal(true);
        const it = f.state.items[0];
        expect(it.specification).to.contain('REWE 9,98');
        expect(it.attributes[0].content).to.include({ discounted: true, urgent: true });
        expect(f.state.details[0].imageUrl).to.match(/^https:\/\/img\.example\//);
    });
});

describe('Bring! direct lists', () => {
    it('lists the lists of the account', async () => {
        const f = make();
        const lists = await f.bring.lists();
        expect(lists.map(l => l.name)).to.deep.equal(['Einkauf', 'Baumarkt']);
    });
});
