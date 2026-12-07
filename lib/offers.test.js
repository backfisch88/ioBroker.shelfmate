'use strict';

const { expect } = require('chai');
const { Offers, offerForList } = require('./offers');
const { START, END } = require('./offerRules');

function fakeAdapter(config, states = {}) {
    const writes = [];
    const logs = [];
    const timers = [];
    return {
        writes,
        logs,
        timers,
        config,
        log: {
            warn: m => logs.push(['warn', m]),
            info: m => logs.push(['info', m]),
            debug() {},
            error() {},
        },
        getForeignStateAsync: async id => (id in states ? { val: states[id], ts: 1 } : null),
        setForeignStateAsync: async (id, state) => {
            writes.push([id, state.val, state.ack]);
            states[id] = state.val;
        },
        setTimeout: (fn, ms) => {
            timers.push({ fn, ms });
            return timers.length;
        },
        clearTimeout: h => {
            timers[h - 1].cleared = true;
        },
    };
}

const nameOf = p => p.group || p.name;

describe('Offers', () => {
    describe('switches', () => {
        it('does nothing when everything is off', async () => {
            const o = new Offers(
                fakeAdapter({
                    offersWrite: false,
                    offersRuleIds: [{ id: 'a.b' }],
                    offersPreview: false,
                    offersPreviewIds: [{ id: 'x.y' }],
                }),
                nameOf,
            );
            expect(o.enabled()).to.equal(false);
            expect(o.subscriptions()).to.deep.equal([]);
            expect(o.snapshot({})).to.equal(null);
            expect(await o.refresh()).to.equal(false);
            expect(await o.sync({ a: { name: 'A', offerRule: 'a' } })).to.equal(0);
        });
        it('reads the data points of the built-in shops without the switches for scripts', () => {
            const o = new Offers(fakeAdapter({}), nameOf, undefined, [
                { id: 'shelfmate.0.offers.kaufland.current', label: 'Kaufland' },
                { id: 'shelfmate.0.offers.kaufland.current', label: 'Kaufland' },
            ]);
            expect(o.enabled()).to.equal(true);
            expect(o.previewSources).to.deep.equal([{ id: 'shelfmate.0.offers.kaufland.current', label: 'Kaufland' }]);
        });
        it('needs a data point for each switch', () => {
            expect(
                new Offers(fakeAdapter({ offersPreview: true, offersPreviewIds: [{ id: '  ' }] }), nameOf).enabled(),
            ).to.equal(false);
            expect(
                new Offers(fakeAdapter({ offersWrite: true, offersRuleIds: [{ id: '' }, {}] }), nameOf).enabled(),
            ).to.equal(false);
            const both = new Offers(
                fakeAdapter({
                    offersPreview: true,
                    offersPreviewIds: [{ id: 'r.s' }],
                    offersWrite: true,
                    offersRuleIds: [{ id: 'a.b' }, { id: 'a.b' }],
                }),
                nameOf,
            );
            expect(both.subscriptions()).to.deep.equal(['r.s', 'a.b']);
            expect(both.isOfferState('r.s')).to.equal(true);
            expect(both.isRuleState('a.b')).to.equal(true);
            expect(both.isRuleState('r.s')).to.equal(false);
            expect(both.isOfferState('a.b')).to.equal(false);
        });
    });

    describe('offers of the products', () => {
        const day = (() => {
            const d = new Date();
            const p = n => String(n).padStart(2, '0');
            return { today: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` };
        })();
        const shift = n => {
            const d = new Date(`${day.today}T12:00:00`);
            d.setDate(d.getDate() + n);
            return d.toISOString().slice(0, 10);
        };
        const offer = (name, price, von, bis) => ({
            name,
            beschreibung: '',
            preisEuro: price,
            gueltigVon: von,
            gueltigBis: bis,
            kategorien: ['Pasta'],
        });
        const states = () => ({
            'r.aktuell': JSON.stringify({
                produkte: [
                    offer('Barilla Spaghetti', 0.88, shift(-2), shift(2)),
                    offer('Barilla Penne', 0.79, shift(1), shift(3)),
                    offer('Sucuk Yayla', 3.29, shift(-1), shift(2)),
                ],
            }),
            'r.archiv': JSON.stringify({
                produkte: [
                    offer('Barilla Spaghetti', 0.88, shift(-2), shift(2)),
                    offer('Sucuk Kamar', 3.49, shift(-9), shift(-5)),
                    offer('Sucuk Kamar', 3.29, shift(-16), shift(-12)),
                ],
            }),
        });
        const cfg = {
            offersPreview: true,
            offersPreviewIds: [
                { id: 'r.aktuell', label: 'REWE' },
                { id: 'r.archiv', label: 'REWE' },
            ],
        };
        const products = {
            a: { id: 'a', name: 'Spaghetti', offerRule: { q: 'Barilla' } },
            b: { id: 'b', name: 'Sucuk Kamar', offerRule: { q: 'Sucuk Kamar' } },
            c: { id: 'c', name: 'Reis' },
            d: { id: 'd', name: 'Nichts', offerRule: { q: 'Gibtsnicht' } },
            e: { id: 'e', name: 'Kaputt', offerRule: 'a, b' },
        };

        it('finds what is on offer today, what starts later and counts a double once', async () => {
            const o = new Offers(fakeAdapter(cfg, states()), nameOf);
            await o.refresh();
            const e = o.snapshot(products).byProduct.a;
            expect(e.offers.map(x => [x.product, x.upcoming])).to.deep.equal([
                ['Barilla Spaghetti', false],
                ['Barilla Penne', true],
            ]);
            expect(e.offers[0]).to.include({ store: 'REWE', price: 0.88 });
            expect(e.last).to.equal(null);
        });
        it('only a product with a search gets offers and only a matching one', async () => {
            const o = new Offers(fakeAdapter(cfg, states()), nameOf);
            await o.refresh();
            const by = o.snapshot(products).byProduct;
            expect(Object.keys(by)).to.deep.equal(['a', 'b']);
        });
        it('tells when a product was on offer last, not the brand of another product', async () => {
            const o = new Offers(fakeAdapter(cfg, states()), nameOf);
            await o.refresh();
            const b = o.snapshot(products).byProduct.b;
            expect(b.offers).to.deep.equal([]);
            expect(b.last).to.include({ store: 'REWE', product: 'Sucuk Kamar', price: 3.49, until: shift(-5) });
        });
        it('gives the same result again until the offers or a search change', async () => {
            const o = new Offers(fakeAdapter(cfg, states()), nameOf);
            await o.refresh();
            const first = o.snapshot(products);
            expect(o.snapshot(products)).to.equal(first);
            const changed = { ...products, a: { ...products.a, offerRule: { q: 'Penne' } } };
            const second = o.snapshot(changed);
            expect(second).to.not.equal(first);
            expect(second.byProduct.a.offers.map(x => x.product)).to.deep.equal(['Barilla Penne']);
        });
        it('is null without saved offers and tells whether something changed', async () => {
            expect(new Offers(fakeAdapter({}), nameOf).snapshot(products)).to.equal(null);
            const st = states();
            const a = fakeAdapter(cfg, st);
            const o = new Offers(a, nameOf);
            expect(await o.refresh()).to.equal(true);
            expect(await o.refresh()).to.equal(false);
        });
        it('reads the data points again shortly after the last change', async () => {
            const a = fakeAdapter(cfg, states());
            const o = new Offers(a, nameOf);
            let called = 0;
            o.scheduleRefresh(() => called++);
            o.scheduleRefresh(() => called++);
            expect(a.timers).to.have.length(2);
            expect(a.timers[0].cleared).to.equal(true);
            a.timers[1].fn();
            await new Promise(r => setImmediate(r));
            expect(called).to.equal(1);
            o.stop();
        });
    });

    describe('writing the rules', () => {
        const products = {
            a: { id: 'a', name: 'Spaghetti', group: 'Nudeln', offerRule: { q: 'Barilla Spaghetti' } },
            b: { id: 'b', name: 'Reis' },
        };
        const config = { offersWrite: true, offersRuleIds: [{ id: 'rewe.rules' }, { id: 'kl.rules' }] };

        it('writes the block into every data point and keeps the own lines', async () => {
            const a = fakeAdapter(config, { 'rewe.rules': 'Milch, Milch', 'kl.rules': '' });
            const o = new Offers(a, nameOf);
            expect(await o.sync(products)).to.equal(2);
            expect(a.writes[0]).to.deep.equal([
                'rewe.rules',
                `Milch, Milch\n${START}\nBarilla Spaghetti, Nudeln\n${END}`,
                false,
            ]);
            expect(a.writes[1][1]).to.equal(`${START}\nBarilla Spaghetti, Nudeln\n${END}`);
        });
        it('writes nothing the second time', async () => {
            const a = fakeAdapter(config, { 'rewe.rules': '', 'kl.rules': '' });
            const o = new Offers(a, nameOf);
            await o.sync(products);
            a.writes.length = 0;
            expect(await o.sync(products)).to.equal(0);
            expect(a.writes).to.deep.equal([]);
        });
        it('takes the block out when no product has a rule any more', async () => {
            const a = fakeAdapter(
                { offersWrite: true, offersRuleIds: [{ id: 'x' }] },
                { x: `Eigen, E\n${START}\nalt, Alt\n${END}` },
            );
            await new Offers(a, nameOf).sync({ b: { id: 'b', name: 'Reis' } });
            expect(a.writes[0][1]).to.equal('Eigen, E');
        });
        it('reports a missing data point and a broken rule once', async () => {
            const a = fakeAdapter({ offersWrite: true, offersRuleIds: [{ id: 'gone' }] }, {});
            const o = new Offers(a, nameOf);
            const broken = { k: { id: 'k', name: 'Kaputt', offerRule: 'a, b' } };
            await o.sync(broken);
            await o.sync(broken);
            expect(a.logs.filter(l => l[0] === 'warn')).to.have.length(2);
            expect(a.writes).to.deep.equal([]);
        });
        it('writes once after a series of changes', () => {
            const a = fakeAdapter(config, { 'rewe.rules': '', 'kl.rules': '' });
            const o = new Offers(a, nameOf);
            o.scheduleSync(() => products);
            o.scheduleSync(() => products);
            expect(a.timers).to.have.length(2);
            expect(a.timers[0].cleared).to.equal(true);
            expect(a.timers[1].ms).to.equal(2000);
            o.stop();
            expect(a.timers[1].cleared).to.equal(true);
        });
    });

    describe('preview', () => {
        const raw = JSON.stringify({
            produkte: [{ name: 'Barilla Spaghetti', preisEuro: 0.88, gueltigBis: '2026-11-21' }],
        });
        const cfg = {
            offersPreview: true,
            offersPreviewIds: [
                { id: 'javascript.0.rewe.AngeboteAktuell', label: 'REWE aktuell' },
                { id: 'javascript.0.rewe.AngeboteVergangeneWoche' },
                { id: 'javascript.0.rewe.AngeboteAktuell' },
            ],
        };

        it('is off by default and ignores empty rows and doubles', () => {
            expect(new Offers(fakeAdapter({}), p => p.name).previewSources).to.eql([]);
            expect(
                new Offers(fakeAdapter({ offersPreview: false, offersPreviewIds: cfg.offersPreviewIds }), p => p.name)
                    .previewSources,
            ).to.eql([]);
            const o = new Offers(fakeAdapter(cfg), p => p.name);
            expect(o.previewSources.map(x => x.label)).to.eql(['REWE aktuell', 'AngeboteVergangeneWoche']);
        });

        it('checks a search against the saved offers and writes nothing', async () => {
            const a = fakeAdapter(cfg, { 'javascript.0.rewe.AngeboteAktuell': raw });
            const o = new Offers(a, p => p.name);
            const r = await o.preview({ q: 'barilla' });
            expect(r.total).to.equal(1);
            expect(r.hits[0]).to.include({ label: 'REWE aktuell', product: 'Barilla Spaghetti' });
            expect(a.writes).to.eql([]);
        });
    });
});

describe('offerForList', () => {
    it('keeps shop, name, price and dates of an offer from the app', () => {
        const r = offerForList({
            store: ' REWE ',
            product: 'Barilla  Spaghetti',
            unit: '500 g',
            price: 1.29,
            card: null,
            cardOnly: false,
            bonus: '0.1',
            from: '2026-12-03',
            until: '2026-12-05',
            upcoming: false,
            extra: 'ignored',
        });
        expect(r).to.eql({
            store: 'REWE',
            product: 'Barilla Spaghetti',
            unit: '500 g',
            price: 1.29,
            card: undefined,
            cardOnly: false,
            bonus: 0.1,
            from: '2026-12-03',
            until: '2026-12-05',
            upcoming: false,
            limited: false,
        });
        expect(offerForList({ store: 'REWE', product: 'Mineralwasser', limited: true }).limited).to.equal(true);
    });

    it('drops wrong prices and dates and refuses an offer without shop or name', () => {
        expect(
            offerForList({ store: 'ALDI', product: 'Butter', price: 'x', from: 'soon', until: '2026-1-1' }),
        ).to.include({
            store: 'ALDI',
            product: 'Butter',
        });
        const r = offerForList({ store: 'ALDI', product: 'Butter', price: -3, from: 'soon' });
        expect(r.price).to.equal(undefined);
        expect(r.from).to.equal(undefined);
        expect(offerForList({ store: 'ALDI' })).to.equal(null);
        expect(offerForList({ product: 'Butter' })).to.equal(null);
        expect(offerForList(null)).to.equal(null);
    });
});

describe('picture of an offer for the shopping list', () => {
    it('takes the id of the picture and nothing else', () => {
        expect(offerForList({ store: 'REWE', product: 'Mineralwasser', pic: '0123456789abcdef' }).pic).to.equal(
            '0123456789abcdef',
        );
        expect(
            offerForList({ store: 'REWE', product: 'Mineralwasser', pic: 'https://evil.example/x.jpg' }).pic,
        ).to.equal(undefined);
    });

    it('knows the link of a picture id', () => {
        const o = new Offers(fakeAdapter({}), nameOf);
        const id = o.pictureId('https://img.rewe-static.de/x/y.jpg', 'REWE');
        expect(id).to.match(/^[0-9a-f]{16}$/);
        expect(o.pictureUrl(id)).to.equal('https://img.rewe-static.de/x/y.jpg');
        expect(o.pictureUrl('nope')).to.equal('');
    });
});

describe('brand of an offer for the shopping list', () => {
    it('passes the brand of the shop on', () => {
        expect(offerForList({ store: 'Lidl', product: 'Milka Weihnachtsmann', brand: 'MILKA' }).brand).to.equal(
            'MILKA',
        );
        expect(offerForList({ store: 'Lidl', product: 'Sanella' })).not.to.have.property('brand');
    });
});
