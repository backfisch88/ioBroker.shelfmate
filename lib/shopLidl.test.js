'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    cleanStore,
    cleanStores,
    normalizeOffer,
    parseOffers,
    sortWeeks,
    weekEnd,
    updateArchive,
    fetchLidl,
} = require('./shopLidl');

const raw = (over = {}) => ({
    id: 'a1',
    brand: 'METZGERFRISCH',
    title: 'Frische Hähnchenbrustfilets',
    category: 'Fleisch',
    packaging: '1,5 kg',
    pricePerUnit: '1 kg = 8,19',
    offerType: 'DISCOUNT',
    imageUrl: 'https://img.example.com/a1.jpg',
    startValidityDate: '2026-11-19T00:00:00',
    endValidityDate: '2026-11-21T23:59:00',
    priceBox: { largePartNumeric: 12.29, smallPartNumeric: 12.99, discountMessage: '-27%' },
    ...over,
});

/**
 * @param {Record<string, { status?: number, body: unknown }>} answers answer by store number
 * @param {string[]} [asked] collects the paths that were asked
 * @returns {Function} fake for https.request
 */
function fakeRequest(answers, asked = []) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            asked.push(opts.path);
            const store = (opts.path.match(/\/DE\/(DE\d+)\//) || [])[1];
            const a = answers[store];
            const res = new EventEmitter();
            res.resume = () => {};
            res.statusCode = a ? a.status || 200 : 404;
            res.headers = {};
            cb(res);
            if (a && res.statusCode === 200) {
                res.emit('data', Buffer.from(typeof a.body === 'string' ? a.body : JSON.stringify(a.body)));
            }
            res.emit('end');
        };
        return req;
    };
}

describe('Lidl offers', () => {
    it('accepts only valid store numbers, several are allowed', () => {
        expect(cleanStore(' de1234 ')).to.equal('DE1234');
        expect(cleanStore('DE12/34')).to.equal('');
        expect(cleanStore('1234')).to.equal('');
        expect(cleanStores('DE1234, de5678;DE1234')).to.deep.equal(['DE1234', 'DE5678']);
        expect(cleanStores('DE1234 DE5678 DE1111 DE2222')).to.have.length(3);
        expect(cleanStores('DE1234, abc')).to.deep.equal([]);
        expect(cleanStores('')).to.deep.equal([]);
    });

    it('turns an offer into the format of the offer scripts', () => {
        const o = normalizeOffer(raw(), 'DE1234');
        expect(o).to.include({
            id: 'a1',
            name: 'METZGERFRISCH Frische Hähnchenbrustfilets',
            einheit: '1,5 kg',
            kategorie: 'Fleisch',
            preisEuro: 12.29,
            normalpreisEuro: 12.99,
            rabattProzent: 27,
            grundpreis: '1 kg = 8,19',
            bild: 'https://img.example.com/a1.jpg',
            gueltigVon: '2026-11-19',
            gueltigBis: '2026-11-21',
            filiale: 'DE1234',
        });
    });

    it('reads prices that come as text and ignores a before-price that is not higher', () => {
        const o = normalizeOffer(raw({ priceBox: { largePartString: '1,29 €', smallPartString: '1,29' } }), 'DE1234');
        expect(o.preisEuro).to.equal(1.29);
        expect(o.normalpreisEuro).to.equal(null);
    });

    it('does not take over an offer without a price or without a clear validity', () => {
        expect(normalizeOffer(raw({ priceBox: { discountMessage: 'Spare 20 %' } }), 'DE1234')).to.equal(null);
        expect(normalizeOffer(raw({ priceBox: { largePartNumeric: 0 } }), 'DE1234')).to.equal(null);
        expect(normalizeOffer(raw({ startValidityDate: null }), 'DE1234')).to.equal(null);
        expect(normalizeOffer(raw({ endValidityDate: '2026-11-01T00:00:00' }), 'DE1234')).to.equal(null);
        expect(normalizeOffer(raw({ title: '' }), 'DE1234')).to.equal(null);
        expect(normalizeOffer(null, 'DE1234')).to.equal(null);
    });

    it('takes no picture that is not https and does not repeat the brand', () => {
        expect(normalizeOffer(raw({ imageUrl: 'http://localhost/x.jpg' }), 'DE1234').bild).to.equal('');
        expect(normalizeOffer(raw({ brand: 'Milbona', title: 'Milbona Joghurt' }), 'DE1234').name).to.equal(
            'Milbona Joghurt',
        );
    });

    it('does not use the product ids as barcodes', () => {
        const o = normalizeOffer(raw({ productIds: ['internal-1'] }), 'DE1234');
        expect(o).to.not.have.property('ean');
        expect(o).to.not.have.property('productIds');
    });

    it('stops when the answer is wrong, empty or without usable offers', () => {
        expect(() => parseOffers({}, 'DE1234')).to.throw('no offers');
        expect(() => parseOffers({ offers: [] }, 'DE1234')).to.throw('incomplete');
        expect(() => parseOffers({ offers: [raw({ priceBox: {} })] }, 'DE1234')).to.throw('No offer with price');
        const r = parseOffers({ offers: [raw(), raw({ priceBox: {} })] }, 'DE1234');
        expect(r).to.include({ total: 2, skipped: 1 });
        expect(r.offers).to.have.length(1);
    });

    it('sorts by time: Thursday to Saturday, Sunday and Monday', () => {
        const offers = () => [
            normalizeOffer(
                raw({ id: 'old', startValidityDate: '2026-11-16', endValidityDate: '2026-11-21' }),
                'DE1234',
            ),
            normalizeOffer(
                raw({ id: 'thu', startValidityDate: '2026-11-19', endValidityDate: '2026-11-21' }),
                'DE1234',
            ),
            normalizeOffer(
                raw({ id: 'new', startValidityDate: '2026-11-23', endValidityDate: '2026-11-28' }),
                'DE1234',
            ),
            normalizeOffer(
                raw({ id: 'later', startValidityDate: '2026-11-26', endValidityDate: '2026-11-28' }),
                'DE1234',
            ),
        ];
        const ids = list => list.map(x => x.id);
        // Wednesday: the Thursday deal is current (starts later this week), the new week is next
        let r = sortWeeks(offers(), '2026-11-18');
        expect(ids(r.current)).to.deep.equal(['old', 'thu']);
        expect(ids(r.next)).to.deep.equal(['new', 'later']);
        expect(r.current[1].aktionsphase).to.equal('inKuerze');
        // Saturday: the old week is still current
        r = sortWeeks(offers(), '2026-11-21');
        expect(ids(r.current)).to.deep.equal(['old', 'thu']);
        // Sunday: the old week is over, the new one is not invented but also not hidden
        r = sortWeeks(offers(), '2026-11-22');
        expect(ids(r.current)).to.deep.equal([]);
        expect(ids(r.next)).to.deep.equal(['new', 'later']);
        // Monday: the new week is current, the Thursday offer of the new week starts later this week
        r = sortWeeks(offers(), '2026-11-23');
        expect(ids(r.current)).to.deep.equal(['new', 'later']);
        expect(r.next).to.have.length(0);
    });

    it('knows the end of the week', () => {
        expect(weekEnd('2026-11-18')).to.equal('2026-11-22');
        expect(weekEnd('2026-11-22')).to.equal('2026-11-22');
        expect(weekEnd('2026-11-23')).to.equal('2026-11-29');
    });

    it('reads two stores, counts the same offer once and keeps the picture', async () => {
        const noPic = raw({ imageUrl: null });
        const asked = [];
        const request = fakeRequest(
            {
                DE1234: {
                    body: {
                        totalOffers: 2,
                        offers: [noPic, raw({ id: 'b2', title: 'Nur hier', priceBox: { largePartNumeric: 2 } })],
                    },
                },
                DE5678: { body: { totalOffers: 1, offers: [raw({ id: 'x9' })] } },
            },
            asked,
        );
        const r = await fetchLidl({ stores: 'DE1234, DE5678', request, now: new Date('2026-11-20T10:00:00Z') });
        expect(asked).to.deep.equal(['/app/api/v4/DE/DE1234/offers', '/app/api/v4/DE/DE5678/offers']);
        expect(r.today).to.equal('2026-11-20');
        expect(r.all).to.have.length(2);
        expect(r.all.find(x => x.name.includes('Hähnchen')).bild).to.equal('https://img.example.com/a1.jpg');
        expect(r.stores).to.deep.equal(['DE1234', 'DE5678']);
        expect(r.errors).to.deep.equal([]);
    });

    it('goes on with the other store when one fails and reports it', async () => {
        const request = fakeRequest({ DE5678: { body: { offers: [raw()] } } });
        const r = await fetchLidl({ stores: 'DE1234,DE5678', request, now: new Date('2026-11-20T10:00:00Z') });
        expect(r.all).to.have.length(1);
        expect(r.errors[0]).to.contain('DE1234: HTTP 404');
    });

    it('stops after HTTP 429 and keeps the error', async () => {
        const asked = [];
        const request = fakeRequest(
            { DE1234: { status: 429, body: '' }, DE5678: { body: { offers: [raw()] } } },
            asked,
        );
        let err = null;
        try {
            await fetchLidl({ stores: 'DE1234,DE5678', request });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('HTTP 429');
        expect(asked).to.have.length(1);
    });

    it('refuses a wrong store number and an answer that is not JSON', async () => {
        let err = null;
        try {
            await fetchLidl({ stores: 'abc' });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('not valid');
        err = null;
        try {
            await fetchLidl({ stores: 'DE1234', request: fakeRequest({ DE1234: { body: '<html>' } }) });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('not JSON');
    });

    it('keeps the picture in the archive once it was known', () => {
        const a = normalizeOffer(raw(), 'DE1234');
        const first = updateArchive([], [a], '2026-11-20');
        expect(first[0].bild).to.equal('https://img.example.com/a1.jpg');
        const again = updateArchive(first, [{ ...a, bild: '' }], '2026-11-20');
        expect(again).to.have.length(1);
        expect(again[0].bild).to.equal('https://img.example.com/a1.jpg');
    });
});
