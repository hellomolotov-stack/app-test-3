const fs = require('node:fs/promises');
const path = require('node:path');
const { build } = require('esbuild');

const root = path.resolve(__dirname, '..');

// Load complete app modules, including their static and dynamic dependencies.
// Tests can expose private entry points or inject adapters in the test bundle only.
module.exports = async function bundle(contents, hooks = {}) {
    const seen = new Set();
    const result = await build({
        stdin: { contents, resolveDir: root },
        bundle: true, write: false, format: 'iife',
        plugins: [{
            name: 'test-adapters',
            setup(builder) {
                builder.onLoad({ filter: /\.js$/ }, async ({ path: file }) => {
                    const key = path.relative(root, file).split(path.sep).join('/');
                    if (!Object.hasOwn(hooks, key)) return;
                    seen.add(key);
                    return { contents: await fs.readFile(file, 'utf8') + '\n' + hooks[key] };
                });
            },
        }],
    });
    for (const key of Object.keys(hooks)) {
        if (!seen.has(key)) throw new Error('Missing fixture module: ' + key);
    }
    return result.outputFiles[0].text;
};
