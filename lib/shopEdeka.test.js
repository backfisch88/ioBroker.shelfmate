'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    cleanMarket,
    cleanMarkets,
    dayOf,
    normalizeOffer,
    parseOffers,
    updateArchive,
    fetchEdeka,
} = require('./shopEdeka');

const END = 1795219200000; // 2026-11-21

const raw = (over = {}) => ({
    angebotid: 123,
    externeid: '201',
    titel: 'Landliebe Butter',
    preis: 1.29,
    beschreibung: 'Frische Butter',
    zusatztext: 'je 250-g-Packung',
    basicPrice: '1 kg = 5,16',
    nachlass: '',
    warengruppe: 'Kühlung',
    gueltig_bis: END,
    bild_app: 'https://offer-images.api.edeka/a.jpg',
    ...over,
});

/**
 * @param {Record<string, { status?: number, body: unknown }>} answers answer by market number
 * @param {string[]} [asked] collects the paths that were asked
 * @returns {Function} fake for fetch
 */
function fakeRequest(answers, asked = []) {
    return async (url, init) => {
        const u = new URL(url);
        asked.push(u.pathname + u.search);
        expect(u.host).to.equal('www.edeka.de');
        expect(init.redirect).to.equal('error');
        expect(init.headers).to.not.have.property('Accept-Encoding');
        const a = answers[(u.search.match(/marketId=(\d+)/) || [])[1]];
        const status = a ? a.status || 200 : 404;
        return {
            ok: status === 200,
            status,
            headers: { get: () => null },
            text: async () => (a && typeof a.body === 'string' ? a.body : JSON.stringify(a ? a.body : '')),
        };
    };
}

describe('EDEKA offers', () => {
    it('accepts only digits as market numbers, several are allowed', () => {
        expect(cleanMarket(' 54321 ')).to.equal('54321');
        expect(cleanMarket('abc')).to.equal('');
        expect(cleanMarket('123')).to.equal('');
        expect(cleanMarkets('54321, 67890;54321')).to.deep.equal(['54321', '67890']);
        expect(cleanMarkets('54321 67890 11111 22222')).to.have.length(3);
        expect(cleanMarkets('54321, x')).to.deep.equal([]);
        expect(cleanMarkets('')).to.deep.equal([]);
    });

    it('reads the end of an offer as the day in Germany', () => {
        expect(dayOf(END)).to.equal('2026-11-21');
        expect(dayOf(String(END))).to.equal('2026-11-21');
        expect(dayOf(END / 1000)).to.equal('2026-11-21');
        // midnight in Germany is 23:00 UTC of the day before and still the right day
        expect(dayOf(Date.UTC(2026, 10, 20, 23, 0, 0))).to.equal('2026-11-21');
        expect(dayOf('2026-11-23T00:00:00')).to.equal('2026-11-23');
        expect(dayOf(null)).to.equal('');
        expect(dayOf('')).to.equal('');
        expect(dayOf(12)).to.equal('');
    });

    it('turns an offer into the format of the offer scripts, without a start', () => {
        const o = normalizeOffer(raw(), '54321');
        expect(o).to.include({
            id: '123',
            name: 'Landliebe Butter',
            beschreibung: 'Frische Butter, je 250-g-Packung',
            einheit: '',
            kategorie: 'Kühlung',
            preisEuro: 1.29,
            grundpreis: '1 kg = 5,16',
            bild: 'https://offer-images.api.edeka/a.jpg',
            gueltigVon: '',
            gueltigBis: '2026-11-21',
            filiale: '54321',
        });
    });

    it('takes a start only when EDEKA names one', () => {
        expect(
            normalizeOffer(raw({ gueltig_von: '2026-11-19', gueltig_bis: '2026-11-21' }), '54321').gueltigVon,
        ).to.equal('2026-11-19');
        expect(normalizeOffer(raw({ gueltig_von: '2026-11-25', gueltig_bis: '2026-11-21' }), '54321')).to.equal(null);
    });

    it('does not take over a percent promotion with 0,00 € or an offer without an end', () => {
        expect(normalizeOffer(raw({ preis: 0, titel: '15% Rabatt auf alle Milchartikel' }), '54321')).to.equal(null);
        expect(normalizeOffer(raw({ preis: '-' }), '54321')).to.equal(null);
        expect(normalizeOffer(raw({ preis: null }), '54321')).to.equal(null);
        expect(normalizeOffer(raw({ gueltig_bis: null }), '54321')).to.equal(null);
        expect(normalizeOffer(raw({ titel: ' ' }), '54321')).to.equal(null);
        expect(normalizeOffer(null, '54321')).to.equal(null);
    });

    it('reads a German price text and takes no picture that is not https', () => {
        expect(normalizeOffer(raw({ preis: '1,29 €' }), '54321').preisEuro).to.equal(1.29);
        const o = normalizeOffer(
            raw({ bild_app: 'http://evil.test/a.png', bild_web130: 'https://offer-images.api.edeka/b.jpg' }),
            '54321',
        );
        expect(o.bild).to.equal('https://offer-images.api.edeka/b.jpg');
        expect(normalizeOffer(raw({ bild_app: 'http://x', bild_web130: '', bild_web90: null }), '54321').bild).to.equal(
            '',
        );
    });

    it('does not use points or app prices as a price', () => {
        const o = normalizeOffer(raw({ punkte_deutschlandcard: 50, appPrice: 0.5 }), '54321');
        expect(o).to.not.have.property('punkte_deutschlandcard');
        expect(o.preisEuro).to.equal(1.29);
    });

    it('refuses answers that are wrong, empty, national or without usable offers', () => {
        expect(() => parseOffers({}, '54321')).to.throw('no offers');
        expect(() => parseOffers({ docs: [] }, '54321')).to.throw('incomplete');
        expect(() => parseOffers({ national: true, docs: [raw()] }, '54321')).to.throw('all of Germany');
        expect(() => parseOffers({ docs: [raw({ preis: 0 })] }, '54321')).to.throw('No offer with price');
        const r = parseOffers({ national: false, docs: [raw(), raw({ angebotid: 5, preis: 0 })] }, '54321');
        expect(r).to.include({ total: 2, skipped: 1 });
    });

    it('reads two markets, counts the same offer once and keeps the picture', async () => {
        const asked = [];
        const request = fakeRequest(
            {
                54321: {
                    body: {
                        national: false,
                        docs: [raw({ bild_app: null }), raw({ angebotid: 9, titel: 'Nur hier' })],
                    },
                },
                67890: { body: { national: false, docs: [raw({ angebotid: 77 })] } },
            },
            asked,
        );
        const r = await fetchEdeka({
            markets: '54321, 67890',
            fetchImpl: request,
            now: new Date('2026-11-21T10:00:00Z'),
        });
        expect(asked).to.deep.equal([
            '/eh/service/eh/offers?marketId=54321&limit=99999',
            '/eh/service/eh/offers?marketId=67890&limit=99999',
        ]);
        expect(r.all).to.have.length(2);
        expect(r.all.find(x => x.name === 'Landliebe Butter').bild).to.equal('https://offer-images.api.edeka/a.jpg');
        expect(r.markets).to.deep.equal(['54321', '67890']);
        // no start: everything counts as current until its end, nothing is next week
        expect(r.current).to.have.length(2);
        expect(r.next).to.have.length(0);
    });

    it('does not mix the offers of one market into another one', async () => {
        const request = fakeRequest({
            54321: { body: { national: true, docs: [raw()] } },
            67890: { body: { national: false, docs: [raw({ titel: 'Nur Schmidt' })] } },
        });
        const r = await fetchEdeka({
            markets: '54321,67890',
            fetchImpl: request,
            now: new Date('2026-11-21T10:00:00Z'),
        });
        expect(r.all.map(x => x.name)).to.deep.equal(['Nur Schmidt']);
        expect(r.errors[0]).to.contain('54321: The answer holds the offers of all of Germany');
    });

    it('stops after HTTP 429, refuses a wrong number and an answer that is not JSON', async () => {
        const asked = [];
        let err = null;
        try {
            await fetchEdeka({
                markets: '54321,67890',
                fetchImpl: fakeRequest({ 54321: { status: 429, body: '' } }, asked),
            });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('HTTP 429');
        expect(asked).to.have.length(1);
        err = null;
        try {
            await fetchEdeka({ markets: 'abc' });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('not valid');
        err = null;
        try {
            await fetchEdeka({ markets: '54321', fetchImpl: fakeRequest({ 54321: { body: '<html>' } }) });
        } catch (e) {
            err = e;
        }
        expect(err.message).to.contain('not JSON');
    });

    it('keeps the picture in the archive once it was known', () => {
        const a = normalizeOffer(raw(), '54321');
        const first = updateArchive([], [a], '2026-11-20');
        expect(first[0].bild).to.equal('https://offer-images.api.edeka/a.jpg');
        const again = updateArchive(first, [{ ...a, bild: '' }], '2026-11-20');
        expect(again).to.have.length(1);
        expect(again[0].bild).to.equal('https://offer-images.api.edeka/a.jpg');
    });
});
