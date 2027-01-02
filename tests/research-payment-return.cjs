const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { transformSync } = require('esbuild');

// Keep the real payment and recovery paths. Replace only their app and browser dependencies.
const { code } = transformSync(fs.readFileSync('js/ui/payment-return.js', 'utf8'), {
    format: 'cjs', supported: { 'dynamic-import': false },
});
const noop = () => {};
const key = 'pending_card_payment';

function fixture() {
    const storage = new Map();
    const state = { user: { id: 7 }, hikesWithTitle: [] };
    const destinations = [];
    let poll, confirmed = false;
    const deps = {
        '../state.js': { state, saveCachedState: noop, saveBookingStatusToLocal: noop },
        '../net.js': { fetchServerStatus: async () => ({ card: { status: confirmed ? 'active' : 'inactive' } }) },
        '../api.js': { log: noop, markPaymentSeen: noop },
        '../utils.js': {},
        './home.js': { renderHome: noop },
        './calendar.js': { refreshBottomSheetIfOpen: noop },
        './research-book.js': { resumeResearch: target => { destinations.push(target); return true; } },
        './card-welcome.js': { showCardWelcomeNow: () => destinations.push('welcome') },
    };
    const mod = { exports: {} };
    const events = { addEventListener: noop, removeEventListener: noop };
    vm.runInNewContext(code, {
        module: mod, require(id) { assert.ok(deps[id], id); return deps[id]; },
        setInterval(cb) { poll = cb; }, clearInterval: noop,
        localStorage: {
            getItem: k => storage.get(k) || null,
            setItem: (k, v) => storage.set(k, v),
            removeItem: k => storage.delete(k),
        },
        window: events, document: { ...events, visibilityState: 'visible', querySelector: () => null },
    });
    return {
        api: mod.exports, state, storage, destinations,
        check: () => poll(),
        async confirm() {
            confirmed = true;
            state.userCard = { status: 'active' };
            await mod.exports.confirmCardPaymentReturn();
        },
    };
}

(async () => {
    // Internal ID 0 is the second observation, not the absence of a destination.
    for (const research of [0, 5, 13, 'mastermind']) {
        const f = fixture();
        f.api.rememberCardPayment({ plan: 'season', research });
        assert.equal(JSON.parse(f.storage.get(key)).research, research);
        await f.check();
        assert.deepEqual(f.destinations, [], 'Never resume before the server confirms the card');
        await f.confirm();
        assert.deepEqual(f.destinations, [research]);
        assert.equal(f.storage.has(key), false);
    }

    for (const research of ['private_question_fixture', { text: 'private_answer_fixture' }, -1, 16]) {
        const f = fixture();
        f.api.rememberCardPayment({ research });
        assert.equal(JSON.parse(f.storage.get(key)).research, undefined, 'Only known destinations can be saved');
    }
    const hike = fixture();
    hike.api.rememberCardPayment({ hikeDate: '2099-01-01', research: 'mastermind' });
    assert.equal(JSON.parse(hike.storage.get(key)).research, undefined, 'A hike keeps its own return route');

    const other = fixture();
    other.api.rememberCardPayment({ research: 13 });
    other.state.user = { id: 8 };
    await other.confirm();
    assert.deepEqual(other.destinations, ['welcome'], 'Do not restore another reader’s choice');

    const regular = fixture();
    regular.api.rememberCardPayment({ plan: 'permanent' });
    await regular.confirm();
    assert.deepEqual(regular.destinations, ['welcome'], 'Regular checkout keeps the existing welcome');
    console.log('Research checkout: explicit return targets, server confirmation and account isolation passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
