'use strict';

const { expect } = require('chai');
const { OfferFetcher, berlinParts } = require('./offerFetch');

const CERT = '-----BEGIN CERTIFICATE-----\nQUJDREVGR0g=\n-----END CERTIFICATE-----\n';
const KEY = '-----BEGIN PRIVATE KEY-----\nSUpLTE1OT1A=\n-----END PRIVATE KEY-----\n';

/**
 * @param {object} config instance settings
 * @returns {object} fake adapter with states in memory
 */
function fakeAdapter(config) {
    const states = new Map();
    const logs = [];
    return {
        namespace: 'shelfmate.0',
        config,
        states,
        logs,
        log: { info: m => logs.push(`info: ${m}`), warn: m => logs.push(`warn: ${m}`), debug() {} },
        setObjectNotExistsAsync: async () => {},
        setStateAsync: async (id, v) => states.set(`shelfmate.0.${id}`, v),
        getStateAsync: async id => (states.has(`shelfmate.0.${id}`) ? { val: states.get(`shelfmate.0.${id}`) } : null),
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: () => 2,
    };
}

const offer = (name, from, until) => ({ id: name, name, gueltigVon: from, gueltigBis: until, bild: 'https://x/y' });

describe('Offer fetching', () => {
    it('reads only the shops that are switched on and set up', () => {
        expect(new OfferFetcher(fakeAdapter({})).shops).to.deep.equal([]);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234' })).shops,
        ).to.deep.equal(['kaufland']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: '' })).shops,
        ).to.deep.equal([]);
        const rewe = { offersFetchRewe: true, offersReweMarket: '123456', offersReweCert: CERT, offersReweKey: KEY };
        expect(new OfferFetcher(fakeAdapter(rewe)).shops).to.deep.equal(['rewe']);
        expect(new OfferFetcher(fakeAdapter({ ...rewe, offersReweKey: '' })).shops).to.deep.equal([]);
        // a file path (the old setting) is not a certificate
        expect(new OfferFetcher(fakeAdapter({ ...rewe, offersReweCert: '/home/pi/c.pem' })).shops).to.deep.equal([]);
        // certificate and key in the one field are enough
        expect(
            new OfferFetcher(fakeAdapter({ ...rewe, offersReweCert: CERT + KEY, offersReweKey: '' })).shops,
        ).to.deep.equal(['rewe']);
    });

    it('gives the data points as sources with the name of the shop', () => {
        const f = new OfferFetcher(fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234' }));
        expect(f.sources().map(s => s.id)).to.deep.equal([
            'shelfmate.0.offers.kaufland.current',
            'shelfmate.0.offers.kaufland.next',
            'shelfmate.0.offers.kaufland.archive',
        ]);
        expect(f.sources()[0].label).to.equal('Kaufland');
    });

    it('saves what Kaufland has and tells that offers changed', async () => {
        const a = fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234' });
        let changed = 0;
        const f = new OfferFetcher(a, () => changed++, {
            fetchKaufland: async () => ({
                today: '2026-11-21',
                current: [offer('A', '2026-11-16', '2026-11-21')],
                next: [offer('Milch', '2026-11-23', '2026-11-28')],
                all: [offer('A', '2026-11-16', '2026-11-21'), offer('Milch', '2026-11-23', '2026-11-28')],
            }),
        });
        expect(await f.read('kaufland')).to.equal(true);
        expect(changed).to.equal(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.kaufland.next')).produkte[0].name).to.equal('Milch');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.kaufland.archive')).produkte).to.have.length(2);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.kaufland.status')).ok).to.equal(true);
    });

    it('keeps the old offers and says why when a read fails', async () => {
        const a = fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234' });
        a.states.set('shelfmate.0.offers.kaufland.current', '{"produkte":[1]}');
        const f = new OfferFetcher(a, null, {
            fetchKaufland: async () => {
                throw new Error('HTTP 503');
            },
        });
        expect(await f.read('kaufland')).to.equal(false);
        expect(a.states.get('shelfmate.0.offers.kaufland.current')).to.equal('{"produkte":[1]}');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.kaufland.status')).text).to.equal('HTTP 503');
        expect(a.logs.some(l => l.startsWith('warn') && l.includes('HTTP 503'))).to.equal(true);
    });

    it('hands the pasted certificate to the reader and does not log it', async () => {
        const a = fakeAdapter({
            offersFetchRewe: true,
            offersReweMarket: '123456',
            offersReweCert: CERT,
            offersReweKey: KEY,
        });
        let got = null;
        const f = new OfferFetcher(a, null, {
            fetchRewe: async o => {
                got = o;
                throw new Error('HTTP 403');
            },
        });
        expect(await f.read('rewe')).to.equal(false);
        expect(got).to.deep.equal({ markets: '123456', cert: CERT, key: KEY });
        const log = a.logs.join('\n');
        expect(log).to.contain('HTTP 403');
        expect(log).to.not.contain('QUJDREVGR0g');
        expect(log).to.not.contain('SUpLTE1OT1A');
    });

    it('reads HIT with the market name and saves the data points', async () => {
        expect(
            new OfferFetcher(
                fakeAdapter({
                    offersFetchHit: true,
                    offersHitMarket: 'langen, https://www.hit.de/maerkte/offenbach/angebote',
                }),
            ).shops,
        ).to.deep.equal(['hit']);
        expect(new OfferFetcher(fakeAdapter({ offersFetchHit: true, offersHitMarket: 'lan!gen' })).shops).to.deep.equal(
            [],
        );
        expect(new OfferFetcher(fakeAdapter({ offersFetchHit: false, offersHitMarket: 'langen' })).shops).to.deep.equal(
            [],
        );
        const a = fakeAdapter({ offersFetchHit: true, offersHitMarket: 'langen' });
        let asked = null;
        const f = new OfferFetcher(a, null, {
            fetchHit: async o => {
                asked = o.markets;
                return {
                    today: '2026-11-24',
                    current: [offer('A', '2026-11-23', '2026-11-28')],
                    next: [],
                    all: [offer('A', '2026-11-23', '2026-11-28')],
                    markets: ['langen'],
                    errors: [],
                };
            },
        });
        expect(f.sources()[0].label).to.equal('HIT');
        expect(await f.read('hit')).to.equal(true);
        expect(asked).to.equal('langen');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.hit.current')).filiale).to.equal('langen');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.hit.archive')).produkte).to.have.length(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.hit.status')).ok).to.equal(true);
    });

    it('saves the names of several chosen markets with the offers and keeps them when the search fails', async () => {
        const a = fakeAdapter({ offersFetchHit: true, offersHitMarket: 'langen,dreieich', offersHitZip: '63303' });
        let names = { langen: 'HIT Langen · Hauptstr. 1', dreieich: 'HIT Dreieich · Ring 2' };
        const read = async () => ({
            today: '2026-11-24',
            current: [offer('A', '2026-11-23', '2026-11-28')],
            next: [],
            all: [offer('A', '2026-11-23', '2026-11-28')],
            markets: ['langen', 'dreieich'],
            errors: [],
        });
        const f = new OfferFetcher(a, null, { fetchHit: read, storeNames: async () => names });
        await f.read('hit');
        const head = JSON.parse(a.states.get('shelfmate.0.offers.hit.current'));
        expect(head.filiale).to.equal('langen,dreieich');
        expect(head.filialeNamen).to.deep.equal(names);
        // the search fails later: the saved names stay
        names = {};
        await f.read('hit');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.hit.current')).filialeNamen).to.deep.equal({
            langen: 'HIT Langen · Hauptstr. 1',
            dreieich: 'HIT Dreieich · Ring 2',
        });
        // one market: no names needed
        const one = fakeAdapter({ offersFetchHit: true, offersHitMarket: 'langen' });
        const g = new OfferFetcher(one, null, { fetchHit: async () => ({ ...(await read()), markets: ['langen'] }) });
        await g.read('hit');
        expect(JSON.parse(one.states.get('shelfmate.0.offers.hit.current')).filialeNamen).to.equal(undefined);
    });

    it('reads ALDI (SÜD and Nord) with the chosen stores and saves the data points', async () => {
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchAldi: true, offersAldiMarket: 'S-B714', offersAldiMarket2: 'N-DE016183' }),
            ).shops,
        ).to.deep.equal(['aldi']);
        expect(new OfferFetcher(fakeAdapter({ offersFetchAldi: true, offersAldiMarket: 'B714' })).shops).to.deep.equal(
            [],
        );
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchAldi: false, offersAldiMarket: 'S-B714' })).shops,
        ).to.deep.equal([]);
        const a = fakeAdapter({ offersFetchAldi: true, offersAldiMarket: 'S-B714', offersAldiMarket2: 'N-DE016183' });
        let asked = null;
        const f = new OfferFetcher(a, null, {
            fetchAldi: async o => {
                asked = o.stores;
                return {
                    today: '2026-11-24',
                    current: [offer('A', '2026-11-23', '2026-11-28')],
                    next: [],
                    all: [offer('A', '2026-11-23', '2026-11-28')],
                    stores: ['S-B714'],
                    errors: ['ALDI Nord: Protection stop'],
                };
            },
        });
        expect(f.sources()[0].label).to.equal('ALDI');
        expect(await f.read('aldi')).to.equal(true);
        expect(asked).to.equal('S-B714,N-DE016183');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.aldi.current')).filiale).to.equal('S-B714');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.aldi.archive')).produkte).to.have.length(1);
        const status = JSON.parse(a.states.get('shelfmate.0.offers.aldi.status'));
        expect(status.ok).to.equal(true);
        expect(status.text || JSON.stringify(status)).to.contain('Protection stop');
    });

    it('reads PENNY with one or more markets and saves the data points', async () => {
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchPenny: true, offersPennyMarket: '230009, 230412' })).shops,
        ).to.deep.equal(['penny']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchPenny: true, offersPennyMarket: '230009, x' })).shops,
        ).to.deep.equal([]);
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchPenny: true, offersPennyMarket: '', offersPennyMarket3: '230009' }),
            ).shops,
        ).to.deep.equal(['penny']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchPenny: false, offersPennyMarket: '230009' })).shops,
        ).to.deep.equal([]);
        const a = fakeAdapter({ offersFetchPenny: true, offersPennyMarket: '230009', offersPennyMarket2: '230412' });
        let asked = null;
        const f = new OfferFetcher(a, null, {
            fetchPenny: async o => {
                asked = o.markets;
                return {
                    today: '2026-11-24',
                    current: [offer('A', '2026-11-23', '2026-11-28')],
                    next: [],
                    all: [offer('A', '2026-11-23', '2026-11-28')],
                    markets: ['230009'],
                    errors: ['230412 2026-48: HTTP 404'],
                };
            },
        });
        expect(f.sources()[0].label).to.equal('PENNY');
        expect(await f.read('penny')).to.equal(true);
        expect(asked).to.equal('230009,230412');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.penny.current')).produkte).to.have.length(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.penny.current')).filiale).to.equal('230009');
        const status = JSON.parse(a.states.get('shelfmate.0.offers.penny.status'));
        expect(status.ok).to.equal(true);
        expect(status.text).to.contain('230412 2026-48: HTTP 404');
    });

    it('reads Lidl with one or more stores and saves the data points', async () => {
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchLidl: true, offersLidlStore: 'DE1234, DE5678' })).shops,
        ).to.deep.equal(['lidl']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchLidl: true, offersLidlStore: 'DE1234, x' })).shops,
        ).to.deep.equal([]);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchLidl: true, offersLidlStore: '', offersLidlStore2: 'DE1234' }))
                .shops,
        ).to.deep.equal(['lidl']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchLidl: false, offersLidlStore: 'DE1234' })).shops,
        ).to.deep.equal([]);
        const a = fakeAdapter({ offersFetchLidl: true, offersLidlStore: 'DE1234,DE5678' });
        let changed = 0;
        let asked = null;
        const f = new OfferFetcher(a, () => changed++, {
            fetchLidl: async o => {
                asked = o.stores;
                return {
                    today: '2026-11-21',
                    current: [offer('A', '2026-11-19', '2026-11-21')],
                    next: [],
                    all: [offer('A', '2026-11-19', '2026-11-21')],
                    stores: ['DE1234'],
                    errors: ['DE5678: HTTP 404'],
                };
            },
        });
        expect(f.sources().map(s => s.id)).to.include('shelfmate.0.offers.lidl.archive');
        expect(f.sources()[0].label).to.equal('Lidl');
        expect(await f.read('lidl')).to.equal(true);
        expect(asked).to.equal('DE1234,DE5678');
        expect(changed).to.equal(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.lidl.current')).produkte).to.have.length(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.lidl.archive')).produkte[0].bild).to.equal('https://x/y');
        const status = JSON.parse(a.states.get('shelfmate.0.offers.lidl.status'));
        expect(status.ok).to.equal(true);
        expect(status.text).to.contain('DE5678: HTTP 404');
        expect(a.logs.some(l => l.startsWith('warn') && l.includes('DE5678'))).to.equal(true);
    });

    it('reads EDEKA with one or more markets and saves the data points', async () => {
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchEdeka: true, offersEdekaMarket: '54321, 67890' })).shops,
        ).to.deep.equal(['edeka']);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchEdeka: true, offersEdekaMarket: '54321, x' })).shops,
        ).to.deep.equal([]);
        const rewe3 = {
            offersFetchRewe: true,
            offersReweMarket: '',
            offersReweMarket2: '123456',
            offersReweCert: CERT,
            offersReweKey: KEY,
        };
        expect(new OfferFetcher(fakeAdapter(rewe3)).shops).to.deep.equal(['rewe']);
        expect(new OfferFetcher(fakeAdapter({ ...rewe3, offersReweMarket3: 'x' })).shops).to.deep.equal([]);
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: '', offersKauflandStore3: 'DE1234' }),
            ).shops,
        ).to.deep.equal(['kaufland']);
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234', offersKauflandStore2: 'x' }),
            ).shops,
        ).to.deep.equal([]);
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchEdeka: true, offersEdekaMarket: '', offersEdekaMarket2: '54321' }),
            ).shops,
        ).to.deep.equal(['edeka']);
        expect(
            new OfferFetcher(
                fakeAdapter({ offersFetchEdeka: true, offersEdekaMarket: '54321', offersEdekaMarket2: 'x' }),
            ).shops,
        ).to.deep.equal([]);
        expect(
            new OfferFetcher(fakeAdapter({ offersFetchEdeka: false, offersEdekaMarket: '54321' })).shops,
        ).to.deep.equal([]);
        const a = fakeAdapter({ offersFetchEdeka: true, offersEdekaMarket: '54321' });
        let asked = null;
        const f = new OfferFetcher(a, null, {
            fetchEdeka: async o => {
                asked = o.markets;
                return {
                    today: '2026-11-21',
                    current: [offer('A', '', '2026-11-21')],
                    next: [],
                    all: [offer('A', '', '2026-11-21')],
                    markets: ['54321'],
                    errors: [],
                };
            },
        });
        expect(f.sources()[0]).to.deep.equal({ id: 'shelfmate.0.offers.edeka.current', label: 'EDEKA' });
        expect(await f.read('edeka')).to.equal(true);
        expect(asked).to.equal('54321');
        expect(JSON.parse(a.states.get('shelfmate.0.offers.edeka.current')).produkte).to.have.length(1);
        expect(JSON.parse(a.states.get('shelfmate.0.offers.edeka.status')).ok).to.equal(true);
    });

    it('reads Lidl on Sundays and Mondays more often', async () => {
        const a = fakeAdapter({ offersFetchLidl: true, offersLidlStore: 'DE1234' });
        let n = 0;
        const f = new OfferFetcher(a, null, {
            fetchLidl: async () => {
                n++;
                return { today: '2026-11-22', current: [], next: [], all: [], stores: ['DE1234'], errors: [] };
            },
        });
        f.minute = 0;
        // Sunday 2026-11-22: 08, 12 and 18 o'clock in Germany (07:00, 11:00 and 17:00 UTC)
        await f.tick(new Date('2026-11-22T07:01:00Z'));
        await f.tick(new Date('2026-11-22T11:01:00Z'));
        await f.tick(new Date('2026-11-22T17:01:00Z'));
        expect(n).to.equal(3);
        // Tuesday: only once
        await f.tick(new Date('2026-11-24T07:01:00Z'));
        await f.tick(new Date('2026-11-24T11:01:00Z'));
        expect(n).to.equal(4);
    });

    it('reads at the time of the slot, once, with the minute of the installation', async () => {
        const a = fakeAdapter({ offersFetchKaufland: true, offersKauflandStore: 'DE1234' });
        let n = 0;
        const f = new OfferFetcher(a, null, {
            fetchKaufland: async () => {
                n++;
                return { today: '2026-11-21', current: [], next: [], all: [] };
            },
        });
        f.minute = 10;
        // 08:05 Germany (07:05 UTC in November): too early
        await f.tick(new Date('2026-11-21T07:05:00Z'));
        expect(n).to.equal(0);
        await f.tick(new Date('2026-11-21T07:12:00Z'));
        await f.tick(new Date('2026-11-21T07:13:00Z'));
        expect(n).to.equal(1);
        await f.tick(new Date('2026-11-22T07:12:00Z'));
        expect(n).to.equal(2);
    });

    it('knows the time in Germany', () => {
        const t = berlinParts(new Date('2026-07-05T05:30:00Z'));
        expect(t).to.deep.equal({ day: '2026-07-05', weekday: 0, hour: 7, minute: 30 });
    });

    describe('REWE source', () => {
        const base = { offersFetchRewe: true, offersReweMarket: '240733', offersReweZip: '63329' };
        const withCert = { ...base, offersReweCert: CERT, offersReweKey: KEY };
        const day = require('./shopKaufland').berlinDay();
        const week = produkte => ({ von: '2026-11-23', bis: '2026-11-28', verfuegbar: true, produkte });
        const certOffer = (name, price) => ({
            id: name,
            name,
            preisEuro: price,
            gueltigVon: day,
            gueltigBis: '2099-01-01',
        });
        const pickOffer = (name, price) => ({
            id: name,
            shopId: name,
            name,
            preisEuro: price,
            gueltigVon: '',
            gueltigBis: '2099-01-01',
            quelle: 'rewe-pickup',
        });
        const certReader = produkte => async () => ({
            today: day,
            weeks: { current: week(produkte), next: week([]), past: week([]) },
            fresh: [week(produkte)],
            errors: [],
            markets: ['240733'],
        });
        const pickReader = (offers, calls) => async o => {
            calls.push(o);
            return {
                today: day,
                offers,
                meta: { stand: day, markt: o.market, plz: o.postcode, anzahl: offers.length },
            };
        };

        it('needs what the chosen source needs', () => {
            const shops = c => new OfferFetcher(fakeAdapter(c)).shops;
            // certificate is the default, as it was before the choice existed
            expect(shops(withCert)).to.deep.equal(['rewe']);
            expect(shops({ ...base })).to.deep.equal([]);
            expect(shops({ ...base, offersReweMode: 'pickup' })).to.deep.equal(['rewe']);
            expect(shops({ ...base, offersReweMode: 'pickup', offersReweZip: '' })).to.deep.equal([]);
            expect(shops({ ...withCert, offersReweMode: 'both' })).to.deep.equal(['rewe']);
            expect(shops({ ...base, offersReweMode: 'both' })).to.deep.equal([]);
            expect(shops({ ...withCert, offersReweMode: 'both', offersReweZip: '' })).to.deep.equal([]);
            expect(shops({ ...withCert, offersReweMode: 'nonsense', offersReweZip: '' })).to.deep.equal(['rewe']);
        });

        it('pickup only: reads the shop without certificate and reads it once a day', async () => {
            const a = fakeAdapter({ ...base, offersReweMode: 'pickup' });
            const calls = [];
            let certCalls = 0;
            const f = new OfferFetcher(a, null, {
                fetchRewe: async () => {
                    certCalls++;
                },
                fetchPickup: pickReader([pickOffer('Gurke', 0.59)], calls),
            });
            expect(await f.read('rewe')).to.equal(true);
            expect(await f.read('rewe')).to.equal(true);
            expect(certCalls).to.equal(0);
            // the second read of the day uses what was saved
            expect(calls).to.have.length(1);
            expect(calls[0]).to.deep.include({ market: '240733', postcode: '63329' });
            const cur = JSON.parse(a.states.get('shelfmate.0.offers.rewe.current'));
            expect(cur.produkte.map(p => p.name)).to.deep.equal(['Gurke']);
            expect(cur.pickup.markt).to.equal('240733');
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.next')).produkte).to.deep.equal([]);
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.status')).text).to.contain('pickup shop');
        });

        it('pickup only: a failed read keeps the old offers and says why', async () => {
            const a = fakeAdapter({ ...base, offersReweMode: 'pickup' });
            a.states.set('shelfmate.0.offers.rewe.current', JSON.stringify(week([pickOffer('Alt', 1)])));
            const f = new OfferFetcher(a, null, {
                fetchPickup: async () => {
                    throw Object.assign(new Error('page 2: HTTP 429'), { cooldownMs: 900000 });
                },
            });
            expect(await f.read('rewe')).to.equal(false);
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.current')).produkte[0].name).to.equal('Alt');
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.status')).ok).to.equal(false);
            // the shop is left alone afterwards
            let asked = 0;
            f.deps.fetchPickup = async () => {
                asked++;
            };
            await f.read('rewe');
            expect(asked).to.equal(0);
        });

        it('both: the certificate stays as it is, the shop only adds offers', async () => {
            const a = fakeAdapter({ ...withCert, offersReweMode: 'both' });
            const f = new OfferFetcher(a, null, {
                fetchRewe: certReader([certOffer('Salatgurke', 0.75), certOffer('Milch', 1.09)]),
                fetchPickup: pickReader([pickOffer('Salatgurke', 0.59), pickOffer('Eisbergsalat', 0.75)], []),
            });
            expect(await f.read('rewe')).to.equal(true);
            const cur = JSON.parse(a.states.get('shelfmate.0.offers.rewe.current'));
            expect(cur.produkte.map(p => [p.name, p.preisEuro])).to.deep.equal([
                ['Salatgurke', 0.75],
                ['Milch', 1.09],
                ['Eisbergsalat', 0.75],
            ]);
            expect(cur.produkte[0].pickupPreisEuro).to.equal(0.59);
            expect(cur.pickup).to.include({ ergaenzt: 1, doppelt: 1 });
            // the pickup offers do not go to the archive when the certificate is read too
            expect(
                JSON.parse(a.states.get('shelfmate.0.offers.rewe.archive')).produkte.map(p => p.name),
            ).to.not.include('Eisbergsalat');
        });

        it('both: when the shop fails the certificate is still saved, the last shop offers stay', async () => {
            const a = fakeAdapter({ ...withCert, offersReweMode: 'both' });
            const old = week([pickOffer('Alt', 1)]);
            old.pickup = { stand: '2000-01-01', markt: '240733', plz: '63329' };
            a.states.set('shelfmate.0.offers.rewe.current', JSON.stringify(old));
            const f = new OfferFetcher(a, null, {
                fetchRewe: certReader([certOffer('Milch', 1.09)]),
                fetchPickup: async () => {
                    throw new Error('page 1: HTTP 500');
                },
            });
            expect(await f.read('rewe')).to.equal(true);
            const cur = JSON.parse(a.states.get('shelfmate.0.offers.rewe.current'));
            expect(cur.produkte.map(p => p.name)).to.deep.equal(['Milch', 'Alt']);
            const status = JSON.parse(a.states.get('shelfmate.0.offers.rewe.status'));
            expect(status.ok).to.equal(true);
            expect(status.text).to.contain('HTTP 500');
        });

        it('both: when the certificate fails the last certificate offers stay and the shop is added', async () => {
            const a = fakeAdapter({ ...withCert, offersReweMode: 'both' });
            a.states.set(
                'shelfmate.0.offers.rewe.current',
                JSON.stringify(week([certOffer('Milch', 1.09), pickOffer('Alt', 1)])),
            );
            const f = new OfferFetcher(a, null, {
                fetchRewe: async () => {
                    throw new Error('HTTP 403');
                },
                fetchPickup: pickReader([pickOffer('Neu', 2)], []),
            });
            expect(await f.read('rewe')).to.equal(true);
            const cur = JSON.parse(a.states.get('shelfmate.0.offers.rewe.current'));
            expect(cur.produkte.map(p => p.name)).to.deep.equal(['Milch', 'Neu']);
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.status')).text).to.contain('certificate: HTTP 403');
        });

        it('certificate only: the shop is never asked and old pickup offers are dropped', async () => {
            const a = fakeAdapter({ ...withCert, offersReweMode: 'certificate' });
            a.states.set('shelfmate.0.offers.rewe.current', JSON.stringify(week([pickOffer('Alt', 1)])));
            let asked = 0;
            const f = new OfferFetcher(a, null, {
                fetchRewe: certReader([certOffer('Milch', 1.09)]),
                fetchPickup: async () => {
                    asked++;
                },
            });
            expect(await f.read('rewe')).to.equal(true);
            expect(asked).to.equal(0);
            expect(JSON.parse(a.states.get('shelfmate.0.offers.rewe.current')).produkte.map(p => p.name)).to.deep.equal(
                ['Milch'],
            );
        });
    });

    describe('pause between requests', () => {
        it('uses the timer of the adapter and ends with an error when the adapter stops', async () => {
            const a = fakeAdapter({});
            const timers = new Map();
            a.setTimeout = (fn, ms) => {
                timers.set(timers.size + 1, { fn, ms });
                return timers.size;
            };
            const cleared = [];
            a.clearTimeout = h => cleared.push(h);
            const f = new OfferFetcher(a);
            const done = f.sleep(1500);
            expect(timers.get(1).ms).to.equal(1500);
            timers.get(1).fn();
            await done;
            const pending = f.sleep(1500);
            f.stop();
            let error = '';
            await pending.catch(e => {
                error = e.message;
            });
            expect(error).to.equal('Adapter stopped');
            expect(cleared).to.deep.equal([2]);
            // after stop no new pause starts
            await f.sleep(10).catch(e => {
                error = `again: ${e.message}`;
            });
            expect(error).to.equal('again: Adapter stopped');
        });
    });
});
