'use strict';

/**
 * Offer pictures for the Bring! list, taken over from the former BringManager script: only the picture hosts of
 * the shops are allowed, a picture over the limit is made smaller with ImageMagick (installed on the host),
 * a picture under the limit is handed to Bring! as the URL.
 */

const https = require('node:https');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');

const MAX_BYTES = 700 * 1024;
const MAX_DOWNLOAD = 5 * 1024 * 1024;
const THUMB_SIZE = 200;
// without ImageMagick a picture is only passed on when it is small
const THUMB_PASS = 300 * 1024;
const THUMB_KEEP = 500;
const THUMB_FAIL_MS = 10 * 60 * 1000;
const THUMB_PARALLEL = 4;
const HOSTS = [
    'img.rewe-static.de',
    'kaufland.media.schwarz',
    'offer-images.api.edeka',
    'img.hit.de',
    'dm.emea.cms.aldi.cx',
];
// ALDI Nord: the pictures are on a shared picture server (Scene7), so only the folder of ALDI Nord is allowed
const PATH_ONLY = { 's7g10.scene7.com': '/is/image/aldinord/' };
// Lidl: the host of the pictures is not fixed, so the picture servers of Lidl and of the Schwarz group are allowed
const HOST_ENDINGS = ['.lidlplus.com', '.lidl.de', '.assets.schwarz', '.media.schwarz', '.penny.de'];
const MAGICK = ['/usr/bin/magick', '/usr/bin/convert'];
const STEPS = [800, 720, 640, 560, 480, 400, 320, 256];

/**
 * @param {string} name host name
 * @returns {boolean} true for the picture servers of the shops
 */
function hostAllowed(name) {
    const host = String(name).toLowerCase();
    return HOSTS.includes(host) || HOST_ENDINGS.some(e => host.endsWith(e));
}

/**
 * @param {URL} u link of a picture
 * @returns {boolean} true when the host (and for a shared host the folder) belongs to a shop
 */
function urlAllowed(u) {
    const host = u.hostname.toLowerCase();
    return hostAllowed(host) || (PATH_ONLY[host] !== undefined && u.pathname.startsWith(PATH_ONLY[host]));
}

/**
 * @param {unknown} raw picture link of the offer
 * @param {string} shop "Kaufland" or other
 * @returns {string | null} https URL of an allowed host, otherwise null
 */
function imageUrl(raw, shop) {
    if (!raw || typeof raw !== 'string') {
        return null;
    }
    let s = raw.trim();
    if (s.startsWith('//')) {
        s = `https:${s}`;
    }
    if (/kaufland/i.test(shop) && /^\/?is\/image\/schwarz\//i.test(s)) {
        s = `https://kaufland.media.schwarz/${s.replace(/^\/+/, '')}`;
    }
    try {
        const u = new URL(s);
        if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) {
            return null;
        }
        return urlAllowed(u) ? u.href : null;
    } catch {
        return null;
    }
}

/**
 * @param {Buffer} bytes file content
 * @returns {'jpeg' | 'png' | 'webp'} type of the picture
 */
function imageType(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return 'jpeg';
    }
    if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        return 'png';
    }
    if (
        bytes.length >= 12 &&
        bytes.subarray(0, 4).toString('latin1') === 'RIFF' &&
        bytes.subarray(8, 12).toString('latin1') === 'WEBP'
    ) {
        return 'webp';
    }
    throw new Error('The picture is neither JPEG, PNG nor WebP');
}

/**
 * @param {string} link https link of an allowed host
 * @returns {Promise<Buffer>} the picture
 */
function download(link) {
    return new Promise((resolve, reject) => {
        let target;
        try {
            target = new URL(link);
        } catch {
            reject(new Error('Invalid picture link'));
            return;
        }
        if (target.protocol !== 'https:' || !urlAllowed(target)) {
            reject(new Error(`Picture host not allowed: ${target.hostname}`));
            return;
        }
        const req = https.get(
            target,
            { timeout: 20000, headers: { Accept: 'image/jpeg,image/png;q=0.9', 'User-Agent': 'ioBroker-ShelfMate' } },
            res => {
                if (res.statusCode !== 200) {
                    res.resume();
                    reject(new Error(`Picture download: HTTP ${res.statusCode}`));
                    return;
                }
                const chunks = [];
                let size = 0;
                res.on('data', part => {
                    size += part.length;
                    if (size > MAX_DOWNLOAD) {
                        req.destroy(new Error('Picture is larger than 5 MiB'));
                        return;
                    }
                    chunks.push(part);
                });
                res.on('end', () => resolve(Buffer.concat(chunks)));
                res.on('error', reject);
            },
        );
        req.on('timeout', () => req.destroy(new Error('Picture download timed out')));
        req.on('error', reject);
    });
}

/**
 * @returns {Promise<string>} path of ImageMagick
 */
async function magickPath() {
    for (const c of MAGICK) {
        try {
            await fs.access(c);
            return c;
        } catch {
            // try the next one
        }
    }
    throw new Error('ImageMagick is missing (/usr/bin/magick or /usr/bin/convert)');
}

/**
 * @param {string} exe program
 * @param {string[]} args arguments
 * @returns {Promise<void>} resolves when the program is done
 */
function run(exe, args) {
    return new Promise((resolve, reject) => {
        execFile(exe, args, { timeout: 60000 }, (error, _out, stderr) => {
            if (error) {
                reject(new Error(`ImageMagick: ${String(stderr || error.message).slice(0, 250)}`));
            } else {
                resolve();
            }
        });
    });
}

/**
 * Makes the picture smaller step by step until it is under the limit.
 *
 * @param {string} source file of the original
 * @param {string} target file for the result
 * @param {'jpeg' | 'png'} type picture type
 * @returns {Promise<number>} size of the result in bytes
 */
async function shrink(source, target, type) {
    const exe = await magickPath();
    for (let i = 0; i < STEPS.length; i++) {
        const args = [
            source,
            '-auto-orient',
            '-resize',
            `${STEPS[i]}x${STEPS[i]}>`,
            '-strip',
            ...(type === 'png'
                ? ['-depth', '8', '-define', 'png:compression-level=9']
                : ['-sampling-factor', '4:2:0', '-quality', String(Math.max(60, 85 - i * 4))]),
            `${type === 'png' ? 'PNG32' : 'JPEG'}:${target}`,
        ];
        await run(exe, args);
        const result = await fs.readFile(target);
        if (imageType(result) !== type) {
            throw new Error('ImageMagick changed the picture type');
        }
        if (result.length <= MAX_BYTES) {
            return result.length;
        }
    }
    throw new Error('The picture could not be made smaller than 700 KiB');
}

/**
 * Prepares the picture for the "saveItemImage" data point of the Bring! adapter.
 *
 * @param {string} name item name
 * @param {string} url picture link (see imageUrl)
 * @param {string} dir folder for the temporary file, must be allowed by the Bring! adapter
 * @returns {Promise<{ command: object, cleanup: () => Promise<void>, bytes: number, mode: string }>} command and clean-up
 */
async function prepare(name, url, dir) {
    const base = { name, createIfMissing: false, overwrite: true };
    const original = await download(url);
    const type = imageType(original);
    // Bring! takes JPEG and PNG, a WebP picture (HIT) is always converted
    if (type !== 'webp' && original.length <= MAX_BYTES) {
        return { command: { ...base, url }, cleanup: async () => {}, bytes: original.length, mode: 'url' };
    }
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = await fs.mkdtemp(path.join(dir, 'shelfmate-'));
    try {
        const outType = type === 'png' ? 'png' : 'jpeg';
        const ext = outType === 'png' ? '.png' : '.jpg';
        const src = path.join(tmp, `source${type === 'webp' ? '.webp' : ext}`);
        const out = path.join(tmp, `small${ext}`);
        await fs.writeFile(src, original, { mode: 0o600 });
        const bytes = await shrink(src, out, outType);
        return {
            command: { ...base, path: out },
            cleanup: () => fs.rm(tmp, { recursive: true, force: true }),
            bytes,
            mode: 'path',
        };
    } catch (e) {
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
        throw e;
    }
}

/**
 * @param {Buffer} bytes picture of any size
 * @returns {Promise<Buffer>} small JPEG on white ground
 */
function smallJpeg(bytes) {
    return new Promise((resolve, reject) => {
        magickPath()
            .then(exe => {
                const child = execFile(
                    exe,
                    [
                        '-',
                        '-auto-orient',
                        '-resize',
                        `${THUMB_SIZE}x${THUMB_SIZE}>`,
                        '-background',
                        'white',
                        '-alpha',
                        'remove',
                        '-alpha',
                        'off',
                        '-strip',
                        '-sampling-factor',
                        '4:2:0',
                        '-quality',
                        '80',
                        'JPEG:-',
                    ],
                    { encoding: 'buffer', timeout: 30000, maxBuffer: 2 * 1024 * 1024 },
                    (error, out, stderr) => {
                        if (error) {
                            reject(new Error(`ImageMagick: ${String(stderr || error.message).slice(0, 200)}`));
                        } else {
                            resolve(out);
                        }
                    },
                );
                child.stdin.on('error', () => {});
                child.stdin.end(bytes);
            })
            .catch(reject);
    });
}

/**
 * Small pictures of offers for the lists in the app: loaded once, made small and kept in memory. Only pictures
 * of the shop servers are loaded, the app can not name another address.
 */
class Thumbnails {
    /**
     * Starts with an empty store.
     */
    constructor() {
        this.cache = new Map();
        this.active = 0;
        this.waiting = [];
    }

    /**
     * @returns {Promise<void>} resolves when a download may start
     */
    slot() {
        if (this.active < THUMB_PARALLEL) {
            this.active++;
            return Promise.resolve();
        }
        return new Promise(resolve => this.waiting.push(resolve));
    }

    /**
     * Gives the place to the next one that waits.
     */
    release() {
        const next = this.waiting.shift();
        if (next) {
            next();
        } else {
            this.active--;
        }
    }

    /**
     * @param {string} link picture link, see imageUrl
     * @returns {Promise<{ bytes: Buffer, type: 'jpeg' | 'png' } | null>} the small picture, null when there is none
     */
    async get(link) {
        const old = this.cache.get(link);
        if (old && (old.pic || Date.now() - old.at < THUMB_FAIL_MS)) {
            this.cache.delete(link);
            this.cache.set(link, old);
            return old.pic;
        }
        let pic = null;
        await this.slot();
        try {
            const original = await download(link);
            try {
                pic = { bytes: await smallJpeg(original), type: 'jpeg' };
            } catch {
                // no ImageMagick: a small JPEG or PNG is passed on as it is
                let type = '';
                try {
                    type = imageType(original);
                } catch {
                    // not a picture
                }
                pic = type && type !== 'webp' && original.length <= THUMB_PASS ? { bytes: original, type } : null;
            }
        } catch {
            pic = null;
        } finally {
            this.release();
        }
        this.cache.set(link, { pic, at: Date.now() });
        while (this.cache.size > THUMB_KEEP) {
            this.cache.delete(this.cache.keys().next().value);
        }
        return pic;
    }
}

module.exports = { imageUrl, imageType, prepare, Thumbnails, MAX_BYTES, HOSTS };
