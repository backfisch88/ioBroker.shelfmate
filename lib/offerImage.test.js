'use strict';

const { expect } = require('chai');
const { imageUrl, imageType, Thumbnails } = require('./offerImage');

describe('Offer picture addresses', () => {
    it('allows the picture servers of the shops', () => {
        expect(imageUrl('https://img.rewe-static.de/x.png', 'REWE')).to.equal('https://img.rewe-static.de/x.png');
        expect(imageUrl('/is/image/schwarz/abc', 'Kaufland')).to.equal(
            'https://kaufland.media.schwarz/is/image/schwarz/abc',
        );
        expect(imageUrl('https://offers-images.lidlplus.com/a.jpg', 'Lidl')).to.equal(
            'https://offers-images.lidlplus.com/a.jpg',
        );
        expect(imageUrl('https://offer-images.api.edeka/a.jpg', 'EDEKA')).to.equal(
            'https://offer-images.api.edeka/a.jpg',
        );
        expect(imageUrl('https://imgproxy-retcat.assets.schwarz/a/b.jpg', 'Lidl')).to.contain(
            'imgproxy-retcat.assets.schwarz',
        );
    });

    it('accepts PENNY pictures from the cdn with the query kept', () => {
        const url =
            'https://cdn.penny.de/dam/jcr:6b9f5575-102b-4a7b-b934-5d3608a859eb/47840350.png?impolicy=penny&imwidth=400';
        expect(imageUrl(url, 'PENNY')).to.equal(url);
    });

    it('accepts HIT pictures and knows WebP', () => {
        expect(imageUrl('https://img.hit.de/2024/49/a/1_720px.webp', 'HIT')).to.equal(
            'https://img.hit.de/2024/49/a/1_720px.webp',
        );
        expect(imageUrl('https://evil.hit.de.example.com/a.webp', 'HIT')).to.equal(null);
        const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);
        expect(imageType(webp)).to.equal('webp');
        expect(() => imageType(Buffer.from('GIF89a......'))).to.throw('neither JPEG, PNG nor WebP');
    });

    it('accepts ALDI pictures, the shared Scene7 host only in the folder of ALDI Nord', () => {
        const sued = 'https://dm.emea.cms.aldi.cx/is/image/aldiprodeu/product/jpg/scaleWidth/600/9380a71d-07e8';
        expect(imageUrl(sued, 'ALDI')).to.equal(sued);
        const nord = 'https://s7g10.scene7.com/is/image/aldinord/6276_24_2026_eisbergsalat_02_on';
        expect(imageUrl(nord, 'ALDI')).to.equal(nord);
        expect(imageUrl('https://s7g10.scene7.com/is/image/anderer/x', 'ALDI')).to.equal(null);
        expect(imageUrl('https://s7g10.scene7.com/is/content/aldinord/x', 'ALDI')).to.equal(null);
        expect(imageUrl('https://evil.example.com/is/image/aldinord/x', 'ALDI')).to.equal(null);
    });

    it('refuses everything else', () => {
        expect(imageUrl('http://img.rewe-static.de/x.png', 'REWE')).to.equal(null);
        expect(imageUrl('https://evil.example.com/a.jpg', 'Lidl')).to.equal(null);
        expect(imageUrl('https://lidl.de.evil.example.com/a.jpg', 'Lidl')).to.equal(null);
        expect(imageUrl('https://evil-lidlplus.com/a.jpg', 'Lidl')).to.equal(null);
        expect(imageUrl('https://user:pw@www.lidl.de/a.jpg', 'Lidl')).to.equal(null);
        expect(imageUrl('', 'Lidl')).to.equal(null);
    });
});

describe('Small offer pictures', () => {
    it('loads nothing from a server that is not a shop server and remembers the failure', async () => {
        const t = new Thumbnails();
        expect(await t.get('https://evil.example.com/a.jpg')).to.equal(null);
        expect(t.cache.size).to.equal(1);
        expect(await t.get('http://img.rewe-static.de/a.jpg')).to.equal(null);
    });

    it('keeps only a limited number of pictures', async () => {
        const t = new Thumbnails();
        for (let i = 0; i < 520; i++) {
            t.cache.set(`https://x.example/${i}`, { pic: null, at: 0 });
        }
        await t.get('https://evil.example.com/b.jpg');
        expect(t.cache.size).to.be.at.most(500);
    });
});
