'use strict';

const { expect } = require('chai');
const { joinMarkets, addMarkets, migrateMarkets, flattenMarkets } = require('./shopMarkets');
const { shortLabel } = require('./storeFinder');

describe('Markets of the shops', () => {
    it('joins market numbers, each once', () => {
        expect(joinMarkets('1', '2,1', ' 3 ', '', null)).to.equal('1,2,3');
        const a = { filiale: 'DE1' };
        addMarkets(a, { filiale: 'DE2' });
        addMarkets(a, {});
        expect(a.filiale).to.equal('DE1,DE2');
    });

    it('moves the old fields (one per market) into one list per shop', () => {
        const patch = migrateMarkets({
            offersReweMarket: '111',
            offersReweMarket2: '222',
            offersLidlStore: 'DE1',
            offersEdekaMarket: ['5'],
            offersKauflandStore: '',
        });
        expect(patch).to.deep.equal({
            offersReweMarket: ['111', '222'],
            offersReweMarket2: '',
            offersReweMarket3: '',
            offersLidlStore: ['DE1'],
            offersLidlStore2: '',
            offersLidlStore3: '',
        });
        // saved in the new form: nothing to do
        expect(migrateMarkets({ ...patch, offersLidlStore: ['DE1'], offersReweMarket: ['111', '222'] })).to.equal(null);
        expect(migrateMarkets({})).to.equal(null);
    });

    it('makes lists plain text for the readers of the shops', () => {
        const c = { offersReweMarket: ['1', '2'], offersLidlStore: 'DE1', offersHitMarket: [] };
        flattenMarkets(c);
        expect(c).to.deep.equal({ offersReweMarket: '1,2', offersLidlStore: 'DE1', offersHitMarket: '' });
    });

    it('shortens the label of a store to name and address', () => {
        expect(shortLabel('REWE Müller · Hauptstr. 1, 63303 Dreieich · 1,2 km')).to.equal(
            'REWE Müller · Hauptstr. 1, Dreieich',
        );
    });
});
