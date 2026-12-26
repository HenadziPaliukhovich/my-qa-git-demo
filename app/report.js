const LAST_RUN_KEY = 'qa-git-demo:last-run';

function hasPassed(run) {
  return run.checks.every(({ passed }) => passed);
}

function saveRun(win, run) {
  try {
    win.localStorage.setItem(LAST_RUN_KEY, JSON.stringify(run));
  } catch {
    // Storage is blocked or full: the "Storage available" check already reports it
  }
}

function loadRun(win) {
  try {
    const run = JSON.parse(win.localStorage.getItem(LAST_RUN_KEY));
    const valid = run.checks.length > 0
      && run.checks.every(({ name, passed }) => typeof name === 'string' && typeof passed === 'boolean')
      && !Number.isNaN(Date.parse(run.date));
    return valid ? run : null;
  } catch {
    // Nothing saved yet, or the saved value is unreadable
    return null;
  }
}

function formatReport(run) {
  return [
    '# QA Git Demo smoke report',
    '',
    `- Result: ${hasPassed(run) ? 'PASS' : 'FAIL'}`,
    `- Date: ${run.date}`,
    `- Page: ${run.page}`,
    `- Viewport: ${run.viewport}`,
    `- Browser: ${run.browser}`,
    '',
    '| Check | Result |',
    '| --- | --- |',
    ...run.checks.map(({ name, passed }) => `| ${name} | ${passed ? 'PASS' : 'FAIL'} |`),
    '',
  ].join('\n');
}

function reportFileName(run) {
  return `smoke-report-${run.date.slice(0, 19).replaceAll(':', '-')}.md`;
}

// Lets Node.js tests load this file; in the browser it is a plain script
if (typeof module !== 'undefined') {
  module.exports = { LAST_RUN_KEY, hasPassed, saveRun, loadRun, formatReport, reportFileName };
}
