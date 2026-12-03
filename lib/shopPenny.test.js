'use strict';

const { expect } = require('chai');
const {
    cleanMarkets,
    euro,
    isoWeek,
    period,
    discoverCategories,
    marketList,
    normalizeOffer,
    mergeOffers,
    sortWeeks,
    updateArchive,
    fetchPenny,
} = require('./shopPenny');

const MARKETS = [
    {
        wwIdent: '230009',
        zipCode: '63303',
        city: 'Dreieich',
        streetWithHouseNumber: 'Frankfurter Str. 4-6',
        sellingRegion: '15A-05-66',
        nextWeekSellingRegion: '15A-05-66',
    },
    {
        wwIdent: '230412',
        zipCode: '63329',
        city: 'Egelsbach',
        streetWithHouseNumber: 'Kurt-Schumacher-Ring 1',
        sellingRegion: '15A-05-66',
    },
    { wwIdent: '999999', zipCode: '10115', city: 'Berlin', streetWithHouseNumber: 'x', sellingRegion: '99B-01-01' },
];

const PAGE =
    '<span class="js-weeks" data-current-week="2026-48" data-next-week="2026-49"></span>' +
    '<section id="ab-montag--top-angebote" class="page-sector js-category-section" data-category-name="top-angebote" style="--category-offers-count: 2"></section>' +
    '<section id="ab-donnerstag--douceur" class="page-sector js-category-section" data-category-name="douceur" style="--category-offers-count: 1"></section>' +
    '<section id="ab-montag--dauerhaft-im-preis-gesenkt" class="page-sector js-category-section" data-category-name="dauerhaft-im-preis-gesenkt"></section>';

const TILES = {
    'top-angebote': {
        offerTiles: [
            {
                title: 'GRÜNLÄNDER Käsescheiben*',
                price: '1.79',
                listPrice: '2.99',
                benefitPrice: '1.69²',
                uuid: 'a1',
                quantity: '150 g',
                imageRendition: { tileMd: 'https://www.penny.de/img/a1.png' },
                linkHref: '/angebote/top-angebote/a1',
            },
            {
                primaryType: 'contentTeaser',
                headline: 'Rezept',
                imageRendition: { tileMd: 'https://www.penny.de/img/r.png' },
            },
            { title: 'Ferrero-Pralinen', price: '30% Rabatt', uuid: 'p1' },
        ],
    },
    douceur: {
        offerTiles: [
            { title: 'DOUCEUR Schokolade', price: '0.99', uuid: 'd1' },
            { title: 'GRÜNLÄNDER Käsescheiben', price: '1.79', uuid: 'a1b', quantity: '150 g' },
        ],
    },
    'dauerhaft-im-preis-gesenkt': { offerTiles: [{ title: 'LUCKY DOG Pastete', price: '0.79', uuid: 'perm' }] },
};

/**
 * @param {Record<string, unknown>} routes path (with query) to answer, a number for an HTTP status
 * @param {string[]} [log] collects the asked paths
 * @returns {typeof fetch} fake fetch
 */
function fakeFetch(routes, log = []) {
    return async url => {
        const path = url.replace('https://www.penny.de', '');
        log.push(path);
        const key = Object.keys(routes).find(k => path === k || path.startsWith(`${k}?`));
        const route = key === undefined ? 404 : routes[key];
        if (typeof route === 'number') {
            return { ok: false, status: route, url, headers: { get: () => null }, text: async () => '' };
        }
        const body = typeof route === 'string' ? route : JSON.stringify(route);
        return { ok: true, status: 200, url, headers: { get: () => null }, text: async () => body };
    };
}

/**
 * @param {string} week ISO week
 * @returns {Record<string, unknown>} routes of the offers of a week
 */
function weekRoutes(week) {
    const out = {};
    for (const [cat, body] of Object.entries(TILES)) {
        out[`/.rest/offers/by-category/${week}/${cat}`] = body;
    }
    return out;
}

describe('PENNY offers', () => {
    it('accepts up to three market numbers', () => {
        expect(cleanMarkets('230009, 230412;230999 231000')).to.deep.equal(['230009', '230412', '230999']);
        expect(cleanMarkets('230009,230009')).to.deep.equal(['230009']);
        expect(cleanMarkets('230009, x')).to.deep.equal([]);
        expect(cleanMarkets('12')).to.deep.equal([]);
    });

    it('reads prices only when they are one clear price', () => {
        expect(euro('1,99 €')).to.equal(1.99);
        expect(euro('2.49²')).to.equal(2.49);
        expect(euro('234,50')).to.equal(234.5);
        expect(euro('1.234,50')).to.equal(null);
        expect(euro(true)).to.equal(null);
        expect(euro('30% Rabatt')).to.equal(null);
        expect(euro(0.79)).to.equal(0.79);
        expect(euro({ amountCents: 129 })).to.equal(1.29);
    });

    it('counts the ISO week and derives the days from the part of the page', () => {
        expect(isoWeek('2026-11-23')).to.equal('2026-48');
        expect(isoWeek('2026-12-31')).to.equal('2026-53');
        expect(period('2026-48', 'top-angebote', 'montag')).to.deep.equal({ von: '2026-11-23', bis: '2026-11-28' });
        expect(period('2026-48', 'douceur', 'donnerstag')).to.deep.equal({ von: '2026-11-26', bis: '2026-11-28' });
        expect(period('2026-48', 'framstag', 'freitag').von).to.equal('2026-11-27');
        expect(period('2026-48', 'getraenke1', '').von).to.equal('2026-11-26');
    });

    it('finds the week and the categories of the offer page', () => {
        const d = discoverCategories(PAGE);
        expect(d.pageWeek).to.equal('2026-48');
        expect(d.categories.map(c => `${c.category}:${c.day}:${c.expected}`)).to.deep.equal([
            'top-angebote:montag:2',
            'douceur:donnerstag:1',
            'dauerhaft-im-preis-gesenkt:montag:0',
        ]);
        expect(discoverCategories('').categories).to.deep.equal([]);
    });

    it('reads the market catalog in several shapes', () => {
        const list = marketList({
            markets: [
                {
                    wwIdent: 5,
                    zipCode: '63303',
                    sellingRegion: 'R',
                    latitude: '50.1',
                    longitude: '8.7',
                    name: 'PENNY Süd',
                },
            ],
        });
        expect(list[0]).to.include({ id: '5', zip: '63303', region: 'R', lat: 50.1, lng: 8.7, name: 'PENNY Süd' });
        expect(marketList([{ id: 7 }])[0].id).to.equal('7');
        expect(marketList('x')).to.deep.equal([]);
    });

    it('turns a tile into an offer with price, app price, picture and derived days', () => {
        const p = normalizeOffer(TILES['top-angebote'].offerTiles[0], 'top-angebote', '2026-48', 'montag', '230009');
        expect(p).to.include({
            name: 'GRÜNLÄNDER Käsescheiben',
            preisEuro: 1.79,
            normalpreisEuro: 2.99,
            appPreisEuro: 1.69,
            einheit: '150 g',
            gueltigVon: '2026-11-23',
            gueltigBis: '2026-11-28',
            zeitraumAbgeleitet: true,
            bild: 'https://www.penny.de/img/a1.png',
            link: 'https://www.penny.de/angebote/top-angebote/a1',
            filiale: '230009',
            rabattText: 'PENNY APP-PREIS',
        });
        const pct = normalizeOffer(TILES['top-angebote'].offerTiles[2], 'top-angebote', '2026-48', 'montag', '230009');
        expect(pct.preisEuro).to.equal(null);
        expect(pct.rabattProzent).to.equal(30);
        expect(normalizeOffer({ price: '1.00' }, 'top-angebote', '2026-48', 'montag', '1')).to.equal(null);
        const dated = normalizeOffer(
            { title: 'X', price: '1', validFrom: '2026-11-24', validTo: '2026-11-27' },
            'top-angebote',
            '2026-48',
            'montag',
            '1',
        );
        expect(dated).to.include({ gueltigVon: '2026-11-24', gueltigBis: '2026-11-27', zeitraumAbgeleitet: false });
        const perm = normalizeOffer(
            { title: 'LUCKY DOG Pastete', price: '0.79' },
            'dauerhaft-im-preis-gesenkt',
            '2026-48',
            'montag',
            '1',
        );
        expect(perm.name).to.equal('LUCKY DOG Pastete');
        expect(perm.angebotsart).to.equal('dauerhaft');
    });

    it('puts the same offer of several categories together', () => {
        const a = normalizeOffer(TILES['top-angebote'].offerTiles[0], 'top-angebote', '2026-48', 'montag', '1');
        const b = normalizeOffer(
            { ...TILES['top-angebote'].offerTiles[0], uuid: 'other', imageRendition: undefined },
            'kuehlregal',
            '2026-48',
            'montag',
            '1',
        );
        const m = mergeOffers([a, b]);
        expect(m).to.have.length(1);
        expect(m[0].kategorien).to.deep.equal(['Top Angebote', 'Kühlregal']);
    });

    it('counts the Monday week as this week when sorting on a Sunday', () => {
        const mk = (gueltigVon, gueltigBis) => ({ name: 'x', gueltigVon, gueltigBis });
        const r = sortWeeks(
            [mk('2026-11-23', '2026-11-28'), mk('2026-11-30', '2026-12-05')],
            '2026-11-22',
            '2026-11-23',
        );
        expect(r.current).to.have.length(1);
        expect(r.current[0].aktionsphase).to.equal('inKuerze');
        expect(r.next).to.have.length(1);
    });

    it('sorts the weeks and keeps the archive with pictures', () => {
        const mk = (name, von, bis) => ({
            name,
            gueltigVon: von,
            gueltigBis: bis,
            einheit: '',
            kategorien: [],
            bild: 'https://www.penny.de/i.png',
            preisEuro: 1,
        });
        const s = sortWeeks(
            [
                mk('A', '2026-11-23', '2026-11-28'),
                mk('B', '2026-11-30', '2026-12-05'),
                mk('C', '2026-11-16', '2026-11-21'),
            ],
            '2026-11-24',
        );
        expect(s.current.map(x => x.name)).to.deep.equal(['A']);
        expect(s.next.map(x => x.name)).to.deep.equal(['B']);
        const a = updateArchive([], [mk('A', '2026-11-23', '2026-11-28')], '2026-11-24');
        expect(a[0].bild).to.contain('penny.de');
        expect(updateArchive(a, [mk('A', '2026-11-23', '2026-11-28')], '2026-11-24')).to.have.length(1);
    });

    it('reads a market: both weeks, permanent cuts and editorial tiles left out', async () => {
        const log = [];
        const routes = {
            '/.rest/market': MARKETS,
            '/angebote': PAGE,
            ...weekRoutes('2026-48'),
            ...weekRoutes('2026-49'),
        };
        const r = await fetchPenny({
            markets: '230009',
            fetch: fakeFetch(routes, log),
            delayMs: 0,
            now: new Date('2026-11-24T10:00:00Z'),
        });
        expect(r.markets).to.deep.equal(['230009']);
        // week 2026-48 is the week of the page, week 2026-49 comes from the fallback list (only the categories that exist answer)
        const names = r.all.map(p => p.name).sort();
        expect(names).to.include('DOUCEUR Schokolade');
        expect(names).to.not.include('LUCKY DOG Pastete');
        expect(r.current.every(p => p.gueltigBis >= '2026-11-24')).to.equal(true);
        expect(r.next.every(p => p.gueltigVon >= '2026-11-30')).to.equal(true);
        expect(log.filter(x => x.startsWith('/.rest/market'))).to.have.length(1);
        expect(log.some(x => x.includes('region=15A-05-66'))).to.equal(true);
    });

    it('asks once for markets of the same selling region and counts the week that starts on Monday as this week on a Sunday', async () => {
        const log = [];
        const routes = { '/.rest/market': MARKETS, '/angebote': PAGE, ...weekRoutes('2026-49') };
        const r = await fetchPenny({
            markets: '230009,230412',
            fetch: fakeFetch(routes, log),
            delayMs: 0,
            now: new Date('2026-11-29T10:00:00Z'),
        });
        expect(r.markets).to.deep.equal(['230009', '230412']);
        expect(log.every(x => !x.includes('/2026-48/'))).to.equal(true);
        expect(r.current.length).to.be.greaterThan(0);
        expect(r.current[0].aktionsphase).to.equal('inKuerze');
        expect(r.current[0].filiale).to.equal('230009,230412');
        expect(r.next).to.have.length(0);
    });

    it('stops at HTTP 429 and keeps what is known, a market without a region is reported', async () => {
        const routes = {
            '/.rest/market': MARKETS,
            '/angebote': PAGE,
            '/.rest/offers/by-category/2026-49/top-angebote': 429,
        };
        let msg = '';
        await fetchPenny({
            markets: '230009',
            fetch: fakeFetch(routes),
            delayMs: 0,
            now: new Date('2026-11-29T10:00:00Z'),
        }).catch(e => {
            msg = e.message;
        });
        expect(msg).to.contain('HTTP 429');
        const unknown = await fetchPenny({
            markets: '230009,111111',
            fetch: fakeFetch({ '/.rest/market': MARKETS, '/angebote': PAGE, ...weekRoutes('2026-49') }),
            delayMs: 0,
            now: new Date('2026-11-29T10:00:00Z'),
        });
        expect(unknown.markets).to.deep.equal(['230009']);
        expect(unknown.errors[0]).to.contain('111111');
    });

    it('reports a market catalog that cannot be read and a number that is not valid', async () => {
        let msg = '';
        await fetchPenny({ markets: '230009', fetch: fakeFetch({}), delayMs: 0 }).catch(e => {
            msg = e.message;
        });
        expect(msg).to.contain('Market catalog');
        let bad = '';
        await fetchPenny({ markets: 'x', fetch: fakeFetch({}) }).catch(e => {
            bad = e.message;
        });
        expect(bad).to.contain('not valid');
    });
});
