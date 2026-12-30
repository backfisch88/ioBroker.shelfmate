'use strict';

const { expect } = require('chai');
const { groupOf, kindOf, regroup, browse, keyWords, suggestQuery, addQuery, finds } = require('./offerBrowse');
const { readRawOffers, makeMatcher } = require('./offerMatch');
const { Offers } = require('./offers');
const { Inventory } = require('./core');

const raw = list => readRawOffers({ produkte: list });

describe('All offers', () => {
    it('puts the categories of the shops into common groups', () => {
        expect(groupOf(['03_Molkereiprodukte__Fette'], 'LANDLIEBE Haltbare Landmilch').id).to.equal('dairy');
        // a general category of a shop does not decide when the name says more
        expect(groupOf(['Kühlregal'], 'MEGGLE Feine Butter').id).to.equal('dairy');
        expect(groupOf(['Kühlregal'], 'POPP Brotaufstrich').id).to.equal('bakery');
        // pizza stays frozen pizza when the shop files it under bakery
        expect(groupOf(['Backwaren'], 'ORIGINAL WAGNER Piccolinis Salami 1,2 kg').id).to.equal('frozen');
        expect(groupOf(['Backwaren'], 'Steinofenpizza Salami').id).to.equal('frozen');
        expect(groupOf(['Backwaren'], 'Pizzateig').id).to.equal('bakery');
        expect(groupOf(['Tiefkühlung', 'TK Pizza & Baguettes'], 'PIZZ‘AH High Protein Pizza').id).to.equal('frozen');
        expect(groupOf(['Tiefkühlung', 'TK Desserts & Backwaren'], 'ALPENSCHMAUS Kaiserschmarrn 500 g').id).to.equal('frozen');
        // more cases from real offers
        expect(groupOf(['Nächste Woche'], "TEFAL 2 in 1: Toaster/Mini-Ofen »Toast 'n Grill TL6008«").id).to.equal('household');
        expect(groupOf(['Süßigkeiten & salzige Snacks'], 'LORENZ Saltletts, Laugen Cracker 150 g').id).to.equal('sweets');
        expect(groupOf(['Konserven & Fertiggerichte', 'Eintöpfe & Suppen'], 'ERASCO Vegetarischer Eintopf 800 g').id).to.equal('pantry');
        expect(groupOf(['Kühlung'], 'Schweinefilet').id).to.equal('meatFish');
        expect(groupOf(['Milchprodukte & Eier'], 'EHRMANN High Protein Skyr Frucht 150 g').id).to.equal('dairy');
        expect(groupOf(['Küche & Backen'], 'CROFTON Mini-Pfanne, Bratpfanne').id).to.equal('household');
        expect(groupOf(['Unsere Wochenangebote'], 'De Cecco Italienische Pasta oder Pastaspezialitäten').id).to.equal('grains');
        expect(groupOf(['Frühstück'], 'REWE Beste Wahl Butter-Toast').id).to.equal('bakery');
        expect(groupOf(['Frühstück'], 'Jacobs Krönung').id).to.equal('drinks');
        expect(groupOf(['Kühlregal'], 'Irgendein Produkt').id).to.equal('pantry');
        // "Bäckerkrönung" is bread, "Toaster" is no toast
        expect(groupOf(['Weitere Angebote'], 'BÄCKERKRÖNUNG Laugenbuttereck').id).to.equal('bakery');
        expect(groupOf(['Küche'], 'SEVERIN Toaster »AT9371«').id).to.equal('household');
        expect(groupOf(['Kühlung'], 'Henglein Kartoffelnudeln Schupfnudeln').id).to.equal('grains');
        expect(groupOf(['Obst, Gemüse, Pflanzen'], 'Span. Clementinen').id).to.equal('fruitVeg');
        expect(groupOf(['Getränke, Spirituosen'], 'SELTERS Mineralwasser').id).to.equal('drinks');
        expect(groupOf(['Kaffee, Tee, Süßwaren, Knabberartikel'], 'MELITTA Kaffee').id).to.equal('sweets');
        expect(groupOf(['milch-kaese-und-eier'], 'Bergkäse').id).to.equal('dairy');
        expect(groupOf([], 'Etwas ganz anderes').id).to.equal('other');
    });

    it('knows the sections of ALDI (non-food and long-life products)', () => {
        expect(groupOf(['Spielzeug'], 'PLAYTIVE Bausteine').id).to.equal('household');
        expect(groupOf(['Damenmode'], 'CRANE Poncho-Decke').id).to.equal('household');
        expect(groupOf(['Badezimmer'], 'EASY HOME Handtuch').id).to.equal('household');
        expect(groupOf(['Haltbare Produkte'], 'Etwas Besonderes').id).to.equal('pantry');
        expect(groupOf(['Frische-Aktion: Obst & Gemüse'], 'Eisbergsalat').id).to.equal('fruitVeg');
    });

    it('counts the same offer once when the shop lists it with two start days', () => {
        const mk = from => ({
            name: 'CAPRI-SUN Fruchtsaftgetränk',
            beschreibung: '10 x 0,2-l-Packg',
            preisEuro: 2.77,
            gueltigVon: from,
            gueltigBis: '2026-12-05',
            kategorien: ['Getränke, Spirituosen'],
        });
        const r = browse([{ label: 'Kaufland', offers: raw([mk('2026-12-03'), mk('2026-11-30')]) }], '2026-12-05');
        expect(r.offers).to.have.length(1);
        expect(r.offers[0].from).to.equal('2026-11-30');
        expect(r.offers[0].upcoming).to.equal(false);
    });

    it('says which markets have an offer when several markets are chosen', () => {
        const mk = (name, filiale) => ({
            name,
            preisEuro: 1,
            gueltigVon: '2026-12-01',
            gueltigBis: '2026-12-05',
            filiale,
            kategorien: ['Getränke, Spirituosen'],
        });
        const r = browse(
            [
                {
                    label: 'REWE',
                    offers: raw([mk('A', '1,2'), mk('B', '2'), mk('C', '1')]),
                    names: { 1: 'REWE Nord', 2: 'REWE Süd' },
                    marketCount: 2,
                },
                { label: 'HIT', offers: raw([mk('D', '7')]), names: {}, marketCount: 1 },
            ],
            '2026-12-02',
        );
        const by = Object.fromEntries(r.offers.map(o => [o.product, o]));
        expect(by.A.allMarkets).to.equal(true);
        expect(by.B.markets).to.deep.equal(['REWE Süd']);
        expect(by.C.markets).to.deep.equal(['REWE Nord']);
        // one market: nothing to tell apart
        expect(by.D.markets).to.equal(undefined);
        expect(by.D.allMarkets).to.equal(undefined);
    });

    it('marks the offers of the themes of the shops as highlights', () => {
        const mk = (name, cats) => ({
            name,
            preisEuro: 1,
            gueltigVon: '2026-11-23',
            gueltigBis: '2026-11-28',
            kategorien: cats,
        });
        const r = browse(
            [
                {
                    label: 'Kaufland',
                    offers: raw([
                        mk('A', ['Ab Do.: Unsere Knüller', 'Getränke, Spirituosen']),
                        mk('B', ['Unsere Frische-Highlights']),
                        mk('C', ['Kaufland: Hier ist Bio zu Hause']),
                    ]),
                },
                {
                    label: 'REWE',
                    offers: raw([
                        mk('D', ['Highlights der Woche']),
                        mk('E', ['Unsere Wochenangebote', 'Heißgetränke']),
                    ]),
                },
                { label: 'HIT', offers: raw([mk('F', ['HIT App Preise']), mk('G', ['Obst & Gemüse'])]) },
            ],
            '2026-11-22',
        );
        const by = Object.fromEntries(r.offers.map(o => [o.product, o.highlight]));
        expect(by).to.deep.equal({ A: true, B: true, C: false, D: true, E: true, F: true, G: false });
        expect(r.offers.find(o => o.product === 'A').group).to.equal('drinks');
    });

    it('does not take pizza sauce, dough or sticks for frozen pizza, and finds pizza inside a longer word', () => {
        expect(groupOf([], 'Mutti Pizza Sauce').id).to.equal('pantry');
        expect(groupOf([], 'Pizzasoße Tomate').id).to.equal('pantry');
        expect(groupOf([], 'Tante Fanny Frischer Dinkel Pizzateig').id).to.equal('bakery');
        expect(groupOf(['Grundnahrungsmittel'], 'ÜLKER Clip Sesam- oder Pizza-Sticks').id).to.equal('sweets');
        expect(groupOf([], 'Gustavo Gusto Steinofenpizza').id).to.equal('frozen');
        expect(groupOf([], 'Pizza Salami oder Margherita').id).to.equal('frozen');
        expect(groupOf(['Tiefkühl'], 'Pizza Chips Mix').id).to.equal('frozen');
        expect(groupOf([], 'ALLGÄUER Bergkäse').id).to.equal('dairy');
        expect(groupOf([], 'Gemüse-Reispfanne').id).to.equal('fruitVeg');
    });

    it('lists offers of all shops once, without the ones that are over, and marks what starts later', () => {
        const a = raw([
            {
                name: 'Bergkäse',
                preisEuro: 1.99,
                gueltigVon: '2026-11-23',
                gueltigBis: '2026-11-28',
                kategorie: 'Molkereiprodukte',
            },
            { name: 'Alt', preisEuro: 1, gueltigVon: '2026-11-09', gueltigBis: '2026-11-14' },
            { name: 'Bergkäse', preisEuro: 1.99, gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
        ]);
        const b = raw([
            {
                name: 'Milch',
                preisEuro: 0.99,
                gueltigVon: '2026-11-20',
                gueltigBis: '2026-11-28',
                kategorie: 'Getränke',
            },
        ]);
        const r = browse(
            [
                { label: 'Kaufland', offers: a },
                { label: 'PENNY', offers: b },
            ],
            '2026-11-22',
        );
        expect(r.offers.map(o => o.product)).to.deep.equal(['Bergkäse', 'Milch']);
        expect(r.offers[0].upcoming).to.equal(true);
        expect(r.offers[1].upcoming).to.equal(false);
        expect(r.shops).to.deep.equal(['Kaufland', 'PENNY']);
        expect(r.groups.map(g => g.id)).to.include.members(['dairy', 'drinks']);
        expect(new Set(r.offers.map(o => o.id)).size).to.equal(2);
    });

    it('orders the groups like the categories of Bring!', () => {
        const list = raw([
            {
                name: 'Hähnchenbrust',
                kategorien: ['Fleisch'],
                preisEuro: 4,
                gueltigVon: '2026-11-23',
                gueltigBis: '2026-11-28',
            },
            { name: 'Äpfel', kategorien: ['Obst'], preisEuro: 2, gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
            { name: 'Gouda', kategorien: ['Käse'], preisEuro: 2, gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
            {
                name: 'Bier',
                kategorien: ['Getränke'],
                preisEuro: 1,
                gueltigVon: '2026-11-23',
                gueltigBis: '2026-11-28',
            },
        ]);
        const r = browse([{ label: 'REWE', offers: list }], '2026-11-22');
        expect(r.groups.map(g => g.id)).to.deep.equal(['fruitVeg', 'meatFish', 'dairy', 'drinks']);
    });

    it('knows the groups of Bring! that the shops do not name', () => {
        expect(groupOf(['Nudeln und Reis'], 'De Cecco Spaghetti').id).to.equal('grains');
        expect(groupOf([], 'WHISKAS Katzenfutter').id).to.equal('pets');
        expect(groupOf(['Garten'], 'Gartenschere').id).to.equal('garden');
        expect(groupOf(['Drogerie'], 'NIVEA Duschgel').id).to.equal('drugstore');
        expect(groupOf([], 'MELITTA Kaffee').id).to.equal('drinks');
        expect(kindOf('pets', 'Katzenfutter')).to.equal('nonfood');
        expect(kindOf('grains', 'Spaghetti')).to.equal('food');
    });

    it('shows which offers a product search already finds', () => {
        const list = raw([
            { name: 'ALLGÄUER Bergkäse', preisEuro: 1.99, gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
            { name: 'Gouda', preisEuro: 1.49, gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
        ]);
        const r = browse([{ label: 'Kaufland', offers: list }], '2026-11-22', [
            { id: 'p1', fits: makeMatcher({ q: 'bergkäse' }) },
        ]);
        expect(r.offers[0].linked).to.deep.equal(['p1']);
        expect(r.offers[1].linked).to.deep.equal([]);
    });

    it('finds the group and the kind of offers from the data of all shops', () => {
        const kind = (cat, name) => {
            const g = groupOf(cat, name).id;
            return `${g}/${kindOf(g, name, cat)}`;
        };
        // no category at all (Lidl "Store"): the name decides, in doubt food
        expect(kind(['Store'], 'LIVARNO LED-Deckenfluter')).to.equal('household/nonfood');
        expect(kind(['Store'], 'PARKSIDE Werkzeugkoffer')).to.equal('garden/nonfood');
        expect(kind(['Store'], 'Pak Choi')).to.equal('fruitVeg/food');
        expect(kind(['Store'], 'Deluxe Carpaccio')).to.equal('meatFish/food');
        expect(kind(['Store'], 'Sweet Corner Mega Bärchen')).to.equal('sweets/food');
        // clothes, sports and toys
        expect(kind(['Kleidung'], 'UP2FASHION MEN Merino-Pullover, Herren, Schwarz, M')).to.equal('household/nonfood');
        expect(kind(['Kleidung'], 'LICENSED Kleinkinder-Thermostiefel, Frozen, 24')).to.equal('household/nonfood');
        expect(kind(['Sport & Fitness'], 'CRANE Kugelhantel, 10 kg')).to.equal('household/nonfood');
        // the seasonal group stays, the kind comes from the name
        expect(kind(['Weihnachtsgeschenke für Groß und Klein'], 'CALVIN KLEIN Damen-Ledergürtel')).to.equal(
            'season/nonfood',
        );
        expect(kind(['Weihnachtsgeschenke für Groß und Klein'], 'RAVENSBURGER Kugelbahn')).to.equal('household/nonfood');
        expect(kind(['Bonus-Aktionen'], 'Sony Geschenkkarten')).to.equal('household/nonfood');
        // goods that look like food by one word
        expect(kind(['Haushalt'], 'BRITA Wasserfilter-Kanne »Style Essential XL«')).to.equal('household/nonfood');
        expect(kind(['Haushalt'], 'Melitta Kaffeefiltertüten')).to.equal('household/nonfood');
        expect(kind(['Fondue & Raclette'], 'Biskin Reines Pflanzenfett')).to.equal('dairy/food');
        expect(kind(['Kühlung'], 'Lätta Original oder Vitamine')).to.equal('dairy/food');
        expect(kind(['HIT App Preise'], 'Ehrmann Almighurt')).to.equal('dairy/food');
        expect(kind(['Drogerie & Kosmetik'], 'Hipp Hippis Quetschbeutel')).to.equal('pantry/food');
        expect(kind(['Drogerie & Kosmetik'], 'Good Boy Hundesnacks')).to.equal('pets/nonfood');
        expect(kind(['Wohnen & Leben'], 'SodaStream Getränkesirup')).to.equal('drinks/food');
        expect(kind(['xxl-lebensmittel-fuer-alle'], 'ZEWA Ultra Soft Toilettenpapier')).to.equal('drugstore/nonfood');
        expect(kind(['Sparen auf Top-Marken'], 'JACOBS Ganze Bohnen')).to.equal('drinks/food');
        expect(kind(['Unsere Frische-Highlights'], 'Cymbidiengesteck im Glas')).to.equal('other/nonfood');
        expect(kind(['Store'], 'Sweet Corner Lustige Früchtchen saftig')).to.equal('sweets/food');
        // "Drogerie, Tiernahrung" is one category of REWE for both: the name tells them apart
        expect(kind(['Drogerie, Tiernahrung'], 'PERSIL Universal- oder Color-Waschmittel XXL')).to.equal(
            'household/nonfood',
        );
        expect(kind(['Drogerie, Tiernahrung'], 'WHISKAS Katzen-Trockenfutter')).to.equal('pets/nonfood');
        expect(kind(['Drogerie, Tiernahrung'], 'SCHAUMA Shampoo')).to.equal('drugstore/nonfood');
        expect(kind(['Drogerie, Tiernahrung'], 'ACTIVLAB 100 % Whey Premium')).to.equal('pantry/food');
        expect(kind(['Drogerie, Tiernahrung'], 'PAMPERS Pants oder Windeln')).to.equal('drugstore/nonfood');
    });

    it('tells food from other things and takes unclear offers for food', () => {
        expect(kindOf('dairy', 'Gouda')).to.equal('food');
        expect(kindOf('household', 'Batterien')).to.equal('nonfood');
        expect(kindOf('drugstore', 'Shampoo')).to.equal('nonfood');
        expect(kindOf('fruitVeg', 'Blumenkohl')).to.equal('food');
        expect(kindOf('fruitVeg', 'Rosenkohl')).to.equal('food');
        expect(kindOf('fruitVeg', 'Blumenstrauß')).to.equal('nonfood');
        expect(kindOf('fruitVeg', 'Weihnachtsstern')).to.equal('nonfood');
        // a seasonal category does not hide food from the filter "Lebensmittel"
        expect(kindOf('season', 'Weihenstephan Butter oder die Streichzarte', ['Weihnachten'])).to.equal('food');
        expect(kindOf('season', 'Weihnachtsstern', ['Weihnachten'])).to.equal('nonfood');
        expect(kindOf('season', 'Lichterkette', ['Weihnachten'])).to.equal('nonfood');
        expect(kindOf('other', 'Arla Buko Natur', ['Kühlung'])).to.equal('food');
        expect(kindOf('other', 'Lichterkette', [])).to.equal('nonfood');
        // in doubt it is food, so that no food offer is missed
        expect(kindOf('other', 'Etwas ganz anderes', [])).to.equal('food');
        expect(kindOf('season', 'MAGICO Gold', ['Weihnachtsgeschenke'])).to.equal('food');
        for (const name of [
            'GARDENLINE Farn-Mix',
            'GARDENLINE Helleborus in Wolltopf',
            'Hyazinthe gewachst',
            'Kalanchoe in Keramik',
            'Phalaenopsis Multiflora',
            'Philodendron in Keramik',
        ]) {
            expect(kindOf('fruitVeg', name), name).to.equal('nonfood');
        }
        for (const name of ['Kaktusfeige', 'Basilikum im Topf', 'Clementinen']) {
            expect(kindOf('fruitVeg', name), name).to.equal('food');
        }
        expect(kindOf('fruitVeg', 'Yucca', ['Blumen & Pflanzen'])).to.equal('nonfood');
        expect(kindOf('fruitVeg', 'Clementinen', ['Obst, Gemüse, Pflanzen'])).to.equal('food');
        expect(kindOf('other', 'Irgendwas')).to.equal('food');
        expect(kindOf('season', 'Adventskranz')).to.equal('nonfood');
    });

    it('marks a multi-buy offer and shows the count of a bundle', () => {
        const list = raw([
            { name: 'LANDLIEBE Haltbare Landmilch', einheit: 'je 1-l-Packg.', preisEuro: 9.99, mengenangebot: true },
            { name: 'LE RUSTIQUE Camembert', einheit: 'je 250-g-Packg.', preisEuro: 6, aktionsmenge: 3 },
            { name: 'Normal', einheit: 'je 500-g-Packg.', preisEuro: 1 },
        ]);
        expect(list[0].multi).to.equal(true);
        expect(list[0].unit).to.equal('1 l · Mengenangebot');
        expect(list[1].unit).to.equal('3 × 250 g');
        expect(list[1].multi).to.equal(false);
        expect(list[2].unit).to.equal('500 g');
        expect(list[2].multi).to.equal(false);
    });

    it('takes the words of the offer name as search text and checks that it finds the offer', () => {
        expect(keyWords('LANDLIEBE Haltbare Landmilch, 1,5 oder 3,5 % Fett')).to.deep.equal([
            'LANDLIEBE',
            'Haltbare',
            'Landmilch',
        ]);
        expect(suggestQuery({ name: 'LANDLIEBE Haltbare Landmilch, 1,5 oder 3,5 % Fett' })).to.equal(
            'landliebe haltbare landmilch',
        );
        expect(suggestQuery({ name: 'ALLGÄUER Bergkäse 45% Fett i. Tr.' })).to.equal('allgäuer bergkäse');
        expect(suggestQuery({ name: '1,5 %' })).to.equal('');
        expect(finds('bergkase', { name: 'ALLGÄUER Bergkäse', description: '' })).to.equal(true);
    });

    it('adds a search as another way to find the product', () => {
        expect(addQuery('', 'bergkäse')).to.equal('bergkäse');
        expect(addQuery('bergkäse', 'Bergkäse')).to.equal('bergkäse');
        expect(addQuery('bergkäse', 'landliebe milch')).to.equal('bergkäse | landliebe milch');
    });

    it('adds a text next to a regex as another alternative, the regex stays', () => {
        expect(addQuery('regex:/berg/i', 'milch')).to.equal('regex:/berg/i | milch');
        expect(addQuery('regex:/berg/i | milch', 'Milch')).to.equal('regex:/berg/i | milch');
        expect(addQuery('regex:/berg/i | milch', 'käse')).to.equal('regex:/berg/i | milch | käse');
        expect(addQuery('bergkäse', 'regex:/x/i')).to.equal('bergkäse');
    });

    it('lists the offers of the data points and makes the suggestion for the app', async () => {
        const states = {
            'x.offers': JSON.stringify({
                produkte: [
                    { name: 'ALLGÄUER Bergkäse', preisEuro: 1.99, gueltigVon: '2026-11-23', gueltigBis: '2099-11-28' },
                ],
            }),
        };
        const adapter = {
            config: { offersPreview: true, offersPreviewIds: [{ id: 'x.offers', label: 'Kaufland' }] },
            log: { info() {}, warn() {}, debug() {} },
            getForeignStateAsync: async id => (id in states ? { val: states[id], ts: 1, lc: 1 } : null),
            setTimeout: () => 1,
            clearTimeout() {},
        };
        const o = new Offers(adapter, p => p.name);
        const r = await o.list({ p1: { name: 'Bergkäse Aarla', offerRule: { q: 'aarla' } }, p2: { name: 'Kaffee' } });
        expect(r.offers).to.have.length(1);
        expect(r.offers[0].linked).to.deep.equal([]);
        const s = o.suggest({ name: 'ALLGÄUER Bergkäse' }, 'aarla');
        expect(s).to.deep.equal({ q: 'allgäuer bergkäse', result: 'aarla | allgäuer bergkäse' });
    });

    it('gives offer pictures a short id instead of the address, and only for the shop servers', async () => {
        const states = {
            'x.offers': JSON.stringify({
                produkte: [
                    { name: 'A', preisEuro: 1, bild: 'https://cdn.penny.de/dam/a.png?impolicy=penny&imwidth=400' },
                    { name: 'B', preisEuro: 2, bild: 'https://evil.example.com/b.png' },
                    { name: 'C', preisEuro: 3 },
                ],
            }),
        };
        const adapter = {
            config: { offersPreview: true, offersPreviewIds: [{ id: 'x.offers', label: 'PENNY' }] },
            log: { info() {}, warn() {}, debug() {} },
            getForeignStateAsync: async id => (id in states ? { val: states[id], ts: 1, lc: 1 } : null),
            setTimeout: () => 1,
            clearTimeout() {},
        };
        const o = new Offers(adapter, p => p.name);
        const r = await o.list({});
        const by = Object.fromEntries(r.offers.map(x => [x.product, x]));
        expect(by.A.pic).to.match(/^[0-9a-f]{16}$/);
        expect(by.A).to.not.have.property('image');
        expect(by.B.pic).to.equal('');
        expect(by.C.pic).to.equal('');
        expect(o.pictures.get(by.A.pic)).to.contain('cdn.penny.de');
        expect(await o.image('0000000000000000')).to.equal(null);
        o.thumbs = { get: async link => ({ bytes: Buffer.from(link), type: 'jpeg' }) };
        expect((await o.image(by.A.pic)).bytes.toString()).to.contain('cdn.penny.de');
    });

    it('sets the search of a product and keeps its other settings', () => {
        const inv = new Inventory(undefined, 'en');
        const id = inv.handle({
            action: 'saveProduct',
            product: { name: 'Bergkäse Aarla', offerRule: { q: 'aarla', category: 'Käse' } },
        }).productId;
        const r = inv.handle({ action: 'setOfferRule', productId: id, q: 'aarla | allgäuer bergkäse' });
        expect(r.changed).to.deep.equal(['products']);
        expect(inv.data.products[id].offerRule).to.deep.equal({ q: 'aarla | allgäuer bergkäse', category: 'Käse' });
        expect(() => inv.handle({ action: 'setOfferRule', productId: 'nope', q: 'x' })).to.throw('Product not found');
        expect(() => inv.handle({ action: 'setOfferRule', productId: id, q: 'a, b' })).to.throw('No comma');
    });

    it('second look: a weak group takes the group of a word that stands alone in the catalog', () => {
        const r = {
            groups: [{ id: 'pantry', label: 'Zutaten & Gewürze' }],
            offers: [
                { group: 'pantry', kind: 'food', product: 'MEGGLE Feine Butter' },
                { group: 'pantry', kind: 'food', product: 'Buttercroissant' },
                { group: 'drinks', kind: 'food', product: 'Kaffee' },
            ],
        };
        regroup(r, name => (/\bButter\b/.test(name) ? 'dairy' : ''));
        expect(r.offers.map(o => o.group)).to.deep.equal(['dairy', 'pantry', 'drinks']);
        expect(r.groups.map(g => g.id)).to.deep.equal(['dairy', 'pantry', 'drinks']);
    });
});
