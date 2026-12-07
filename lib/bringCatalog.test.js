'use strict';

const { expect } = require('chai');
const { parseCatalog, loadCatalog } = require('./bringCatalog');

const file = {
    language: 'de-DE',
    catalog: {
        sections: [
            { sectionId: 'Fleisch', name: 'Fleisch', items: [{ itemId: 'Hackfleisch', name: 'Hackfleisch' }] },
            {
                sectionId: 'Obst',
                items: [{ itemId: 'Äpfel' }, { itemId: 'Hackfleisch_gemischt' }, { itemId: 'Äpfel' }],
            },
        ],
    },
};

describe('Bring! catalog', () => {
    it('takes the item names of the sections once', () => {
        expect(parseCatalog(file)).to.deep.equal(['Äpfel', 'Hackfleisch', 'Hackfleisch gemischt']);
    });

    it('reads a plain list of names as well', () => {
        expect(parseCatalog({ Milch: 'Milch', Brot: 'Brot' })).to.deep.equal(['Brot', 'Milch']);
    });

    it('loads the file and refuses an empty answer or an error', async () => {
        const ok = async () => new Response(JSON.stringify(file), { status: 200 });
        expect(await loadCatalog({ fetch: ok })).to.have.length(3);
        const bad = async () => new Response('no', { status: 403 });
        let err = null;
        await loadCatalog({ fetch: bad }).catch(e => (err = e));
        expect(err.message).to.contain('403');
        let none = null;
        await loadCatalog({ fetch: async () => new Response('{}', { status: 200 }) }).catch(e => (none = e));
        expect(none.message).to.contain('no items');
    });
});
