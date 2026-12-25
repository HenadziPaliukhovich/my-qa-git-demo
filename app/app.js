const button = document.getElementById('checkBtn');
const downloadButton = document.getElementById('downloadBtn');
const result = document.getElementById('result');
const checklist = document.getElementById('checklist');
const lastRun = document.getElementById('lastRun');

let currentRun = loadRun(window);

function showRun(run) {
  checklist.replaceChildren(...run.checks.map(({ name, passed }) => {
    const item = document.createElement('li');
    item.className = passed ? 'pass' : 'fail';
    item.textContent = `${passed ? 'PASS' : 'FAIL'}: ${name}`;
    return item;
  }));

  result.textContent = hasPassed(run)
    ? 'UI smoke check passed'
    : 'UI smoke check failed';
  lastRun.textContent = `Last run: ${new Date(run.date).toLocaleString()}`;
  downloadButton.disabled = false;
}

button.addEventListener('click', () => {
  currentRun = {
    date: new Date().toISOString(),
    page: window.location.href,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    browser: navigator.userAgent,
    checks: runSmokeChecks(window),
  };
  saveRun(window, currentRun);
  showRun(currentRun);
});

downloadButton.addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([formatReport(currentRun)], { type: 'text/markdown' }));
  link.download = reportFileName(currentRun);
  link.click();
  // Give the browser time to start the download
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

if (currentRun) {
  showRun(currentRun);
}
