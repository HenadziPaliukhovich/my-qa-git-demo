const MIN_VIEWPORT_WIDTH = 320;

function isStorageAvailable(win) {
  const key = 'smoke-check';
  try {
    win.localStorage.setItem(key, 'ok');
    const available = win.localStorage.getItem(key) === 'ok';
    win.localStorage.removeItem(key);
    return available;
  } catch {
    // Browsers throw when storage is blocked or full
    return false;
  }
}

function runSmokeChecks(win) {
  return [
    { name: 'Page loaded', passed: win.document.readyState === 'complete' },
    { name: 'Storage available', passed: isStorageAvailable(win) },
    { name: 'Browser online', passed: win.navigator.onLine },
    {
      name: `Viewport at least ${MIN_VIEWPORT_WIDTH}px wide`,
      passed: win.innerWidth >= MIN_VIEWPORT_WIDTH,
    },
  ];
}

// Lets Node.js tests load this file; in the browser it is a plain script
if (typeof module !== 'undefined') {
  module.exports = { runSmokeChecks };
}
