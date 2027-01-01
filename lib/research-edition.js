// The public repository only contains the approved edition's digest. The exact
// editorial JSON lives outside the static build, behind the book card check.
const { createHash } = require('node:crypto');
const REVISION = '94c14b0d04128b007aef98e5b126d452fd483806d1c9469d88f4bbd0b5890359';
const PATH = 'researchBooks/2026/editions/' + REVISION;
const hash = text => createHash('sha256').update(text).digest('hex');

async function readEdition(read, token) {
    const text = await read(PATH, token);
    if (typeof text !== 'string' || hash(text) !== REVISION) throw Error('invalid revision');
    return JSON.parse(text);
}

module.exports = { readEdition };
