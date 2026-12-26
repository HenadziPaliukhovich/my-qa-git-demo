const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { version } = require('../package.json');

const CLI = path.join(__dirname, '..', 'bin', 'smoke-check.js');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-check-'));
let server;
let base;
let flaky = 0;

test.before(async () => {
  server = http.createServer((request, response) => {
    if (request.url === '/flaky') {
      flaky += 1;
      response.writeHead(flaky % 2 ? 503 : 200).end();
    } else {
      response.writeHead(request.url === '/ok' ? 200 : 500).end(request.headers.authorization);
    }
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  fs.rmSync(folder, { recursive: true });
});

function file(name, data) {
  const target = path.join(folder, name);
  fs.writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data));
  return target;
}

function run(args, env = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (error, stdout, stderr) => {
      resolve({ code: error?.code ?? 0, stdout, stderr });
    });
  });
}

test('exit code 0 if everything passed, variables come from the environment', async () => {
  const set = file('good.json', { baseUrl: base, checks: [{ name: 'Home', url: '/ok', headers: { Authorization: '${TOKEN}' }, text: 'abcd' }] });
  const { code, stdout } = await run([set], { TOKEN: 'abcd' });
  assert.equal(code, 0);
  assert.match(stdout, /^PASS {2}Home {2}\(200, \d+ ms\)\n\n1 of 1 checks passed\n$/);

  const missing = await run([set]);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /no value for TOKEN/);
});

test('exit code 1 and both reports if a check failed', async () => {
  const set = file('bad.json', { name: 'Shop & co', baseUrl: base, checks: [{ name: 'Home', url: '/ok' }, { name: 'Cart <1>', url: '/cart' }] });
  const junit = path.join(folder, 'report.xml');
  const markdown = path.join(folder, 'report.md');
  const { code, stdout } = await run([set, '--junit', junit, '--markdown', markdown]);
  assert.equal(code, 1);
  assert.match(stdout, /FAIL {2}Cart <1> {2}\(500, \d+ ms, status 500, expected 2xx\)/);
  assert.match(fs.readFileSync(junit, 'utf8'), /<testsuite name="Shop &#38; co" .* tests="2" failures="1"/);
  assert.match(fs.readFileSync(markdown, 'utf8'), /\| Cart \\<1> \| FAIL \| 500 \|/);

  const printed = await run([set, '--markdown', '-']);
  assert.match(printed.stdout, /^# QA Git Demo smoke report/);
});

test('--base-url and --retries', async () => {
  const set = file('flaky.json', { baseUrl: 'http://127.0.0.1:1', checks: [{ url: '/ok' }, { url: '/flaky' }] });
  flaky = 0;
  assert.equal((await run([set, '--base-url', base])).code, 1);
  flaky = 0;
  assert.equal((await run([set, '--base-url', base, '--retries', '1'])).code, 0);
});

test('exit code 2 for wrong options and files', async () => {
  const cases = [
    [[], /name one file/],
    [['--wrong', 'x'], /--wrong/],
    [[path.join(folder, 'missing.json')], /no such file/],
    [[file('text.json', 'hello')], /not valid JSON/],
    [[file('empty.json', { checks: [] })], /has no checks/],
    [[file('wrong.json', { checks: [{ url: '/a' }] })], /url must be complete/],
    [[file('ok.json', { baseUrl: base, checks: [{ url: '/ok' }] }), '--junit', folder], /cannot write the report/],
    [['x', '--retries', 'many'], /--retries/],
    // An unset variable in a CI step must not send the checks to the server named in the file
    [['x', '--base-url', ''], /--base-url is empty/],
    [['x', '--junit='], /--junit is empty/],
  ];
  for (const [args, message] of cases) {
    const { code, stderr } = await run(args);
    assert.equal(code, 2, String(args));
    assert.match(stderr, message);
  }
});

test('help and version', async () => {
  assert.match((await run(['--help'])).stdout, /^Usage: qa-smoke-check/);
  assert.equal((await run(['--version'])).stdout.trim(), version);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8').includes(`Version ${version}`));
});

test('documented commands name the branch with the tool', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const commands = readme.match(/github:HenadziPaliukhovich\/my-qa-git-demo\S*/g);
  assert.deepEqual([...new Set(commands)], ['github:HenadziPaliukhovich/my-qa-git-demo#main']);
});

test('the example set is valid', () => {
  const { normalizeSuite } = require('../app/target.js');
  const example = fs.readFileSync(path.join(__dirname, '..', 'examples', 'checks.json'), 'utf8');
  assert.equal(normalizeSuite(JSON.parse(example)).checks.length, 3);
});
