const VALUES_KEY = 'qa-git-demo:values';
const CHART_RUNS = 30;
const RECENT_RUNS = 10;

const element = (id) => document.getElementById(id);

let state = loadSets(window);
let shownRun = null;
let running = false;

// Creates an element. Text always goes in as text, never as HTML: names and answers come from outside.
function create(tag, { className = '', text = '', ...properties } = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  Object.assign(node, properties);
  node.append(...children);
  return node;
}

function currentSet() {
  return state.sets.find(({ id }) => id === state.selected);
}

function showMessage(text, node = element('message')) {
  node.textContent = text;
  node.hidden = !text;
}

function storeSets() {
  const saved = saveSets(window, state);
  showMessage(saved ? '' : 'This browser does not save data for the page. Export the set to keep it.');
  render();
}

function download(name, type, text) {
  const link = create('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  link.click();
  // Give the browser time to start the download
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Values of ${NAME} placeholders, kept for this tab only
function readValues() {
  try {
    return JSON.parse(sessionStorage.getItem(VALUES_KEY)) ?? {};
  } catch {
    return {};
  }
}

let values = readValues();

function storeValue(name, value) {
  values = { ...values, [name]: value };
  try {
    sessionStorage.setItem(VALUES_KEY, JSON.stringify(values));
  } catch {
    // The value still works until the page is reloaded
  }
}

// --- Checks -----------------------------------------------------------------

function describeExpectations(check) {
  return [
    `status ${check.status}`,
    check.maxMs && `within ${check.maxMs} ms`,
    check.text && `text "${check.text}"`,
    ...check.json,
  ].filter(Boolean).join(', ');
}

function moveCheck(index, offset) {
  const { checks } = currentSet();
  const [check] = checks.splice(index, 1);
  checks.splice(index + offset, 0, check);
  storeSets();
  // The list was drawn again: keep the focus on the same button, or on its pair at the edge of the list
  const buttons = [...element('definitions').children[index + offset].querySelectorAll('.move')];
  const button = buttons[offset < 0 ? 0 : 1];
  (button.disabled ? buttons.find(({ disabled }) => !disabled) : button)?.focus();
}

function renderDefinitions(set) {
  element('suiteInfo').textContent = [
    set.baseUrl && `Base URL ${set.baseUrl}`,
    set.environment ? 'Includes checks of this browser' : '',
  ].filter(Boolean).join(' · ');
  element('emptyHint').hidden = set.checks.length > 0;
  element('definitions').replaceChildren(...set.checks.map((check, index) => {
    const button = (text, label, onclick, extra) => create('button', {
      type: 'button', text, onclick, ariaLabel: `${label} ${check.name}`, title: label, ...extra,
    });
    return create('li', {}, [
      create('div', { className: 'check-text' }, [
        create('strong', { text: check.name }),
        create('span', { className: 'address', text: `${check.method} ${check.url}` }),
        create('span', { className: 'muted', text: describeExpectations(check) }),
      ]),
      create('div', { className: 'check-buttons' }, [
        button('↑', 'Move up', () => moveCheck(index, -1), { disabled: index === 0, className: 'move' }),
        button('↓', 'Move down', () => moveCheck(index, 1), { disabled: index === set.checks.length - 1, className: 'move' }),
        button('Edit', 'Edit', () => openCheck(index)),
        button('Delete', 'Delete', () => {
          if (!window.confirm(`Delete the check "${check.name}"?`)) return;
          set.checks.splice(index, 1);
          storeSets();
          element('addBtn').focus();
        }),
      ]),
    ]);
  }));
}

function renderVariables(set) {
  const names = variableNames(set);
  element('variables').hidden = names.length === 0;
  element('variableFields').replaceChildren(...names.map((name) => create('label', { text: `${name} ` }, [
    create('input', {
      type: 'password', autocomplete: 'off', value: values[name] ?? '', oninput: (event) => storeValue(name, event.target.value),
    }),
  ])));
}

// --- Results and history ----------------------------------------------------

const RESULT_TEXT = {
  passed: 'UI smoke check passed',
  failed: 'UI smoke check failed',
  blocked: 'UI smoke check incomplete: the browser could not see some answers',
};
const OUTCOME_LABEL = { passed: '✓ Passed', failed: '✕ Failed', blocked: '! Incomplete' };

function describeCheck(check, history) {
  const position = history.indexOf(shownRun);
  const change = changeSince(history[position + 1], check);
  const recent = history.slice(position, position + RECENT_RUNS)
    .map((run) => findCheck(run, check)).filter(Boolean);
  const failures = recent.filter(({ passed, blocked }) => !passed && !blocked).length;
  return [
    check.httpStatus && `status ${check.httpStatus}`,
    check.ms !== undefined && `${check.ms} ms`,
    change === 'broken' && 'passed last time',
    change === 'fixed' && 'fixed since last time',
    failures > 0 && recent.length > 1 && `failed ${failures} of the last ${recent.length} runs`,
  ].filter(Boolean).join(' · ');
}

function renderRun(history) {
  const run = shownRun;
  element('noRuns').hidden = Boolean(run) || running;
  element('downloadBtn').disabled = !run;
  element('junitBtn').disabled = !run;
  if (running) return;
  element('result').textContent = run ? RESULT_TEXT[runOutcome(run)] : '';
  element('result').className = run ? runOutcome(run) : '';
  const latest = run && run === history[0];
  element('lastRun').textContent = run ? `${latest ? 'Last run' : 'Earlier run'}: ${new Date(run.date).toLocaleString()}` : '';
  element('checklist').replaceChildren(...(run?.checks ?? []).map((check) => {
    const label = checkLabel(check);
    const item = create('li', { className: label.toLowerCase() }, [
      create('span', { className: 'badge', text: label }), create('span', { className: 'colon', text: ': ' }), check.name,
    ]);
    const facts = describeCheck(check, history);
    if (check.detail) item.append(create('span', { className: 'detail', text: check.detail }));
    if (check.url) item.append(create('span', { className: 'muted address', text: `${check.method} ${check.url}` }));
    if (facts) item.append(create('span', { className: 'muted', text: facts }));
    return item;
  }));
}

// On a phone the results are below the checks
function scrollToResults() {
  element('resultsTitle').scrollIntoView({ block: 'nearest' });
  element('result').scrollIntoView({ block: 'nearest' });
}

function showRun(run) {
  shownRun = run;
  render();
  scrollToResults();
}

function renderHistory(history) {
  element('historySection').hidden = history.length === 0;
  const passed = history.filter((run) => runOutcome(run) === 'passed').length;
  element('trend').textContent = `${passed} of ${history.length} saved runs passed. The page keeps the last ${HISTORY_LENGTH}.${
    history.length > 1 ? ' Bars show the average response time.' : ''}`;

  // The oldest run is on the left. The height is the average response time, so slowing down is visible.
  const runs = history.slice(0, CHART_RUNS).reverse();
  const slowest = Math.max(1, ...runs.map((run) => averageMs(run) ?? 0));
  element('chart').hidden = runs.length < 2;
  element('chart').replaceChildren(...runs.map((run) => {
    const outcome = runOutcome(run);
    const ms = averageMs(run);
    const bar = create('div', {
      className: `bar ${outcome}`,
      title: `${new Date(run.date).toLocaleString()}\n${OUTCOME_LABEL[outcome]}${ms === null ? '' : `, ${ms} ms on average`}`,
      onclick: () => showRun(run),
    }, [create('span', { text: OUTCOME_LABEL[outcome][0] }), create('i')]);
    bar.lastChild.style.height = `${Math.max(4, Math.round(((ms ?? 0) / slowest) * 56))}px`;
    return bar;
  }));

  element('historyRows').replaceChildren(...history.map((run, index) => {
    const outcome = runOutcome(run);
    const ms = averageMs(run);
    const changes = run.checks.map((check) => changeSince(history[index + 1], check));
    const broken = changes.filter((change) => change === 'broken').length;
    const fixed = changes.filter((change) => change === 'fixed').length;
    const open = create('button', {
      type: 'button', className: 'link', text: new Date(run.date).toLocaleString(), onclick: () => showRun(run),
    });
    if (run === shownRun) open.setAttribute('aria-current', 'true');
    return create('tr', { className: run === shownRun ? 'current' : '' }, [
      create('td', {}, [open]),
      create('td', { className: outcome, text: OUTCOME_LABEL[outcome] }),
      create('td', { text: `${run.checks.filter((check) => check.passed).length} of ${run.checks.length}` }),
      create('td', { text: ms === null ? '–' : `${ms} ms` }),
      create('td', { text: [broken && `${broken} broken`, fixed && `${fixed} fixed`].filter(Boolean).join(', ') || '–' }),
    ]);
  }));
}

function render() {
  const set = currentSet();
  const history = loadHistory(window, set.id);
  // After a reload from storage the shown run is a new object with the same date
  const shown = history.find(({ date }) => date === shownRun?.date);
  if (shown) shownRun = shown;
  element('setSelect').replaceChildren(...state.sets.map(({ id, name }) => create('option', { value: id, text: name })));
  element('setSelect').value = set.id;
  renderDefinitions(set);
  renderVariables(set);
  renderRun(history);
  renderHistory(history);
  element('checkBtn').disabled = running;
  for (const id of ['setSelect', 'deleteSetBtn', 'clearHistoryBtn']) element(id).disabled = running;
}

function selectSet(id) {
  state.selected = id;
  shownRun = loadRun(window, id);
  storeSets();
}

async function run() {
  const set = structuredClone(currentSet());
  if (!set.checks.length && !set.environment) {
    showMessage('The set is empty. Add a check first.');
    return;
  }
  showMessage('');
  running = true;
  render();
  element('result').className = '';
  element('result').textContent = 'Running…';
  scrollToResults();
  const checks = set.environment ? runSmokeChecks(window) : [];
  try {
    checks.push(...await runSuite(set, {
      variables: values,
      win: window,
      onProgress: (done, total) => { element('result').textContent = `Running… ${done} of ${total}`; },
    }));
  } finally {
    running = false;
  }
  const finished = {
    suite: set.name,
    date: new Date().toISOString(),
    page: window.location.href,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    browser: navigator.userAgent,
    checks,
  };
  const saved = saveRun(window, finished, set.id);
  // Another set may have been added and opened during the run
  if (state.selected === set.id) shownRun = finished;
  render();
  if (!saved) showMessage('The run was not saved in the history: this browser does not save data for the page.');
}

// --- Dialogs ----------------------------------------------------------------

// What the open form was filled from. Another tab may change it before the form is saved.
let edited = null;

function openDialog(dialog, fields, index = null) {
  edited = { setId: state.selected, index, check: JSON.stringify(currentSet().checks[index]) };
  const form = dialog.querySelector('form');
  for (const [name, value] of Object.entries(fields)) {
    const field = form.elements.namedItem(name);
    if (!field) continue;
    if (field.type === 'checkbox') field.checked = value;
    else field.value = value;
  }
  showMessage('', form.querySelector('.message'));
  dialog.showModal();
  dialog.scrollTop = 0;
}

// Saves a form through the same validation as a file: apply() gets a copy of the set and changes it
function saveForm(dialog, apply) {
  const form = dialog.querySelector('form');
  const set = structuredClone(currentSet());
  try {
    if (edited.setId !== set.id || edited.check !== JSON.stringify(set.checks[edited.index])) {
      throw new Error('This was changed in another tab. Copy your text, press Cancel and open the form again.');
    }
    apply(set, Object.fromEntries(new FormData(form)));
    Object.assign(currentSet(), normalizeSuite(set));
  } catch (error) {
    showMessage(error.message, form.querySelector('.message'));
    form.querySelector('.message').scrollIntoView({ block: 'nearest' });
    return;
  }
  dialog.close();
  storeSets();
}

// An empty field stays empty, a wrong number is left for the validation to report
function formNumber(text) {
  return text.trim() === '' ? null : Number(text);
}

function openCheck(index = null) {
  const check = currentSet().checks[index];
  element('checkDialogTitle').textContent = check ? 'Edit check' : 'Add check';
  element('checkDialog').querySelector('details').open = Boolean(check && (check.body || Object.keys(check.headers).length));
  openDialog(element('checkDialog'), {
    // A check without a name is called by its address. It must follow the address when that is changed.
    name: check && check.name !== check.url ? check.name : '',
    url: check?.url ?? '',
    method: check?.method ?? 'GET',
    status: check?.status ?? '2xx',
    maxMs: check?.maxMs ?? '',
    text: check?.text ?? '',
    json: check?.json.join('\n') ?? '',
    headers: Object.entries(check?.headers ?? {}).map(([name, value]) => `${name}: ${value}`).join('\n'),
    body: check?.body ?? '',
  }, index);
}

function parseHeaders(text) {
  return Object.fromEntries(text.split('\n').filter((line) => line.trim()).map((line) => {
    const colon = line.indexOf(':');
    if (colon < 1) throw new Error(`header "${line}" must look like Name: value`);
    return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
  }));
}

function saveCheck(set, fields) {
  const position = edited.index ?? set.checks.length;
  const check = {
    ...fields,
    maxMs: formNumber(fields.maxMs),
    json: fields.json.split('\n').filter((line) => line.trim()),
    headers: parseHeaders(fields.headers),
  };
  // Validate the check alone first, so that messages do not mention the number of another check
  try {
    normalizeSuite({ ...set, checks: [check] });
  } catch (error) {
    throw new Error(error.message.replace(/^check 1: /gm, ''));
  }
  set.checks[position] = check;
}

// --- Events -----------------------------------------------------------------

function addSet(set) {
  const id = crypto.getRandomValues(new Uint32Array(2)).join('-');
  state.sets.push({ ...set, id, name: uniqueName(set.name, state.sets) });
  selectSet(id);
}

element('checkBtn').addEventListener('click', run);
element('downloadBtn').addEventListener('click', () => {
  download(reportFileName(shownRun), 'text/markdown', formatReport(shownRun));
});
element('junitBtn').addEventListener('click', () => {
  download(reportFileName(shownRun, 'xml'), 'application/xml', formatJUnit(shownRun));
});
element('clearHistoryBtn').addEventListener('click', () => {
  if (!window.confirm('Delete all saved runs of this set?')) return;
  deleteHistory(window, state.selected);
  shownRun = null;
  render();
});

element('setSelect').addEventListener('change', (event) => selectSet(event.target.value));
element('newSetBtn').addEventListener('click', () => {
  addSet(normalizeSuite({ name: 'New set', environment: false, checks: [] }));
  openDialog(element('settingsDialog'), currentSet());
});
element('duplicateBtn').addEventListener('click', () => addSet(structuredClone(currentSet())));
element('deleteSetBtn').addEventListener('click', () => {
  const set = currentSet();
  if (!window.confirm(`Delete the set "${set.name}", its checks and history?`)) return;
  deleteHistory(window, set.id);
  state.sets = state.sets.filter(({ id }) => id !== set.id);
  if (!state.sets.length) state.sets = [firstSet()];
  selectSet(state.sets[0].id);
});
element('exportBtn').addEventListener('click', () => {
  const set = currentSet();
  const name = set.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'checks';
  download(`${name}.json`, 'application/json', exportSuite(set));
});
element('importBtn').addEventListener('click', () => element('importFile').click());
element('importFile').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file) return;
  try {
    addSet(normalizeSuite(JSON.parse(await file.text())));
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'it is not JSON' : error.message;
    showMessage(`Nothing was imported from ${file.name}:\n${reason}`);
  }
});

element('addBtn').addEventListener('click', () => openCheck());
element('settingsBtn').addEventListener('click', () => {
  openDialog(element('settingsDialog'), currentSet());
});
element('checkForm').elements.method.append(...METHODS.map((method) => create('option', { text: method })));
element('checkForm').addEventListener('submit', (event) => {
  event.preventDefault();
  saveForm(element('checkDialog'), saveCheck);
});
element('settingsForm').addEventListener('submit', (event) => {
  event.preventDefault();
  saveForm(element('settingsDialog'), (set, fields) => {
    Object.assign(set, {
      ...fields, timeoutMs: formNumber(fields.timeoutMs), environment: fields.environment === 'on',
    });
  });
});
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

// Another tab changed the sets or the history: show its version instead of overwriting it later
window.addEventListener('storage', ({ key }) => {
  if (key === SETS_KEY) {
    const { selected } = state;
    state = loadSets(window);
    if (state.sets.some(({ id }) => id === selected)) state.selected = selected;
  }
  if (key === SETS_KEY || key === HISTORY_KEY) render();
});

shownRun = loadRun(window, state.selected);
render();
if (state.damaged) {
  showMessage(`The saved check sets were unreadable. A copy is kept in localStorage under ${SETS_KEY}:damaged.`);
}
