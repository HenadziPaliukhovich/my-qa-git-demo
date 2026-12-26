const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LAST_RUN_KEY, saveRun, loadRun, formatReport, reportFileName,
} = require('../app/report.js');

const run = {
  date: '2026-01-02T03:04:05.678Z',
  page: 'http://localhost/',
  viewport: '1024x768',
  browser: 'Test Browser',
  checks: [
    { name: 'Page loaded', passed: true },
    { name: 'Browser online', passed: false },
  ],
};

function fakeWindow(saved = null) {
  const items = new Map([[LAST_RUN_KEY, saved]]);
  return {
    localStorage: {
      setItem: (key, value) => items.set(key, value),
      getItem: (key) => items.get(key) ?? null,
    },
  };
}

test('report lists the environment and every check', () => {
  assert.equal(formatReport(run), `# QA Git Demo smoke report

- Result: FAIL
- Date: 2026-01-02T03:04:05.678Z
- Page: http://localhost/
- Viewport: 1024x768
- Browser: Test Browser

| Check | Result |
| --- | --- |
| Page loaded | PASS |
| Browser online | FAIL |
`);
});

test('report passes only if every check passes', () => {
  const passed = { ...run, checks: [{ name: 'Page loaded', passed: true }] };
  assert.match(formatReport(passed), /- Result: PASS/);
});

test('report file name has no characters that Windows forbids', () => {
  assert.equal(reportFileName(run), 'smoke-report-2026-01-02T03-04-05.md');
});

test('a saved run can be loaded again', () => {
  const win = fakeWindow();
  saveRun(win, run);
  assert.deepEqual(loadRun(win), run);
});

test('missing or damaged saved runs are ignored', () => {
  for (const saved of [null, 'not json', 'null', '{}', '{"date":"x","checks":[{"name":"a","passed":true}]}',
    '{"date":"2026-01-02T03:04:05.678Z","checks":[]}']) {
    assert.equal(loadRun(fakeWindow(saved)), null, String(saved));
  }
});

test('blocked storage does not break saving or loading', () => {
  const win = {
    get localStorage() { throw new Error('SecurityError'); },
  };
  assert.doesNotThrow(() => saveRun(win, run));
  assert.equal(loadRun(win), null);
});
