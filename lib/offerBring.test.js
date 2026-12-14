'use strict';

const { expect } = require('chai');
const { OfferBring, byShops, cleanShops } = require('./offerBring');

const BASE = 'bring.0.list';
const today = '2026-11-21';

const rewe = (o = {}) => ({
    store: 'REWE',
    product: 'Barilla Spaghetti 500 g',
    price: 0.88,
    card: null,
    cardOnly: false,
    bonus: null,
    from: '2026-11-17',
    until: '2026-11-21',
    unit: '500 g',
    upcoming: false,
    late: false,
    limited: false,
    image: 'https://img.rewe-static.de/x/y.jpg',
    ...o,
});

/**
 * A Bring! list with the data points of the adapter, as far as they are needed here.
 *
 * @param {{ withImages?: boolean }} opts options
 */
function fake(opts = {}) {
    let clock = 1000000;
    const states = new Map();
    const items = [];
    const writes = [];
    const set = (id, val) => states.set(id, { val: typeof val === 'string' ? val : JSON.stringify(val), ts: clock });
    const publish = () => set(`${BASE}.contentWithAttributes`, items);
    publish();
    set(`${BASE}.saveItemLastResult`, {});
    if (opts.withImages) {
        set(`${BASE}.saveItem` + 'Image', '');
        set(`${BASE}.imageLastResult`, {});
    }
    const io = {
        now: () => (clock += 100),
        sleep: async () => {},
        exists: async id => states.has(id),
        getState: async id => states.get(id) || null,
        setState: async (id, val) => {
            if (id === `${BASE}.saveItem`) {
                const c = JSON.parse(val);
                writes.push(c);
                const k = c.name.toLowerCase();
                let it = items.find(x => x.name.toLowerCase() === k);
                if (!it) {
                    it = { name: c.name, uuid: `u${items.length}` };
                    items.push(it);
                }
                it.specification = c.specification;
                for (const f of ['urgent', 'discounted', 'convenient']) {
                    if (c[f] !== undefined) {
                        it[f] = c[f];
                    }
                }
                publish();
                set(`${BASE}.saveItemLastResult`, { requestId: c.requestId, ok: true });
            } else if (id === `${BASE}.saveItemImage`) {
                const c = JSON.parse(val);
                const it = items.find(x => x.name === c.name);
                it.imageUrl = `https://bring.example/${it.uuid}.jpg`;
                publish();
                set(`${BASE}.imageLastResult`, {
                    ok: true,
                    status: 'verified',
                    name: c.name,
                    timestamp: new Date(clock + 50).toISOString(),
                    imageUrl: it.imageUrl,
                    imageCheck: { ok: true },
                });
                writes.push({ image: c });
            }
        },
    };
    const ledger = {};
    const logs = [];
    const bring = new OfferBring({
        base: BASE,
        io,
        log: (l, m) => logs.push(`${l}: ${m}`),
        ledger,
        saveLedger: async () => {},
        images: Boolean(opts.withImages),
        prepareImage: async (name, url) => ({ command: { name, url }, cleanup: async () => {} }),
    });
    return { bring, items, writes, ledger, logs, publish };
}

describe('Offers on the Bring! list', () => {
    it('puts a new item with the note and the discount label', async () => {
        const f = fake();
        const r = await f.bring.put({ name: 'Nudeln', personal: ['Barilla'], offers: [rewe()], today });
        expect(r).to.deep.equal({ ok: true, action: 'created' });
        expect(f.items[0].specification).to.equal('Barilla · REWE 0,88 € bis 21.11.');
        expect(f.items[0].discounted).to.equal(true);
    });

    it('writes nothing when the item is up to date', async () => {
        const f = fake();
        await f.bring.put({ name: 'Nudeln', personal: ['Barilla'], offers: [rewe()], today });
        const r = await f.bring.put({ name: 'Nudeln', personal: ['Barilla'], offers: [rewe()], today });
        expect(r.action).to.equal('unchanged');
        expect(f.writes).to.have.length(1);
    });

    it('keeps to the markets the user chose, also when the offers are updated', async () => {
        const f = fake();
        const k = rewe({ store: 'Kaufland', product: 'Gemischtes Hack', price: 3.99 });
        const a = rewe({ store: 'ALDI Nord', product: 'Gemischtes Hack', price: 2.99 });
        await f.bring.put({ name: 'Hack', personal: [], offers: [rewe(), k, a], today, shops: ['rewe', 'Kaufland'] });
        // the caller filters, the ledger remembers the choice
        expect(f.bring.o.ledger.hack.shops).to.deep.equal(['rewe', 'Kaufland']);
        const out = await f.bring.refresh(() => ({ personal: [], offers: [rewe(), k, a] }), today);
        expect(out.dropped).to.deep.equal([]);
        expect(f.items[0].specification).to.not.include('ALDI');
        expect(f.items[0].specification).to.include('Kaufland');
        // all markets: nothing is cut
        await f.bring.put({ name: 'Hack', personal: [], offers: [rewe(), k, a], today, shops: [] });
        expect(f.bring.o.ledger.hack.shops).to.equal(undefined);
        await f.bring.refresh(() => ({ personal: [], offers: [rewe(), k, a] }), today);
        expect(f.items[0].specification).to.include('ALDI');
    });

    it('puts exactly the chosen offer on the item and adds no others when it is updated', async () => {
        const f = fake();
        const k = rewe({ store: 'Kaufland', product: 'Rinderhackfleisch', price: 3.99 });
        const a = rewe({ store: 'ALDI Nord', product: 'Gemischtes Hack', price: 2.99 });
        const put = await f.bring.put({
            name: 'Hack',
            personal: ['Rind'],
            offers: [rewe({ product: 'Rinderhackfleisch TK' })],
            today,
            listed: true,
        });
        expect(put.ok).to.equal(true);
        // the other offers and the notes of other products of the same item stay out
        await f.bring.refresh(() => ({ personal: ['Rind', 'Halb und Halb'], offers: [k, a] }), today);
        expect(f.items[0].specification).to.equal('Rind · REWE 0,88 € bis 21.11.');
        // the whole product goes on the list: the offers of all products are back
        await f.bring.put({ name: 'Hack', personal: ['Rind'], offers: [rewe(), k], today, products: ['p1'] });
        await f.bring.refresh(() => ({ personal: ['Rind'], offers: [rewe(), k, a] }), today);
        expect(f.items[0].specification).to.include('ALDI');
    });

    it('takes the offers and notes of the tapped products only when the item is updated', async () => {
        const f = fake();
        const a = rewe({ store: 'ALDI Nord', product: 'Gemischtes Hack', price: 2.99 });
        await f.bring.put({
            name: 'Hack',
            personal: ['Rind'],
            offers: [rewe({ product: 'Rinderhackfleisch' })],
            today,
            products: ['p1'],
        });
        const seen = [];
        const describe = (name, ids) => {
            seen.push(ids);
            return ids && ids.includes('p2')
                ? { personal: ['Rind', 'Halb und Halb'], offers: [rewe({ product: 'Rinderhackfleisch' }), a] }
                : { personal: ['Rind'], offers: [rewe({ product: 'Rinderhackfleisch' })] };
        };
        await f.bring.refresh(describe, today);
        expect(seen[0]).to.deep.equal(['p1']);
        expect(f.items[0].specification).to.equal('Rind · REWE 0,88 € bis 21.11.');
        // a second product with the same list name joins
        await f.bring.put({ name: 'Hack', personal: ['Halb und Halb'], offers: [a], today, products: ['p2'] });
        await f.bring.refresh(describe, today);
        expect(seen[1]).to.deep.equal(['p1', 'p2']);
        expect(f.items[0].specification).to.include('ALDI');
    });

    it('takes one product from an item with two products and keeps the other one', async () => {
        const f = fake();
        const rind = rewe({ product: 'Rinderhackfleisch' });
        const mixed = rewe({ store: 'ALDI Nord', product: 'Gemischtes Hack', price: 2.99 });
        await f.bring.put({ name: 'Hack', personal: ['Rind'], offers: [rind], today, products: ['p1'] });
        await f.bring.put({ name: 'Hack', personal: ['Halb und Halb'], offers: [rind, mixed], today, products: ['p2'] });
        expect(f.items[0].specification).to.include('Halb und Halb').and.to.include('ALDI');
        // the second product goes: the first one stays with its offer
        const r = await f.bring.takeProduct({
            name: 'Hack',
            productId: 'p2',
            personal: ['Rind'],
            removedNotes: ['Halb und Halb'],
            base: [rind],
            today,
        });
        expect(r).to.deep.equal({ ok: true, action: 'part' });
        expect(f.items[0].specification).to.equal('Rind · REWE 0,88 € bis 21.11.');
        expect(f.bring.o.ledger.hack.products).to.deep.equal(['p1']);
        // the last product: the caller takes the item from the list
        const last = await f.bring.takeProduct({
            name: 'Hack',
            productId: 'p1',
            personal: [],
            removedNotes: ['Rind'],
            base: [],
            today,
        });
        expect(last.action).to.equal('all');
    });

    it('takes one offer from an item that is there for its product and keeps it out', async () => {
        const f = fake();
        const a = rewe({ store: 'REWE', product: 'De Cecco Olivenöl', price: 5.99, until: '2026-12-19' });
        const b = rewe({ store: 'HIT', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [a, b], today, products: ['p1'] });
        expect(f.items[0].specification).to.include('HIT');
        const r = await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: b, base: [a, b], today });
        expect(r).to.deep.equal({ ok: true, action: 'part' });
        expect(f.items[0].specification).to.not.include('HIT');
        expect(Object.values(f.bring.o.ledger)[0].excluded).to.deep.equal(['hit|5.99|2026-12-19']);
        // the update does not bring it back
        await f.bring.refresh(() => ({ personal: [], offers: [a, b] }), today);
        expect(f.items[0].specification).to.not.include('HIT');
        // the same offer is chosen again: it is back
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [b], today, listed: true, base: [a, b] });
        expect(f.items[0].specification).to.include('HIT');
        expect(Object.values(f.bring.o.ledger)[0].excluded).to.equal(undefined);
        // the last offer goes: the caller takes the item from the list
        await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: a, base: [a, b], today });
        const last = await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: b, base: [a, b], today });
        expect(last.action).to.equal('all');
    });

    it('takes offers from a product item one after the other and the update keeps them out', async () => {
        const f = fake();
        const a = rewe({ store: 'REWE', product: 'De Cecco Olivenöl', price: 5.99, until: '2026-12-19' });
        const b = rewe({ store: 'EDEKA', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        const c = rewe({ store: 'HIT', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [a, b, c], today, products: ['p1'] });
        await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: b, base: [a, b, c], today });
        expect(f.items[0].specification).to.not.include('EDEKA');
        expect(f.items[0].specification).to.include('HIT');
        const r = await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: c, base: [a, b, c], today });
        expect(r.action).to.equal('part');
        expect(f.items[0].specification).to.not.include('HIT').and.to.not.include('EDEKA');
        expect(f.items[0].specification).to.include('REWE');
        await f.bring.refresh(() => ({ personal: [], offers: [a, b, c] }), today);
        expect(f.items[0].specification).to.not.include('HIT').and.to.not.include('EDEKA');
    });

    it('an item of single offers gets nothing back from the products when an offer is taken', async () => {
        const f = fake();
        const a = rewe({ store: 'REWE', product: 'De Cecco Olivenöl', price: 5.99, until: '2026-12-19' });
        const b = rewe({ store: 'EDEKA', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        const c = rewe({ store: 'HIT', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        const all = [a, b, c];
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [a], today, listed: true, base: [] });
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [c], today, listed: true, base: [] });
        expect(f.items[0].specification).to.include('HIT').and.to.not.include('EDEKA');
        // taking the HIT offer leaves REWE only, not everything the product has
        const r = await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: c, base: all, today });
        expect(r.action).to.equal('part');
        expect(f.items[0].specification).to.include('REWE').and.to.not.include('HIT').and.to.not.include('EDEKA');
        await f.bring.refresh(() => ({ personal: [], offers: all }), today);
        expect(f.items[0].specification).to.not.include('EDEKA');
        // the last one goes: the item goes
        const last = await f.bring.takeOffer({ name: 'Olivenöl', personal: [], offer: a, base: all, today });
        expect(last.action).to.equal('all');
    });

    it('forgets what was listed before when the item is not on the list any more', async () => {
        const f = fake();
        const a = rewe({ store: 'REWE', product: 'De Cecco Olivenöl', price: 5.99, until: '2026-12-19' });
        const b = rewe({ store: 'EDEKA', product: 'Bertolli Olivenöl', price: 5.99, until: '2026-12-19' });
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [b], today, listed: true, base: [] });
        // the user took the item from the list in Bring! itself
        f.items.length = 0;
        f.publish();
        await f.bring.put({ name: 'Olivenöl', personal: [], offers: [a], today, listed: true, base: [] });
        expect(f.items[0].specification).to.include('REWE').and.to.not.include('EDEKA');
    });

    it('filters offers by market names', () => {
        const o = [{ store: 'REWE' }, { store: 'Kaufland' }];
        expect(byShops(o, [])).to.equal(o);
        expect(byShops(o, [' rewe '])).to.deep.equal([{ store: 'REWE' }]);
        expect(cleanShops(['A', 'a', '', 5, 'B'])).to.deep.equal(['A', 'B']);
    });

    it('updates the offer part and keeps what the user wrote', async () => {
        const f = fake();
        await f.bring.put({ name: 'Nudeln', personal: ['Barilla'], offers: [rewe()], today });
        f.items[0].specification = '2, Bio · REWE 0,88 € bis 21.11.';
        f.publish();
        const next = rewe({ price: 0.79, until: '2026-11-28' });
        const out = await f.bring.refresh(() => ({ personal: ['Barilla'], offers: [next] }), today);
        expect(out.updated).to.deep.equal(['Nudeln']);
        expect(f.items[0].specification).to.equal('2, Bio, Barilla · REWE 0,79 € bis 28.11.');
    });

    it('shows a later offer on an item that is already on the list', async () => {
        const f = fake();
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today });
        const thu = rewe({ price: 0.69, from: '2026-11-26', until: '2026-11-28', upcoming: true, limited: true });
        await f.bring.refresh(() => ({ personal: [], offers: [rewe(), thu] }), today);
        expect(f.items[0].specification).to.equal(
            'ab Do. 26.11.: REWE 0,69 € (Barilla Spaghetti 500 g) bis Sa. 28.11. · REWE 0,88 € bis 21.11.',
        );
        expect(f.items[0].urgent).to.equal(true);
    });

    it('never puts a ticked off item back', async () => {
        const f = fake();
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today });
        f.items.length = 0; // ticked off in the app
        f.publish();
        const before = f.writes.length;
        const out = await f.bring.refresh(() => ({ personal: [], offers: [rewe({ price: 0.5 })] }), today);
        expect(out.dropped).to.deep.equal(['Nudeln']);
        expect(f.writes).to.have.length(before);
        expect(f.ledger).to.deep.equal({});
        expect(f.items).to.have.length(0);
    });

    it('does not set the urgent label again after the user took it away', async () => {
        const f = fake();
        const thu = rewe({ price: 0.69, from: '2026-11-26', until: '2026-11-28', upcoming: true, limited: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [thu], today });
        expect(f.items[0].urgent).to.equal(true);
        f.items[0].urgent = false; // taken away in the app
        f.publish();
        await f.bring.refresh(() => ({ personal: [], offers: [thu, rewe()] }), today);
        expect(f.items[0].urgent).to.equal(false);
    });

    it('takes the urgent label away when the offer has ended', async () => {
        const f = fake();
        const thu = rewe({ price: 0.69, from: '2026-11-26', until: '2026-11-28', upcoming: true, limited: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [thu], today });
        await f.bring.refresh(() => ({ personal: [], offers: [] }), '2026-11-30');
        expect(f.items[0].urgent).to.equal(false);
        expect(f.items[0].specification).to.equal('');
    });

    it('takes the urgent label of a later offer away on the day it starts and does not set it again', async () => {
        const f = fake();
        const thu = rewe({ price: 0.69, from: '2026-11-26', until: '2026-11-28', upcoming: true, limited: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [thu], today });
        expect(f.items[0].urgent).to.equal(true);
        // the day before it stays
        await f.bring.refresh(() => ({ personal: [], offers: [thu] }), '2026-11-25');
        expect(f.items[0].urgent).to.equal(true);
        // on Thursday the offer is current, the label goes
        await f.bring.refresh(() => ({ personal: [], offers: [thu] }), '2026-11-26');
        expect(f.items[0].urgent).to.equal(false);
        expect(f.items[0].specification).to.contain('REWE 0,69 €');
        // and it does not come back on the next update
        await f.bring.refresh(() => ({ personal: [], offers: [thu] }), '2026-11-27');
        expect(f.items[0].urgent).to.equal(false);
    });

    it('keeps the urgent label of a Thursday offer that was already running when it was put on the list', async () => {
        const f = fake();
        const thu = rewe({ price: 0.69, from: '2026-11-26', until: '2026-11-28', limited: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [thu], today: '2026-11-26' });
        expect(f.items[0].urgent).to.equal(true);
        await f.bring.refresh(() => ({ personal: [], offers: [thu] }), '2026-11-27');
        expect(f.items[0].urgent).to.equal(true);
    });

    it('does not read the list when it cannot', async () => {
        const f = fake();
        f.bring.io.getState = async () => null;
        const r = await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today });
        expect(r.ok).to.equal(false);
    });

    it('puts the offer picture on the item once', async () => {
        const f = fake({ withImages: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today });
        await f.bring.chain;
        expect(f.items[0].imageUrl).to.match(/^https:\/\/bring\.example/);
        const images = () => f.writes.filter(w => w.image).length;
        expect(images()).to.equal(1);
        await f.bring.refresh(() => ({ personal: [], offers: [rewe()] }), today);
        expect(images()).to.equal(1);
    });

    it('tries the next picture when the first one fails', async () => {
        const f = fake({ withImages: true });
        const tried = [];
        f.bring.o.prepareImage = async (name, url) => {
            tried.push(url);
            if (tried.length === 1) {
                throw new Error('download failed');
            }
            return { command: { name, url }, cleanup: async () => {} };
        };
        const k = rewe({ store: 'Kaufland', image: '//kaufland.media.schwarz/is/image/schwarz/k.jpg' });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe(), k], today });
        await f.bring.chain;
        expect(tried).to.have.length(2);
        expect(f.items[0].imageUrl).to.be.a('string');
        expect(f.logs.some(l => l.startsWith('warn'))).to.equal(true);
    });

    it('takes the picture of the offer the note leads with and replaces an older one', async () => {
        const f = fake({ withImages: true });
        const tried = [];
        f.bring.o.prepareImage = async (name, url) => {
            tried.push(url);
            return { command: { name, url }, cleanup: async () => {} };
        };
        const r = rewe({ product: 'MinusL laktosefrei', price: 1.19, unit: '1 l' });
        const k = rewe({
            store: 'Kaufland',
            product: 'Landliebe Haltbare Landmilch',
            price: 0.99,
            unit: '1 l',
            image: '//kaufland.media.schwarz/is/image/schwarz/k.jpg',
        });
        // first only the REWE offer exists
        await f.bring.put({ name: 'Milch', personal: [], offers: [r], today });
        await f.bring.chain;
        expect(tried).to.deep.equal(['https://img.rewe-static.de/x/y.jpg']);
        // then the cheaper Kaufland offer comes: its picture replaces the first one
        await f.bring.refresh(() => ({ personal: [], offers: [r, k] }), today);
        expect(tried[1]).to.equal('https://kaufland.media.schwarz/is/image/schwarz/k.jpg');
        expect(f.bring.candidates([r, k], today)[0].shop).to.equal('Kaufland');
    });

    it('says why a picture was left out and does not swallow errors', async () => {
        const f = fake({ withImages: true });
        await f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe({ image: '' })], today });
        await f.bring.chain;
        expect(f.logs.some(l => l.includes('no usable offer picture'))).to.equal(true);
        const g = fake({ withImages: true });
        g.bring.candidates = () => {
            throw new Error('boom');
        };
        await g.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today });
        await g.bring.chain;
        expect(g.logs.some(l => l.startsWith('warn') && l.includes('boom'))).to.equal(true);
    });

    it('takes the picture of an offer that only starts later', async () => {
        const f = fake({ withImages: true });
        const tried = [];
        f.bring.o.prepareImage = async (name, url) => {
            tried.push(url);
            return { command: { name, url }, cleanup: async () => {} };
        };
        const k = rewe({
            store: 'Kaufland',
            product: 'LANDLIEBE Haltbare Landmilch, 1,5 oder 3,5 % Fett',
            price: 9.99,
            unit: '1 l',
            from: '2026-11-23',
            until: '2026-11-28',
            upcoming: true,
            image: 'https://kaufland.media.schwarz/is/image/schwarz/00428631',
        });
        await f.bring.put({ name: 'Milch', personal: [], offers: [k], today });
        await f.bring.chain;
        expect(tried).to.deep.equal(['https://kaufland.media.schwarz/is/image/schwarz/00428631']);
    });

    it('skips pictures of other hosts', async () => {
        const f = fake({ withImages: true });
        await f.bring.put({
            name: 'Nudeln',
            personal: [],
            offers: [rewe({ image: 'https://evil.example/x.jpg' })],
            today,
        });
        await f.bring.chain;
        expect(f.items[0].imageUrl).to.equal(undefined);
    });

    it('queues two taps one after the other', async () => {
        const f = fake();
        const [a, b] = await Promise.all([
            f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today }),
            f.bring.put({ name: 'Nudeln', personal: [], offers: [rewe()], today }),
        ]);
        expect([a.action, b.action]).to.deep.equal(['created', 'unchanged']);
        expect(f.items).to.have.length(1);
    });

    it('keeps an offer from the list of all offers with its picture when the item is updated', async () => {
        const f = fake({ withImages: true });
        await f.bring.put({
            name: 'Mineralwasser',
            personal: ['Azur'],
            offers: [rewe({ product: 'Azur Mineralwasser' })],
            today,
            listed: true,
        });
        await f.bring.chain;
        expect(f.items[0].imageUrl).to.match(/^https:\/\/bring\.example/);
        // the item belongs to no product: the update brings no offers and must not wipe the note
        await f.bring.refresh(() => ({ personal: ['Azur'], offers: [] }), today);
        expect(f.items[0].specification).to.contain('REWE 0,88');
        await f.bring.refresh(() => null, today);
        expect(f.items[0].specification).to.contain('REWE 0,88');
        // the offer has ended: it goes from the note
        await f.bring.refresh(() => ({ personal: ['Azur'], offers: [] }), '2026-11-25');
        expect(f.items[0].specification).to.equal('Azur');
    });

    it('puts two offers of the same name from the list of all offers on one item', async () => {
        const f = fake();
        await f.bring.put({ name: 'Butter', personal: [], offers: [rewe({ product: 'Butter' })], today, listed: true });
        await f.bring.put({
            name: 'Butter',
            personal: [],
            offers: [rewe({ store: 'Aldi', product: 'Butter', price: 1.29 })],
            today,
            listed: true,
        });
        expect(f.items[0].specification).to.contain('REWE').and.to.contain('ALDI');
    });

    it('sets the urgent label for a short Thursday offer from the list of all offers', async () => {
        const f = fake();
        const deal = rewe({
            product: 'Azur Mineralwasser',
            from: '2026-12-10',
            until: '2026-12-12',
            upcoming: true,
            limited: true,
            price: 9.98,
        });
        await f.bring.put({ name: 'Mineralwasser', personal: [], offers: [deal], today: '2026-12-07', listed: true });
        expect(f.items[0].urgent).to.equal(true);
    });

    it('takes one offer from an item and keeps what the other offers put on it', async () => {
        const f = fake();
        const philadelphia = rewe({ product: 'Philadelphia Frischkäse', brand: 'Philadelphia', price: 2.59 });
        const bresso = rewe({ store: 'Kaufland', product: 'BRESSO Frischkäse', brand: 'BRESSO', price: 1.29 });
        await f.bring.put({
            name: 'Frischkäse',
            personal: ['Philadelphia Natur, Philadelphia'],
            offers: [philadelphia],
            today,
            products: ['p1'],
        });
        await f.bring.put({
            name: 'Frischkäse',
            personal: ['oder Frischkäsezubereitung · BRESSO'],
            offers: [bresso],
            today,
            listed: true,
            base: [philadelphia],
        });
        expect(f.items[0].specification).to.contain('BRESSO').and.to.contain('Kaufland');
        const r = await f.bring.takeOffer({
            name: 'Frischkäse',
            personal: ['oder Frischkäsezubereitung · BRESSO'],
            offer: bresso,
            base: [philadelphia],
            today,
        });
        expect(r).to.deep.equal({ ok: true, action: 'part' });
        expect(f.items[0].specification).to.equal('Philadelphia Natur, Philadelphia · REWE 2,59 € bis 21.11.');
        expect(f.ledger.frischkase.listed).to.deep.equal([]);
    });

    it('takes the whole item when nothing of it is left after the offer goes', async () => {
        const f = fake();
        const butter = rewe({ product: 'Butter', brand: 'Kerrygold' });
        await f.bring.put({ name: 'Butter', personal: ['Kerrygold'], offers: [butter], today, listed: true });
        const r = await f.bring.takeOffer({ name: 'Butter', personal: ['Kerrygold'], offer: butter, today });
        expect(r).to.deep.equal({ ok: true, action: 'all' });
        // an offer of another brand of the same product: the item counted for it, so it goes as a whole
        const w = await f.bring.takeOffer({
            name: 'Butter',
            personal: ['Weihenstephan'],
            offer: rewe({ product: 'Butter Weihenstephan', brand: 'Weihenstephan', price: 1.99 }),
            today,
        });
        expect(w).to.deep.equal({ ok: true, action: 'all' });
    });
});
