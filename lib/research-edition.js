// The public repository only contains the approved edition's digest. The exact
// editorial JSON lives outside the static build, behind the book card check.
const { createHash, timingSafeEqual } = require('node:crypto');
const REVISION = '94c14b0d04128b007aef98e5b126d452fd483806d1c9469d88f4bbd0b5890359';
const PUBLICATION_PROOF = 'b551f492cf84337d0343a2c96862dd9d6de8e8747ab804e209ad82ac965307c0';
const PATH = 'researchBooks/2026/editions/' + REVISION;
const hash = text => createHash('sha256').update(text).digest('hex');

async function readEdition(read, token) {
    const text = await read(PATH, token);
    if (typeof text !== 'string' || hash(text) !== REVISION) throw Error('invalid revision');
    return JSON.parse(text);
}

// One-use release, restricted to these exact bytes. No client-supplied path,
// arbitrary updates, overwrites, guest tokens or reusable publishing keys.
async function install(body, res, { DB, getAccessToken }) {
    const { text, proof } = body;
    if (process.env.VERCEL_ENV !== 'production' || typeof proof !== 'string' ||
        !/^[0-9a-f]{64}$/.test(proof) ||
        !timingSafeEqual(Buffer.from(hash(proof)), Buffer.from(PUBLICATION_PROOF))) {
        return res.status(403).json({ error: 'forbidden' });
    }
    if (typeof text !== 'string' || hash(text) !== REVISION) return res.status(400).json({ error: 'wrong revision' });
    try {
        const token = await getAccessToken();
        const r = await fetch(DB + '/' + PATH + '.json', {
            method: 'PUT',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'If-Match': 'null_etag' },
            body: JSON.stringify(text), signal: AbortSignal.timeout(10000),
        });
        if (r.status === 412) return res.status(409).json({ error: 'already installed' });
        if (!r.ok || hash(await r.json()) !== REVISION) throw Error();
        return res.status(201).json({ revision: REVISION, count: JSON.parse(text).length });
    } catch { return res.status(502).json({ error: 'release unavailable' }); }
}

module.exports = { install, readEdition };
