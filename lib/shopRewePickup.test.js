'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    buildPath,
    verifyPage,
    normalizeProduct,
    imageId,
    fetchPickup,
    pickupWeek,
    pickupOffersOf,
    withoutPickup,
    addToCertificate,
    cleanPostcode,
} = require('./shopRewePickup');
const { readRawOffers } = require('./offerMatch');
const data = require('../test/data/rewePickupKw48.json');

const NOW = new Date('2026-11-24T10:00:00Z');

/**
 * @param {(path: string) => { code?: number, body?: object }} answer answer for a path
 * @param {string[]} [paths] collects the asked paths
 * @returns {Function} fake for https.request
 */
function fakeRequest(answer, paths = []) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            paths.push(opts.path);
            const a = answer(opts.path);
            const res = new EventEmitter();
            res.resume = () => {};
            res.statusCode = a.code || 200;
            res.headers = {};
            cb(res);
            res.emit('data', Buffer.from(JSON.stringify(a.body || {})));
            res.emit('end');
        };
        return req;
    };
}

/**
 * @param {string} attribute filter
 * @param {number} page page
 * @param {number} pages number of pages
 * @param {object[]} products raw products of the page
 * @param {number} [total] reported total
 * @returns {object} answer of the shop
 */
function page(attribute, page, pages, products, total = 3) {
    return {
        search: { marketCode: '240733', serviceTypes: ['PICKUP'], selectedFacets: { attribute: [attribute] } },
        pagination: { page, totalPages: pages, objectsPerPage: 40, totalResultCount: total },
        _embedded: { products },
    };
}

/**
 * @param {string} path asked path
 * @returns {{ attribute: string, page: number }} filter and page of the path
 */
function ask(path) {
    const q = new URL(`https://x${path}`).searchParams;
    return { attribute: q.get('attribute'), page: Number(q.get('page')) };
}

const { discountedProduct: gurke, centBonusProduct: moehren, percentBonusProduct: schinken } = data.raw;
const fast = { market: '240733', postcode: '63329', pause: async () => {}, now: NOW };

describe('REWE pickup shop', () => {
    it('builds the request with the market, the postcode and PICKUP as plain text', () => {
        const q = new URL(`https://x${buildPath({ market: '240733', postcode: '63329' }, 'discounted', 5)}`);
        expect(q.pathname).to.equal('/shop/api/products');
        expect(Object.fromEntries(q.searchParams)).to.deep.equal({
            market: '240733',
            postcode: '63329',
            serviceTypes: 'PICKUP',
            attribute: 'discounted',
            page: '5',
            objectsPerPage: '40',
        });
        expect(cleanPostcode('63329')).to.equal('63329');
        expect(cleanPostcode('6332')).to.equal('');
    });

    it('accepts only the page that was asked for', () => {
        const ok = page('discounted', 1, 1, []);
        expect(verifyPage(ok, 'discounted', '240733', 1)).to.equal(true);
        expect(() => verifyPage(ok, 'discounted', '999999', 1)).to.throw(/Wrong market/);
        expect(() => verifyPage(ok, 'hasLoyaltyBonus', '240733', 1)).to.throw(/filter was not applied/);
        expect(() => verifyPage(ok, 'discounted', '240733', 2)).to.throw(/Wrong page/);
        expect(() => verifyPage({ _embedded: {} }, 'discounted', '240733', 1)).to.throw(/_embedded/);
        // the answer of the real shop, with the real header
        expect(
            verifyPage({ ...data.raw.responseHeader, _embedded: { products: [] } }, 'discounted', '240733', 1),
        ).to.equal(true);
    });

    it('turns the real products into offers: prices in cent, end of the offer, no start', () => {
        const g = normalizeProduct(gurke);
        expect(g).to.include({
            id: '483303',
            name: 'Salatgurke 1 Stück',
            beschreibung: '1 Stück',
            preisEuro: 0.59,
            normalPreisEuro: 1.05,
            gueltigVon: '',
            gueltigBis: '2026-11-28',
            hatBonus: false,
            quelle: 'rewe-pickup',
            istFilialpreisBestaetigt: false,
        });
        expect(g.gtins).to.deep.equal(['8436000259209']);
        expect(g.bild).to.equal('https://img.rewe-static.de/0483303/24569873_digital-image.png');
        const m = normalizeProduct(moehren);
        expect(m).to.include({ preisEuro: 1.29, bonusTyp: 'CENT', bonusEuro: 0.2, preisNachBonusRechnerisch: 1.09 });
        const s = normalizeProduct(schinken);
        // a percent bonus is never taken as cents
        expect(s.bonusTyp).to.equal('PCT');
        expect(s.bonusEuro).to.equal(null);
        expect(s.bonusProzent).to.be.a('number');
    });

    it('drops products without a price or without an end', () => {
        expect(normalizeProduct(null)).to.equal(null);
        expect(normalizeProduct({ id: '1', productName: 'Ohne Preis' })).to.equal(null);
        const noEnd = JSON.parse(JSON.stringify(gurke));
        delete noEnd._embedded.articles[0]._embedded.listing.pricing.discount.validTo;
        expect(normalizeProduct(noEnd)).to.equal(null);
    });

    it('finds the number in the picture link of the leaflet and of the shop', () => {
        expect(imageId('https://img.rewe-static.de/0483303/24569873_digital-image.png')).to.equal('483303');
        expect(
            imageId('https://img.rewe-static.de/REWE_Center_HZ48_2026/8704774/34878457-52_digital-image.png'),
        ).to.equal('8704774');
        expect(imageId('')).to.equal('');
    });

    it('reads both filters page by page and counts a product once', async () => {
        const paths = [];
        const request = fakeRequest(path => {
            const { attribute, page: n } = ask(path);
            if (attribute === 'discounted') {
                return { body: page(attribute, n, 2, n === 1 ? [gurke, moehren] : [schinken], 3) };
            }
            return { body: page(attribute, n, 1, [moehren], 1) };
        }, paths);
        const r = await fetchPickup({ ...fast, request });
        expect(paths.map(p => `${ask(p).attribute}:${ask(p).page}`)).to.deep.equal([
            'discounted:1',
            'discounted:2',
            'hasLoyaltyBonus:1',
        ]);
        expect(r.offers.map(o => o.shopId).sort()).to.deep.equal(['2588140', '483303', '7227523']);
        expect(r.meta).to.include({ stand: '2026-11-24', markt: '240733', plz: '63329', anzahl: 3, anfragen: 3 });
        expect(r.meta.seitenVollstaendig).to.equal(true);
    });

    it('stops at HTTP 429 and asks for a pause, nothing partial is returned', async () => {
        let n = 0;
        const request = fakeRequest(path => {
            n++;
            return n === 1 ? { body: page('discounted', 1, 3, [gurke]) } : { code: 429 };
        });
        const err = await fetchPickup({ ...fast, request }).catch(e => e);
        expect(err.message).to.match(/page 2: HTTP 429/);
        expect(err.cooldownMs).to.be.above(0);
        expect(n).to.equal(2);
    });

    it('refuses an answer for the wrong market and an invalid setting', async () => {
        const request = fakeRequest(() => ({
            body: {
                ...page('discounted', 1, 1, [gurke]),
                search: { marketCode: '1', selectedFacets: { attribute: ['discounted'] } },
            },
        }));
        await fetchPickup({ ...fast, request }).then(
            () => expect.fail('must fail'),
            e => expect(e.message).to.match(/Wrong market/),
        );
        await fetchPickup({ ...fast, postcode: '12' }).then(
            () => expect.fail('must fail'),
            e => expect(e.message).to.match(/postcode/),
        );
    });

    it('puts only what still runs into the week, without next week and without a start', () => {
        const offers = data.pickup.map(p => normalizeLike(p));
        const w = pickupWeek(offers, '2026-11-22', { stand: '2026-11-22' });
        expect(w.von).to.equal(null);
        expect(w.bis).to.equal('2026-11-28');
        expect(w.produkte.length).to.be.above(100);
        // on Saturday the offer of Tuesday has ended
        const early = [{ ...offers[0], gueltigBis: '2026-11-24' }, offers[1]];
        expect(pickupWeek(early, '2026-11-26', {}).produkte).to.have.length(1);
    });

    it('in the combined mode every offer of the certificate stays as it is', () => {
        const cert = { von: '2026-11-23', bis: '2026-11-28', verfuegbar: true, produkte: data.zertifikat };
        const before = JSON.stringify(cert.produkte.map(p => [p.name, p.preisEuro, p.bonusEuro, p.bild]));
        const offers = data.pickup.map(p => normalizeLike(p));
        const out = addToCertificate(cert, offers, { stand: '2026-11-22' });
        expect(
            out.produkte.slice(0, cert.produkte.length).map(p => [p.name, p.preisEuro, p.bonusEuro, p.bild]),
        ).to.deep.equal(JSON.parse(before));
        const added = out.produkte.slice(cert.produkte.length);
        expect(added.every(p => p.quelle === 'rewe-pickup')).to.equal(true);
        // the 60 offers with the same picture number are not added again
        const certImages = new Set(cert.produkte.map(p => imageId(p.bild)));
        expect(added.some(p => certImages.has(imageId(p.bild)))).to.equal(false);
        expect(out.pickup.doppelt).to.be.at.least(60);
        expect(out.pickup.ergaenzt).to.equal(added.length);
        expect(added.length + out.pickup.doppelt).to.equal(offers.length);
    });

    it('a double of the certificate by name is left out, the price of the shop is only an extra', () => {
        const cert = {
            von: '2026-11-23',
            bis: '2026-11-28',
            verfuegbar: true,
            produkte: [{ name: 'Salatgurke', preisEuro: 0.75, bild: 'https://img.rewe-static.de/X/1/2.png' }],
        };
        const out = addToCertificate(cert, [
            { ...normalizeProduct(gurke), name: 'Salatgurke' },
            normalizeProduct(gurke),
        ]);
        expect(out.produkte).to.have.length(1);
        expect(out.produkte[0].preisEuro).to.equal(0.75);
        expect(out.produkte[0].pickupPreisEuro).to.equal(0.59);
        // "Salatgurke 1 Stück" holds the name of the leaflet, in doubt the certificate is right
        expect(out.pickup).to.equal(undefined);
    });

    it('splits a saved week into certificate and pickup offers', () => {
        const week = {
            von: 'a',
            produkte: [{ name: 'a' }, { name: 'b', quelle: 'rewe-pickup' }],
            pickup: { stand: 'x' },
        };
        expect(pickupOffersOf(week).map(p => p.name)).to.deep.equal(['b']);
        const rest = withoutPickup(week);
        expect(rest.produkte.map(p => p.name)).to.deep.equal(['a']);
        expect(rest.pickup).to.equal(undefined);
        expect(withoutPickup(null)).to.equal(null);
    });

    it('marks the offers of the pickup shop so that ShelfMate shows them as their own shop', () => {
        const raw = readRawOffers({
            produkte: [
                { name: 'A', preisEuro: 1 },
                { name: 'B', preisEuro: 2, quelle: 'rewe-pickup' },
            ],
        });
        expect(raw[0].pickup).to.equal(undefined);
        expect(raw[1].pickup).to.equal(true);
    });
});

/**
 * @param {object} p product of the example file (compact form of the export)
 * @returns {object} offer like normalizeProduct makes it
 */
function normalizeLike(p) {
    return {
        id: p.id,
        shopId: p.id,
        name: p.name,
        beschreibung: p.einheit || '',
        preisEuro: p.preisEuro,
        gueltigVon: '',
        gueltigBis: p.rabattBis || '2026-11-28',
        bild: p.bild || '',
        quelle: 'rewe-pickup',
    };
}
