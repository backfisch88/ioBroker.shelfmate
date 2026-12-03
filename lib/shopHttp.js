'use strict';

const https = require('node:https');

const MAX_REDIRECTS = 3;

/**
 * Reads a page over HTTPS from one fixed host. Redirects are followed only on the same host, the answer is limited
 * in size and every request has a time limit.
 *
 * @param {object} o options
 * @param {string} o.host host name, the only host that is contacted
 * @param {string} o.path path with query
 * @param {Record<string, string>} [o.headers] request headers
 * @param {number} [o.timeoutMs] time limit of the request
 * @param {number} [o.maxBytes] size limit of the answer
 * @param {Buffer | string} [o.cert] client certificate (PEM)
 * @param {Buffer | string} [o.key] private key of the client certificate (PEM)
 * @param {typeof https.request} [o.request] request function, for tests
 * @param {number} [o.redirects] redirects done so far
 * @returns {Promise<string>} the answer as text
 */
function httpGet(o) {
    const redirects = o.redirects || 0;
    const maxBytes = o.maxBytes || 12 * 1024 * 1024;
    return new Promise((resolve, reject) => {
        if (redirects > MAX_REDIRECTS) {
            reject(new Error('Too many redirects'));
            return;
        }
        const request = o.request || https.request;
        const req = request(
            {
                hostname: o.host,
                port: 443,
                path: o.path,
                method: 'GET',
                headers: o.headers || {},
                timeout: o.timeoutMs || 25000,
                ...(o.cert ? { cert: o.cert, key: o.key } : {}),
            },
            res => {
                const code = res.statusCode || 0;
                if (code >= 300 && code < 400 && res.headers.location) {
                    res.resume();
                    const to = String(res.headers.location);
                    let next = null;
                    if (to.startsWith('/') && !to.startsWith('//')) {
                        next = to;
                    } else if (to.startsWith(`https://${o.host}/`)) {
                        next = to.substring(`https://${o.host}`.length);
                    }
                    if (!next) {
                        reject(new Error(`Redirect to another host: ${to.slice(0, 80)}`));
                        return;
                    }
                    resolve(httpGet({ ...o, path: next, redirects: redirects + 1 }));
                    return;
                }
                if (code !== 200) {
                    res.resume();
                    reject(new Error(`HTTP ${code}`));
                    return;
                }
                const chunks = [];
                let size = 0;
                res.on('data', part => {
                    size += part.length;
                    if (size > maxBytes) {
                        req.destroy(new Error('Answer is too large'));
                        return;
                    }
                    chunks.push(part);
                });
                res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
                res.on('error', reject);
            },
        );
        req.on('timeout', () => req.destroy(new Error('Timeout')));
        req.on('error', reject);
        req.end();
    });
}

module.exports = { httpGet };
