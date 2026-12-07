'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    cleanMarket,
    cleanMarkets,
    mergeWeeks,
    fetchReweMarkets,
    dayRange,
    parseWeek,
    orderWeeks,
    detectLate,
    updateArchive,
    fetchRewe,
} = require('./shopRewe');

/**
 * @param {string} title name
 * @param {number} cent price in cent
 * @param {object} [more] more fields of the card
 * @returns {object} card as the API has it
 */
const card = (title, cent, more = {}) => ({
    product: {
        title,
        productId: `p-${title}`,
        listing: { currentRetailPrice: cent, grammage: '500 g' },
        imageURL: `https://img.rewe-static.de/${title}.png`,
    },
    subtitle: 'je 500-g-Pckg.',
    ...more,
});

/**
 * @param {string} from first day
 * @param {string} until last day
 * @param {object[]} cards cards of the week
 * @returns {object} week of the API
 */
const apiWeek = (from, until, cards) => ({
    fromDate: from,
    untilDate: until,
    calendarWeek: 47,
    categories: [{ title: 'Nudeln und Reis', offers: cards }],
});

/**
 * @param {object} body answer of the API
 * @returns {Function} fake for https.request
 */
function fakeRequest(body) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            const res = new EventEmitter();
            res.resume = () => {};
            res.statusCode = 200;
            res.headers = {};
            cb(res);
            res.emit('data', Buffer.from(JSON.stringify(body)));
            res.emit('end');
        };
        return req;
    };
}

describe('REWE offers', () => {
    it('accepts only valid market numbers', () => {
        expect(cleanMarket('123456')).to.equal('123456');
        expect(cleanMarket('24/07')).to.equal('');
    });

    it('reads a week with price, bonus and picture', () => {
        const w = parseWeek(
            apiWeek('2026-11-16', '2026-11-21', [
                card('Barilla Spaghetti', 88, { loyaltyBonus: { bonusType: 'CENT', bonusValue: 20 } }),
                card('Barilla Spaghetti', 88, { loyaltyBonus: { bonusType: 'CENT', bonusValue: 20 } }),
                { cellType: 'MOOD' },
            ]),
        );
        expect(w.produkte).to.have.length(1);
        const p = w.produkte[0];
        expect(p.preisEuro).to.equal(0.88);
        expect(p.hatBonus).to.equal(true);
        expect(p.preisNachBonusRechnerisch).to.equal(0.68);
        expect(p.bild).to.equal('https://img.rewe-static.de/Barilla Spaghetti.png');
        expect(w.von).to.equal('2026-11-16');
    });

    it('reads the own period of a card only when it lies in the week', () => {
        expect(dayRange('Do. 19.11. bis Sa. 21.11.', '2026-11-16', '2026-11-21')).to.deep.equal({
            von: '2026-11-19',
            bis: '2026-11-21',
        });
        expect(dayRange('ab Do. 19.11.', '2026-11-16', '2026-11-21')).to.deep.equal({
            von: '2026-11-19',
            bis: '2026-11-21',
        });
        expect(dayRange('Knaller', '2026-11-16', '2026-11-21')).to.equal(null);
        expect(dayRange('ab 01.12.', '2026-11-16', '2026-11-21')).to.equal(null);
    });

    it('puts the weeks in order', () => {
        const a = parseWeek(apiWeek('2026-11-16', '2026-11-21', [card('A', 100)]));
        const b = parseWeek(apiWeek('2026-11-23', '2026-11-28', [card('B', 100)]));
        const r = orderWeeks(a, b, '2026-11-21');
        expect(r.current.produkte[0].name).to.equal('A');
        expect(r.next.produkte[0].name).to.equal('B');
        expect(orderWeeks(a, b, '2026-11-23').current.produkte[0].name).to.equal('B');
    });

    it('takes over a later start from the last read and dates new offers from the day they showed up', () => {
        const many = Array.from({ length: 60 }, (_, i) => card(`P${i}`, 100 + i));
        const early = parseWeek(apiWeek('2026-11-16', '2026-11-21', many));
        early.produkte[0].gueltigVon = '2026-11-19';
        const now = parseWeek(apiWeek('2026-11-16', '2026-11-21', [...many, card('Neu', 199)]));
        const n = detectLate({ current: now }, { current: early }, '2026-11-18');
        expect(n).to.equal(2);
        expect(now.produkte.find(p => p.name === 'P0').gueltigVon).to.equal('2026-11-19');
        expect(now.produkte.find(p => p.name === 'Neu').gueltigVon).to.equal('2026-11-18');
        expect(now.produkte.find(p => p.name === 'Neu').spaeterErkannt).to.equal(true);
    });

    it('keeps the pictures in the archive', () => {
        const w = parseWeek(apiWeek('2026-11-16', '2026-11-21', [card('Käse', 199)]));
        const a = updateArchive([], [w], '2026-11-21');
        expect(a[0].bild).to.contain('rewe-static');
        expect(updateArchive(a, [w], '2026-11-21')).to.have.length(1);
    });

    it('reads a market and keeps the last week when REWE has none', async () => {
        const body = {
            data: {
                offers: {
                    current: apiWeek('2026-11-23', '2026-11-28', [card('A', 100)]),
                    next: { available: false },
                },
            },
        };
        const old = { current: { von: '2026-11-16', bis: '2026-11-21', produkte: [{ name: 'Alt' }] } };
        const r = await fetchRewe(
            { market: '123456', cert: 'c', key: 'k', request: fakeRequest(body) },
            old,
            new Date('2026-11-24T10:00:00Z'),
        );
        expect(r.weeks.current.produkte).to.have.length(1);
        expect(r.weeks.past.produkte[0].name).to.equal('Alt');
    });

    it('stops on an unknown structure', async () => {
        let msg = '';
        await fetchRewe({ market: '123456', cert: 'c', key: 'k', request: fakeRequest({}) }, {}).catch(e => {
            msg = e.message;
        });
        expect(msg).to.contain('Unexpected structure');
    });

    it('accepts up to three markets', () => {
        expect(cleanMarkets('123456, 234567;345678 456789')).to.deep.equal(['123456', '234567', '345678']);
        expect(cleanMarkets('123456,123456')).to.deep.equal(['123456']);
        expect(cleanMarkets('123456, x')).to.deep.equal([]);
        expect(cleanMarkets('')).to.deep.equal([]);
    });

    it('puts the same week of several markets together', () => {
        const a = parseWeek(apiWeek('2026-11-16', '2026-11-21', [card('Käse', 199), card('Nur A', 100)]));
        const b = parseWeek(apiWeek('2026-11-16', '2026-11-21', [card('Käse', 199), card('Nur B', 100)]));
        const m = mergeWeeks([a, b]);
        expect(m.produkte.map(p => p.name).sort()).to.deep.equal(['Käse', 'Nur A', 'Nur B']);
        expect(mergeWeeks([a, { produkte: [] }]).produkte).to.have.length(2);
        expect(mergeWeeks([{ produkte: [] }]).produkte).to.deep.equal([]);
    });

    it('reads several markets, a failing one does not stop the others', async () => {
        const bodies = {
            '/api/stationary-offers/111111': {
                data: {
                    offers: {
                        current: apiWeek('2026-11-23', '2026-11-28', [card('A', 100), card('Zusammen', 50)]),
                        next: { available: false },
                    },
                },
            },
            '/api/stationary-offers/222222': {
                data: {
                    offers: {
                        current: apiWeek('2026-11-23', '2026-11-28', [card('B', 100), card('Zusammen', 50)]),
                        next: { available: false },
                    },
                },
            },
        };
        const request = (opts, cb) => {
            const req = new EventEmitter();
            req.destroy = e => req.emit('error', e);
            req.end = () => {
                const body = bodies[opts.path];
                const res = new EventEmitter();
                res.resume = () => {};
                res.statusCode = body ? 200 : 404;
                res.headers = {};
                cb(res);
                if (body) {
                    res.emit('data', Buffer.from(JSON.stringify(body)));
                }
                res.emit('end');
            };
            return req;
        };
        const now = new Date('2026-11-24T10:00:00Z');
        const r = await fetchReweMarkets({ markets: '111111,222222', cert: 'c', key: 'k', request }, {}, now);
        expect(r.markets).to.deep.equal(['111111', '222222']);
        expect(r.weeks.current.produkte.map(p => p.name).sort()).to.deep.equal(['A', 'B', 'Zusammen']);
        // every offer knows its markets
        const at = Object.fromEntries(r.weeks.current.produkte.map(p => [p.name, p.filiale]));
        expect(at).to.deep.equal({ A: '111111', B: '222222', Zusammen: '111111,222222' });
        const partly = await fetchReweMarkets({ markets: '111111,333333', cert: 'c', key: 'k', request }, {}, now);
        expect(partly.markets).to.deep.equal(['111111']);
        expect(partly.errors[0]).to.match(/^333333: HTTP 404/);
        let msg = '';
        await fetchReweMarkets({ markets: '333333', cert: 'c', key: 'k', request }, {}, now).catch(e => {
            msg = e.message;
        });
        expect(msg).to.match(/^333333: HTTP 404/);
    });
});
