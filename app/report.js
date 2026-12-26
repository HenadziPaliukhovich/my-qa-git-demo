const LAST_RUN_KEY = 'qa-git-demo:last-run';
const HISTORY_KEY = 'qa-git-demo:history';
const HISTORY_LENGTH = 50;
// The set that every browser starts with; version 1 of the page had only this one
const FIRST_SET_ID = 'browser';

function hasPassed(run) {
  return run.checks.every(({ passed }) => passed);
}

// 'passed', 'failed', or 'blocked' if nothing failed but the browser could not see some answers
function runOutcome(run) {
  if (hasPassed(run)) return 'passed';
  return run.checks.some(({ passed, blocked }) => !passed && !blocked) ? 'failed' : 'blocked';
}

function checkLabel({ passed, blocked }) {
  if (passed) return 'PASS';
  return blocked ? 'BLOCKED' : 'FAIL';
}

function averageMs(run) {
  const times = run.checks.map(({ ms }) => ms).filter(Number.isFinite);
  return times.length ? Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length) : null;
}

function isRun(run) {
  return Array.isArray(run?.checks)
    && run.checks.length > 0
    && run.checks.every((check) => typeof check?.name === 'string' && typeof check.passed === 'boolean')
    && !Number.isNaN(Date.parse(run.date));
}

function readStored(win, key) {
  try {
    return JSON.parse(win.localStorage.getItem(key));
  } catch {
    // Storage is blocked, or the value is unreadable
    return null;
  }
}

// Saved runs of a set, the newest first
function loadHistory(win, setId = FIRST_SET_ID) {
  const runs = readStored(win, HISTORY_KEY)?.[setId];
  if (Array.isArray(runs)) return runs.filter(isRun);
  // The run saved by version 1 of the page
  const lastRun = setId === FIRST_SET_ID && readStored(win, LAST_RUN_KEY);
  return isRun(lastRun) ? [lastRun] : [];
}

function loadRun(win, setId) {
  return loadHistory(win, setId)[0] ?? null;
}

// Returns false if the browser did not save the run
function saveRun(win, run, setId = FIRST_SET_ID) {
  const stored = readStored(win, HISTORY_KEY);
  const history = stored !== null && typeof stored === 'object' ? stored : {};
  history[setId] = [run, ...loadHistory(win, setId)].slice(0, HISTORY_LENGTH);
  for (;;) {
    try {
      win.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
      return true;
    } catch {
      // Storage is blocked or full. If it is full, there is room after dropping old runs.
      if (history[setId].length === 1) return false;
      history[setId].length = Math.ceil(history[setId].length / 2);
    }
  }
}

function deleteHistory(win, setId) {
  const history = readStored(win, HISTORY_KEY) ?? {};
  // An empty list, unlike a missing one, also hides the run saved by version 1
  history[setId] = [];
  try {
    win.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  } catch {
    // Nothing was saved, so there is nothing to delete
  }
}

// The same check in another run. Two checks may share a name, then the request tells them apart.
function findCheck(run, { name, method, url }) {
  const named = run?.checks.filter((check) => check.name === name) ?? [];
  return named.find((check) => check.method === method && check.url === url) ?? named[0];
}

// What changed for each check since the previous run: 'broken', 'fixed' or nothing
function changeSince(previous, check) {
  const before = findCheck(previous, check);
  if (!before || before.passed === check.passed || before.blocked || check.blocked) return '';
  return check.passed ? 'fixed' : 'broken';
}

function escapeCell(text) {
  return String(text).replace(/[\\|<]/g, '\\$&').replace(/\s+/g, ' ');
}

function formatReport(run) {
  const facts = {
    'Check set': run.suite,
    Date: run.date,
    Page: run.page,
    Viewport: run.viewport,
    Browser: run.browser,
    Runner: run.runner,
  };
  const outcome = { passed: 'PASS', failed: 'FAIL', blocked: 'INCOMPLETE' }[runOutcome(run)];
  const detailed = run.checks.some(({ url }) => url);
  return [
    '# QA Git Demo smoke report',
    '',
    `- Result: ${outcome}`,
    ...Object.entries(facts).filter(([, value]) => value).map(([name, value]) => `- ${name}: ${value}`),
    '',
    detailed ? '| Check | Result | Status | Time | Request | Details |' : '| Check | Result |',
    detailed ? '| --- | --- | --- | --- | --- | --- |' : '| --- | --- |',
    ...run.checks.map((check) => {
      const cells = [check.name, checkLabel(check)];
      if (detailed) {
        cells.push(check.httpStatus ?? '', check.ms === undefined ? '' : `${check.ms} ms`,
          check.url ? `${check.method} ${check.url}` : '', check.detail ?? '');
      }
      return `| ${cells.map(escapeCell).join(' | ')} |`;
    }),
    '',
  ].join('\n');
}

// JUnit XML, which CI servers show as test results. Checks that the browser could not see count as skipped.
function formatJUnit(run) {
  const escape = (text) => String(text)
    // XML forbids control characters even when escaped
    .replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '?')
    .replace(/[&<>"'\t\n\r]/g, (character) => `&#${character.charCodeAt(0)};`);
  const seconds = (ms) => ((ms ?? 0) / 1000).toFixed(3);
  const count = (label) => run.checks.filter((check) => checkLabel(check) === label).length;
  const name = escape(run.suite ?? 'QA Git Demo');
  const time = seconds(run.checks.reduce((sum, { ms }) => sum + (ms ?? 0), 0));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites tests="${run.checks.length}" failures="${count('FAIL')}" skipped="${count('BLOCKED')}" time="${time}">`,
    `  <testsuite name="${name}" timestamp="${escape(run.date)}" tests="${run.checks.length}" failures="${count('FAIL')}" errors="0" skipped="${count('BLOCKED')}" time="${time}">`,
    ...run.checks.flatMap((check) => {
      const open = `    <testcase name="${escape(check.name)}" classname="${name}" time="${seconds(check.ms)}"`;
      if (check.passed) return [`${open}/>`];
      const tag = check.blocked ? 'skipped' : 'failure';
      const request = check.url ? `${check.method} ${check.url}` : '';
      return [
        `${open}>`,
        `      <${tag} message="${escape(check.detail ?? 'check failed')}">${escape(request)}</${tag}>`,
        '    </testcase>',
      ];
    }),
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
}

function reportFileName(run, extension = 'md') {
  return `smoke-report-${run.date.slice(0, 19).replaceAll(':', '-')}.${extension}`;
}

// Lets Node.js load this file; in the browser it is a plain script
if (typeof module !== 'undefined') {
  module.exports = {
    LAST_RUN_KEY, HISTORY_KEY, HISTORY_LENGTH, hasPassed, runOutcome, checkLabel, averageMs, loadHistory, saveRun, loadRun,
    deleteHistory, findCheck, changeSince, formatReport, formatJUnit, reportFileName,
  };
}
