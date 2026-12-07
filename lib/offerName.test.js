'use strict';

const { expect } = require('chai');
const { splitOfferName } = require('../www/offerName');

describe('name of an offer for the shopping list', () => {
    it('puts the brand and the quoted label into the note', () => {
        expect(splitOfferName('K-PURLAND Hähnchen-Oberkeulenfleisch »Pollo Fino«')).to.deep.equal({
            name: 'Hähnchen-Oberkeulenfleisch',
            note: 'K-PURLAND »Pollo Fino«',
        });
    });
    it('takes a brand of several words', () => {
        expect(splitOfferName('RÜGENWALDER MÜHLE Vegane Wurstalternative')).to.deep.equal({
            name: 'Vegane Wurstalternative',
            note: 'RÜGENWALDER MÜHLE',
        });
        expect(splitOfferName('BERTOLLI Olivenöl')).to.deep.equal({ name: 'Olivenöl', note: 'BERTOLLI' });
    });
    it('knows the other quotation marks', () => {
        expect(splitOfferName('Hähnchen „Landfrisch“ Brust').note).to.equal('„Landfrisch“');
        expect(splitOfferName('Hähnchen „Landfrisch“ Brust').name).to.equal('Hähnchen Brust');
        expect(splitOfferName('Käse "Bergbauer"').note).to.equal('"Bergbauer"');
    });
    it('leaves a name alone that has nothing to split off', () => {
        expect(splitOfferName('Salat')).to.deep.equal({ name: 'Salat', note: '' });
        expect(splitOfferName('K-PURLAND Hähnchen-Schenkel XXL')).to.deep.equal({
            name: 'Hähnchen-Schenkel XXL',
            note: 'K-PURLAND',
        });
    });
    it('keeps a name that is only capitals or only a label', () => {
        expect(splitOfferName('BERTOLLI')).to.deep.equal({ name: 'BERTOLLI', note: '' });
        expect(splitOfferName('»Pollo Fino«')).to.deep.equal({ name: '»Pollo Fino«', note: '' });
        expect(splitOfferName('BIO Eier')).to.deep.equal({ name: 'BIO Eier', note: '' });
    });
    it('keeps "BEN & JERRY\'S" and "HOHES C" together and does not split a list of brands', () => {
        expect(splitOfferName("BEN & JERRY'S Eis")).to.deep.equal({ name: 'Eis', note: "BEN & JERRY'S" });
        expect(splitOfferName('HOHES C Fruchtsaft')).to.deep.equal({ name: 'Fruchtsaft', note: 'HOHES C' });
        expect(splitOfferName("CAPTAIN MORGAN, SMIRNOFF oder GORDON'S Mixgetränk").note).to.equal('');
    });
    it('takes the own brand of REWE with its line', () => {
        expect(splitOfferName('REWE Beste Wahl Paprika Mix')).to.deep.equal({
            name: 'Paprika Mix',
            note: 'REWE Beste Wahl',
        });
        expect(splitOfferName('REWE Bio Rosenkohl')).to.deep.equal({ name: 'Bio Rosenkohl', note: 'REWE' });
    });
    it('keeps JACK LINK’S together and does not take a roman number for a brand', () => {
        expect(splitOfferName('JACK LINK’S Beef Jerky')).to.deep.equal({ name: 'Beef Jerky', note: 'JACK LINK’S' });
        expect(splitOfferName('III Freunde Rebsortenweine').note).to.equal('');
    });
    it('takes the brand the shop gives when the name starts with it', () => {
        expect(splitOfferName('Milka Weihnachtsmann', 'MILKA')).to.deep.equal({
            name: 'Weihnachtsmann',
            note: 'Milka',
        });
        expect(splitOfferName('Bon Gelati Eis Bourbon Vanille', 'BON GELATI')).to.deep.equal({
            name: 'Eis Bourbon Vanille',
            note: 'Bon Gelati',
        });
        expect(splitOfferName('Zwiebeln rot', '')).to.deep.equal({ name: 'Zwiebeln rot', note: '' });
        expect(splitOfferName('Paulaner Spezi 12er', 'OETTINGER')).to.deep.equal({
            name: 'Paulaner Spezi 12er',
            note: '',
        });
        expect(splitOfferName('Sanella', 'SANELLA')).to.deep.equal({ name: 'Sanella', note: '' });
    });
    it('knows common brands without capitals', () => {
        expect(splitOfferName('Bürger Maultaschen')).to.deep.equal({ name: 'Maultaschen', note: 'Bürger' });
        expect(splitOfferName('De Cecco Pasta')).to.deep.equal({ name: 'Pasta', note: 'De Cecco' });
        expect(splitOfferName('Dr. Oetker Paula Snack')).to.deep.equal({ name: 'Paula Snack', note: 'Dr. Oetker' });
        expect(splitOfferName('Wilhelm Brandenburg Hackfleisch gemischt')).to.deep.equal({
            name: 'Hackfleisch gemischt',
            note: 'Wilhelm Brandenburg',
        });
        expect(splitOfferName('Popp Feinster Fleischsalat')).to.deep.equal({
            name: 'Fleischsalat',
            note: 'Popp Feinster',
        });
    });
    it('keeps a brand that is the whole name and does not use the list when the shop names a brand', () => {
        expect(splitOfferName('Philadelphia')).to.deep.equal({ name: 'Philadelphia', note: '' });
        expect(splitOfferName('Bürger Maultaschen', 'OTHER')).to.deep.equal({ name: 'Bürger Maultaschen', note: '' });
    });
    it('names what the brand stands for when the rest says nothing', () => {
        expect(splitOfferName('Philadelphia Natur')).to.deep.equal({ name: 'Frischkäse', note: 'Philadelphia Natur' });
    });
    it('takes the brands of the own products too', () => {
        expect(splitOfferName('Hofgut Landbrot')).to.deep.equal({ name: 'Hofgut Landbrot', note: '' });
        expect(splitOfferName('Hofgut Landbrot', '', ['Hofgut, Irgendwer'])).to.deep.equal({
            name: 'Landbrot',
            note: 'Hofgut',
        });
    });
    it('copes with empty input', () => {
        expect(splitOfferName(undefined)).to.deep.equal({ name: '', note: '' });
    });

    describe('with the Bring! catalog', () => {
        const cat = ['Hackfleisch', 'Hackfleisch, gemischt', 'Tomaten', 'Ketchup', 'Tomatenmark', 'Äpfel'];

        it('takes the name of the catalog and puts the variant first into the note', () => {
            expect(
                splitOfferName('Wilhelm Brandenburg Hackfleisch gemischt', 'Wilhelm Brandenburg', [], cat),
            ).to.deep.equal({ name: 'Hackfleisch', note: 'gemischt · Wilhelm Brandenburg' });
        });

        it('keeps the rest of the name as note when the catalog has only the main word', () => {
            expect(splitOfferName('Hackfleisch Rind', '', [], cat)).to.deep.equal({
                name: 'Hackfleisch',
                note: 'Rind',
            });
        });

        it('takes whole words only and the last word when two items fit', () => {
            expect(splitOfferName('Tomatenmark', '', [], cat).name).to.equal('Tomatenmark');
            expect(splitOfferName('Tomaten Ketchup', '', [], cat)).to.deep.equal({ name: 'Ketchup', note: 'Tomaten' });
            expect(splitOfferName('Brezel', '', [], cat)).to.deep.equal({ name: 'Brezel', note: '' });
        });

        it('leaves long descriptions and a name without a catalog alone', () => {
            expect(splitOfferName('Hackfleisch gemischt vom Schwein und Rind frisch', '', [], cat).name).to.contain(
                'Schwein',
            );
            expect(splitOfferName('Hackfleisch gemischt').name).to.equal('Hackfleisch gemischt');
        });
    });
});
