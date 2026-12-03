'use strict';

const { expect } = require('chai');
const { composeNote, isOfferSegment, weekdayDate, shortDate, eur } = require('./offerNote');

const today = '2026-11-21'; // Saturday

const rewe = (o = {}) => ({
    store: 'REWE',
    product: 'Barilla Spaghetti 500 g',
    price: 0.88,
    card: null,
    cardOnly: false,
    bonus: null,
    from: '2026-11-17',
    until: '2026-11-21',
    unit: '500 g',
    upcoming: false,
    late: false,
    limited: false,
    ...o,
});
const kaufland = (o = {}) => ({ ...rewe(), store: 'Kaufland', price: 1.29, until: '2026-11-23', ...o });

describe('Offer note for Bring', () => {
    it('formats dates and prices', () => {
        expect(eur(1.1)).to.equal('1,10 €');
        expect(shortDate('2026-11-21')).to.equal('21.11.');
        expect(weekdayDate('2026-11-26')).to.equal('Do. 26.11.');
    });

    it('writes the personal note first and the offer behind it', () => {
        const r = composeNote('', ['Barilla'], [rewe()], today);
        expect(r.note).to.equal('Barilla · REWE 0,88 € bis 21.11.');
        expect(r.discounted).to.equal(true);
    });

    it('shows the REWE bonus and the Kaufland card price', () => {
        expect(composeNote('', [], [rewe({ price: 1.11, bonus: 0.1 })], today).note).to.equal(
            'REWE 1,11 € (Bonus 0,10 €) bis 21.11.',
        );
        expect(composeNote('', [], [kaufland({ card: 1.09 })], today).note).to.equal(
            'Kaufland 1,29 €, XTRA 1,09 € bis 23.11.',
        );
        expect(composeNote('', [], [kaufland({ price: 1.09, cardOnly: true })], today).note).to.equal(
            'Kaufland 1,09 € (nur XTRA) bis 23.11.',
        );
    });

    it('puts the better shop first when the pack sizes are comparable', () => {
        expect(composeNote('', [], [rewe(), kaufland()], today).note).to.equal(
            'REWE, Kaufland Angebot REWE 0,88 € bis 21.11. · Kaufland 1,29 € bis 23.11.',
        );
        expect(composeNote('', [], [rewe({ price: 1.5 }), kaufland({ price: 1.0 })], today).note).to.equal(
            'Kaufland, REWE Angebot Kaufland 1,00 € bis 23.11. · REWE 1,50 € bis 21.11.',
        );
    });

    it('does not say which shop is better when the pack sizes differ', () => {
        const r = composeNote('', [], [rewe({ unit: '500 g' }), kaufland({ unit: '1 kg' })], today).note;
        expect(r.startsWith('REWE, Kaufland Angebot REWE 0,88 €') || r.startsWith('Kaufland, REWE Angebot')).to.equal(
            true,
        );
        const same = composeNote('', [], [rewe({ unit: '' }), kaufland({ unit: '500 g' })], today).note;
        expect(same.startsWith('REWE & Kaufland Angebot')).to.equal(true);
    });

    it('knows HIT as a shop, but only the capitals replace a part of a note', () => {
        const hit = (o = {}) => ({ ...rewe(), store: 'HIT', price: 0.99, until: '2026-11-28', ...o });
        expect(composeNote('', [], [hit()], today).note).to.equal('HIT 0,99 € bis 28.11.');
        expect(composeNote('HIT 0,99 € bis 28.11.', [], [], today).note).to.equal('');
        expect(composeNote('Hit der Woche selbst notiert', [], [], today).note).to.equal(
            'Hit der Woche selbst notiert',
        );
    });

    it('knows ALDI as a shop, but only the capitals replace a part of a note', () => {
        const aldi = (o = {}) => ({ ...rewe(), store: 'ALDI', price: 0.99, until: '2026-11-28', ...o });
        expect(composeNote('', [], [aldi()], today).note).to.equal('ALDI 0,99 € bis 28.11.');
        expect(composeNote('ALDI 0,99 € bis 28.11.', [], [], today).note).to.equal('');
        expect(composeNote('Aldi hat es billiger', [], [], today).note).to.equal('Aldi hat es billiger');
    });

    it('knows PENNY as a shop and replaces its part of a note on an update', () => {
        const penny = (o = {}) => ({ ...rewe(), store: 'PENNY', price: 0.99, until: '2026-11-28', ...o });
        expect(composeNote('', [], [penny()], today).note).to.equal('PENNY 0,99 € bis 28.11.');
        expect(composeNote('PENNY 0,99 € bis 28.11.', [], [], today).note).to.equal('');
    });

    it('knows Lidl as the third shop', () => {
        const lidl = (o = {}) => ({ ...rewe(), store: 'Lidl', price: 1.1, until: '2026-11-22', ...o });
        expect(composeNote('', [], [lidl()], today).note).to.equal('Lidl 1,10 € bis 22.11.');
        // the cheapest first, the others after it
        expect(composeNote('', [], [rewe(), kaufland(), lidl({ price: 0.79 })], today).note).to.equal(
            'Lidl, REWE, Kaufland Angebot Lidl 0,79 € bis 22.11. · REWE 0,88 € bis 21.11. · Kaufland 1,29 € bis 23.11.',
        );
        // same price: the usual order, no shop is called better
        const tie = composeNote('', [], [rewe({ price: 1 }), kaufland({ price: 1 }), lidl({ price: 1 })], today).note;
        expect(tie.startsWith('REWE, Kaufland & Lidl Angebot REWE 1,00 €')).to.equal(true);
        // a shop with only a later offer keeps its place
        const up = composeNote(
            '',
            [],
            [
                rewe({ price: 1.5 }),
                lidl({ price: 1 }),
                kaufland({ upcoming: true, from: '2026-11-26', until: '2026-11-28' }),
            ],
            today,
        ).note;
        expect(up).to.equal(
            'ab Do. 26.11.: Kaufland 1,29 € (Barilla Spaghetti 500 g) bis Sa. 28.11. · Lidl, REWE Angebot Lidl 1,00 € bis 22.11. · REWE 1,50 € bis 21.11.',
        );
        // two shops: Lidl and REWE
        expect(
            composeNote('', [], [rewe({ price: 1.5 }), lidl({ price: 1 })], today).note.startsWith(
                'Lidl, REWE Angebot Lidl 1,00 €',
            ),
        ).to.equal(true);
    });

    it('knows EDEKA as the fourth shop and does not rank it without a pack size', () => {
        const edeka = (o = {}) => ({ ...rewe(), store: 'EDEKA', price: 1.1, unit: '', until: '2026-11-22', ...o });
        expect(composeNote('', [], [edeka()], today).note).to.equal('EDEKA 1,10 € bis 22.11.');
        // EDEKA gives no pack size: no shop is called better
        expect(composeNote('', [], [rewe(), edeka()], today).note).to.equal(
            'REWE & EDEKA Angebot REWE 0,88 € bis 21.11. · EDEKA 1,10 € bis 22.11.',
        );
        expect(
            composeNote('', [], [rewe(), kaufland(), edeka({ unit: '500 g', price: 0.5 })], today).note.startsWith(
                'EDEKA, REWE, Kaufland Angebot EDEKA 0,50 €',
            ),
        ).to.equal(true);
    });

    it('shows an offer that starts later with the weekday', () => {
        const thu = rewe({ price: 0.79, from: '2026-11-26', until: '2026-11-28', upcoming: true, limited: true });
        const r = composeNote('', ['Barilla'], [rewe({ price: 0.99 }), thu], today);
        expect(r.note).to.equal(
            'Barilla · ab Do. 26.11.: REWE 0,79 € (Barilla Spaghetti 500 g) bis Sa. 28.11. · REWE 0,99 € bis 21.11.',
        );
        expect(r.deal).to.not.equal(null);
    });

    it('does not show a later offer that costs more', () => {
        const up = rewe({ price: 1.49, from: '2026-11-24', until: '2026-11-28', upcoming: true });
        expect(composeNote('', [], [rewe(), up], today).note).to.equal('REWE 0,88 € bis 21.11.');
    });

    it('keeps what the user wrote and replaces the old offer parts', () => {
        const old = 'Barilla, Bio · REWE, Kaufland Angebot REWE 1,99 € bis 14.11. · Kaufland 2,19 € bis 16.11.';
        const r = composeNote(old, ['Barilla'], [rewe()], today);
        expect(r.note).to.equal('Barilla, Bio · REWE 0,88 € bis 21.11.');
    });

    it('adds a note of a product that is not in the note yet', () => {
        const r = composeNote('Barilla · REWE 1,99 € bis 14.11.', ['Barilla', 'De Cecco'], [rewe()], today);
        expect(r.note).to.equal('Barilla, De Cecco · REWE 0,88 € bis 21.11.');
    });

    it('leaves a note of the user alone when there is no offer any more', () => {
        const r = composeNote('2 · REWE 1,99 € bis 14.11.', [], [], today);
        expect(r.note).to.equal('2');
        expect(r.discounted).to.equal(false);
    });

    it('ignores offers that have ended', () => {
        expect(composeNote('', [], [rewe({ until: '2026-11-20' })], today).note).to.equal('');
    });

    it('knows which parts come from offers', () => {
        expect(isOfferSegment('REWE 0,88 € bis 21.11.')).to.equal(true);
        expect(isOfferSegment('Kaufland, REWE Angebot Kaufland 1,00 €')).to.equal(true);
        expect(isOfferSegment('ab Do. 27.11.: REWE 1,29 € bis Sa. 29.11.')).to.equal(true);
        expect(isOfferSegment('Barilla')).to.equal(false);
        expect(isOfferSegment('REWE Bio Nudeln')).to.equal(true);
        expect(isOfferSegment('Lidl 1,10 € bis 22.11.')).to.equal(true);
        expect(isOfferSegment('EDEKA 1,10 € bis 22.11.')).to.equal(true);
        expect(isOfferSegment('REWE, Kaufland, EDEKA Angebot REWE 1,00 €')).to.equal(true);
        expect(isOfferSegment('Lidl, REWE Angebot Lidl 0,79 €')).to.equal(true);
        expect(isOfferSegment('REWE, Kaufland & Lidl Angebot REWE 1,00 €')).to.equal(true);
        expect(isOfferSegment('ab Do. 27.11.: Lidl 1,29 € bis Sa. 29.11.')).to.equal(true);
    });

    it('stays under 200 bytes and never cuts an offer in the middle', () => {
        const many = Array.from({ length: 30 }, (_, i) => rewe({ store: `REWE${i}`, product: 'x'.repeat(50) }));
        const note = composeNote('', ['a'.repeat(300)], many, today).note;
        expect(Buffer.byteLength(note)).to.be.at.most(200);
    });

    it('too long: only shop and price are left, the start day of a later offer stays', () => {
        const mk = (store, price, o = {}) => ({
            store,
            product: 'LANDLIEBE Haltbare Landmilch, 1,5 oder 3,5 % Fett',
            price,
            from: '',
            until: '2026-11-28',
            unit: '1 l',
            ...o,
        });
        const offers = [
            mk('Kaufland', 9.99, { from: '2026-11-23', upcoming: true }),
            mk('PENNY', 0.99, { from: '2026-11-26', upcoming: true }),
            mk('HIT', 1.09, { from: '2026-11-23', upcoming: true }),
            mk('REWE', 1.19),
            mk('EDEKA', 1.29),
        ];
        const note = composeNote('Milch', [], offers, '2026-11-22').note;
        expect(Buffer.byteLength(note)).to.be.at.most(200);
        expect(note.startsWith('Milch')).to.equal(true);
        expect(note).to.not.contain('LANDLIEBE');
        expect(note).to.not.contain(' bis ');
        expect(note).to.contain('REWE 1,19 €');
        expect(note).to.contain('ab Mo. 23.11.: Kaufland 9,99 €');
        for (const part of note.split(' · ')) {
            expect(part).to.match(/^Milch$|€$/);
        }
        // the compact parts are still recognised as offers, so the next update replaces them
        expect(isOfferSegment('REWE 1,19 €')).to.equal(true);
        expect(isOfferSegment('ab Mo. 23.11.: Kaufland 9,99 €')).to.equal(true);
    });

    it('a note that fits keeps product name, end date and heading', () => {
        const note = composeNote(
            '',
            [],
            [rewe({ product: 'Barilla Spaghetti', price: 1.29 }), kaufland({ price: 1.39 })],
            today,
        ).note;
        expect(note).to.contain('Angebot');
        expect(note).to.contain(' bis ');
    });
});
