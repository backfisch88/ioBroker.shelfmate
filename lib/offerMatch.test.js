'use strict';

const { expect } = require('chai');
const {
    packSize,
    readRawOffers,
    previewMatches,
    matchOffers,
    parseExpression,
    compileRegex,
    makeMatcher,
} = require('./offerMatch');
const { matchesPlan } = require('./offerSyntax');

const rewe = {
    produkte: [
        {
            name: 'Barilla Spaghetti',
            beschreibung: 'je 500-g-Pckg.',
            preisEuro: 0.88,
            gueltigVon: '2026-11-16',
            gueltigBis: '2026-11-21',
            kategorien: ['Top-Angebote', 'Nudeln und Reis'],
        },
        {
            name: 'H-Milch 1,5 %',
            beschreibung: 'je 1-l-Pckg.',
            preisEuro: 0.99,
            gueltigBis: '2026-11-21',
            kategorien: ['Milch'],
        },
        { name: 'Schoko Milch', beschreibung: 'Kakao', preisEuro: 1.29, kategorien: ['Milch'] },
        { name: 'Grana Padano', beschreibung: 'gerieben, je 100 g', preisEuro: 2.49, kategorien: ['Käse'] },
        { name: 'Grana Padano Stück', beschreibung: 'am Stück', preisEuro: 2.99, kategorien: ['Käse'] },
    ],
};
const kaufland = {
    produkte: [
        {
            name: 'Aufschnitt Mix',
            beschreibung: '',
            einheit: 'je 150 g',
            kategorie: 'Fleisch, Geflügel, Wurst',
            preisEuro: 1.99,
            rabattProzent: 20,
            gueltigVon: '2026-11-16',
            gueltigBis: '2026-11-21',
        },
    ],
};
const sources = () => [
    { label: 'REWE aktuell', offers: readRawOffers(rewe) },
    { label: 'Kaufland aktuell', offers: readRawOffers(kaufland) },
];

describe('offers that start late', () => {
    const o = (name, from) => ({ name, description: '', categories: [], price: 1, from, until: '2026-11-21' });

    it('marks an offer that starts after the others of the same end', () => {
        const offers = [
            o('Barilla Pasta', '2026-11-16'),
            o('Barilla Classic', '2026-11-19'),
            o('Butter', '2026-11-16'),
        ];
        const r = matchOffers({ q: 'barilla' }, [{ label: 'a', offers }], '2026-11-20');
        expect(r.current.map(h => [h.product, h.late])).to.deep.equal([
            ['Barilla Pasta', false],
            ['Barilla Classic', true],
        ]);
    });

    it('marks nothing when all offers of the data point start together', () => {
        const offers = [o('Barilla Pasta', '2026-11-16'), o('Butter', '2026-11-16')];
        expect(matchOffers({ q: 'barilla' }, [{ label: 'a', offers }], '2026-11-20').current[0].late).to.equal(false);
    });
});

describe('same offer in several data points', () => {
    const offer = {
        name: 'Yayla Sucuk',
        description: 'Knoblauchwurst, je 250-g-Pckg.',
        categories: [],
        price: 3.29,
        from: '2026-11-16',
        until: '2026-11-21',
    };
    const two = [
        { label: 'a', offers: [offer] },
        { label: 'b', offers: [{ ...offer }] },
    ];

    it('counts once in the preview', () => {
        const r = previewMatches({ q: 'sucuk' }, two);
        expect(r.total).to.equal(1);
        expect(r.hits).to.have.length(1);
        expect(r.hits[0].label).to.equal('a');
    });

    it('keeps offers with other price or dates', () => {
        const other = [two[0], { label: 'b', offers: [{ ...offer, until: '2026-11-14' }] }];
        expect(previewMatches({ q: 'sucuk' }, other).total).to.equal(2);
    });

    it('counts once in the offers of the product', () => {
        const r = matchOffers({ q: 'sucuk' }, two, '2026-11-20');
        expect(r.current).to.have.length(1);
    });

    it('names the markets that have the offer when several markets are chosen', () => {
        const mk = (name, markets) => ({ ...offer, name, markets });
        const names = { 1: 'REWE Nord', 2: 'REWE Süd' };
        const src = [
            { label: 'REWE', names, marketCount: 2, offers: [mk('Sucuk A', ['1', '2']), mk('Sucuk B', ['2'])] },
        ];
        const r = matchOffers({ q: 'sucuk' }, src, '2026-11-20');
        const by = Object.fromEntries(r.current.map(h => [h.product, h]));
        expect(by['Sucuk A'].allMarkets).to.equal(true);
        expect(by['Sucuk B'].markets).to.deep.equal(['REWE Süd']);
        // one market chosen: nothing to tell apart
        const one = matchOffers({ q: 'sucuk' }, [{ ...src[0], marketCount: 1 }], '2026-11-20');
        expect(one.current.every(h => !h.markets.length && !h.allMarkets)).to.equal(true);
    });
});

describe('preview of the offer search', () => {
    it('reads both formats and tolerates broken data', () => {
        expect(readRawOffers(rewe)).to.have.length(5);
        expect(readRawOffers(kaufland)[0]).to.include({ unit: '150 g', discount: 20 });
        expect(readRawOffers(kaufland)[0].categories).to.eql(['Fleisch, Geflügel, Wurst']);
        expect(readRawOffers('{kaputt')).to.eql([]);
        expect(readRawOffers({ produkte: [null, {}, { name: '' }] })).to.eql([]);
    });

    it('finds names, ignores case, umlauts and the German sharp s', () => {
        const r = previewMatches({ q: 'barilla|nudeln' }, sources());
        expect(r.ok).to.equal(true);
        expect(r.total).to.equal(1);
        expect(r.hits[0]).to.include({
            label: 'REWE aktuell',
            product: 'Barilla Spaghetti',
            price: 0.88,
            until: '2026-11-21',
        });
        expect(
            previewMatches({ q: 'KÄSE' }, [{ label: 'x', offers: [{ name: 'Käse', description: '', categories: [] }] }])
                .total,
        ).to.equal(1);
        expect(
            previewMatches({ q: 'kase' }, [{ label: 'x', offers: [{ name: 'Käse', description: '', categories: [] }] }])
                .total,
        ).to.equal(1);
    });

    it('searches the names in the name only, exclusions in name and description', () => {
        expect(previewMatches({ q: 'kakao' }, sources()).total).to.equal(0);
        expect(previewMatches({ q: 'milch' }, sources()).total).to.equal(2);
        expect(previewMatches({ q: 'milch !!kakao' }, sources()).total).to.equal(1);
        expect(previewMatches({ q: 'milch !!"schoko milch"' }, sources()).total).to.equal(1);
    });

    it('needs the words in double brackets in the description', () => {
        expect(previewMatches({ q: 'Grana Padano ((Stück)) !!gerieben' }, sources()).total).to.equal(1);
        expect(previewMatches({ q: 'Grana Padano ((am Stück))' }, sources()).hits[0].product).to.equal(
            'Grana Padano Stück',
        );
    });

    it('filters by a part of the category', () => {
        expect(previewMatches({ q: 'aufschnitt', category: 'wurst' }, sources()).total).to.equal(1);
        expect(previewMatches({ q: 'aufschnitt', category: 'kuehl' }, sources()).total).to.equal(0);
        expect(previewMatches({ q: 'milch', category: 'Milch' }, sources()).total).to.equal(2);
    });

    it('works with regex, always case insensitive, searched in name and description', () => {
        expect(previewMatches({ q: 'regex:/\\bh[- ]?milch\\b/' }, sources()).total).to.equal(1);
        expect(previewMatches({ q: 'regex:/je 1-l/i' }, sources()).total).to.equal(1);
        expect(previewMatches({ q: 'regex:/(spaghetti|penne)/i', category: 'nudeln' }, sources()).total).to.equal(1);
    });

    it('reports a bad search instead of throwing', () => {
        expect(previewMatches({ q: 'regex:/(/i' }, sources())).to.include({ ok: false });
        expect(previewMatches({ q: 'regex:/a/g' }, sources()).error).to.contain('flags');
        expect(previewMatches({ q: 'regex:/' + 'a'.repeat(501) + '/' }, sources()).error).to.contain('500');
        expect(previewMatches({ q: '!!nur' }, sources())).to.include({ ok: false });
    });

    it('gives an empty result for an empty search and counts what it looked at', () => {
        const r = previewMatches({ q: '  ' }, sources());
        expect(r).to.include({ ok: true, total: 0, scanned: 6 });
    });

    it('shows at most 12 hits but counts all', () => {
        const many = {
            label: 'x',
            offers: readRawOffers({ produkte: Array.from({ length: 30 }, (_, i) => ({ name: `Nudeln ${i}` })) }),
        };
        const r = previewMatches({ q: 'nudeln' }, [many]);
        expect(r.total).to.equal(30);
        expect(r.hits).to.have.length(12);
    });

    it('lists running and coming offers first and the ended ones last, even when more than 12 match', () => {
        const old = Array.from({ length: 14 }, (_, i) => ({
            name: `Nudeln alt ${i}`,
            gueltigVon: '2026-11-09',
            gueltigBis: `2026-11-${String(10 + (i % 5)).padStart(2, '0')}`,
        }));
        const live = [
            { name: 'Nudeln neu', gueltigVon: '2026-11-23', gueltigBis: '2026-11-28' },
            { name: 'Nudeln jetzt', gueltigVon: '2026-11-16', gueltigBis: '2026-11-22' },
        ];
        const src = [{ label: 'x', offers: readRawOffers({ produkte: [...old, ...live] }) }];
        const r = previewMatches({ q: 'nudeln' }, src, '2026-11-22');
        expect(r.total).to.equal(16);
        expect(r.hits.slice(0, 2).map(h => h.product)).to.deep.equal(['Nudeln neu', 'Nudeln jetzt']);
        // the ended ones: the most recent first
        expect(r.hits[2].until >= r.hits[3].until).to.equal(true);
    });

    it('splits the expression like the scripts', () => {
        expect(parseExpression('A B|C && D !!e ((f g)) [[h i]]')).to.eql({
            alternatives: [
                ['a', 'b'],
                ['c', 'd'],
            ],
            negatives: ['e'],
            anywhere: ['f g'],
            inDescription: ['h i'],
        });
        expect(parseExpression('A || B').alternatives).to.eql([['a'], ['b']]);
        expect(compileRegex('Milch')).to.equal(null);
        expect(matchesPlan(parseExpression('x'), { name: 'x', description: '', both: 'x ' })).to.equal(true);
    });

    describe('and (space or &&)', () => {
        it('finds offers that have all words in the name, in any order', () => {
            const r = previewMatches({ q: 'Spaghetti Barilla' }, sources());
            expect(r.total).to.equal(1);
            expect(r.hits[0].product).to.equal('Barilla Spaghetti');
            expect(previewMatches({ q: 'Barilla && Spaghetti' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: 'Barilla Aufschnitt' }, sources()).total).to.equal(0);
        });
        it('looks for the words in the name only', () => {
            expect(previewMatches({ q: 'Barilla Pckg' }, sources()).total).to.equal(0);
            expect(previewMatches({ q: 'Padano gerieben' }, sources()).total).to.equal(0);
        });
        it('combines with or and works with the category', () => {
            expect(previewMatches({ q: 'Barilla Spaghetti | Grana' }, sources()).total).to.equal(3);
            expect(previewMatches({ q: 'Grana Stück', category: 'Käse' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: 'Milch || Grana' }, sources()).total).to.equal(4);
        });
    });

    describe('must-have terms', () => {
        it('((x)) is searched in name and description', () => {
            expect(previewMatches({ q: 'Grana ((gerieben))' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: 'Grana ((padano))' }, sources()).total).to.equal(2);
        });
        it('[[x]] is searched in the description only', () => {
            expect(previewMatches({ q: 'Grana [[gerieben]]' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: 'Grana [[padano]]' }, sources()).total).to.equal(0);
        });
        it('a search can consist of must-have terms only', () => {
            expect(previewMatches({ q: '((Grana)) ((gerieben))' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: '[[je 500 g]]' }, sources()).total).to.equal(1);
            expect(previewMatches({ q: '((milch)) ((kakao))' }, sources()).total).to.equal(1);
        });
        it('exclusions work everywhere', () => {
            expect(previewMatches({ q: '((Grana)) !!gerieben' }, sources()).total).to.equal(1);
        });
    });
});

describe('Search by pack size', () => {
    const offer = extra =>
        readRawOffers({
            produkte: [
                {
                    name: 'De Cecco Pasta',
                    preisEuro: 2.49,
                    gueltigVon: '2026-11-16',
                    gueltigBis: '2026-11-21',
                    ...extra,
                },
            ],
        });
    const hits = (q, extra) => previewMatches({ q }, [{ label: 'x', offers: offer(extra) }]).total;

    it('finds the size of Kaufland in the unit', () => {
        expect(hits('De Cecco ((je 500 g))', { beschreibung: 'versch. Sorten', einheit: 'je 500-g-Packg.' })).to.equal(
            1,
        );
        expect(hits('De Cecco ((je 500 g))', { beschreibung: 'versch. Sorten', einheit: 'je 250-g-Packg.' })).to.equal(
            0,
        );
    });

    it('finds the size of REWE in the description', () => {
        expect(
            hits('De Cecco ((je 500 g))', { beschreibung: 'versch. Ausformungen, je 500-g-Pckg. (1 kg = 4,98 €)' }),
        ).to.equal(1);
        expect(hits('De Cecco ((je 500 g))', { beschreibung: 'je 1500-g-Pckg.' })).to.equal(0);
    });
});

describe('Pack size', () => {
    it('reads the size of REWE from the description', () => {
        expect(packSize('', 'vom Rind und Schwein, je 250-g-Pckg. (1 kg = 9,96 €)')).to.equal('250 g');
        expect(packSize('', 'Natur, je 195-g-Pckg. (1 kg = 5,69 €)')).to.equal('195 g');
        expect(packSize('', 'ungarisch, je 100-g-Btl. (1 kg = 11,90 €)')).to.equal('100 g');
        expect(packSize('', 'je 1,5-l-Fl. (1 l = 0,99 €)')).to.equal('1,5 l');
    });

    it('reads the size of Kaufland from the unit', () => {
        expect(packSize('je 500-g-Packg.', 'vom Schwein und Rind, gekühlt')).to.equal('500 g');
    });

    it('keeps other units short and is empty without a size', () => {
        expect(packSize('je 6er-Pack', '')).to.equal('6er-Pack');
        expect(packSize('', 'Natur, 1 kg = 5,69')).to.equal('');
        expect(packSize('', '')).to.equal('');
        expect(packSize('je', '')).to.equal('');
    });

    it('is part of the offer', () => {
        const o = readRawOffers({
            produkte: [{ name: 'Hack', beschreibung: 'je 250-g-Pckg. (1 kg = 9,96 €)', preisEuro: 2.49 }],
        })[0];
        expect(o.unit).to.equal('250 g');
    });
});

describe('REWE bonus', () => {
    const raw = extra =>
        readRawOffers({
            produkte: [{ name: 'Philadelphia', gueltigVon: '2026-11-16', gueltigBis: '2026-11-21', ...extra }],
        })[0];

    it('keeps the cashier price and the bonus credit apart', () => {
        const o = raw({ preisEuro: 1.11, bonusEuro: 0.1, preisNachBonusRechnerisch: 1.01 });
        expect([o.price, o.bonus]).to.deep.equal([1.11, 0.1]);
    });

    it('falls back to the calculated bonus (percent bonus)', () => {
        expect(raw({ preisEuro: 1.19, bonusEuro: null, bonusEuroRechnerisch: 0.12 }).bonus).to.equal(0.12);
    });

    it('has no bonus without a credit', () => {
        expect(raw({ preisEuro: 1.11 }).bonus).to.equal(null);
        expect(raw({ preisEuro: 1.11, bonusEuro: 0 }).bonus).to.equal(null);
    });
});

describe('Card price', () => {
    const raw = extra =>
        readRawOffers({
            produkte: [{ name: 'LANDLIEBE Joghurt', gueltigVon: '2026-11-19', gueltigBis: '2026-11-21', ...extra }],
        })[0];

    it('keeps the normal price and the card price', () => {
        const o = raw({ preisEuro: 1.11, xtraPreisEuro: 0.99 });
        expect([o.price, o.card, o.cardOnly]).to.deep.equal([1.11, 0.99, false]);
    });

    it('uses the card price when there is no other price', () => {
        const o = raw({ preisEuro: null, xtraPreisEuro: 0.99, preisNurMitXtra: true });
        expect([o.price, o.card, o.cardOnly]).to.deep.equal([0.99, null, true]);
    });

    it('ignores a card price that is not lower', () => {
        expect(raw({ preisEuro: 1.11, xtraPreisEuro: 1.5 }).card).to.equal(null);
    });

    it('sorts by the lowest price a customer can get', () => {
        const mk = (n, price, card) => ({
            name: n,
            description: '',
            categories: [],
            price,
            card,
            cardOnly: false,
            from: '',
            until: '',
        });
        const r = matchOffers(
            { q: 'x' },
            [{ label: 'a', offers: [mk('x1', 1.0, null), mk('x2', 1.11, 0.89)] }],
            '2026-11-20',
        );
        expect(r.current.map(h => h.product)).to.deep.equal(['x2', 'x1']);
    });
});

describe('offer pictures', () => {
    it('reads the picture link from the usual fields', () => {
        const r = readRawOffers({
            produkte: [
                { name: 'A', bild: 'https://x/a' },
                { name: 'B', imageUrl: 'https://x/b' },
                { name: 'C', bild: '', image: 'https://x/c' },
                { name: 'D' },
            ],
        });
        expect(r.map(o => o.image)).to.deep.equal(['https://x/a', 'https://x/b', 'https://x/c', '']);
    });

    it('takes the picture of the same offer from another data point', () => {
        const offer = {
            name: 'Landmilch',
            description: '1 l',
            categories: [],
            price: 9.99,
            from: '2026-11-23',
            until: '2026-11-28',
        };
        const r = matchOffers(
            { q: 'landmilch' },
            [
                { label: 'a', offers: [{ ...offer, image: '' }] },
                { label: 'b', offers: [{ ...offer, image: 'https://kaufland.media.schwarz/is/image/schwarz/1' }] },
            ],
            '2026-11-21',
        );
        expect(r.upcoming).to.have.length(1);
        expect(r.upcoming[0].image).to.equal('https://kaufland.media.schwarz/is/image/schwarz/1');
    });
});

describe('regex search over name and description', () => {
    const fits = q => makeMatcher({ q });
    const offer = (name, beschreibung) => readRawOffers({ produkte: [{ name, beschreibung, preisEuro: 1 }] })[0];

    it('finds an offer with lookaheads although the description has line breaks', () => {
        const m = fits('regex:/^(?=.*olivenöl)(?=.*(?:bertolli|de[\\s.-]*cecco)).*$/i');
        expect(m(offer('BERTOLLI Olivenöl', 'Extra Vergine\n500 ml'))).to.equal(true);
        expect(m(offer('BERTOLLI Olivenöl', ''))).to.equal(true);
        expect(m(offer('De  Cecco Olivenöl', 'nativ'))).to.equal(true);
        expect(m(offer('Olivenöl', 'Spanien'))).to.equal(false);
    });

    it('finds an umlaut written as a base letter with a separate accent', () => {
        const m = fits('regex:/^(?=.*olivenöl)(?=.*bertolli).*$/i');
        expect(m(offer('BERTOLLI Oliven\u006f\u0308l', ''))).to.equal(true);
    });
});

describe('regex and text as alternatives', () => {
    const offer = (name, beschreibung) => readRawOffers({ produkte: [{ name, beschreibung, preisEuro: 1 }] })[0];
    const re = 'regex:/^(?=.*\\bbarilla\\b)(?=.*\\bpesto\\b).*$/i';

    it('finds what the regex finds and what the text finds', () => {
        const m = makeMatcher({ q: `${re} | Bertolli Olivenöl` });
        expect(m(offer('Barilla Pesto Genovese', ''))).to.equal(true);
        expect(m(offer('BERTOLLI Olivenöl', 'Extra Vergine'))).to.equal(true);
        expect(m(offer('Bertolli Pasta', ''))).to.equal(false);
        expect(m(offer('Barilla Spaghetti', ''))).to.equal(false);
    });
    it('reads the text first as well, with umlauts, exclusions and must-have words', () => {
        const m = makeMatcher({ q: 'Käse !!Light | regex:/rummo/i' });
        expect(m(offer('Allgäuer Käse', ''))).to.equal(true);
        expect(m(offer('Allgaeuer Kaese', ''))).to.equal(true);
        expect(m(offer('Käse Light', ''))).to.equal(false);
        expect(m(offer('Rummo Penne', ''))).to.equal(true);
        const d = makeMatcher({ q: 'regex:/rummo/i | ((De Cecco)) [[500 g]]' });
        expect(d(offer('De Cecco Penne', 'je 500 g'))).to.equal(true);
        expect(d(offer('De Cecco Penne', 'je 1 kg'))).to.equal(false);
    });
    it('does not break a regex with a bar or a slash in a character class', () => {
        const m = makeMatcher({ q: 'regex:/(?:a|b)[/]c/i | milch' });
        expect(m(offer('A/C', ''))).to.equal(true);
        expect(m(offer('Milch', ''))).to.equal(true);
        expect(m(offer('B', ''))).to.equal(false);
    });
    it('reports a text without a word', () => {
        expect(() => makeMatcher({ q: 'regex:/a/i | !!x' })).to.throw('Product name');
    });
});

describe('shops and category of ShelfMate in the search', () => {
    const o = (name, categories) => ({ name, description: '', categories });
    it('searches only the chosen shops, without a choice all of them', () => {
        const fits = makeMatcher({ q: 'Butter', shops: ['REWE'] });
        expect(fits(o('Butter', []), 'REWE')).to.equal(true);
        expect(fits(o('Butter', []), 'Kaufland')).to.equal(false);
        expect(makeMatcher({ q: 'Butter' })(o('Butter', []), 'Kaufland')).to.equal(true);
    });
    it('takes the category of the shop or the group of ShelfMate', () => {
        const kuehl = o('Meggle Feine Butter', ['Kühlregal']);
        expect(makeMatcher({ q: 'Butter', category: 'Kühl' })(kuehl)).to.equal(true);
        expect(makeMatcher({ q: 'Butter', category: 'Milch & Käse' })(kuehl)).to.equal(false);
        expect(makeMatcher({ q: 'Butter', groups: ['dairy'] })(kuehl)).to.equal(true);
        expect(makeMatcher({ q: 'Butter', groups: ['bakery'] })(kuehl)).to.equal(false);
        // several groups: one of them is enough
        expect(makeMatcher({ q: 'Butter', groups: ['bakery', 'dairy'] })(kuehl)).to.equal(true);
        // the butter croissant is bakery, so a search for butter in the dairy products does not find it
        expect(makeMatcher({ q: 'Butter', groups: ['dairy'] })(o('Buttercroissants', ['Kühlregal']))).to.equal(false);
    });
    it('the shops limit the preview and the hits', () => {
        const hits = previewMatches({ q: 'Milch', shops: ['Kaufland aktuell'] }, sources(), '2026-11-17');
        expect(hits.hits.every(h => h.label === 'Kaufland aktuell')).to.equal(true);
        const rewe = previewMatches({ q: 'Milch', shops: ['REWE aktuell'] }, sources(), '2026-11-17');
        expect(rewe.total).to.be.greaterThan(0);
        expect(rewe.hits.every(h => h.label === 'REWE aktuell')).to.equal(true);
    });
});
