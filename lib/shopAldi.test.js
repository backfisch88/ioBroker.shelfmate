'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const {
    cleanStore,
    cleanStores,
    offerDays,
    saturdayOf,
    normalizeSued,
    parseSuedPage,
    suedStoreList,
    nordStoreList,
    parseNordOffers,
    updateArchive,
    fetchAldi,
} = require('./shopAldi');

const data = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test', 'data', name), 'utf8'));
const SUED = data('aldiSuedProducts.json');
const RIBS = SUED.find(p => p.sku === '000000000000754670');
const PONCHO = SUED.find(p => p.sku === '000000000745569004');

/**
 * @param {object} next the data of a page (Next.js)
 * @returns {string} page with this data
 */
const nextPage = next =>
    `<html><head><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script></head></html>`;
const NORD_OFFERS = data('aldiNordOffers.json');
const NORD_STORES = data('aldiNordStores.json');

/**
 * @param {object} next the data of a page
 * @returns {object} the blocks of the page as an object
 */
function blocksOf(next) {
    return Object.fromEntries(JSON.parse(next.props.pageProps.apiData));
}

/**
 * @param {number} n number of offers
 * @param {(i: number) => object} [over] changes for one offer
 * @returns {object} a page of ALDI Nord with n offers
 */
function manyNord(n, over = () => ({})) {
    const base = Object.values(blocksOf(NORD_OFFERS).OFFER_GET.res.algoliaDataMap)[0];
    const map = {};
    const ids = [];
    for (let i = 0; i < n; i++) {
        map[`p${i}`] = { ...base, name: `Artikel ${i}`, ...over(i) };
        ids.push(`p${i}`);
    }
    return {
        props: {
            pageProps: {
                apiData: JSON.stringify([
                    [
                        'OFFER_GET',
                        {
                            res: {
                                algoliaDataMap: map,
                                categories: [{ title: 'Aktion', content: [{ title: 'Alles', productIds: ids }] }],
                            },
                        },
                    ],
                ]),
            },
        },
    };
}

/**
 * @param {(host: string, path: string) => { status?: number, body: string } | undefined} answer answer for a request
 * @param {string[]} [asked] collects "host path"
 * @returns {Function} fake for https.request
 */
function fakeRequest(answer, asked = []) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            asked.push(`${opts.hostname}${opts.path}`);
            const a = answer(opts.hostname, opts.path);
            const res = new EventEmitter();
            res.resume = () => {};
            res.statusCode = a ? a.status || 200 : 404;
            res.headers = {};
            cb(res);
            if (a && res.statusCode === 200) {
                res.emit('data', Buffer.from(a.body));
            }
            res.emit('end');
        };
        return req;
    };
}

/**
 * @param {object[]} products products of one day
 * @returns {{ status: number, body: string }} answer of the product search
 */
const suedAnswer = products => ({
    body: JSON.stringify({ data: products, meta: { pagination: { totalCount: products.length } } }),
});

describe('ALDI stores', () => {
    it('accepts stores of ALDI SÜD (S-) and ALDI Nord (N-), three at most', () => {
        expect(cleanStore(' s-b714 ')).to.equal('S-B714');
        expect(cleanStore('N-DE016183')).to.equal('N-DE016183');
        expect(cleanStore('B714')).to.equal('');
        expect(cleanStore('S-../x')).to.equal('');
        expect(cleanStore('N-B714')).to.equal('');
        expect(cleanStores('S-B714, N-DE016183;S-B714')).to.deep.equal(['S-B714', 'N-DE016183']);
        expect(cleanStores('S-B714 S-B715 S-B716 S-B717')).to.have.length(3);
        expect(cleanStores('S-B714, kaputt')).to.deep.equal([]);
        expect(cleanStores('')).to.deep.equal([]);
    });

    it('reads the stores of ALDI Nord and leaves out the unusable', () => {
        const list = nordStoreList(nextPage(NORD_STORES));
        expect(list.map(s => s.id)).to.deep.equal(['DE016183', 'DE004124', 'DE016137']);
        expect(list[0]).to.deep.include({
            name: 'ALDI Nord',
            street: 'Reuterstraße 115',
            zip: '25436',
            city: 'Uetersen',
            lat: 53.692663,
        });
        expect(() => nordStoreList('<html></html>')).to.throw('no data block');
        expect(() => nordStoreList(nextPage(NORD_OFFERS))).to.throw('unexpected format');
    });

    it('reads the stores of ALDI SÜD', () => {
        const list = suedStoreList({
            data: [
                {
                    id: 'B714',
                    address: {
                        address1: 'Industriestraße 7',
                        zipCode: '63303',
                        city: 'Dreieich',
                        latitude: '50.005399',
                        longitude: '8.70294',
                    },
                },
                { id: 'kaputt!', address: { latitude: '1', longitude: '1' } },
                { id: 'B715', address: { zipCode: '63303' } },
            ],
        });
        expect(list).to.have.length(1);
        expect(list[0]).to.deep.include({ id: 'B714', name: 'ALDI SÜD', zip: '63303', lat: 50.005399 });
        expect(() => suedStoreList({})).to.throw('unexpected format');
    });
});

describe('ALDI SÜD offers', () => {
    it('knows the days at which offers can start', () => {
        expect(saturdayOf('2026-11-23')).to.equal('2026-11-28');
        expect(saturdayOf('2026-11-28')).to.equal('2026-11-28');
        expect(saturdayOf('2026-11-22')).to.equal('2026-11-21');
        const mon = offerDays('2026-11-23');
        expect(mon).to.have.length(12);
        expect(mon[0]).to.equal('2026-11-23');
        expect(mon[11]).to.equal('2026-12-05');
        // on Sunday the week is over, only the next one is asked
        expect(offerDays('2026-11-22')).to.deep.equal(mon.slice(0, 6));
    });

    it('takes the price of the pack for goods sold by weight and keeps the price per kilogram apart', () => {
        const o = normalizeSued(RIBS, '2026-11-27');
        expect(o).to.deep.include({
            id: '000000000000754670',
            name: 'BBQ Schweineribs vorgegart Honig-BBQ-Marinade 750 g',
            preisEuro: 6.74,
            grundpreis: '8,99 €/1 kg',
            einheit: 'circa 0,75 kg/Stück',
            gueltigVon: '2026-11-27',
            gueltigBis: '2026-11-28',
            zeitraumAbgeleitet: true,
            quelle: 'aldi-sued',
            artikelNr: '',
        });
        expect(o.kategorien).to.deep.equal(['Fleisch & Fisch', 'Schweinefleisch']);
        expect(o.kategorie).to.equal('Schweinefleisch');
        expect(o.beschreibung).to.equal('(8,99 €/1 kg)');
        expect(o.bild).to.equal(
            'https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/600/3f3725b5-c452-4290-bab5-2d09fe66c907',
        );
    });

    it('shows the deposit apart, takes the earlier price from the shop and no image of another host', () => {
        const p = JSON.parse(JSON.stringify(PONCHO));
        p.price.bottleDeposit = 25;
        p.price.wasPriceDisplay = 'statt 12,99 €';
        p.price.savingsDisplay = '-23 %';
        p.assets[0].url = 'https://evil.example.com/x/{width}/{slug}';
        const o = normalizeSued(p, '2026-11-23');
        expect(o).to.deep.include({
            preisEuro: 9.99,
            pfandEuro: 0.25,
            pfandHinweis: 'Pfand 0,25 €',
            normalpreisEuro: 12.99,
            rabattProzent: 23,
            bild: '',
        });
        // the SKU is no EAN
        expect(o).to.not.have.property('ean');
    });

    it('leaves out a product without name, price or valid day', () => {
        const noPrice = JSON.parse(JSON.stringify(PONCHO));
        noPrice.price = { amount: null, amountRelevant: null };
        const noName = { ...PONCHO, name: '', brandName: '' };
        expect(normalizeSued(noPrice, '2026-11-23')).to.equal(null);
        expect(normalizeSued(noName, '2026-11-23')).to.equal(null);
        expect(normalizeSued(PONCHO, 'morgen')).to.equal(null);
        expect(normalizeSued(null, '2026-11-23')).to.equal(null);
    });

    it('rejects a web page, wrong JSON and unexpected formats', () => {
        expect(() => parseSuedPage('<html>blocked</html>')).to.throw('web page');
        expect(() => parseSuedPage('kein json')).to.throw('not JSON');
        expect(() => parseSuedPage('{"errors":[{"code":1}]}')).to.throw('ALDI SÜD error');
        expect(() => parseSuedPage('{"data":[]}')).to.throw('unexpected format');
        expect(parseSuedPage(JSON.stringify({ data: [], meta: { pagination: { totalCount: 0 } } }))).to.deep.equal({
            data: [],
            total: 0,
        });
    });

    it('asks every day of the week once, sorts the weeks and counts a product that is in two categories once', async () => {
        const asked = [];
        const pauses = [];
        const r = await fetchAldi({
            stores: 'S-B714',
            now: new Date('2026-11-23T12:00:00Z'),
            pause: async ms => {
                pauses.push(ms);
            },
            delayMs: 5,
            request: fakeRequest((host, p) => {
                const day = (p.match(/promotionKey=([\d-]+)/) || [])[1];
                if (host !== 'api.aldi-sued.de' || !day) {
                    return undefined;
                }
                if (day === '2026-11-23') {
                    const twice = { ...PONCHO, categories: [{ name: 'Mode' }] };
                    return suedAnswer([PONCHO, twice]);
                }
                if (day === '2026-11-30') {
                    return suedAnswer([{ ...PONCHO, sku: '1', onSaleDate: day }]);
                }
                return suedAnswer([]);
            }, asked),
        });
        expect(asked).to.have.length(12);
        expect(asked[0]).to.contain('servicePoint=B714');
        expect(asked[0]).to.contain('serviceType=walk-in');
        expect(asked[0]).to.contain('promotionKey=2026-11-23');
        expect(pauses.length).to.be.greaterThan(0);
        expect(r.stores).to.deep.equal(['S-B714']);
        expect(r.current).to.have.length(1);
        expect(r.current[0].kategorien).to.deep.equal(['Kleidung', 'Mode']);
        expect(r.current[0].filiale).to.equal('S-B714');
        expect(r.next).to.have.length(1);
        expect(r.next[0]).to.deep.include({ gueltigVon: '2026-11-30', gueltigBis: '2026-12-05' });
        expect(r.all).to.have.length(2);
    });

    it('reads every page of a day and refuses an incomplete read', async () => {
        const many = Array.from({ length: 70 }, (_, i) => ({ ...PONCHO, sku: `sku${i}` }));
        const asked = [];
        const answer = (host, p) => {
            const offset = Number((p.match(/offset=(\d+)/) || [])[1]);
            if (!p.includes('promotionKey=2026-11-23')) {
                return suedAnswer([]);
            }
            return {
                body: JSON.stringify({
                    data: many.slice(offset, offset + 60),
                    meta: { pagination: { totalCount: 70 } },
                }),
            };
        };
        const r = await fetchAldi({
            stores: 'S-B714',
            now: new Date('2026-11-23T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest(answer, asked),
        });
        expect(r.all).to.have.length(70);
        expect(asked.filter(a => a.includes('promotionKey=2026-11-23'))).to.have.length(2);
        let err = null;
        await fetchAldi({
            stores: 'S-B714',
            now: new Date('2026-11-23T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest((h, p) =>
                p.includes('promotionKey=2026-11-23') && !p.includes('offset=60')
                    ? {
                          body: JSON.stringify({
                              data: many.slice(0, 60),
                              meta: { pagination: { totalCount: 90 } },
                          }),
                      }
                    : suedAnswer([]),
            ),
        }).catch(e => {
            err = e;
        });
        expect(err && err.message).to.contain('only 60 of 90');
    });

    it('stops at a limit (HTTP 429) and does not ask further', async () => {
        const asked = [];
        let err = null;
        await fetchAldi({
            stores: 'S-B714, S-B715',
            now: new Date('2026-11-23T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest(() => ({ status: 429, body: '' }), asked),
        }).catch(e => {
            err = e;
        });
        expect(err && err.message).to.contain('HTTP 429');
        expect(asked).to.have.length(1);
    });

    it('stops when ALDI SÜD names no offer at all', async () => {
        let err = null;
        await fetchAldi({
            stores: 'S-B714',
            now: new Date('2026-11-23T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest(() => suedAnswer([])),
        }).catch(e => {
            err = e;
        });
        expect(err && err.message).to.contain('Protection stop');
    });
});

describe('ALDI Nord offers', () => {
    it('reads the offers with their own start and end and the section as category', () => {
        const r = parseNordOffers(nextPage(NORD_OFFERS), '2026-11-22');
        expect(r.offers).to.have.length(4);
        expect(r.references).to.equal(5);
        expect(r.missing).to.deep.equal(['99999999']);
        const chips = r.offers.find(o => o.id === '222');
        expect(chips).to.deep.include({
            preisEuro: 1.29,
            gueltigVon: '2026-11-26',
            gueltigBis: '2026-12-02',
            rabattProzent: 48,
            quelle: 'aldi-nord',
            zeitraumAbgeleitet: false,
        });
        expect(chips.grundpreis).to.equal('(10,75 €/kg)');
        expect(chips.bild).to.match(/^https:\/\/s7g10\.scene7\.com\/is\/image\/aldinord\//);
        expect(chips.kategorien).to.have.length.greaterThan(0);
        const salad = r.offers.find(o => o.id === '833');
        expect(salad).to.deep.include({ gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' });
    });

    it('treats the "UVP" strike price as a recommendation of the maker, not as an earlier price', () => {
        const r = parseNordOffers(nextPage(NORD_OFFERS), '2026-11-22');
        const chips = r.offers.find(o => o.id === '222');
        expect(chips.normalpreisEuro).to.equal(null);
        expect(chips.uvpEuro).to.equal(2.49);
        const deposit = r.offers.find(o => o.id === '4995');
        expect(deposit.pfandEuro).to.be.greaterThan(0);
        expect(deposit.pfandHinweis).to.match(/^Pfand \d+,\d\d €$/);
    });

    it('leaves out windows that are over and does not take an image of another folder', () => {
        const p = manyNord(2, i => ({
            promotionPrices: [
                {
                    priceValue: 1.5,
                    validFromLocalDate: '2026-11-16',
                    validUntilLocalDate: i === 0 ? '2026-11-21' : '2026-11-28',
                },
            ],
            assets: [{ type: 'primary', url: 'https://s7g10.scene7.com/is/image/anderer/x' }],
        }));
        const r = parseNordOffers(nextPage(p), '2026-11-22');
        expect(r.offers).to.have.length(1);
        expect(r.offers[0].name).to.contain('Artikel 1');
        expect(r.offers[0].bild).to.equal('');
    });

    it('rejects a page without the data or with another format', () => {
        expect(() => parseNordOffers('<html></html>', '2026-11-22')).to.throw('no data block');
        expect(() => parseNordOffers(nextPage(NORD_STORES), '2026-11-22')).to.throw('unexpected format');
        expect(() =>
            parseNordOffers(nextPage({ props: { pageProps: { apiData: '{"a":1}' } } }), '2026-11-22'),
        ).to.throw('unexpected format');
    });

    it('reads the page once and sorts the weeks', async () => {
        const asked = [];
        const r = await fetchAldi({
            stores: 'N-DE016183',
            now: new Date('2026-11-24T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest(
                (host, p) =>
                    host === 'www.aldi-nord.de' && p === '/angebote.html'
                        ? {
                              body: nextPage(
                                  manyNord(25, i => ({
                                      name: `A${i}`,
                                      promotionPrices: [
                                          {
                                              priceValue: 1 + i / 10,
                                              validFromLocalDate: i < 20 ? '2026-11-23' : '2026-11-30',
                                              validUntilLocalDate: i < 20 ? '2026-11-28' : '2026-12-05',
                                          },
                                      ],
                                  })),
                              ),
                          }
                        : undefined,
                asked,
            ),
        });
        expect(asked).to.deep.equal(['www.aldi-nord.de/angebote.html']);
        expect(r.stores).to.deep.equal(['N-DE016183']);
        expect(r.current).to.have.length(20);
        expect(r.next).to.have.length(5);
    });

    it('refuses a page with only a few offers (protection stop) and reports the gap of missing data', async () => {
        let err = null;
        await fetchAldi({
            stores: 'N-DE016183',
            now: new Date('2026-11-24T12:00:00Z'),
            request: fakeRequest(() => ({ body: nextPage(NORD_OFFERS) })),
        }).catch(e => {
            err = e;
        });
        expect(err && err.message).to.contain('Protection stop');
    });

    it('keeps the result of one chain when the other fails', async () => {
        const r = await fetchAldi({
            stores: 'S-B714, N-DE016183',
            now: new Date('2026-11-24T12:00:00Z'),
            delayMs: 0,
            request: fakeRequest(host =>
                host === 'www.aldi-nord.de' ? { body: nextPage(manyNord(25)) } : { status: 403, body: '' },
            ),
        });
        expect(r.stores).to.deep.equal(['N-DE016183']);
        expect(r.errors).to.have.length(1);
        expect(r.errors[0]).to.contain('ALDI SÜD B714');
        expect(r.all.length).to.equal(25);
    });

    it('needs a valid store', async () => {
        let err = null;
        await fetchAldi({ stores: 'B714' }).catch(e => {
            err = e;
        });
        expect(err && err.message).to.contain('not valid');
    });
});

describe('ALDI archive', () => {
    it('keeps the offers with their picture and the shop in the key', () => {
        const offers = [normalizeSued(PONCHO, '2026-11-23')];
        const first = updateArchive([], offers, '2026-11-23');
        expect(first).to.have.length(1);
        expect(first[0]).to.deep.include({ name: 'CRANE Poncho-Decke, Damen und Herren, Off White', preisEuro: 9.99 });
        expect(first[0].bild).to.contain('dm.emea.cms.aldi.cx');
        // the archive and the current offers give the same offer, so a search does not show it twice
        const { readRawOffers } = require('./offerMatch');
        const key = o => `${o.name}|${o.description}|${o.price}|${o.from}|${o.until}`;
        const ribs = [normalizeSued(RIBS, '2026-11-27')];
        const fromArchive = readRawOffers({ produkte: updateArchive([], ribs, '2026-11-23') });
        expect(key(fromArchive[0])).to.equal(key(readRawOffers({ produkte: ribs })[0]));
        // the same offer again counts once
        expect(updateArchive(first, offers, '2026-11-23')).to.have.length(1);
    });
});
