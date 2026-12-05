'use strict';

const { expect } = require('chai');
const { findStores, distanceKm, clearCache } = require('./storeFinder');

/**
 * @param {Record<string, any>} routes address (without https://) to answer (an object, or a function giving it)
 * @param {string[]} [log] collects the requested addresses
 * @returns {typeof fetch} fake fetch
 */
function fakeFetch(routes, log = []) {
    return async url => {
        log.push(url);
        const key = url.replace('https://', '');
        const route = routes[key];
        if (route === undefined) {
            return { ok: false, status: 404, url, headers: { get: () => null }, text: async () => '' };
        }
        const body = typeof route === 'string' ? route : JSON.stringify(route);
        return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => body };
    };
}

const REWE = [
    {
        wwIdent: '240146',
        displayName: 'REWE Markt',
        distance: 1079,
        companyName: 'REWE Markt GmbH',
        zipCode: '63303',
        street: 'Gleisstraße 3',
        city: 'Dreieich / Dreieichenhain',
        houseNumber: null,
    },
    {
        wwIdent: '240191',
        distance: 3288,
        companyName: 'REWE Markt GmbH',
        zipCode: '63225',
        street: 'An der Winkelwiese 30',
        city: 'Langen',
    },
    { wwIdent: 'abc', companyName: 'kaputt' },
    { wwIdent: '240146', companyName: 'doppelt' },
];

const edekaResult = (name, address, number) => `<li id="results-${number}" class="x">
  <disclosure-panel data-tracking-event="[&quot;select_market&quot;,{&quot;market_name&quot;:&quot;${name}&quot;,&quot;market_gln&quot;:&quot;1&quot;}]">
  <address class="not-italic ml-2">
    ${address}
  </address>
  <a href="https://www.google.com/maps/search/?api=1&amp;query=x">Route</a>
  <a href="/maerkte/${number}/angebote">Angebote</a>
</li>`;

const edekaPage = (...results) => `<ul id="search-results-markets-list">${results.join('')}</ul>`;

const EDEKA = edekaPage(
    edekaResult('EDEKA Richter', 'Eisenbahnstraße 204-206, 63303 Dreieich-Sprendlingen', '042168'),
    edekaResult('EDEKA Schmidt &amp; Sohn', 'Platz zur Neuen Welt 4, 63263 Neu-Isenburg', '073491'),
    edekaResult('doppelt', 'x, 63303 Dreieich', '042168'),
);

const store = (n, cn, pc, sn, t, lat, lng) => ({ n, cn, pc, sn, t, lat: String(lat), lng: String(lng) });
const KAUFLAND = [
    store('DE4163', 'Kaufland Dreieich', '63303', 'Robert-Bosch-Straße 15', 'Dreieich', 50.0317, 8.704),
    store('DE6470', 'Kaufland Rödermark', '63322', 'Ober-Rodener Straße 13', 'Rödermark', 49.9747, 8.8038),
    store('DE1300', 'Kaufland Ahaus', '48683', 'Andreasstraße 3-5', 'Ahaus', 52.066, 6.965),
    store('XX', 'ohne Nummer', '63303', 'x', 'y', 50, 8),
    store('DE9999', 'ohne Ort', '63303', 'x', 'y', 'abc', 8),
];

describe('storeFinder', () => {
    beforeEach(() => clearCache());

    it('gives nothing for a postal code that is not five digits', async () => {
        const log = [];
        for (const zip of ['', '633', '6330x', '633030', undefined]) {
            expect(await findStores('rewe', zip, { fetch: fakeFetch({}, log) })).to.deep.equal([]);
        }
        expect(log).to.have.length(0);
    });

    it('refuses an unknown chain', async () => {
        let err = null;
        try {
            await findStores('norma', '63303', { fetch: fakeFetch({}) });
        } catch (e) {
            err = e;
        }
        expect(err && err.message).to.match(/Unknown chain/);
    });

    it('lists the REWE markets with the market number and the distance', async () => {
        const log = [];
        const list = await findStores('rewe', '63303', {
            lang: 'de',
            fetch: fakeFetch({ 'shop.rewe.de/api/marketselection/zipcodes/63303/services/pickup': REWE }, log),
        });
        expect(log).to.deep.equal(['https://shop.rewe.de/api/marketselection/zipcodes/63303/services/pickup']);
        expect(list).to.deep.equal([
            { value: '240146', label: 'REWE Markt GmbH · Gleisstraße 3, 63303 Dreieich / Dreieichenhain · 1,1 km' },
            { value: '240191', label: 'REWE Markt GmbH · An der Winkelwiese 30, 63225 Langen · 3,3 km' },
        ]);
    });

    it('writes the distance with a point in other languages', async () => {
        const list = await findStores('rewe', '63303', {
            lang: 'en',
            fetch: fakeFetch({ 'shop.rewe.de/api/marketselection/zipcodes/63303/services/pickup': REWE }),
        });
        expect(list[0].label.endsWith('· 1.1 km')).to.equal(true);
    });

    it('reads the EDEKA search page and takes the number of the market page', async () => {
        const log = [];
        const list = await findStores('edeka', '63303', {
            fetch: fakeFetch({ 'www.edeka.de/maerkte/suche/?suchbegriff=63303': EDEKA }, log),
        });
        expect(log).to.deep.equal(['https://www.edeka.de/maerkte/suche/?suchbegriff=63303']);
        expect(list).to.deep.equal([
            { value: '042168', label: 'EDEKA Richter · Eisenbahnstraße 204-206, 63303 Dreieich-Sprendlingen' },
            { value: '073491', label: 'EDEKA Schmidt & Sohn · Platz zur Neuen Welt 4, 63263 Neu-Isenburg' },
        ]);
    });

    it('shows no EDEKA markets when the page only lists markets far away', async () => {
        const far = edekaPage(edekaResult('EDEKA Cramer', 'Freiheitsmühle 1, 59846 Sundern', '073491'));
        const list = await findStores('edeka', '63303', {
            fetch: fakeFetch({ 'www.edeka.de/maerkte/suche/?suchbegriff=63303': far }),
        });
        expect(list).to.deep.equal([]);
    });

    it('finds the Kaufland stores with this postal code first and then the nearest ones', async () => {
        const list = await findStores('kaufland', '63303', {
            lang: 'de',
            fetch: fakeFetch({ 'filiale.kaufland.de/.klstorefinder.json': KAUFLAND }),
        });
        expect(list.map(x => x.value)).to.deep.equal(['DE4163', 'DE6470', 'DE1300']);
        expect(list[0].label).to.equal('Kaufland Dreieich · Robert-Bosch-Straße 15, 63303 Dreieich');
        expect(list[1].label).to.match(/ · 9,\d km$/);
    });

    it('falls back to the first three digits when no Kaufland has the postal code', async () => {
        const list = await findStores('kaufland', '63301', {
            fetch: fakeFetch({ 'filiale.kaufland.de/.klstorefinder.json': KAUFLAND }),
        });
        expect(list[0].value).to.equal('DE4163');
        expect(
            await findStores('kaufland', '99999', {
                fetch: fakeFetch({ 'filiale.kaufland.de/.klstorefinder.json': KAUFLAND }),
            }),
        ).to.deep.equal([]);
    });

    it('keeps an answer for a while instead of asking again', async () => {
        const log = [];
        const fetch = fakeFetch({ 'filiale.kaufland.de/.klstorefinder.json': KAUFLAND }, log);
        await findStores('kaufland', '63303', { fetch });
        await findStores('kaufland', '48683', { fetch });
        expect(log).to.have.length(1);
    });

    it('reports an error of the chain and does not keep it', async () => {
        const log = [];
        const fetch = fakeFetch({}, log);
        let err = null;
        try {
            await findStores('rewe', '63303', { fetch });
        } catch (e) {
            err = e;
        }
        expect(err && err.message).to.equal('HTTP 404');
        try {
            await findStores('rewe', '63303', { fetch });
        } catch {
            /* expected */
        }
        expect(log).to.have.length(2);
    });

    it('rejects an answer that is not the expected shape or not JSON', async () => {
        for (const [chain, routes] of [
            ['rewe', { 'shop.rewe.de/api/marketselection/zipcodes/63303/services/pickup': { a: 1 } }],
            ['edeka', { 'www.edeka.de/maerkte/suche/?suchbegriff=63303': '<html></html>' }],
            ['kaufland', { 'filiale.kaufland.de/.klstorefinder.json': '<html>' }],
        ]) {
            clearCache();
            let err = null;
            try {
                await findStores(chain, '63303', { fetch: fakeFetch(routes) });
            } catch (e) {
                err = e;
            }
            expect(err, chain).to.be.an('error');
        }
    });

    it('refuses a redirect to another host', async () => {
        const fetch = async url => ({
            ok: true,
            status: 200,
            url: 'https://example.com/x',
            headers: { get: () => null },
            text: async () => '[]',
        });
        let err = null;
        try {
            await findStores('rewe', '63303', { fetch });
        } catch (e) {
            err = e;
        }
        expect(err && err.message).to.equal('Redirect to another host');
    });

    it('accepts a redirect inside the same site', async () => {
        clearCache();
        const fetch = async () => ({
            ok: true,
            status: 200,
            url: 'https://www.rewe.de/x',
            headers: { get: () => null },
            text: async () => '[]',
        });
        expect(await findStores('rewe', '63303', { fetch })).to.deep.equal([]);
    });

    it('keeps the chosen store and hides the ones chosen in the other fields', async () => {
        clearCache();
        const routes = { 'shop.rewe.de/api/marketselection/zipcodes/63303/services/pickup': REWE };
        const first = await findStores('rewe', '63303', { lang: 'de', fetch: fakeFetch(routes) });
        const chosen = first[1].value;
        // the postal code changes to one without stores: the chosen store stays, with its label
        const other = await findStores('rewe', '10115', {
            lang: 'de',
            fetch: fakeFetch({ 'shop.rewe.de/api/marketselection/zipcodes/10115/services/pickup': [] }),
            keep: chosen,
        });
        expect(other).to.deep.equal([first[1]]);
        // the same postal code: the chosen store is on top once, the one of another field is not offered
        const skipped = first[0].value;
        const list = await findStores('rewe', '63303', {
            lang: 'de',
            fetch: fakeFetch(routes),
            keep: chosen,
            skip: [skipped, 'undefined'],
        });
        expect(list[0]).to.deep.equal(first[1]);
        expect(list.filter(x => x.value === chosen)).to.have.length(1);
        expect(list.some(x => x.value === skipped)).to.equal(false);
        // the admin gets an entry on top that empties the field, also while nothing is chosen
        const withEmpty = await findStores('rewe', '63303', { lang: 'de', fetch: fakeFetch(routes), emptyEntry: true });
        expect(withEmpty[0]).to.deep.equal({ label: '– keine Auswahl –', value: '' });
        expect(withEmpty).to.have.length(first.length + 1);
        // no postal code and nothing chosen: empty; strange values are ignored
        expect(await findStores('rewe', '', { fetch: fakeFetch({}), keep: 'x"; drop' })).to.deep.equal([]);
        expect(await findStores('rewe', '', { fetch: fakeFetch({}), keep: 'undefined' })).to.deep.equal([]);
    });

    it('finds the Lidl stores nearest to the postal code', async () => {
        clearCache();
        const all = [
            {
                storeKey: 'DE6990',
                name: 'Sprendlingen',
                address: 'Dieselstraße 15-17',
                postalCode: '63303',
                locality: 'Dreieich',
                location: { latitude: 50.0, longitude: 8.7 },
            },
            {
                storeKey: 'DE3151',
                name: 'Dreieichenhain',
                address: 'Industriestraße 8',
                postalCode: '63303',
                locality: 'Dreieich',
                location: { latitude: 49.99, longitude: 8.71 },
            },
            {
                storeKey: 'DE0347',
                name: 'Niehl',
                address: 'Sebastianstr. 28-32',
                postalCode: '50735',
                locality: 'Köln',
                location: { latitude: 50.98, longitude: 6.96 },
            },
            { storeKey: 'kaputt', name: 'x', postalCode: '63303', location: { latitude: 50, longitude: 8.7 } },
            { storeKey: 'DE9999', name: 'ohne Ort', postalCode: '63303' },
        ];
        const list = await findStores('lidl', '63303', {
            lang: 'de',
            fetch: fakeFetch({ 'stores.lidlplus.com/api/v4/DE': all }),
        });
        expect(list.map(x => x.value)).to.deep.equal(['DE6990', 'DE3151', 'DE0347']);
        expect(list[0].label).to.match(/^Lidl Sprendlingen · Dieselstraße 15-17, 63303 Dreieich/);
        expect(list[2].label).to.match(/ · 1\d\d,\d km$/);
    });

    it('finds the PENNY markets nearest to the postal code', async () => {
        clearCache();
        const all = [
            {
                wwIdent: '230009',
                zipCode: '63303',
                city: 'Dreieich',
                streetWithHouseNumber: 'Frankfurter Str. 4-6',
                latitude: '50.0',
                longitude: '8.7',
                sellingRegion: 'R',
            },
            {
                wwIdent: '230412',
                zipCode: '63329',
                city: 'Egelsbach',
                streetWithHouseNumber: 'Kurt-Schumacher-Ring 1',
                latitude: '49.96',
                longitude: '8.67',
                sellingRegion: 'R',
            },
            {
                wwIdent: '231111',
                zipCode: '10115',
                city: 'Berlin',
                streetWithHouseNumber: 'Weit weg 1',
                latitude: '52.5',
                longitude: '13.4',
                sellingRegion: 'S',
            },
            { wwIdent: 'x', zipCode: '63303' },
        ];
        const list = await findStores('penny', '63303', {
            lang: 'de',
            fetch: fakeFetch({ 'www.penny.de/.rest/market': all }),
        });
        expect(list.map(x => x.value)).to.deep.equal(['230009', '230412', '231111']);
        expect(list[0].label).to.match(/^PENNY · Frankfurter Str\. 4-6, 63303 Dreieich/);
        // without coordinates only the same postal code or the same first digits are offered
        clearCache();
        const plain = all.map(({ latitude, longitude, ...m }) => m);
        const near = await findStores('penny', '63303', { fetch: fakeFetch({ 'www.penny.de/.rest/market': plain }) });
        expect(near.map(x => x.value)).to.deep.equal(['230009']);
        clearCache();
        let err = null;
        await findStores('penny', '63303', { fetch: fakeFetch({ 'www.penny.de/.rest/market': { x: 1 } }) }).catch(e => {
            err = e;
        });
        expect(err).to.be.an('error');
    });

    it('finds the HIT markets nearest to the postal code', async () => {
        const stores = [
            {
                url: 'https://www.hit.de/maerkte/langen',
                name: 'Langen',
                street: 'Liebigstraße 9',
                zip: '63225',
                city: 'Langen',
                location: { latitude: 49.9956, longitude: 8.6586 },
            },
            {
                url: 'https://www.hit.de/maerkte/dreieich-sprendlingen',
                name: 'Sprendlingen',
                street: 'Hauptstr. 1',
                zip: '63303',
                city: 'Dreieich',
                location: { latitude: 50.0, longitude: 8.7 },
            },
            {
                url: 'https://www.hit.de/maerkte/berlin-mitte',
                name: 'Berlin',
                street: 'Weit weg 1',
                zip: '10115',
                city: 'Berlin',
                location: { latitude: 52.5, longitude: 13.4 },
            },
        ];
        const html = `<div data-stores="${JSON.stringify(stores).replace(/"/g, '&quot;')}"></div>`;
        const routes = { 'www.hit.de/maerkte': html };
        clearCache();
        const list = await findStores('hit', '63303', { lang: 'de', fetch: fakeFetch(routes) });
        expect(list.map(x => x.value)).to.deep.equal(['dreieich-sprendlingen', 'langen', 'berlin-mitte']);
        expect(list[0].label).to.match(/^HIT Sprendlingen · Hauptstr\. 1, 63303 Dreieich/);
        // a postal code no market has: the first three, then the first two digits decide
        clearCache();
        const noPlz = await findStores('hit', '63999', { fetch: fakeFetch(routes) });
        expect(noPlz.map(x => x.value)).to.deep.equal(['dreieich-sprendlingen', 'langen', 'berlin-mitte']);
        // the chosen market (hyphen in its name) stays in the list
        clearCache();
        const kept = await findStores('hit', '10115', { fetch: fakeFetch(routes), keep: 'dreieich-sprendlingen' });
        expect(kept.map(x => x.value)).to.include('dreieich-sprendlingen');
        clearCache();
        let err = null;
        await findStores('hit', '63303', { fetch: fakeFetch({ 'www.hit.de/maerkte': '<html></html>' }) }).catch(e => {
            err = e;
        });
        expect(err).to.be.an('error');
    });

    it('finds the ALDI SÜD and ALDI Nord stores near the postal code, nearest first', async () => {
        const fs = require('node:fs');
        const path = require('node:path');
        const nord = fs.readFileSync(path.join(__dirname, '..', 'test', 'data', 'aldiNordStores.json'), 'utf8');
        const nordPage = `<script id="__NEXT_DATA__" type="application/json">${nord}</script>`;
        const sued = {
            data: [
                {
                    id: 'B714',
                    address: {
                        address1: 'Industriestraße 7',
                        zipCode: '25436',
                        city: 'Uetersen',
                        latitude: '53.70',
                        longitude: '9.66',
                    },
                },
                {
                    id: 'B999',
                    address: {
                        address1: 'Weit weg 1',
                        zipCode: '80331',
                        city: 'München',
                        latitude: '48.1',
                        longitude: '11.5',
                    },
                },
            ],
            meta: { pagination: { totalCount: 2 } },
        };
        const routes = {
            'api.zippopotam.us/de/25436': { places: [{ latitude: '53.69', longitude: '9.65' }] },
            'api.aldi-sued.de/v2/service-points?latitude=53.69&longitude=9.65&radius=15&limit=60&offset=0': sued,
            'www.aldi-nord.de/filialen-und-oeffnungszeiten.html': nordPage,
        };
        clearCache();
        const list = await findStores('aldi', '25436', { lang: 'de', fetch: fakeFetch(routes) });
        // within 15 km: the Süd store and the Nord store of Uetersen; the far stores stay out
        expect(list.map(x => x.value)).to.deep.equal(['N-DE016183', 'S-B714']);
        expect(list[0].label).to.match(/^ALDI Nord · Reuterstraße 115, 25436 Uetersen/);
        expect(list[1].label).to.match(/^ALDI SÜD · Industriestraße 7, 25436 Uetersen/);
        // only one of the two answers: the other one is still offered
        clearCache();
        const onlyNord = await findStores('aldi', '25436', {
            fetch: fakeFetch({
                ...routes,
                'api.aldi-sued.de/v2/service-points?latitude=53.69&longitude=9.65&radius=15&limit=60&offset=0':
                    undefined,
            }),
        });
        expect(onlyNord.map(x => x.value)).to.deep.equal(['N-DE016183']);
        // the chosen store (with the hyphen) stays in the list
        clearCache();
        const kept = await findStores('aldi', '25436', {
            fetch: fakeFetch(routes),
            keep: 'S-B714',
            skip: ['N-DE016183'],
        });
        expect(kept.map(x => x.value)).to.deep.equal(['S-B714']);
        // a postal code that is not known
        clearCache();
        let err = null;
        await findStores('aldi', '25436', { fetch: fakeFetch({}) }).catch(e => {
            err = e;
        });
        expect(err).to.be.an('error');
    });

    it('computes distances', () => {
        expect(distanceKm(50, 8, 50, 8)).to.equal(0);
        expect(distanceKm(50.0317, 8.704, 49.9747, 8.8038)).to.be.within(9, 10);
    });
});
