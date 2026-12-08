const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require('node:path').join(__dirname, '../js/ui/admin.js'), 'utf8');
const writes = [];
const events = [];
const previews = [];
const db = { '2026-03-01': { summary_link: 'https://example.test/source', summary_title: 'тема', title: 'маршрут' } };
const context = {
    state: { hikesData: db },
    moscowDateKey: () => '2026-03-02',
    esc: String,
    URL,
    toast() {},
    renderMmPreview(_el, note) { previews.push(note); },
    fetchWithTimeout: async (url, opts) => {
        writes.push({ url, ...JSON.parse(opts.body) });
        return { ok: true, json: async () => ({ ok: true, id: 'reader-id' }) };
    },
    tg: { initData: 'fixture' },
    invalidateMmNotes() { events.push('invalidated'); },
    ensureMmNotes: async () => [],
    window: { dispatchEvent: ev => events.push(ev.type) },
    Event,
};
const wire = vm.runInNewContext(source.slice(source.indexOf('function hikeSummaryFields('), source.indexOf('function renderEditor(')) + '\nwireHikeSummary', context);
const mk = () => ({
    events: {},
    value: '',
    isConnected: true,
    addEventListener(name, fn) { this.events[name] = fn; },
    replaceChildren() {},
    async fire(name) { if (name !== 'click' || !this.disabled) await this.events[name]?.(); },
});
const els = Object.fromEntries(['Text', 'PreviewBtn', 'Publish', 'Preview', 'Status'].map(k => [k, mk()]));
const body = { querySelector: sel => els[sel.slice('#admSummary'.length)] };
const d = { original: '2026-03-01', date: '2026-03-01', summary_link: db['2026-03-01'].summary_link, summary_title: 'тема', title: 'маршрут' };

(async () => {
    wire(body, d);
    assert.ok(els.PreviewBtn.disabled);
    assert.ok(els.Publish.disabled);
    els.Text.value = '# мастермайнд\n\n## запрос\n\nтекст';
    await els.Text.fire('input');
    assert.equal(els.PreviewBtn.disabled, false);
    await els.PreviewBtn.fire('click');
    assert.equal(els.Preview.hidden, false);
    assert.equal(previews[0].body, els.Text.value);
    assert.equal(writes.length, 0);
    els.Text.value += ' с правкой';
    await els.Text.fire('input');
    assert.equal(els.Publish.disabled, true);
    await els.PreviewBtn.fire('click');
    await els.Publish.fire('click');
    assert.deepEqual(writes, [{
        url: '/api/club-content', initData: 'fixture', action: 'publishHikeSummary', date: d.original,
        expectedSource: db['2026-03-01'].summary_link, markdown: els.Text.value,
    }]);
    assert.match(els.Status.textContent, /опубликовано/);
    assert.deepEqual(events, ['invalidated', 'club:mm-notes-updated']);
    assert.equal(db['2026-03-01'].summary_link, 'https://example.test/source');
    console.log('hike-summary-editor: preview, edits, explicit publish, refresh pass');
})().catch(err => { console.error(err); process.exitCode = 1; });
