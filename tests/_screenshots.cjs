const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let directory;
module.exports = function screenshotPath(name) {
    if (!directory) {
        const parent = process.env.TEST_RESULTS_DIR
            ? path.resolve(process.env.TEST_RESULTS_DIR, 'screenshots')
            : os.tmpdir();
        fs.mkdirSync(parent, { recursive: true });
        directory = fs.mkdtempSync(path.join(parent, path.basename(process.argv[1], '.cjs') + '-'));
    }
    return path.join(directory, name);
};
