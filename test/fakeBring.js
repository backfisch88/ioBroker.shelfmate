'use strict';

/**
 * A small Bring! server in memory: login, lists, the list with attributes, details, changes, remove, pictures.
 *
 * @param {{ expireOnce?: boolean }} [opts] options
 */
function fakeBring(opts = {}) {
    const state = {
        logins: 0,
        items: [],
        details: [],
        calls: [],
        expire: Boolean(opts.expireOnce),
        seq: 0,
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status });
    const fetchFn = async (url, init = {}) => {
        const path = String(url).replace('https://api.getbring.com/rest/v2/', '');
        const method = init.method || 'GET';
        state.calls.push(`${method} ${path}`);
        if (path === 'bringauth') {
            state.logins++;
            return json({ uuid: 'u1', access_token: `t${state.logins}`, token_type: 'Bearer' });
        }
        if (state.expire && init.headers.Authorization === 'Bearer t1') {
            state.expire = false;
            return new Response(null, { status: 401 });
        }
        if (path === 'bringusers/u1/lists') {
            return json({
                lists: [
                    { listUuid: 'L1', name: 'Einkauf' },
                    { listUuid: 'L2', name: 'Baumarkt' },
                ],
            });
        }
        if (path === 'bringlists/L1' && method === 'GET') {
            return json({ items: { purchase: state.items, recently: [] } });
        }
        if (path === 'bringlists/L1/details') {
            return json(state.details);
        }
        if (path === 'bringlists/L1/items' && method === 'PUT') {
            for (const c of JSON.parse(init.body).changes) {
                let it = state.items.find(x => x.itemId === c.itemId);
                if (c.operation === 'TO_PURCHASE') {
                    if (!it) {
                        it = { itemId: c.itemId, uuid: `i${++state.seq}`, attributes: [] };
                        state.items.push(it);
                    }
                    it.specification = c.spec;
                } else if (c.operation === 'ATTRIBUTE_UPDATE') {
                    it.attributes = [{ type: 'PURCHASE_CONDITIONS', content: c.attribute.content }];
                }
            }
            return new Response(null, { status: 204 });
        }
        if (path === 'bringlists/L1' && method === 'PUT') {
            const gone = init.body.get('remove');
            state.items = state.items.filter(x => x.itemId !== gone);
            return new Response(null, { status: 204 });
        }
        if (path === 'bringlistitemdetails/' && method === 'POST') {
            const m = /name="itemId"\r\n\r\n([^\r]*)/.exec(Buffer.from(init.body).toString('latin1'));
            state.details.push({ uuid: `d${++state.seq}`, itemId: m[1] });
            return new Response(null, { status: 204 });
        }
        if (/^bringlistitemdetails\/d\d+\/image$/.test(path) && method === 'PUT') {
            const d = state.details.find(x => path.includes(x.uuid));
            d.imageUrl = `https://img.example/${d.uuid}-${++state.seq}.jpg`;
            return json({ imageUrl: d.imageUrl });
        }
        return new Response('not found', { status: 404 });
    };
    return { state, fetchFn };
}

module.exports = { fakeBring };
