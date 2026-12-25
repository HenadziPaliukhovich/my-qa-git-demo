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
  // CHROMIUM_PATH: use an installed browser instead of the one Playwright downloads
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});

test.after(async () => {
  await browser?.close();
  server?.close();
});

async function openPage() {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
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
