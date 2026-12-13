'use strict';

const { expect } = require('chai');
const { splitOfferName, catalogGroup } = require('../www/offerName');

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

    describe('dairy offers whose name is not in the catalog', () => {
        const catalog = ['Butter', 'Kräuterbutter', 'Margarine', 'Käse', 'Reibkäse', 'Frischkäse', 'Milch', 'Quark'];
        const dairy = text => splitOfferName(text, '', [], catalog, { group: 'dairy' });
        it('finds the item by the end of the compound word', () => {
            expect(dairy('Gläserne Molkerei Bio Fassbutter').name).to.equal('Butter');
            expect(dairy('REWE Feine Welt Trüffelbutter').name).to.equal('Butter');
            expect(dairy('Meggle Feine Butter, Joghurt-Butter oder Streichzart ungesalzen').name).to.equal('Butter');
            expect(dairy('Meggle Kräuter-Butter Riegel oder Tube').name).to.equal('Kräuterbutter');
            expect(dairy('Sanella Streichfett').name).to.equal('Margarine');
            expect(dairy('SOIGNON Ziegenkäse-Rolle').name).to.equal('Käse');
            expect(dairy('MILRAM Reibekäse').name).to.equal('Reibkäse');
            expect(dairy('Milram Fruchtbuttermilch').name).to.equal('Milch');
            expect(dairy('MILU Speisequark 20 % Fett i. Tr.').name).to.equal('Quark');
        });
        it('keeps the full name in the note', () => {
            expect(dairy('Gläserne Molkerei Bio Fassbutter').note).to.equal('Gläserne Molkerei Bio Fassbutter');
        });
        it('does nothing for other groups or without the item in the catalog', () => {
            expect(splitOfferName('Gläserne Molkerei Bio Fassbutter', '', [], catalog).name).to.equal(
                'Gläserne Molkerei Bio Fassbutter',
            );
            expect(splitOfferName('Bio Fassbutter', '', [], ['Milch'], { group: 'dairy' }).name).to.equal(
                'Bio Fassbutter',
            );
        });
        it('leaves nut butter alone', () => {
            expect(dairy('Erdnussbutter Crunchy').name).to.equal('Erdnussbutter Crunchy');
        });
    });

    describe('the group of the shop decides the section of the item', () => {
        const cat = [
            'Fleisch', 'Fisch', 'Kassler', 'Wurst', 'Schinken', 'Hackfleisch', 'Gemüse', 'Obst', 'Mandarinen', 'Pflanzen', 'Orange', 'Zitrone', 'Karotten',
            'Brot', 'Croissant', 'Milch', 'Käse', 'Reis', 'Nudeln', 'Süssigkeiten', 'Schokolade', 'Getränke', 'Bier', 'Weisswein', 'Rotwein',
            'Whisky', 'Eis', 'Pizza', 'Katzenfutter', 'Shampoo', 'Putzmittel', 'Dessert', 'Kaffee', 'Sekt',
        ];
        const g = (name, group) => splitOfferName(name, '', [], cat, { group });
        it('takes an item of the section for names the catalog does not know', () => {
            expect(g('K-PURLAND Schweinerücken', 'meatFish').name).to.equal('Fleisch');
            expect(g('Deutsche See Rotbarschfilet', 'meatFish').name).to.equal('Fisch');
            expect(g('Rinder-Hackfleisch', 'meatFish').name).to.equal('Hackfleisch');
            expect(g('REWE Bio Kasseler-Lachsscheiben', 'meatFish').name).to.equal('Kassler');
            expect(g('Dtsch. Spitzkohl, lose', 'fruitVeg').name).to.equal('Gemüse');
            expect(g('Clementinen', 'fruitVeg').name).to.equal('Mandarinen');
            expect(g('Madagass. Litschi', 'fruitVeg').name).to.equal('Obst');
            expect(g('Zitronen', 'fruitVeg').name).to.equal('Zitrone');
            expect(g('Amaryllis dekoriert', 'fruitVeg').name).to.equal('Pflanzen');
            expect(g('Dinkel-Bürli', 'bakery').name).to.equal('Brot');
            expect(g('JAMESON Irish Whiskey', 'drinks').name).to.equal('Whisky');
            expect(g('Lenz Moser Grüner Veltliner', 'drinks').name).to.equal('Weisswein');
            expect(g('Frankreich CALVET Cremant de Bordeaux', 'drinks').name).to.equal('Sekt');
            expect(g('TERRE DA VINO Barolo DOCG', 'drinks').name).to.equal('Rotwein');
            expect(g('Moët Brut Imperial', 'drinks').name).to.equal('Getränke');
            expect(g('Haribo Goldbären', 'sweets').name).to.equal('Süssigkeiten');
            expect(g('Whiskas Katzennahrung', 'pets').name).to.equal('Katzenfutter');
            expect(g('PANTENE Shampoo Repair', 'drugstore').name).to.equal('Shampoo');
            expect(g('Der General Allzweckreiniger', 'drugstore').name).to.equal('Putzmittel');
        });
        it('keeps the real name in the note', () => {
            expect(g('K-PURLAND Schweinerücken', 'meatFish')).to.deep.equal({
                name: 'Fleisch',
                note: 'Schweinerücken · K-PURLAND',
            });
        });
        it('does not take an item of another section', () => {
            // "Reis" is a hit of the catalog, but the offer is in the dairy products
            expect(g('Müller Milch Reis', 'dairy').name).to.equal('Milch');
            // butter croissants are a baked good, whichever shop category they are in
            expect(g('Buttercroissant', 'dairy').name).to.equal('Croissant');
        });
        it('makes up nothing for goods that Bring! has no item for', () => {
            expect(g('BRUNO BANANI Damen-Hausschuhe', 'household').name).to.equal('Damen-Hausschuhe');
            expect(g('SEVERIN Wasserkocher »WK9372«', 'household').name).to.equal('Wasserkocher');
            expect(g('Pfanni Knödel', 'pantry').name).to.equal('Knödel');
        });
        it('stays as it was without a group, without a catalog or when the whole name is asked for', () => {
            expect(splitOfferName('K-PURLAND Schweinerücken', '', [], cat).name).to.equal('Schweinerücken');
            expect(splitOfferName('K-PURLAND Schweinerücken', '', [], null, { group: 'meatFish' }).name).to.equal(
                'Schweinerücken',
            );
            expect(splitOfferName('K-PURLAND Schweinerücken', '', [], cat, { group: 'meatFish', rest: false }).name).to.equal(
                'Schweinerücken',
            );
        });
    });

    describe('second look at the offers of a weak group', () => {
        const cat = ['Butter', 'Croissant', 'Frischkäse', 'Champignons', 'Müsli', 'Oliven', 'Milch', 'Kaffee'];
        it('takes the section of a word that stands alone in the name', () => {
            expect(catalogGroup('MEGGLE Feine Butter', cat)).to.equal('dairy');
            expect(catalogGroup('Dr. Oetker Vitalis Müsli', ['Müsli'])).to.equal('grains');
            expect(catalogGroup('Kattus Spanische Oliven', cat)).to.equal('fruitVeg');
        });
        it('does not take "Butter" out of "Buttercroissant"', () => {
            expect(catalogGroup('BEST MOMENTS Buttercroissants', cat)).to.equal('');
        });
        it('decides nothing with words from different sections or without a catalog', () => {
            expect(catalogGroup('Gegrillte Champignons mit Frischkäse', cat)).to.equal('');
            expect(catalogGroup('MEGGLE Feine Butter', null)).to.equal('');
        });
        it('moves the item of an offer of a weak group into the section', () => {
            const r = splitOfferName('MEGGLE Feine Butter', '', [], cat, { group: 'pantry' });
            expect(r.name).to.equal('Butter');
            expect(splitOfferName('Irgendein Produkt', '', [], cat, { group: 'pantry' }).name).to.equal('Irgendein Produkt');
        });
    });
});
