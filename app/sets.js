// The check sets saved in this browser
const SETS_KEY = 'qa-git-demo:sets';

function firstSet() {
  return {
    id: 'browser', name: 'My checks', baseUrl: '', environment: true, timeoutMs: 10000, checks: [],
  };
}

// Returns { selected, sets, damaged }; there is always at least one set
function loadSets(win) {
  let raw = null;
  try {
    raw = win.localStorage.getItem(SETS_KEY);
    if (raw !== null) {
      const { selected, sets } = JSON.parse(raw);
      if (!sets.length) throw new Error('no sets');
      const complete = sets.map((set) => ({ ...normalizeSuite(set), id: String(set.id) }));
      return { selected: complete.some(({ id }) => id === selected) ? selected : complete[0].id, sets: complete };
    }
  } catch {
    // Storage is blocked or the data is unreadable. Keep unreadable data aside instead of overwriting it.
    try {
      if (raw !== null) win.localStorage.setItem(`${SETS_KEY}:damaged`, raw);
    } catch {
      // Nothing more can be done
    }
  }
  const set = firstSet();
  return { selected: set.id, sets: [set], damaged: raw !== null };
}

// Returns false if the browser did not save the sets
function saveSets(win, { selected, sets }) {
  try {
    win.localStorage.setItem(SETS_KEY, JSON.stringify({ selected, sets }));
    return true;
  } catch {
    return false;
  }
}

function uniqueName(name, sets) {
  const taken = new Set(sets.map((set) => set.name));
  let result = name;
  for (let number = 2; taken.has(result); number += 1) result = `${name} (${number})`;
  return result;
}

// Lets Node.js tests load this file; in the browser it is a plain script
if (typeof module !== 'undefined') {
  globalThis.normalizeSuite = require('./target.js').normalizeSuite;
  module.exports = { SETS_KEY, loadSets, saveSets, uniqueName };
}
