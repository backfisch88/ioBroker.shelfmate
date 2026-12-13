'use strict';

const { expect } = require('chai');
const { cleanOfferRule, prepareQuery, ruleLine, buildLines, mergeBlock, START, END } = require('./offerRules');

describe('Offer rules', () => {
    describe('name and note for Bring', () => {
        it('writes name and note behind the search like the scripts read them', () => {
            const rule = cleanOfferRule({ q: 'Barilla Pasta', bring: 'Nudeln', note: 'Barilla' });
            expect(rule).to.deep.equal({ q: 'Barilla Pasta', category: '', bring: 'Nudeln', note: 'Barilla' });
            expect(ruleLine(rule, 'Pasta')).to.equal('Barilla Pasta, Nudeln; Barilla');
            expect(ruleLine({ ...rule, category: 'Nudeln' }, 'Pasta')).to.equal(
                'Barilla Pasta, Nudeln, Nudeln; Barilla',
            );
        });

        it('uses the list name without an own name and keeps a note', () => {
            expect(ruleLine(cleanOfferRule({ q: 'Milch' }), 'Milch')).to.equal('Milch, Milch');
            expect(ruleLine(cleanOfferRule({ q: 'Milch', note: 'laktosefrei' }), 'Milch')).to.equal(
                'Milch, Milch; laktosefrei',
            );
        });

        it('removes commas, keeps several notes separated by a semicolon', () => {
            const rule = cleanOfferRule({ q: 'Milch', bring: ' H-Milch, 1,5 % ', note: 'Weihenstephan, Bio ; frisch' });
            expect(rule.bring).to.equal('H-Milch 1 5 %');
            expect(rule.note).to.equal('Weihenstephan Bio; frisch');
            expect(ruleLine(rule, 'x').split(',').length).to.equal(2);
        });

        it('stays out of the result when empty', () => {
            expect(cleanOfferRule({ q: 'Milch', bring: ' ', note: ' ; ' })).to.deep.equal({ q: 'Milch', category: '' });
        });
    });

    describe('cleanOfferRule', () => {
        it('accepts the syntax of the scripts', () => {
            expect(cleanOfferRule('Barilla Pasta !!Sauce')).to.deep.equal({ q: 'Barilla Pasta !!Sauce', category: '' });
            expect(
                cleanOfferRule({ q: 'Gulasch|Rindergulasch !!Reh !!"zum Braten" ((Stück))', category: ' Kühl ' }),
            ).to.deep.equal({
                q: 'Gulasch|Rindergulasch !!Reh !!"zum Braten" ((Stück))',
                category: 'Kühl',
            });
        });
        it('accepts a regex with commas', () => {
            expect(cleanOfferRule('regex:/Wurst.{1,3}Aufschnitt/i').q).to.equal('regex:/Wurst.{1,3}Aufschnitt/i');
        });
        it('allows a regex up to 500 characters', () => {
            expect(cleanOfferRule(`regex:/${'a'.repeat(500)}/i`).q).to.have.length(509);
            expect(() => cleanOfferRule(`regex:/${'a'.repeat(501)}/i`)).to.throw('500');
        });
        it('rejects bad regex, flags and format', () => {
            expect(() => cleanOfferRule('regex:/(/i')).to.throw();
            expect(() => cleanOfferRule('regex:/a/g')).to.throw('flags');
            expect(() => cleanOfferRule('regex:butter')).to.throw('Regex format');
        });
        it('rejects a comma or semicolon in a normal search, they would split the line', () => {
            expect(() => cleanOfferRule('Barilla, Pasta')).to.throw('comma');
            expect(() => cleanOfferRule('Pasta; Nudeln')).to.throw('comma');
        });
        it('needs a term, not only exclusions', () => {
            expect(() => cleanOfferRule('!!Reh')).to.throw('Product name');
            expect(() => cleanOfferRule('!!Reh !!Wild')).to.throw('Product name');
            expect(() => cleanOfferRule('')).to.throw('Search must have');
            expect(() => cleanOfferRule({})).to.throw('Search must have');
        });
        it('does not take a comment', () => {
            expect(() => cleanOfferRule('# Milch')).to.throw('#');
            expect(() => cleanOfferRule('// Milch')).to.throw('//');
        });
        it('puts a text with line breaks in one line and cleans the category', () => {
            expect(cleanOfferRule({ q: 'Milch\n  Bio', category: 'a, b; c' })).to.deep.equal({
                q: 'Milch Bio',
                category: 'a b c',
            });
        });
    });

    describe('and, or and must-have terms', () => {
        it('writes the search as typed, only || becomes |', () => {
            expect(prepareQuery('Barilla Pasta')).to.equal('Barilla Pasta');
            expect(prepareQuery('Barilla && Pasta || Rummo')).to.equal('Barilla && Pasta|Rummo');
            expect(prepareQuery('((De Cecco)) [[je 500 g]]')).to.equal('((De Cecco)) [[je 500 g]]');
            expect(prepareQuery('regex:/a||b/i')).to.equal('regex:/a||b/i');
        });
        it('makes one regex of a regex with texts next to it for the scripts', () => {
            const rule = cleanOfferRule('regex:/^(?=.*pesto).*$/i | Bertolli Olivenöl');
            expect(rule.q).to.equal('regex:/^(?=.*pesto).*$/i | Bertolli Olivenöl');
            const line = ruleLine(rule, 'Öl');
            expect(line.startsWith('regex:/(?:^(?=.*pesto).*$)|(?:^(?=[\\s\\S]*Bertolli)(?=[\\s\\S]*Oliven(?:ö|oe|o)l))/i, ')).to.equal(true);
            expect(line.endsWith(', Öl')).to.equal(true);
            expect(prepareQuery('regex:/a/i')).to.equal('regex:/a/i');
            expect(prepareQuery('regex:/a/s | b')).to.equal('regex:/(?:a)|(?:^(?=[\\s\\S]*b))/is');
        });
        it('accepts a comma in the regex but not in the texts next to it', () => {
            expect(() => cleanOfferRule('regex:/a{1,3}/i | milch')).not.to.throw();
            expect(() => cleanOfferRule('regex:/a/i | milch, käse')).to.throw('comma');
        });
        it('rejects several regex and texts that are not separated by a bar', () => {
            expect(() => cleanOfferRule('regex:/a/i, Pesto; Barilla regex:/b/i')).to.throw('vertical bar');
            expect(() => cleanOfferRule('regex:/a/i | regex:/b/i')).not.to.throw();
        });
        it('goes to the scripts as typed, with the category in between', () => {
            const rule = cleanOfferRule({ q: 'Barilla && Pasta', category: 'Pasta' });
            expect(rule.q).to.equal('Barilla && Pasta');
            expect(ruleLine(rule, 'Nudeln')).to.equal('Barilla && Pasta, Pasta, Nudeln');
        });
        it('accepts a search that only has must-have terms', () => {
            expect(cleanOfferRule('((De Cecco)) ((500 g))').q).to.equal('((De Cecco)) ((500 g))');
            expect(cleanOfferRule('[[je 500 g]]').q).to.equal('[[je 500 g]]');
        });
        it('rejects a comma and a search without any term', () => {
            expect(() => cleanOfferRule('Barilla, Pasta && x')).to.throw('comma');
            expect(() => cleanOfferRule('&&')).to.throw('Product name');
            expect(() => cleanOfferRule('!!Bio')).to.throw('Product name');
        });
    });

    describe('shops and groups of ShelfMate', () => {
        it('keeps shops and groups, a group replaces the category of the shop', () => {
            expect(
                cleanOfferRule({
                    q: 'Butter',
                    category: 'Kühl',
                    groups: ['dairy', 'bakery', 'nonsense', 'dairy'],
                    shops: ['REWE', ' HIT ', 'REWE'],
                }),
            ).to.deep.equal({ q: 'Butter', category: '', groups: ['dairy', 'bakery'], shops: ['REWE', 'HIT'] });
            expect(cleanOfferRule({ q: 'Butter', category: 'Kühl', groups: [], shops: [] })).to.deep.equal({
                q: 'Butter',
                category: 'Kühl',
            });
        });
        it('turns the first version (label of one group as category) into a group', () => {
            expect(cleanOfferRule({ q: 'Butter', category: 'Milch & Käse', catOwn: true })).to.deep.equal({
                q: 'Butter',
                category: '',
                groups: ['dairy'],
            });
        });
        it('gives the scripts no group, they know the categories of the shops only', () => {
            const rule = cleanOfferRule({ q: 'Butter', groups: ['dairy'] });
            expect(ruleLine(rule, 'Butter')).to.equal('Butter, Butter');
            expect(ruleLine({ q: 'Butter', category: 'Kühl' }, 'Butter')).to.equal('Butter, Kühl, Butter');
        });
    });
    describe('ruleLine', () => {
        it('writes search and name, with the category in between', () => {
            expect(ruleLine({ q: 'Barilla Pasta', category: '' }, 'Nudeln')).to.equal('Barilla Pasta, Nudeln');
            expect(ruleLine({ q: 'Hackfleisch', category: 'Kühl' }, 'Hackfleisch')).to.equal(
                'Hackfleisch, Kühl, Hackfleisch',
            );
        });
        it('removes comma and semicolon from the name', () => {
            expect(ruleLine({ q: 'Milch', category: '' }, 'Milch, haltbar; 1 l')).to.equal('Milch, Milch haltbar 1 l');
        });
        it('gives nothing without a name', () => {
            expect(ruleLine({ q: 'Milch', category: '' }, ' ,; ')).to.equal('');
        });
    });

    describe('buildLines', () => {
        const nameOf = p => p.group || p.name;
        it('takes the products with a rule, sorted and without duplicates', () => {
            const r = buildLines(
                {
                    a: { id: 'a', name: 'Spaghetti', group: 'Nudeln', offerRule: { q: 'Barilla Spaghetti' } },
                    b: { id: 'b', name: 'Penne', group: 'Nudeln', offerRule: { q: 'Barilla Penne' } },
                    c: { id: 'c', name: 'Butter', offerRule: 'Butter' },
                    d: { id: 'd', name: 'Reis' },
                    e: { id: 'e', name: 'Butter', offerRule: 'Butter' },
                },
                nameOf,
            );
            expect(r.lines).to.deep.equal(['Barilla Penne, Nudeln', 'Barilla Spaghetti, Nudeln', 'Butter, Butter']);
            expect(r.errors).to.deep.equal([]);
        });
        it('takes the name and the notes of the product, not of the rule', () => {
            const r = buildLines(
                { a: { id: 'a', name: 'Spaghetti', offerRule: { q: 'Barilla Spaghetti', bring: 'Alt', note: 'alt' } } },
                () => 'Nudeln',
                () => ['Barilla', 'Bio'],
            );
            expect(r.lines).to.deep.equal(['Barilla Spaghetti, Nudeln; Barilla; Bio']);
        });
        it('reports a broken rule and goes on', () => {
            const r = buildLines(
                {
                    a: { id: 'a', name: 'Kaputt', offerRule: 'a, b' },
                    b: { id: 'b', name: 'Gut', offerRule: 'Milch' },
                },
                nameOf,
            );
            expect(r.lines).to.deep.equal(['Milch, Gut']);
            expect(r.errors).to.have.length(1);
            expect(r.errors[0]).to.deep.include({ id: 'a', name: 'Kaputt' });
        });
    });

    describe('mergeBlock', () => {
        const lines = ['Barilla Pasta, Nudeln', 'Butter, Butter'];

        it('adds the block at the end and keeps the own lines', () => {
            const out = mergeBlock('# meine Regeln\nMilch, Milch\n', lines);
            expect(out).to.equal(
                `# meine Regeln\nMilch, Milch\n${START}\nBarilla Pasta, Nudeln\nButter, Butter\n${END}`,
            );
        });
        it('replaces an existing block and keeps what is before and after', () => {
            const text = `Vorher, A\n${START}\nalt, Alt\n${END}\nNachher, B`;
            expect(mergeBlock(text, lines)).to.equal(
                `Vorher, A\nNachher, B\n${START}\nBarilla Pasta, Nudeln\nButter, Butter\n${END}`,
            );
        });
        it('gives the same text again when nothing changed', () => {
            const once = mergeBlock('Milch, Milch', lines);
            expect(mergeBlock(once, lines)).to.equal(once);
        });
        it('removes the block without lines and leaves the rest', () => {
            expect(mergeBlock(`Milch, Milch\n${START}\nx, X\n${END}`, [])).to.equal('Milch, Milch');
        });
        it('does not touch a text that has no block when there is nothing to write', () => {
            const text = 'Milch, Milch\r\n\r\n# Kommentar\n';
            expect(mergeBlock(text, [])).to.equal(text);
        });
        it('works on an empty data point', () => {
            expect(mergeBlock('', lines)).to.equal(`${START}\nBarilla Pasta, Nudeln\nButter, Butter\n${END}`);
            expect(mergeBlock(null, [])).to.equal('');
        });
        it('loses no line of the user when the end marker is missing', () => {
            const out = mergeBlock(`Eigen, Eins\n${START}\nEigen, Zwei`, lines);
            expect(out).to.include('Eigen, Eins');
            expect(out).to.include('Eigen, Zwei');
            expect(out.split(START)).to.have.length(2);
        });
        it('does not mix up the markers with comments of the user', () => {
            const out = mergeBlock('# eigener Kommentar\nMilch, Milch', lines);
            expect(out.startsWith('# eigener Kommentar\nMilch, Milch\n')).to.equal(true);
        });
    });
});
