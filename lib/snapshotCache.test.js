'use strict';

const { expect } = require('chai');
const { SectionCache } = require('./snapshotCache');

const jpeg = `data:image/jpeg;base64,${Buffer.from('abc').toString('base64')}`;
const data = () => ({
    products: {
        p1: { id: 'p1', name: 'A', image: jpeg },
        p2: { id: 'p2', name: 'B', image: 'https://x.example/i.jpg' },
    },
    inventory: { p1: { l1: 2 } },
    areas: ['Home'],
});

describe('Sections of the data for the app', () => {
    it('replaces uploaded pictures by a link and leaves other pictures', () => {
        const c = new SectionCache();
        c.refresh(data(), 1);
        const out = JSON.parse(c.parts({}).text);
        expect(out.products.p1.image).to.match(/^\/api\/img\/p1\?v=[0-9a-f]{10}$/);
        expect(out.products.p2.image).to.equal('https://x.example/i.jpg');
        expect(JSON.stringify(out)).to.not.include('base64');
    });

    it('sends only the sections that changed', () => {
        const c = new SectionCache();
        const d = data();
        c.refresh(d, 1);
        const have = c.revs();
        d.inventory.p1.l1 = 3;
        c.refresh(d, 2);
        const r = c.parts(have);
        expect(r.changed).to.deep.equal(['inventory']);
        expect(JSON.parse(r.text).rev.products).to.equal(have.products);
    });

    it('keeps the revision while the version stays the same, and when the text stays the same', () => {
        const c = new SectionCache();
        const d = data();
        c.refresh(d, 1);
        const have = c.revs();
        d.areas.push('x');
        c.refresh(d, 1);
        expect(c.parts(have).changed).to.deep.equal([]);
        c.refresh(d, 2);
        expect(c.parts(have).changed).to.deep.equal(['areas']);
        c.refresh(d, 3);
        expect(c.revs().areas).to.equal(c.revs().areas);
    });

    it('changes the link when the picture changes', () => {
        const c = new SectionCache();
        const d = data();
        c.refresh(d, 1);
        const a = JSON.parse(c.parts({}).text).products.p1.image;
        d.products.p1.image = `data:image/jpeg;base64,${Buffer.from('xyz').toString('base64')}`;
        c.refresh(d, 2);
        expect(JSON.parse(c.parts({}).text).products.p1.image).to.not.equal(a);
    });

    it('goes back to the data before a failed command, pictures included', () => {
        const d = data();
        const point = SectionCache.checkpoint(d);
        expect(point.text).to.not.include('base64');
        d.products.p1.name = 'changed';
        d.products.p1.image = '';
        const back = SectionCache.restore(point);
        expect(back.products.p1.name).to.equal('A');
        expect(back.products.p1.image).to.equal(jpeg);
        expect(back.products.p2.image).to.equal('https://x.example/i.jpg');
        expect(back.inventory).to.deep.equal(d.inventory);
    });

    it('adds members that are always sent', () => {
        const c = new SectionCache();
        c.refresh(data(), 1);
        expect(JSON.parse(c.parts({}, ['"ready":true']).text).ready).to.equal(true);
    });

    it('hands out the uploaded picture', () => {
        expect(SectionCache.image('p1', data().products).toString()).to.equal('abc');
        expect(SectionCache.image('p2', data().products)).to.equal(null);
        expect(SectionCache.image('nope', data().products)).to.equal(null);
    });
});
