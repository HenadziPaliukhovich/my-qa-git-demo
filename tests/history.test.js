const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LAST_RUN_KEY, HISTORY_KEY, HISTORY_LENGTH, runOutcome, loadHistory, saveRun, deleteHistory, changeSince, averageMs, formatReport, formatJUnit,
} = require('../app/report.js');
const { SETS_KEY, loadSets, saveSets, uniqueName } = require('../app/sets.js');

function fakeWindow(saved = {}, quota = Infinity) {
  const items = new Map(Object.entries(saved));
  return {
    items,
    localStorage: {
      setItem(key, value) {
        if (value.length > quota) throw new Error('QuotaExceededError');
        items.set(key, value);
      },
      getItem: (key) => items.get(key) ?? null,
    },
  };
}

function run(number, checks = [{ name: 'Home', passed: true }]) {
  return { date: new Date(Date.UTC(2026, 0, 1, 0, number)).toISOString(), checks };
}

test('the run saved by version 1 becomes the first in the history', () => {
  const old = run(0);
  const win = fakeWindow({ [LAST_RUN_KEY]: JSON.stringify(old) });
  assert.deepEqual(loadHistory(win), [old]);
  assert.deepEqual(loadHistory(win, 'another set'), []);
  saveRun(win, run(1));
  assert.deepEqual(loadHistory(win), [run(1), old]);
  deleteHistory(win, 'browser');
  assert.deepEqual(loadHistory(win), []);
});

test('sets have separate histories of limited length', () => {
  const win = fakeWindow();
  for (let number = 0; number < HISTORY_LENGTH + 5; number += 1) saveRun(win, run(number), 'a');
  saveRun(win, run(1), 'b');
  assert.equal(loadHistory(win, 'a').length, HISTORY_LENGTH);
  assert.deepEqual(loadHistory(win, 'a')[0], run(HISTORY_LENGTH + 4));
  assert.equal(loadHistory(win, 'b').length, 1);
});

test('full storage drops old runs, blocked storage is reported', () => {
  const win = fakeWindow({}, 600);
  for (let number = 0; number < 20; number += 1) assert.equal(saveRun(win, run(number)), true);
  assert.deepEqual(loadHistory(win)[0], run(19));
  assert.equal(saveRun(fakeWindow({}, 0), run(0)), false);
});

test('damaged history is ignored', () => {
  for (const value of ['nonsense', '[]', '{"browser":5}', '{"browser":[null,{"checks":[null]}]}']) {
    assert.deepEqual(loadHistory(fakeWindow({ [HISTORY_KEY]: value })), [], value);
  }
});

test('checks with the same name are told apart by their request', () => {
  const get = { name: '/orders', method: 'GET', url: 'https://a.example/orders', passed: true };
  const post = { ...get, method: 'POST', passed: false };
  assert.equal(changeSince(run(0, [get, post]), post), '');
  assert.equal(changeSince(run(0, [get, { ...post, passed: true }]), post), 'broken');
  // The set was moved to another server
  assert.equal(changeSince(run(0, [get]), { ...get, url: 'https://b.example/orders', passed: false }), 'broken');
});

test('outcome, average time and changes', () => {
  const failed = { name: 'A', passed: false, ms: 100 };
  const blocked = { name: 'B', passed: false, blocked: true };
  const passed = { name: 'A', passed: true, ms: 51 };
  assert.equal(runOutcome(run(0, [passed, blocked])), 'blocked');
  assert.equal(runOutcome(run(0, [failed, blocked])), 'failed');
  assert.equal(averageMs(run(0, [passed, failed, blocked])), 76);
  assert.equal(averageMs(run(0)), null);
  assert.equal(changeSince(run(0, [passed]), failed), 'broken');
  assert.equal(changeSince(run(0, [failed]), passed), 'fixed');
  assert.equal(changeSince(run(0, [blocked]), { name: 'B', passed: true }), '');
  assert.equal(changeSince(undefined, failed), '');
});

const detailed = run(0, [
  { name: 'Page loaded', passed: true },
  { name: 'A | <b>', passed: false, method: 'GET', url: 'https://a.example/?a=1&b=2', httpStatus: 500, ms: 1234, detail: 'status 500,\nexpected 2xx' },
  { name: 'Closed', passed: false, blocked: true, method: 'GET', url: 'https://b.example/', detail: 'CORS \u0000' },
]);

test('Markdown report shows requests and escapes cells', () => {
  const report = formatReport({ ...detailed, suite: 'Shop' });
  assert.match(report, /- Result: FAIL\n- Check set: Shop\n/);
  assert.ok(report.includes('| A \\| \\<b> | FAIL | 500 | 1234 ms | GET https://a.example/?a=1&b=2 | status 500, expected 2xx |'));
  assert.ok(report.includes('| Closed | BLOCKED |'));
});

test('JUnit report', () => {
  assert.equal(formatJUnit({ ...detailed, suite: 'Shop' }), `<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="3" failures="1" skipped="1" time="1.234">
  <testsuite name="Shop" timestamp="2026-01-01T00:00:00.000Z" tests="3" failures="1" errors="0" skipped="1" time="1.234">
    <testcase name="Page loaded" classname="Shop" time="0.000"/>
    <testcase name="A | &#60;b&#62;" classname="Shop" time="1.234">
      <failure message="status 500,&#10;expected 2xx">GET https://a.example/?a=1&#38;b=2</failure>
    </testcase>
    <testcase name="Closed" classname="Shop" time="0.000">
      <skipped message="CORS ?">GET https://b.example/</skipped>
    </testcase>
  </testsuite>
</testsuites>
`);
});

test('saved sets are loaded again', () => {
  const win = fakeWindow();
  const state = loadSets(win);
  assert.equal(state.sets.length, 1);
  assert.equal(state.damaged, false);
  state.sets.push({ ...state.sets[0], id: 'x', name: 'Shop' });
  state.selected = 'x';
  assert.equal(saveSets(win, state), true);
  assert.deepEqual(loadSets(win), { selected: 'x', sets: state.sets });
});

test('damaged sets are kept aside', () => {
  const win = fakeWindow({ [SETS_KEY]: '{"sets":[{"checks":[{}]}]}' });
  assert.equal(loadSets(win).damaged, true);
  assert.equal(win.items.get(`${SETS_KEY}:damaged`), '{"sets":[{"checks":[{}]}]}');
});

test('blocked storage gives a working first set', () => {
  const win = { get localStorage() { throw new Error('SecurityError'); } };
  const state = loadSets(win);
  assert.equal(state.sets.length, 1);
  assert.equal(saveSets(win, state), false);
});

test('names of sets do not repeat', () => {
  assert.equal(uniqueName('Shop', [{ name: 'Shop' }, { name: 'Shop (2)' }]), 'Shop (3)');
});
