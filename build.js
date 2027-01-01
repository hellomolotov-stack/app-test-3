const fs = require('fs');
const path = require('path');
const { minify } = require('terser');

const sourceDirs = ['js', 'js/ui'];
const outputDir = 'dist';

// Создаём выходную папку
if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
}

function copyFile(src, dest) {
    const destDir = path.dirname(dest);
    if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
    }
    fs.copyFileSync(src, dest);
}

async function processJavaScript(srcPath, destPath) {
    try {
        const code = fs.readFileSync(srcPath, 'utf8');
        const result = await minify(code, {
            compress: true,
            mangle: true,
            format: {
                comments: false,
            },
        });
        fs.writeFileSync(destPath, result.code, 'utf8');
        return true;
    } catch (err) {
        console.error(`✖ ошибка в ${srcPath}:`, err.message);
        return false;
    }
}

async function processFile(srcPath, destPath, isJs) {
    if (isJs) {
        const success = await processJavaScript(srcPath, destPath);
        if (!success) {
            copyFile(srcPath, destPath);
            console.log(`   скопирован (fallback): ${path.relative('.', destPath)}`);
        } else {
            console.log(`✔ обфусцирован: ${path.relative('.', destPath)}`);
        }
    } else {
        copyFile(srcPath, destPath);
        console.log(`   копирован: ${path.relative('.', destPath)}`);
    }
}

async function processDirectory(srcDir, outDir) {
    if (!fs.existsSync(srcDir)) {
        console.warn(`⚠️  папка не найдена: ${srcDir}, пропускаю`);
        return;
    }
    fs.mkdirSync(outDir, { recursive: true });

    const files = fs.readdirSync(srcDir, { withFileTypes: true });
    for (const file of files) {
        const srcPath = path.join(srcDir, file.name);
        const destPath = path.join(outDir, file.name);

        if (file.isDirectory()) {
            await processDirectory(srcPath, destPath);
        } else {
            const isJs = file.name.endsWith('.js');
            await processFile(srcPath, destPath, isJs);
        }
    }
}

(async () => {
    // Обрабатываем папки js и js/ui
    for (const dir of sourceDirs) {
        const srcDir = path.join('.', dir);
        const outDir = path.join(outputDir, dir);
        await processDirectory(srcDir, outDir);
    }

    // Копируем index.html и style.css в dist
    for (const file of ['index.html', 'style.css']) {
        if (fs.existsSync(file)) {
            copyFile(file, path.join(outputDir, file));
            console.log(`   копирован: ${file}`);
        }
    }

    // Переносим растровые ассеты Люмена в deployable output.
    if (fs.existsSync('assets')) {
        // Retired 3D medal files must not survive a cached deployment build.
        fs.rmSync(path.join(outputDir, 'assets', 'achievements'), { recursive: true, force: true });
        fs.rmSync(path.join(outputDir, 'js', 'medals'), { recursive: true, force: true });
        await processDirectory('assets', path.join(outputDir, 'assets'));
    }

    // Библиотека карт – со своего домена (js/ui/maplibre-loader.js): unpkg.com из России часто медленный.
    // Папка с версией в имени кэшируется навсегда (vercel.json, /assets/vendor/).
    try {
        const mlDir = path.join('node_modules', 'maplibre-gl', 'dist');
        const version = require('maplibre-gl/package.json').version;
        const out = path.join(outputDir, 'assets', 'vendor', `maplibre-gl-${version}`);
        for (const file of ['maplibre-gl.js', 'maplibre-gl.css', 'LICENSE.txt']) copyFile(path.join(mlDir, file), path.join(out, file));
        console.log(`   копирован: maplibre-gl ${version} → ${path.relative('.', out)}`);
    } catch (err) {
        console.warn('⚠️  maplibre-gl не скопирован, карты пойдут с unpkg.com:', err.message);
    }

    // Картинки со стороннего хостинга – к себе и в WebP (см. localizeImages ниже)
    const localImages = await localizeImages();

    // Один файл приложения вместо ~33 модулей (см. bundleApp ниже). Не получилось – остаются модули.
    try {
        await bundleApp(localImages);
    } catch (err) {
        console.error('✖ бандл не собран, остаются отдельные модули:', err.message);
        copyFile('index.html', path.join(outputDir, 'index.html'));
    }

    console.log('✅ Сборка завершена. Папка dist готова к деплою.');
})();

// Замеры 08–10.10: даже из кэша главная у части людей рисовалась 5–10 с – телефон при каждом
// запуске сверял с сервером ~33 модуля js/ (no-cache). Собираем их в один файл с хэшем в имени:
// он кэшируется навсегда (vercel.json, /js/b/), новая версия = новое имя, сверять нечего.
// Исходные модули в dist остаются – на случай, если кто-то откроет старую страницу.
async function bundleApp(localImages = {}) {
    const esbuild = require('esbuild');
    // адреса картинок со стороннего хостинга заменяем на свои ещё до сборки – хэш файла учитывает замену
    const replaceImages = {
        name: 'local-images',
        setup(build) {
            const urls = Object.keys(localImages);
            if (!urls.length) return;
            build.onLoad({ filter: /\.js$/ }, args => {
                let contents = fs.readFileSync(args.path, 'utf8');
                urls.forEach(url => { contents = contents.split(url).join(localImages[url]); });
                return { contents, loader: 'js' };
            });
        }
    };
    const outdir = path.join(outputDir, 'js', 'b');
    fs.rmSync(outdir, { recursive: true, force: true });
    const result = await esbuild.build({
        entryPoints: { app: 'js/main.js' },
        bundle: true,
        format: 'esm',
        // import() – отдельные файлы: админка, чат-помощник и прочее редкое не грузятся у всех при запуске
        splitting: true,
        chunkNames: '[name]-[hash]',
        minify: true,
        legalComments: 'none',
        outdir,
        entryNames: '[name]-[hash]',
        metafile: true,
        logLevel: 'warning',
        plugins: [replaceImages]
    });
    const outputs = result.metafile.outputs;
    const entry = Object.keys(outputs).find(f => outputs[f].entryPoint === 'js/main.js');
    if (!entry) throw new Error('нет входного файла');
    const rel = f => path.relative(outputDir, f).split(path.sep).join('/');
    // всё, что входной файл тянет сразу (со всеми вложенными общими частями), – качаем параллельно с ним
    const eagerSet = new Set();
    const walk = file => (outputs[file]?.imports || []).forEach(i => {
        if (i.kind !== 'import-statement' || eagerSet.has(i.path)) return;
        eagerSet.add(i.path);
        walk(i.path);
    });
    walk(entry);
    const eager = [...eagerSet].map(rel);
    const preload = [rel(entry), ...eager].map(h => `<link rel="modulepreload" href="${h}">`).join('\n    ');

    const htmlPath = path.join(outputDir, 'index.html');
    let html = fs.readFileSync(htmlPath, 'utf8');
    const block = /<!-- modulepreload:start[^>]*-->[\s\S]*?<!-- modulepreload:end -->/;
    const script = /<script type="module" src="js\/main\.js[^"]*"><\/script>/;
    if (!block.test(html) || !script.test(html)) throw new Error('index.html: не нашёл modulepreload или main.js');
    html = html.replace(block, `<!-- modulepreload:start – один файл приложения (собран build.js) -->\n    ${preload}\n    <!-- modulepreload:end -->`)
               .replace(script, `<script type="module" src="${rel(entry)}"></script>`);
    const crypto = require('crypto');
    const css = fs.readFileSync(path.join(outputDir, 'style.css'));
    const cssVersion = crypto.createHash('sha256').update(css).digest('hex').slice(0, 16);
    html = html.replace(/style\.css\?v=[^"'\s>]+/g, `style.css?v=${cssVersion}`);
    const bookCss = fs.readFileSync(path.join(outputDir, 'assets/research/book.css'));
    const bookUrl = 'assets/research/book.css?v=' + crypto.createHash('sha256').update(bookCss).digest('hex').slice(0, 16);
    html = html.replace('assets/research/book.css?v=1', bookUrl);
    fs.writeFileSync(htmlPath, html, 'utf8');
    const workerTemplate = fs.readFileSync('sw.js', 'utf8');
    const cssUrl = html.match(/href="(style\.css[^" ]*)"/)?.[1] || 'style.css';
    // Календарь V2 загружается через import(). Кэшируем его и статические зависимости
    // отдельно от modulepreload, чтобы повторный запуск без сети показывал сохранённые хайки.
    const calendar = Object.keys(outputs).find(f => outputs[f].entryPoint === 'js/ui/cal-flow.js');
    if (!calendar) throw new Error('нет модуля календаря');
    eagerSet.add(calendar);
    walk(calendar);
    const shell = ['/index.html', '/' + bookUrl, '/assets/human-experience-2026.webp', `/${cssUrl}`, `/${rel(entry)}`, ...[...eagerSet].map(file => `/${rel(file)}`), '/assets/card-front.jpg', '/assets/card-grey.png', '/assets/logo-hiking.png'];
    const version = crypto.createHash('sha256').update(html).update(css).update(workerTemplate).update(JSON.stringify(shell)).digest('hex').slice(0, 16);
    const worker = workerTemplate.replace("const CACHE_NAME = 'club-shell-dev';", `const CACHE_NAME = 'club-shell-${version}';`)
        .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(shell)};`);
    fs.writeFileSync(path.join(outputDir, 'sw.js'), worker, 'utf8');
    const kb = Object.keys(outputs).reduce((s, f) => s + outputs[f].bytes, 0) / 1024;
    console.log(`✔ бандл: ${rel(entry)} + ${Object.keys(outputs).length - 1} файл(ов), ${kb.toFixed(0)} КБ`);
}

// Фон приложения и пара картинок жили на i.postimg.cc: сторонний бесплатный хостинг, фон – PNG 752 КБ
// при каждом первом запуске. При сборке скачиваем их, сжимаем в WebP и кладём в /assets/ext/.
// Не получилось (нет сети, нет sharp) – адреса остаются прежними, приложение работает как раньше.
async function localizeImages() {
    const images = [
        { url: 'https://i.postimg.cc/CLMkCQCK/lrms-2-2.png', file: 'app-bg.webp', quality: 72 },
        { url: 'https://i.postimg.cc/hjdtPQgV/sdvsd.png', file: 'newcomer.webp', quality: 80, height: 220 },
        { url: 'https://i.postimg.cc/zGR0SStj/ilrmdosl-2.png', file: 'hike-placeholder.webp', quality: 80 }
    ];
    const done = {};
    let sharp;
    try { sharp = require('sharp'); } catch (e) { console.warn('⚠️  sharp недоступен – картинки остаются на i.postimg.cc'); return done; }
    const outDir = path.join(outputDir, 'assets', 'ext');
    fs.mkdirSync(outDir, { recursive: true });
    for (const img of images) {
        try {
            const r = await fetch(img.url, { signal: AbortSignal.timeout(20000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            let pipeline = sharp(Buffer.from(await r.arrayBuffer()));
            if (img.height) pipeline = pipeline.resize({ height: img.height });
            const buf = await pipeline.webp({ quality: img.quality }).toBuffer();
            fs.writeFileSync(path.join(outDir, img.file), buf);
            done[img.url] = `/assets/ext/${img.file}`;
            console.log(`✔ картинка: ${img.file} ${Math.round(buf.length / 1024)} КБ`);
        } catch (err) {
            console.warn(`⚠️  ${img.url} не скачан (${err.message}) – адрес остаётся прежним`);
        }
    }
    const cssPath = path.join(outputDir, 'style.css');
    if (Object.keys(done).length && fs.existsSync(cssPath)) {
        let css = fs.readFileSync(cssPath, 'utf8');
        Object.entries(done).forEach(([url, local]) => { css = css.split(url).join(local); });
        fs.writeFileSync(cssPath, css, 'utf8');
    }
    return done;
}

// release pipeline smoke test 2026-11-26 (kimi)
