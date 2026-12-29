// Opens the built page in a real browser and uses it like a visitor would.
// By default serves dist/; set SMOKE_URL to check a page that is already published.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

let browser;
let server;
let url = process.env.SMOKE_URL;
let api;
let apiUrl;
let broken = false;

test.before(async () => {
  if (!url) {
    assert.ok(fs.existsSync(path.join(DIST, 'index.html')), 'dist/ is missing: run "npm run build" first');
    server = http.createServer((request, response) => {
      const name = path.basename(request.url) || 'index.html';
      const file = path.join(DIST, name);
      if (!fs.existsSync(file)) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] }).end(fs.readFileSync(file));
    });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    url = `http://127.0.0.1:${server.address().port}/`;
  }
  // Another site: /health lets other pages read the answer, /closed does not
  api = http.createServer((request, response) => {
    if (request.url !== '/closed') {
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.setHeader('Access-Control-Allow-Headers', '*');
    }
    response.writeHead(broken ? 503 : 200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok', token: request.headers['x-token'] }));
  });
  await new Promise((resolve) => { api.listen(0, '127.0.0.1', resolve); });
  apiUrl = `http://127.0.0.1:${api.address().port}`;
  // CHROMIUM_PATH: use an installed browser instead of the one Playwright downloads
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});

test.after(async () => {
  await browser?.close();
  server?.close();
  api.close();
});

async function openPage() {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.status() >= 400 && !response.url().endsWith('/favicon.ico')) {
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  await page.goto(url);
  return { context, page, errors };
}

test('checks pass, the report downloads and the run survives a reload', async () => {
  const { context, page, errors } = await openPage();
  assert.equal(await page.title(), 'QA Git Demo');
  assert.equal(await page.isDisabled('#downloadBtn'), true);

  await page.click('#checkBtn');
  const expected = ['Page loaded', 'Storage available', 'Browser online', 'Viewport at least 320px wide'];
  assert.deepEqual(await page.locator('#checklist li').allTextContents(), expected.map((name) => `PASS: ${name}`));
  assert.equal(await page.textContent('#result'), 'UI smoke check passed');

  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
  assert.match(download.suggestedFilename(), /^smoke-report-.+\.md$/);
  const report = fs.readFileSync(await download.path(), 'utf8');
  assert.match(report, /- Result: PASS/);
  for (const name of expected) assert.ok(report.includes(`| ${name} | PASS |`), name);

  await page.reload();
  assert.equal(await page.textContent('#result'), 'UI smoke check passed');
  assert.equal(await page.isDisabled('#downloadBtn'), false);

  assert.deepEqual(errors, []);
  await context.close();
});

test('an offline browser fails only the online check', async () => {
  const { context, page } = await openPage();
  await context.setOffline(true);
  await page.click('#checkBtn');
  assert.deepEqual(await page.locator('#checklist li.fail').allTextContents(), ['FAIL: Browser online']);
  assert.equal(await page.textContent('#result'), 'UI smoke check failed');
  await context.close();
});

async function addCheck(page, fields) {
  await page.click('#addBtn');
  if (fields.headers) await page.click('#checkForm summary');
  for (const [name, value] of Object.entries(fields)) await page.fill(`#checkForm [name=${name}]`, value);
  await page.click('#checkForm button[type=submit]');
}

async function runChecks(page) {
  await page.click('#checkBtn');
  await page.waitForFunction(() => !document.getElementById('checkBtn').disabled);
  return page.textContent('#result');
}

// Browsers restrict requests from a published page to this computer, so only a local page can use the test API
test('own checks: form, CORS, secrets, history, export and import', { skip: Boolean(process.env.SMOKE_URL) }, async () => {
  const { context, page, errors } = await openPage();
  page.on('dialog', (dialog) => dialog.accept());
  await page.click('#settingsBtn');
  await page.fill('#settingsForm [name=name]', 'Shop');
  await page.fill('#settingsForm [name=baseUrl]', apiUrl);
  await page.uncheck('#settingsForm [name=environment]');
  await page.click('#settingsForm button[type=submit]');

  // The form explains mistakes and stays open
  await addCheck(page, { url: '/health', json: 'status = "ok"\ntotal > many' });
  assert.match(await page.textContent('#checkForm .message'), /needs a number/);
  await page.fill('#checkForm [name=json]', 'status = "ok"');
  await page.click('#checkForm button[type=submit]');
  assert.equal(await page.isVisible('#checkDialog'), false);
  assert.equal(await runChecks(page), 'UI smoke check passed');

  await addCheck(page, { name: 'Token', url: '/token', headers: 'X-Token: ${TOKEN}', json: 'token != other' });
  await page.fill('#variableFields input', 'secret-value');
  assert.equal(await runChecks(page), 'UI smoke check passed');

  await addCheck(page, { name: 'Closed', url: '/closed' });
  assert.match(await runChecks(page), /incomplete/);
  assert.match(await page.textContent('#checklist li.blocked'), /CORS/);

  broken = true;
  assert.equal(await runChecks(page), 'UI smoke check failed');
  assert.match(await page.locator('#checklist li.fail').first().textContent(), /status 503, expected 2xx.*passed last time/);
  broken = false;
  await runChecks(page);
  assert.match(await page.locator('#checklist li.pass').first().textContent(), /fixed since last time/);
  assert.equal(await page.locator('#historyRows tr').count(), 5);

  // An earlier run can be opened, its report has no secrets.
  // The second check is blocked, not failed: a 503 for its preflight request hides the answer from the page.
  await page.locator('#historyRows button').nth(1).click();
  assert.equal(await page.textContent('#result'), 'UI smoke check failed');
  const [junit] = await Promise.all([page.waitForEvent('download'), page.click('#junitBtn')]);
  assert.match(fs.readFileSync(await junit.path(), 'utf8'), /failures="1" skipped="2"/);
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  assert.ok(saved.includes('${TOKEN}'));
  assert.ok(!saved.includes('secret-value'));

  const [exported] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
  assert.equal(exported.suggestedFilename(), 'shop.json');
  const file = await exported.path();
  await page.setInputFiles('#importFile', { name: 'shop.json', mimeType: 'application/json', buffer: fs.readFileSync(file) });
  await page.waitForFunction(() => document.getElementById('setSelect').selectedOptions[0].text === 'Shop (2)');
  assert.equal(await page.locator('#definitions li').count(), 3);
  assert.equal(await page.locator('#historyRows tr').count(), 0);
  await page.setInputFiles('#importFile', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"checks":[{}]}') });
  await page.waitForSelector('#message:not([hidden])');
  assert.match(await page.textContent('#message'), /bad\.json:\ncheck 1: url is missing/);

  await page.reload();
  assert.equal(await page.locator('#setSelect option').count(), 2);
  await page.click('#deleteSetBtn');
  await page.selectOption('#setSelect', { label: 'Shop' });
  assert.equal(await page.locator('#historyRows tr').count(), 5);

  assert.deepEqual(errors.filter((message) => !message.startsWith('503')), []);
  await context.close();
});

test('the name of a check without a name follows its address', { skip: Boolean(process.env.SMOKE_URL) }, async () => {
  const { context, page } = await openPage();
  const names = () => page.locator('#definitions strong').allInnerTexts();
  await page.click('#addBtn');
  await page.fill('#checkForm [name=url]', `${apiUrl}/old`);
  await page.click('#checkForm button[type=submit]');
  assert.deepEqual(await names(), [`${apiUrl}/old`]);
  await page.click('#definitions >> text=Edit');
  await page.fill('#checkForm [name=url]', `${apiUrl}/new`);
  await page.click('#checkForm button[type=submit]');
  assert.deepEqual(await names(), [`${apiUrl}/new`]);
  await context.close();
});

test('a finished run is not shown under another set', { skip: Boolean(process.env.SMOKE_URL) }, async () => {
  const { context, page } = await openPage();
  await page.route(`${apiUrl}/slow`, async (route) => {
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    await route.fulfill({ body: 'ok', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await addCheck(page, { url: `${apiUrl}/slow` });
  await page.click('#checkBtn');
  await page.click('#duplicateBtn');
  await page.waitForFunction(() => !document.getElementById('checkBtn').disabled);
  assert.equal(await page.locator('#checklist li').count(), 0);
  assert.equal(await page.isVisible('#noRuns'), true);
  await page.selectOption('#setSelect', { label: 'My checks' });
  assert.equal(await page.locator('#checklist li').count(), 5);
  await context.close();
});

test('an open form does not overwrite what another tab changed', { skip: Boolean(process.env.SMOKE_URL) }, async () => {
  const { context, page } = await openPage();
  await addCheck(page, { name: 'First', url: `${apiUrl}/1` });
  await addCheck(page, { name: 'Second', url: `${apiUrl}/2` });
  await addCheck(page, { name: 'Third', url: `${apiUrl}/3` });
  const other = await context.newPage();
  await other.goto(url);
  other.on('dialog', (dialog) => dialog.accept());

  await page.click('[aria-label="Edit Second"]');
  await page.fill('#checkForm [name=name]', 'Second, edited');
  await other.click('[aria-label="Delete First"]');
  await page.waitForFunction(() => document.querySelectorAll('#definitions li').length === 2);
  await page.click('#checkForm button[type=submit]');
  assert.match(await page.textContent('#checkForm .message'), /another tab/);
  await page.click('#checkForm [data-close]');
  assert.deepEqual(await page.locator('#definitions strong').allTextContents(), ['Second', 'Third']);

  await other.click('#duplicateBtn');
  await page.waitForFunction(() => document.querySelectorAll('#setSelect option').length === 2);
  await page.click('#settingsBtn');
  await page.fill('#settingsForm [name=name]', 'Renamed');
  await other.selectOption('#setSelect', { label: 'My checks' });
  await other.click('#deleteSetBtn');
  await page.waitForFunction(() => document.querySelectorAll('#setSelect option').length === 1);
  await page.click('#settingsForm button[type=submit]');
  assert.match(await page.textContent('#settingsForm .message'), /another tab/);
  assert.deepEqual(await other.locator('#setSelect option').allTextContents(), ['My checks (2)']);
  await context.close();
});

test('the page works when opened as a file and shows the run saved by version 1', { skip: Boolean(process.env.SMOKE_URL) }, async () => {
  const context = await browser.newContext({ viewport: { width: 375, height: 700 } });
  const page = await context.newPage();
  const file = `file://${path.join(DIST, 'index.html')}`;
  await page.goto(file);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('qa-git-demo:last-run', JSON.stringify({
      date: '2026-01-02T03:04:05.678Z', page: 'x', viewport: '1x1', browser: 'x', checks: [{ name: 'Page loaded', passed: true }],
    }));
  });
  await page.reload();
  assert.equal(await page.textContent('#checklist li'), 'PASS: Page loaded');
  assert.equal(await runChecks(page), 'UI smoke check passed');
  assert.equal(await page.locator('#historyRows tr').count(), 2);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await context.close();
});
