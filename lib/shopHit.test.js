'use strict';

const { expect } = require('chai');
const { EventEmitter } = require('node:events');
const {
    cleanMarket,
    cleanMarkets,
    normalizeOffer,
    readLeaflets,
    parseOffers,
    marketList,
    updateArchive,
    fetchHit,
} = require('./shopHit');

const card = (over = {}) => ({
    id: 29565150,
    headline: 'Deutsches frisches Rinderhack',
    text: '100 g',
    validFrom: '2026-11-23T00:00:00+01:00',
    validTo: '2026-11-28T23:59:59+01:00',
    price: '1.39',
    appPrice: null,
    ean: '4000539770609',
    image: { mobile: 'https://img.hit.de/2024/49/rinderhack/30744207_720px.webp' },
    category: { name: 'Aus unserer Meister Metzgerei' },
    priceTag: { type: 'promotion', badgeText: 'AKTION!' },
    ...over,
});

/**
 * @param {object[]} cards offer cards
 * @returns {string} page with the cards as the shop writes them (JSON in an attribute, HTML entities)
 */
const page = cards =>
    `<html>${cards
        .map(c => `<div data-leaflet="${JSON.stringify(c).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`)
        .join('')}</html>`;

const many = (n, over = () => ({})) =>
    Array.from({ length: n }, (_, i) => card({ id: 1000 + i, headline: `Artikel ${i}`, ...over(i) }));

/**
 * @param {Record<string, { status?: number, body: string }>} answers answer by market name
 * @param {string[]} [asked] collects the paths that were asked
 * @returns {Function} fake for https.request
 */
function fakeRequest(answers, asked = []) {
    return (opts, cb) => {
        const req = new EventEmitter();
        req.destroy = e => req.emit('error', e);
        req.end = () => {
            asked.push(opts.path);
            const a = answers[(opts.path.match(/\/maerkte\/([^/]+)\//) || [])[1]];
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

const STORES = [
    {
        url: 'https://www.hit.de/maerkte/langen',
        name: 'Langen',
        street: 'Liebigstraße 9',
        zip: '63225',
        city: 'Langen',
        location: { latitude: 49.9956, longitude: 8.6586 },
    },
    {
        url: 'https://www.hit.de/maerkte/dreieich-sprendlingen/',
        name: 'Sprendlingen &amp; Co',
        street: 'Hauptstr. 1',
        zip: '63303',
        city: 'Dreieich',
        location: { latitude: 50.0, longitude: 8.7 },
    },
    {
        url: 'https://www.hit.de/maerkte/langen',
        name: 'Doppelt',
        zip: '63225',
        location: { latitude: 49.9, longitude: 8.6 },
    },
    {
        url: 'https://evil.example/maerkte/fremd',
        name: 'Fremd',
        zip: '63225',
        location: { latitude: 49.9, longitude: 8.6 },
    },
    {
        url: 'https://www.hit.de/andere/seite',
        name: 'Seite',
        zip: '63225',
        location: { latitude: 49.9, longitude: 8.6 },
    },
    { url: 'https://www.hit.de/maerkte/ohneort', name: 'Ohne Ort', zip: '63225' },
];

describe('HIT market list', () => {
    it('reads the list from the attribute data-stores', () => {
        const html = `<div class="x" data-stores="${JSON.stringify(STORES).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div>`;
        const list = marketList(html);
        expect(list.map(m => m.id)).to.deep.equal(['langen', 'dreieich-sprendlingen']);
        expect(list[0]).to.deep.include({
            name: 'Langen',
            street: 'Liebigstraße 9',
            zip: '63225',
            city: 'Langen',
            lat: 49.9956,
            lng: 8.6586,
        });
        expect(list[1].name).to.equal('Sprendlingen & Co');
    });

    it('returns an empty list when the page has no usable list', () => {
        expect(marketList('<html></html>')).to.deep.equal([]);
        expect(marketList('<div data-stores="kein json"></div>')).to.deep.equal([]);
        expect(marketList('<div data-stores="{&quot;a&quot;:1}"></div>')).to.deep.equal([]);
        expect(marketList(undefined)).to.deep.equal([]);
    });
});

describe('HIT offers', () => {
    it('accepts the market name or the address of the page, several are allowed', () => {
        expect(cleanMarket(' Langen ')).to.equal('langen');
        expect(cleanMarket('https://www.hit.de/maerkte/frankfurt-sachsenhausen/angebote')).to.equal(
            'frankfurt-sachsenhausen',
        );
        expect(cleanMarket('lan!gen')).to.equal('');
        expect(cleanMarket('../etc')).to.equal('');
        expect(cleanMarkets('langen, offenbach;langen')).to.deep.equal(['langen', 'offenbach']);
        expect(cleanMarkets('a-b c-d e-f g-h')).to.have.length(3);
        expect(cleanMarkets('langen, x y!')).to.deep.equal([]);
        expect(cleanMarkets('')).to.deep.equal([]);
    });

    it('reads the cards of a page, also with HTML entities in the text', () => {
        const html = page([card({ headline: 'Müller & Söhne "Spezial"' })]);
        const r = readLeaflets(html);
        expect(r.count).to.equal(1);
        expect(r.rows[0].headline).to.equal('Müller & Söhne "Spezial"');
        expect(readLeaflets('<div data-leaflet="{kaputt"></div>').errors).to.have.length(1);
    });

    it('turns a card into the format of the offer scripts and takes the app price as card price', () => {
        const o = normalizeOffer(
            card({
                appPrice: '1.19',
                priceTag: { type: 'promotion', badgeText: '-15 %', badgeBelowText: 'Preis Vorwoche 1,59' },
                is_featured: true,
            }),
            'langen',
        );
        expect(o).to.include({
            id: '29565150',
            name: 'Deutsches frisches Rinderhack',
            beschreibung: '100 g',
            preisEuro: 1.39,
            xtraPreisEuro: 1.19,
        });
        expect(o).to.include({
            gueltigVon: '2026-11-23',
            gueltigBis: '2026-11-28',
            rabattProzent: 15,
            normalpreisEuro: 1.59,
            filiale: 'langen',
        });
        expect(o.kategorien).to.deep.equal(['Unsere Wochenangebote', 'Aus unserer Meister Metzgerei']);
        expect(o.bild).to.equal('https://img.hit.de/2024/49/rinderhack/30744207_720px.webp');
        expect(o.aktionsHinweis).to.equal(undefined);
        expect(normalizeOffer(card({ image: { mobile: 'https://evil.example.com/a.png' } }), 'langen').bild).to.equal(
            '',
        );
        expect(() => normalizeOffer(card({ price: null }), 'langen')).to.throw('Required data missing');
        expect(() => normalizeOffer(card({ validTo: '2026-11-20T00:00:00+01:00' }), 'langen')).to.throw(
            'Required data missing',
        );
        expect(() => normalizeOffer(card({ id: 'x' }), 'langen')).to.throw('Required data missing');
    });

    it('leaves permanent low prices out and counts an offer in several categories once', () => {
        const html = page([
            card(),
            card({ category: { name: 'Unsere Wochenangebote' }, appPrice: '1.29' }),
            card({ id: 5, headline: 'Dauerhaft günstig', priceTag: { type: 'discount' } }),
            card({ id: 6, price: null }),
        ]);
        const r = parseOffers(html, 'langen');
        expect(r.count).to.equal(4);
        expect(r.offers).to.have.length(1);
        expect(r.permanent).to.equal(1);
        expect(r.duplicates).to.equal(1);
        expect(r.bad).to.equal(1);
        expect(r.offers[0].kategorien).to.deep.equal(['Aus unserer Meister Metzgerei', 'Unsere Wochenangebote']);
        expect(r.offers[0].xtraPreisEuro).to.equal(1.29);
    });

    it('reads one page per market, sorts the weeks and keeps a failing market out', async () => {
        const asked = [];
        const r = await fetchHit({
            markets: 'langen, offenbach, kaputt',
            now: new Date('2026-11-22T12:00:00Z'),
            request: fakeRequest({ langen: { body: page(many(25)) }, offenbach: { body: page(many(25)) } }, asked),
        });
        expect(asked).to.deep.equal([
            '/maerkte/langen/angebote',
            '/maerkte/offenbach/angebote',
            '/maerkte/kaputt/angebote',
        ]);
        expect(r.markets).to.deep.equal(['langen', 'offenbach']);
        expect(r.errors).to.have.length(1);
        expect(r.errors[0]).to.contain('kaputt');
        // the same offers of both markets count once; on Sunday the week from Monday is next week
        expect(r.all).to.have.length(25);
        expect(r.current).to.have.length(0);
        expect(r.next).to.have.length(25);
        const mid = await fetchHit({
            markets: 'langen',
            now: new Date('2026-11-24T12:00:00Z'),
            request: fakeRequest({ langen: { body: page(many(25)) } }),
        });
        expect(mid.current).to.have.length(25);
        expect(mid.current[0].aktionsphase).to.equal('aktuell');
    });

    it('stops when a page has too few offers or nothing is valid', async () => {
        let err = '';
        try {
            await fetchHit({ markets: 'langen', request: fakeRequest({ langen: { body: page(many(5)) } }) });
        } catch (e) {
            err = e.message;
        }
        expect(err).to.contain('Protection stop');
        err = '';
        try {
            await fetchHit({ markets: 'nur ein fehler!' });
        } catch (e) {
            err = e.message;
        }
        expect(err).to.contain('not valid');
    });

    it('keeps the offers of the archive once and with the picture', () => {
        const [o] = parseOffers(page([card({ appPrice: '1.19' })]), 'langen').offers;
        const a = updateArchive([], [o, o], '2026-11-24');
        expect(a).to.have.length(1);
        expect(a[0]).to.include({ name: o.name, xtraPreisEuro: 1.19, bild: o.bild });
    });
});
