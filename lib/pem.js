'use strict';

const BLOCK = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;

/**
 * Finds the PEM blocks in a text and writes them cleanly again: one line per 64 characters, no matter how the
 * text was pasted (lost line breaks, spaces, Windows line ends).
 *
 * @param {unknown} text pasted text
 * @returns {{ type: string, pem: string }[]} the blocks
 */
function pemBlocks(text) {
    const out = [];
    for (const m of String(text || '').matchAll(BLOCK)) {
        const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
        if (body) {
            out.push({
                type: m[1],
                pem: `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${m[1]}-----\n`,
            });
        }
    }
    return out;
}

/**
 * @param {unknown} text pasted text
 * @returns {string} the certificate (with its chain, when there is one), empty when there is none
 */
function certificateOf(text) {
    return pemBlocks(text)
        .filter(b => b.type === 'CERTIFICATE')
        .map(b => b.pem)
        .join('');
}

/**
 * @param {unknown} text pasted text
 * @returns {string} the private key, empty when there is none
 */
function keyOf(text) {
    const b = pemBlocks(text).find(x => x.type.endsWith('PRIVATE KEY'));
    return b ? b.pem : '';
}

module.exports = { pemBlocks, certificateOf, keyOf };
