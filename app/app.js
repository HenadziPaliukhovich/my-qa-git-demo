const button = document.getElementById('checkBtn');
const result = document.getElementById('result');
const checklist = document.getElementById('checklist');

button.addEventListener('click', () => {
  const checks = runSmokeChecks(window);

  checklist.replaceChildren(...checks.map(({ name, passed }) => {
    const item = document.createElement('li');
    item.className = passed ? 'pass' : 'fail';
    item.textContent = `${passed ? 'PASS' : 'FAIL'}: ${name}`;
    return item;
  }));

  result.textContent = checks.every(({ passed }) => passed)
    ? 'UI smoke check passed'
    : 'UI smoke check failed';
});
