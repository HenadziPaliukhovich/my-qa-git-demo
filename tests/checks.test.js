const test = require('node:test');
const assert = require('node:assert/strict');
const { runSmokeChecks } = require('../app/checks.js');

function fakeWindow(overrides = {}) {
  const items = new Map();
  return {
    document: { readyState: 'complete' },
    localStorage: {
      setItem: (key, value) => items.set(key, value),
      getItem: (key) => items.get(key) ?? null,
      removeItem: (key) => items.delete(key),
    },
    navigator: { onLine: true },
    innerWidth: 1024,
    ...overrides,
  };
}

function failedChecks(win) {
  return runSmokeChecks(win).filter(({ passed }) => !passed).map(({ name }) => name);
}

test('all checks pass in a healthy browser', () => {
  assert.deepEqual(runSmokeChecks(fakeWindow()), [
    { name: 'Page loaded', passed: true },
    { name: 'Storage available', passed: true },
    { name: 'Browser online', passed: true },
    { name: 'Viewport at least 320px wide', passed: true },
  ]);
});

test('fails only the page check while the page is loading', () => {
  assert.deepEqual(failedChecks(fakeWindow({ document: { readyState: 'loading' } })), ['Page loaded']);
});

test('fails only the storage check when access to storage throws', () => {
  const win = fakeWindow();
  Object.defineProperty(win, 'localStorage', {
    get() { throw new Error('SecurityError'); },
  });
  assert.deepEqual(failedChecks(win), ['Storage available']);
});

test('fails only the storage check when storage does not keep values', () => {
  const localStorage = { setItem() {}, getItem: () => null, removeItem() {} };
  assert.deepEqual(failedChecks(fakeWindow({ localStorage })), ['Storage available']);
});

test('leaves nothing behind in storage', () => {
  const win = fakeWindow();
  runSmokeChecks(win);
  assert.equal(win.localStorage.getItem('smoke-check'), null);
});

test('fails only the online check when offline', () => {
  assert.deepEqual(failedChecks(fakeWindow({ navigator: { onLine: false } })), ['Browser online']);
});

test('checks the viewport width at the 320px boundary', () => {
  assert.deepEqual(failedChecks(fakeWindow({ innerWidth: 320 })), []);
  assert.deepEqual(failedChecks(fakeWindow({ innerWidth: 319 })), ['Viewport at least 320px wide']);
});
