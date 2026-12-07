const path = require('path');
const https = require('node:https');
const { tests } = require('@iobroker/testing');

function post(port, urlPath, body) {
    return new Promise((resolve, reject) => {
        const req = https.request(
            { host: '127.0.0.1', port, path: urlPath, method: 'POST', rejectUnauthorized: false },
            res => {
                let out = '';
                res.on('data', d => (out += d));
                res.on('end', () => resolve(JSON.parse(out)));
            },
        );
        req.on('error', reject);
        req.end(JSON.stringify(body));
    });
}

function get(port, urlPath) {
    return new Promise((resolve, reject) => {
        https
            .get({ host: '127.0.0.1', port, path: urlPath, rejectUnauthorized: false }, res => {
                let body = '';
                res.on('data', d => (body += d));
                res.on('end', () => resolve({ status: res.statusCode, body }));
            })
            .on('error', reject);
    });
}

// Run integration tests - See https://github.com/ioBroker/testing for a detailed explanation and further options
tests.integration(path.join(__dirname, '..'), {
    defineAdditionalTests({ suite }) {
        suite('ShelfMate shopping list script mode', getHarness => {
            it('writes a reorder item to the add state and removes it again', async function () {
                this.timeout(90000);
                const harness = getHarness();
                const list = 'bring.0.testliste';
                await harness.objects.setObjectAsync(list, {
                    type: 'channel',
                    common: { name: 'Testliste' },
                    native: {},
                });
                for (const s of ['content', 'saveItem', 'removeItem']) {
                    await harness.objects.setObjectAsync(`${list}.${s}`, {
                        type: 'state',
                        common: { name: s, type: 'string', role: 'json', read: true, write: true },
                        native: {},
                    });
                }
                await harness.states.setStateAsync(`${list}.content`, { val: '[]', ack: true });
                await harness.changeAdapterConfig('shelfmate', {
                    native: {
                        port: 18121,
                        shoppingMode: 'script',
                        shoppingAddItemId: `${list}.saveItem`,
                        shoppingContentId: `${list}.content`,
                        shoppingRemoveItemId: `${list}.removeItem`,
                        removeOnRestock: true,
                    },
                });
                await harness.startAdapterAndWait();
                let page;
                for (let i = 0; i < 30; i++) {
                    try {
                        page = await get(18121, '/api/snapshot');
                        break;
                    } catch {
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                }
                if (!page) {
                    throw new Error('Web server did not start');
                }
                const loc = await post(18121, '/api/command', {
                    id: 'b1',
                    action: 'saveLocation',
                    location: { group: 'Wohnung', name: 'Regal', qr: 'Wohnung\nRegal' },
                });
                const prod = await post(18121, '/api/command', {
                    id: 'b2',
                    action: 'saveProduct',
                    product: { name: 'Bringmehl', type: 'count', minStock: 1 },
                });
                await post(18121, '/api/command', {
                    id: 'b3',
                    action: 'changeStock',
                    productId: prod.productId,
                    locationId: loc.locationId,
                    delta: 2,
                });
                await post(18121, '/api/command', {
                    id: 'b4',
                    action: 'changeStock',
                    productId: prod.productId,
                    locationId: loc.locationId,
                    delta: -1,
                });
                let saved = null;
                for (let i = 0; i < 20 && !saved; i++) {
                    await new Promise(resolve => setTimeout(resolve, 250));
                    saved = await harness.states.getStateAsync(`${list}.saveItem`);
                }
                if (!saved || saved.val !== 'Bringmehl') {
                    throw new Error(`Unexpected saveItem: ${JSON.stringify(saved)}`);
                }
                await harness.states.setStateAsync(`${list}.content`, {
                    val: JSON.stringify([{ name: 'Bringmehl', specification: '' }]),
                    ack: true,
                });
                await post(18121, '/api/command', {
                    id: 'b5',
                    action: 'changeStock',
                    productId: prod.productId,
                    locationId: loc.locationId,
                    delta: 1,
                });
                let removed = null;
                for (let i = 0; i < 20 && !removed; i++) {
                    await new Promise(resolve => setTimeout(resolve, 250));
                    removed = await harness.states.getStateAsync(`${list}.removeItem`);
                }
                if (!removed || removed.val !== 'Bringmehl') {
                    throw new Error(`Item was not removed: ${JSON.stringify(removed)}`);
                }
                const manual = await post(18121, '/api/shopping/remove', { names: ['bringmehl'] });
                if (!manual.ok || !manual.removed) {
                    throw new Error(`Manual removal failed: ${JSON.stringify(manual)}`);
                }
            });
        });

        suite('ShelfMate scanner mode', getHarness => {
            it('books by scanned codes only while the mode is on', async function () {
                this.timeout(90000);
                const harness = getHarness();
                await harness.changeAdapterConfig('shelfmate', { native: { port: 18122, scannerTimeout: 3 } });
                await harness.startAdapterAndWait();
                let ok = false;
                for (let i = 0; i < 30 && !ok; i++) {
                    try {
                        await get(18122, '/api/snapshot');
                        ok = true;
                    } catch {
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                }
                const loc = await post(18122, '/api/command', {
                    id: 's1',
                    action: 'saveLocation',
                    location: { group: 'Home', name: 'Shelf', qr: 'Home\nShelf' },
                });
                const prod = await post(18122, '/api/command', {
                    id: 's2',
                    action: 'saveProduct',
                    product: { name: 'Scanpasta', type: 'count', ean: '4000000000017' },
                });
                const scan = async code => {
                    await harness.states.setStateAsync('shelfmate.0.scanner.input', { val: code, ack: false });
                    await new Promise(resolve => setTimeout(resolve, 600));
                };
                const stock = async () => {
                    const snap = JSON.parse((await get(18122, '/api/snapshot')).body);
                    return Number(
                        ((snap.inventory || snap.data?.inventory || {})[prod.productId] || {})[loc.locationId] || 0,
                    );
                };
                await scan('4000000000017');
                await scan('Home\nShelf');
                if ((await stock()) !== 0) {
                    throw new Error('Booked although the scanner mode was off');
                }
                await harness.states.setStateAsync('shelfmate.0.scanner.active', { val: true, ack: false });
                await new Promise(resolve => setTimeout(resolve, 600));
                await scan('4000000000017');
                await scan('Home\nShelf');
                if ((await stock()) !== 1) {
                    throw new Error(`Stock in failed: ${await stock()}`);
                }
                await scan('4000000000017');
                await scan('4000000000017');
                await new Promise(resolve => setTimeout(resolve, 4500));
                if ((await stock()) !== 0) {
                    throw new Error(`Automatic take out failed: ${await stock()}`);
                }
                const result = await harness.states.getStateAsync('shelfmate.0.scanner.result');
                if (!result || !/Scanpasta/.test(String(result.val))) {
                    throw new Error(`Unexpected result: ${JSON.stringify(result)}`);
                }
            });
        });

        suite('ShelfMate web server', getHarness => {
            it('serves the app and an empty snapshot over HTTPS with the ioBroker certificate', async function () {
                this.timeout(60000);
                const harness = getHarness();
                await harness.changeAdapterConfig('shelfmate', { native: { port: 18120 } });
                await harness.startAdapterAndWait();
                let page;
                for (let i = 0; i < 30; i++) {
                    try {
                        page = await get(18120, '/');
                        break;
                    } catch {
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                }
                if (!page) {
                    throw new Error('Web server did not start');
                }
                if (page.status !== 200 || !page.body.includes('ShelfMate')) {
                    throw new Error(`App not served: ${page.status}`);
                }
                const cert = await get(18120, '/iobrokerZertifikat.cer');
                if (cert.status !== 200) {
                    throw new Error(`Certificate download failed: ${cert.status}`);
                }
                const snap = JSON.parse((await get(18120, '/api/snapshot')).body);
                if (!snap.ready) {
                    throw new Error('Unexpected snapshot');
                }
                const saved = await post(18120, '/api/command', {
                    id: 't1',
                    action: 'saveProduct',
                    product: { name: `Testmehl${Date.now()}`, type: 'count' },
                });
                if (!saved.ok) {
                    throw new Error(`Command failed: ${saved.error}`);
                }
                const imp = await post(18120, '/api/command', {
                    id: 't2',
                    action: 'importData',
                    data: {
                        products: { a1: { name: 'Importreis' } },
                        locations: {},
                        inventory: {},
                        history: [],
                        areas: [],
                    },
                });
                if (!imp.ok) {
                    throw new Error(`Import failed: ${imp.error}`);
                }
                const after = JSON.parse((await get(18120, '/api/snapshot')).body);
                if (!after.products.a1) {
                    throw new Error('Imported product missing');
                }
                const state = await harness.states.getStateAsync('shelfmate.0.info.connection');
                if (!state || state.val !== true) {
                    throw new Error('info.connection is not true');
                }
            });
        });
    },
});
