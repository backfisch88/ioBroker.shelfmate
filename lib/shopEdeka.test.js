'use strict';

const { expect } = require('chai');
const { cleanMarket, cleanMarkets, dayOf, parsePage, updateArchive, fetchEdeka } = require('./shopEdeka');

const PICTURE = 'https://offer-images.api.edeka/a.png?imwidth=360';

/**
 * @param {object} over values of the offer
 * @param {{ text?: string, picture?: string }} [more] text and picture of the card
 * @returns {string} one offer card the way the market page shows it
 */
function card(over = {}, more = {}) {
    const data = {
        promotion_item_name: 'Clementinen',
        promotion_type: 'OFFER',
        promotion_item_category: 'Obst & Gemüse',
        promotion_item_price: 3.49,
        promotion_item_expiration_date: '2026-12-05T00:00:00Z',
        promotion_id: '16199683',
        ...over,
    };
    const attr = JSON.stringify(['show_promotion', data])
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;');
    const { text = 'aus Spanien, Klasse I, 2,3 kg, (1 kg = 1,52)', picture = PICTURE } = more;
    return `<li><article class="x group-[.grid]/card:order-2" data-tracking-event="${attr}" data-tracking-trigger="reveal">
      <h4><a href="#angebot-1"><span class="sr-only">Angebot:</span> ${data.promotion_item_name}</a></h4>
      <p class="line-clamp-2">
        ${text}
      </p>
      <img src="${picture}" sizes="90vw" alt="">
    </article><dialog><p class="line-clamp-2">dialog</p></dialog></li>`;
}

const page = (market, ...cards) =>
    `<script type="application/ld+json">{"item":"https:\/\/www.edeka.de\/maerkte\/${market}\/angebote\/"}</script>${cards.join('')}`;

/**
 * @param {Record<string, { status?: number, body?: string, location?: string }>} answers answer by path
 * @param {string[]} [asked] collects the paths that were asked
 * @returns {Function} fake for fetch
 */
function fakeRequest(answers, asked = []) {
    return async (url, init) => {
        const u = new URL(url);
        asked.push(u.pathname);
        expect(u.host).to.equal('www.edeka.de');
        expect(init.redirect).to.equal('manual');
        const a = answers[u.pathname] || { status: 404 };
        const status = a.status || 200;
        return {
            ok: status === 200,
            status,
            headers: { get: name => (name === 'location' ? a.location || null : null) },
            text: async () => a.body || '',
        };
    };
}

const path = market => `/maerkte/${market}/angebote/`;
const NOW = new Date('2026-12-05T10:00:00Z');

async function failure(options) {
    try {
        await fetchEdeka(options);
    } catch (e) {
        return e.message;
    }
    return '';
}

describe('EDEKA offers', () => {
    it('accepts only digits as market numbers, a leading zero stays', () => {
        expect(cleanMarket(' 042168 ')).to.equal('042168');
        expect(cleanMarket('abc')).to.equal('');
        expect(cleanMarket('123')).to.equal('');
        expect(cleanMarkets('54321, 67890;54321')).to.deep.equal(['54321', '67890']);
        expect(cleanMarkets('54321 67890 11111 22222')).to.have.length(3);
        expect(cleanMarkets('54321, x')).to.deep.equal([]);
        expect(cleanMarkets('')).to.deep.equal([]);
    });

    it('reads the end of an offer as a day', () => {
        expect(dayOf('2026-12-05T00:00:00Z')).to.equal('2026-12-05');
        expect(dayOf('')).to.equal('');
        expect(dayOf(null)).to.equal('');
    });

    it('turns a card into the format of the offer scripts, without a start', () => {
        const r = parsePage(page('042168', card()), '042168');
        expect(r.offers[0]).to.include({
            id: '16199683',
            name: 'Clementinen',
            beschreibung: 'aus Spanien, Klasse I, 2,3 kg, (1 kg = 1,52)',
            kategorie: 'Obst & Gemüse',
            preisEuro: 3.49,
            bild: PICTURE,
            gueltigVon: '',
            gueltigBis: '2026-12-05',
            filiale: '042168',
        });
    });

    it('counts a highlight that is shown twice once and keeps its group', () => {
        const r = parsePage(
            page('042168', card({ promotion_item_category: 'Sonstiges' }, { picture: '' }), card()),
            '042168',
        );
        expect(r).to.include({ total: 1, skipped: 0 });
        expect(r.offers[0]).to.include({ kategorie: 'Obst & Gemüse', bild: PICTURE });
    });

    it('takes no offer without price or end and no picture from another site', () => {
        const r = parsePage(
            page(
                '042168',
                card({ promotion_id: '1', promotion_item_price: null }),
                card({ promotion_id: '2', promotion_item_price: 0 }),
                card({ promotion_id: '3', promotion_item_expiration_date: null }),
                card({ promotion_id: '4' }, { picture: 'https://evil.test/a.png' }),
                card({ promotion_id: '5', promotion_type: 'COUPON' }),
            ),
            '042168',
        );
        expect(r).to.include({ total: 4, skipped: 3 });
        expect(r.offers[0].bild).to.equal('');
    });

    it('refuses a page of another market and a page without offers', () => {
        expect(() => parsePage(page('111111', card()), '042168')).to.throw('does not belong');
        expect(() => parsePage(page('042168'), '042168')).to.throw('no offers');
    });

    it('reads two markets and counts the same offer once', async () => {
        const asked = [];
        const r = await fetchEdeka({
            markets: '042168, 67890',
            now: NOW,
            fetchImpl: fakeRequest(
                {
                    [path('042168')]: { body: page('042168', card()) },
                    [path('67890')]: { body: page('67890', card({ promotion_id: '77' })) },
                },
                asked,
            ),
        });
        expect(asked).to.deep.equal([path('042168'), path('67890')]);
        expect(r.all).to.have.length(1);
        expect(r.current).to.have.length(1);
        expect(r.next).to.have.length(0);
        expect(r.markets).to.deep.equal(['042168', '67890']);
    });

    it('follows a redirect only within edeka.de', async () => {
        const r = await fetchEdeka({
            markets: '54321',
            now: NOW,
            fetchImpl: fakeRequest({
                [path('54321')]: { status: 301, location: '/neu/' },
                '/neu/': { body: page('54321', card()) },
            }),
        });
        expect(r.all).to.have.length(1);
        const message = await failure({
            markets: '54321',
            fetchImpl: fakeRequest({ [path('54321')]: { status: 301, location: 'https://evil.test/' } }),
        });
        expect(message).to.contain('Redirect refused');
    });

    it('stops after HTTP 429, explains a 404 and refuses a wrong number', async () => {
        const asked = [];
        expect(
            await failure({
                markets: '54321,67890',
                fetchImpl: fakeRequest({ [path('54321')]: { status: 429 } }, asked),
            }),
        ).to.contain('HTTP 429');
        expect(asked).to.have.length(1);
        expect(await failure({ markets: '73660', fetchImpl: fakeRequest({}) })).to.contain('edeka.de/maerkte/');
        expect(await failure({ markets: 'abc' })).to.contain('not valid');
    });

    it('keeps the picture in the archive once it was known', () => {
        const a = parsePage(page('54321', card()), '54321').offers[0];
        const first = updateArchive([], [a], '2026-12-04');
        const again = updateArchive(first, [{ ...a, bild: '' }], '2026-12-04');
        expect(again).to.have.length(1);
        expect(again[0].bild).to.equal(PICTURE);
    });
});
