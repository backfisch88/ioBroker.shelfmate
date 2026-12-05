'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    cleanStore,
    cleanStores,
    fetchKauflandStores,
    templateOf,
    parseOffers,
    sortWeeks,
    updateArchive,
    fetchKaufland,
    cutoffDay,
} = require('./shopKaufland');

/**
 * @param {number} n number of offers
 * @param {string} from first day
 * @param {string} to last day
 * @param {string} prefix id prefix
 * @returns {object[]} offers as the page has them
 */
function makeOffers(n, from, to, prefix) {
    return Array.from({ length: n }, (_, i) => ({
        offerId: `${prefix}${i}`,
        klNr: `${prefix}${i}`,
        title: `Produkt &amp; ${i}`,
        subtitle: 'frisch',
        formattedPrice: `${1 + (i % 9)},99`,
        unit: 'je 500-g-Packg.',
        listImage: `https://kaufland.media.schwarz/is/image/schwarz/${prefix}${i}`,
        salesFrom: from,
        salesTo: to,
        discount: 10,
    }));
}

/**
 * @param {object[]} offers offers of the page
 * @returns {string} page with the OfferTemplate
 */
function page(offers) {
    const component = {
        component: 'OfferTemplate',
        props: {
            offerData: { cycles: [{ categories: [{ name: 'Obst', displayName: 'Obst, Gemüse', offers }] }] },
            weekData: { nextWeekDates: ['2026-11-23', '2026-11-28'] },
        },
    };
    return `<html><body><script>var x = ${JSON.stringify(component)};</script></body></html>`;
}

/**
 * @param {Record<string, string>} answers answer by path start
 * @returns {Function} fake for https.request
 */
function fakeRequest(answers) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            const key = Object.keys(answers).find(k => opts.path.startsWith(k));
            const res = new EventEmitter();
            res.resume = () => {};
            res.statusCode = key ? 200 : 404;
            res.headers = {};
            cb(res);
            if (key) {
                res.emit('data', Buffer.from(answers[key]));
            }
            res.emit('end');
        };
        return req;
    };
}

describe('Kaufland offers', () => {
    const week = makeOffers(110, '2026-11-16', '2026-11-21', 'a');
    const next = makeOffers(10, '2026-11-23', '2026-11-28', 'n');
    const availability = JSON.stringify([...week, ...next].map(o => ({ klNr: o.klNr })));

    it('accepts only valid store numbers', () => {
        expect(cleanStore(' de1234 ')).to.equal('DE1234');
        expect(cleanStore('DE12/34')).to.equal('');
        expect(cleanStore('')).to.equal('');
    });

    it('cuts the template out and reads the offers', () => {
        const c = templateOf(page([...week, ...next]));
        const r = parseOffers(c, JSON.parse(availability), 'DE1234');
        expect(r.offers).to.have.length(120);
        const o = r.offers[0];
        expect(o.name).to.equal('Produkt & 0 frisch');
        expect(o.preisEuro).to.equal(1.99);
        expect(o.bild).to.equal('https://kaufland.media.schwarz/is/image/schwarz/a0');
        expect(o.gueltigVon).to.equal('2026-11-16');
    });

    it('marks an offer from the multi-buy category without a count as a quantity offer', () => {
        const base = makeOffers(110, '2026-11-23', '2026-11-28', 'm');
        const milk = {
            ...base[0],
            offerId: 'milk',
            klNr: 'milk',
            title: 'LANDLIEBE',
            subtitle: 'Haltbare Landmilch',
            unit: 'je 1-l-Packg.',
            formattedPrice: '9,99',
        };
        const component = {
            component: 'OfferTemplate',
            props: {
                offerData: {
                    cycles: [
                        {
                            categories: [
                                {
                                    name: '03_Molkereiprodukte__Fette',
                                    displayName: 'Molkereiprodukte, Fette',
                                    offers: [...base.slice(1), milk],
                                },
                                { name: '740_MultiBuy', displayName: 'MultiBuy', offers: [milk] },
                            ],
                        },
                    ],
                },
            },
        };
        const r = parseOffers(
            component,
            [...base, milk].map(o => ({ klNr: o.klNr })),
            'DE1234',
        );
        expect(r.offers.find(o => o.id === 'milk').mengenangebot).to.equal(true);
        expect(r.offers.find(o => o.id === 'm1').mengenangebot).to.equal(false);
    });

    it('keeps all categories of an offer, not only the first theme', () => {
        const base = makeOffers(110, '2026-11-23', '2026-11-28', 'c');
        const component = {
            component: 'OfferTemplate',
            props: {
                offerData: {
                    cycles: [
                        {
                            categories: [
                                { name: 'x_Knueller', displayName: 'Ab Do.: Unsere Knüller', offers: base },
                                { name: '09_Getraenke', displayName: 'Getränke, Spirituosen', offers: [base[0]] },
                            ],
                        },
                    ],
                },
            },
        };
        const r = parseOffers(
            component,
            base.map(o => ({ klNr: o.klNr })),
            'DE1234',
        );
        expect(r.offers.find(o => o.id === 'c0').kategorien).to.deep.equal([
            'Ab Do.: Unsere Knüller',
            'Getränke, Spirituosen',
        ]);
        expect(r.offers.find(o => o.id === 'c1').kategorien).to.deep.equal(['Ab Do.: Unsere Knüller']);
    });

    it('stops when there are too few offers', () => {
        const c = templateOf(page(week.slice(0, 5)));
        expect(() => parseOffers(c, JSON.parse(availability), 'DE1234')).to.throw(/Protection stop/);
    });

    it('sorts the weeks, on Sundays the next week counts already', () => {
        const c = templateOf(page([...week, ...next]));
        const all = parseOffers(c, JSON.parse(availability), 'DE1234').offers;
        const sat = sortWeeks(all, c.props.weekData, '2026-11-21');
        expect(sat.current).to.have.length(110);
        expect(sat.next).to.have.length(10);
        expect(cutoffDay('2026-11-22')).to.equal('2026-11-23');
        const sun = sortWeeks(all, c.props.weekData, '2026-11-22');
        expect(sun.current).to.have.length(10);
    });

    it('keeps the picture in the archive', () => {
        const a = updateArchive(
            [],
            [{ id: 'x', name: 'Milch', gueltigVon: '2026-11-23', gueltigBis: '2026-11-28', bild: 'https://b/1' }],
            '2026-11-21',
        );
        expect(a[0].bild).to.equal('https://b/1');
        const b = updateArchive(
            a,
            [{ id: 'x', name: 'Milch', gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' }],
            '2026-11-21',
        );
        expect(b).to.have.length(1);
        expect(b[0].bild).to.equal('https://b/1');
    });

    it('reads a store over the network functions', async () => {
        const request = fakeRequest({
            '/angebote/uebersicht.html?kloffer-week=current': page([...week, ...next]),
            '/.kloffers.storeName=DE1234.json': availability,
        });
        const r = await fetchKaufland({ store: 'DE1234', request, now: new Date('2026-11-21T10:00:00Z') });
        expect(r.current).to.have.length(110);
        expect(r.next).to.have.length(10);
        expect(r.all).to.have.length(120);
    });

    it('reports an error answer', async () => {
        let msg = '';
        await fetchKaufland({ store: 'DE1234', request: fakeRequest({}) }).catch(e => {
            msg = e.message;
        });
        expect(msg).to.equal('HTTP 404');
    });

    it('accepts up to three stores', () => {
        expect(cleanStores('DE1234, DE2345;DE3456 DE4567')).to.deep.equal(['DE1234', 'DE2345', 'DE3456']);
        expect(cleanStores('DE1234,de1234')).to.deep.equal(['DE1234']);
        expect(cleanStores('DE1234, x')).to.deep.equal([]);
    });

    it('reads several stores, the same offer counts once and a failing store does not stop the others', async () => {
        const request = fakeRequest({
            '/angebote/uebersicht.html?kloffer-week=current': page([...week, ...next]),
            '/.kloffers.storeName=DE1234.json': availability,
            '/.kloffers.storeName=DE5678.json': availability,
        });
        const now = new Date('2026-11-21T10:00:00Z');
        const r = await fetchKauflandStores({ stores: 'DE1234,DE5678', request, now });
        expect(r.stores).to.deep.equal(['DE1234', 'DE5678']);
        expect(r.current).to.have.length(110);
        expect(r.all).to.have.length(120);
        // the offer knows both stores
        expect(r.current[0].filiale).to.equal('DE1234,DE5678');
        const partly = await fetchKauflandStores({ stores: 'DE1234,DE9999', request, now });
        expect(partly.stores).to.deep.equal(['DE1234']);
        expect(partly.errors[0]).to.equal('DE9999: HTTP 404');
        let msg = '';
        await fetchKauflandStores({ stores: 'DE9999', request, now }).catch(e => {
            msg = e.message;
        });
        expect(msg).to.equal('DE9999: HTTP 404');
    });
});
