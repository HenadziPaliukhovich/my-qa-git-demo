const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
  normalizeSuite, exportSuite, checkRule, isExpectedStatus, variableNames, runCheck, runSuite,
} = require('../app/target.js');

let server;
let base;

test.before(async () => {
  server = http.createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/health') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ status: 'ok', items: [{ id: 7 }], total: 3, owner: null }));
    } else if (pathname === '/echo') {
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => response.end(JSON.stringify({ method: request.method, token: request.headers['x-token'], body })));
    } else if (pathname === '/slow') {
      setTimeout(() => response.end('late'), 400);
    } else if (pathname === '/stuck') {
      response.write('first part');
    } else if (pathname === '/cut') {
      response.writeHead(200, { 'Content-Length': 100 });
      response.write('first part', () => response.destroy());
    } else if (pathname === '/huge') {
      response.on('error', () => {});
      response.end(Buffer.alloc(6 * 1024 * 1024, 'x'));
    } else if (pathname === '/redirect') {
      response.writeHead(302, { Location: '/health' }).end();
    } else {
      response.writeHead(404).end('<h1>Not found</h1>');
    }
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

function run(check, options, suite = {}) {
  const complete = normalizeSuite({ baseUrl: base, ...suite, checks: [check] });
  return runCheck(complete.checks[0], complete, options);
}

test('a healthy endpoint passes every kind of expectation', async () => {
  const result = await run({
    name: 'Health', url: '/health', status: '200', maxMs: 5000, text: '"ok"', json: ['status = "ok"', 'items[0].id = 7', 'items.length >= 1'],
  });
  assert.equal(result.passed, true);
  assert.equal(result.httpStatus, 200);
  assert.ok(Number.isInteger(result.ms));
  assert.equal(result.url, `${base}/health`);
});

test('every broken expectation is reported', async () => {
  const result = await run({ url: '/missing', text: 'Welcome', json: ['status = ok'] });
  assert.equal(result.passed, false);
  assert.equal(result.detail, 'status 404, expected 2xx; no text "Welcome" in the answer; the answer is not JSON');
});

test('an expected error status passes, redirects are followed', async () => {
  assert.equal((await run({ url: '/missing', status: '404' })).passed, true);
  assert.equal((await run({ url: '/redirect', status: '200', json: ['total = 3'] })).passed, true);
});

test('slow, stuck and huge answers fail', async () => {
  assert.match((await run({ url: '/slow', maxMs: 100 })).detail, /^took \d+ ms, allowed 100 ms$/);
  assert.equal((await run({ url: '/stuck' }, {}, { timeoutMs: 200 })).detail, 'no complete answer within 200 ms');
  assert.equal((await run({ url: '/huge' })).detail, 'the answer is larger than 5 MB');
});

test('the result names the page that a redirect led to', async () => {
  const passed = await run({ url: '/redirect' });
  assert.equal(passed.passed, true);
  assert.equal(passed.detail, `answered by ${base}/health after a redirect`);
  assert.equal((await run({ url: '/redirect', status: '302' })).detail,
    `status 200, expected 302; answered by ${base}/health after a redirect`);
  assert.equal((await run({ url: '/health' })).detail, undefined);
});

test('a server that does not answer fails with the reason', async () => {
  assert.equal((await run({ url: 'http://127.0.0.1:1/' })).detail, 'no connection: bad port');
  const closed = http.createServer();
  await new Promise((resolve) => { closed.listen(0, '127.0.0.1', resolve); });
  const { port } = closed.address();
  await new Promise((resolve) => { closed.close(resolve); });
  assert.equal((await run({ url: `http://127.0.0.1:${port}/` })).detail, 'no connection: ECONNREFUSED');
});

test('an answer that breaks off says so', async () => {
  const [result] = await runSuite(normalizeSuite({ checks: [{ url: `${base}/cut` }] }));
  assert.equal(result.passed, false);
  assert.equal(result.detail, 'the connection broke off in the middle of the answer');
});

test('a header that cannot be sent is named instead of blaming the server', async () => {
  const checks = [{ url: `${base}/echo`, headers: { 'X-Token': '${TOKEN}' } }];
  const run = async (options) => (await runSuite(normalizeSuite({ checks }), options))[0];
  for (const win of [null, { navigator: { onLine: true }, location: { protocol: 'https:', origin: 'https://page.example' }, fetch }]) {
    const result = await run({ variables: { TOKEN: 'пароль' }, win });
    assert.match(result.detail, /^the value of the header X-Token has characters/);
    assert.ok(!result.blocked);
    assert.ok(!result.detail.includes('пароль'));
  }
  assert.equal((await run({ variables: { TOKEN: 'caf\u00e9 ' } })).passed, true);
});

test('method, headers, body and variables are sent, secrets stay out of the result', async () => {
  const check = {
    url: '/echo?key=${KEY}', method: 'POST', headers: { 'X-Token': '${TOKEN}' }, body: '{"a":1}', json: ['method = POST', 'token = other'],
  };
  const result = await run(check, { variables: { TOKEN: 'secret-token', KEY: 'secret-key' } });
  assert.equal(result.detail, 'token = other: got "${TOKEN}"');
  assert.equal(result.url, `${base}/echo?key=\${KEY}`);
  assert.equal((await run(check)).detail, 'no value for KEY, TOKEN');
});

test('long and escaped secrets stay out of the result', async () => {
  const check = { url: '/echo', headers: { 'X-Token': '${TOKEN}' }, json: ['token = other'], text: 'Welcome ${TOKEN}' };
  for (const TOKEN of ['abcd'.repeat(60), 'pa"ss\\word']) {
    assert.equal((await run(check, { variables: { TOKEN } })).detail,
      'no text "Welcome ${TOKEN}" in the answer; token = other: got "${TOKEN}"');
  }
});

test('variables work in expectations but not in names', async () => {
  const check = {
    name: 'Price ${LABEL}', url: '/health', text: '"${STATUS}"', json: ['status = "${STATUS}"', 'total = ${TOTAL}'],
  };
  assert.deepEqual(variableNames({ baseUrl: base, checks: [check] }), ['STATUS', 'TOTAL']);
  assert.equal((await run(check, { variables: { STATUS: 'ok', TOTAL: '3' } })).passed, true);
  assert.equal((await run(check, { variables: { STATUS: 'ok', TOTAL: '4' } })).passed, false);
  const quoted = { url: '/echo', headers: { 'X-Token': '${TOKEN}' }, json: ['token = "${TOKEN}"'] };
  assert.equal((await run(quoted, { variables: { TOKEN: 'pa"ss\\word' } })).passed, true);
});

test('a port can be a variable', async () => {
  const { port } = new URL(base);
  assert.equal((await run({ url: 'http://127.0.0.1:${PORT}/health' }, { variables: { PORT: port } })).passed, true);
});

test('JSON rules', () => {
  const data = { status: 'ok', total: 3, nested: { list: [{ id: 1 }, { id: 2 }] }, none: null, 'x-y': true };
  for (const rule of ['status', 'status = ok', 'status = "ok"', 'status != bad', 'total > 2', 'total <= 3', 'nested.list[1].id = 2',
    'nested.list.length = 2', 'none = null', 'x-y = true', 'nested.list[0] = {"id":1}']) {
    assert.equal(checkRule(rule, data), null, rule);
  }
  assert.equal(checkRule('nested.missing.id', data), 'JSON has no nested.missing.id');
  assert.equal(checkRule('total = "3"', data), 'total = "3": got 3');
  assert.equal(checkRule('status > 1', data), 'status > 1: got "ok"');
  assert.equal(checkRule('toString', data), 'JSON has no toString');
  assert.equal(checkRule('[1].id = 2', data.nested.list), null);
  for (const rule of ['status == "ok"', 'status === ok', 'status !== bad', "status = 'ok'", 'status = “ok”',
    'swapped = {"b":[{"d":2,"c":1}],"a":1}']) {
    assert.equal(checkRule(rule, { ...data, swapped: { a: 1, b: [{ c: 1, d: 2 }] } }), null, rule);
  }
  for (const rule of ['status !== "ok"', 'status !== ok', "status != 'ok'", 'status != “ok”', 'nested.list[0] != {"id":1}']) {
    assert.match(checkRule(rule, data), /: got /, rule);
  }
  assert.throws(() => checkRule('= 5', data), /is not a JSON rule/);
  assert.throws(() => checkRule('total > many', data), /needs a number/);
});

test('expected statuses', () => {
  assert.equal(isExpectedStatus('2xx', 204), true);
  assert.equal(isExpectedStatus('200, 404', 404), true);
  assert.equal(isExpectedStatus('200 3XX', 302), true);
  assert.equal(isExpectedStatus('200', 201), false);
});

test('a file with mistakes lists all of them', () => {
  const load = (checks, extra) => () => normalizeSuite({ baseUrl: 'https://example.com', ...extra, checks });
  assert.throws(load([{ name: 'No address' }, { url: '/a', method: 'FETCH', status: 'fine' }, { url: '/b', json: ['a ==== 1', '?'] }]), {
    message: [
      'check 1: url is missing',
      'check 2: method must be one of GET, HEAD, POST, PUT, PATCH, DELETE',
      'check 2: status must look like 200, 2xx or 200, 404',
      'check 3: "?" is not a JSON rule, write for example: status = "ok"',
    ].join('\n'),
  });
  assert.throws(load([{ url: '/a' }], { baseUrl: '' }), /url must be complete/);
  assert.throws(load([{ url: 'https://user:secret@example.com' }]), /Authorization header/);
  assert.throws(load([{ url: '/a', headers: { 'Bad header': 'x' } }]), /header Bad header is not valid/);
  assert.throws(load([{ url: '/a', maxMs: 'soon' }]), /maxMs must be a whole number/);
  assert.throws(load([{ url: '/a', maxMS: 5, contains: 'x' }]), {
    message: 'check 1: unknown field maxMS\ncheck 1: unknown field contains',
  });
  assert.throws(load([{ url: '/a' }], { timeout: 5 }), { message: 'unknown field timeout' });
  assert.throws(load([null]), /check 1 must be an object/);
  assert.throws(load([], { baseUrl: 'ftp://example.com' }), /must start with http/);
  assert.throws(load([], { version: 2 }), /version 2, this tool reads version 1/);
  for (const data of [null, [], 'text', {}]) assert.throws(() => normalizeSuite(data), /not a check set/);
});

test('an exported set loads back unchanged', () => {
  const suite = normalizeSuite({
    name: 'Shop', baseUrl: 'https://${HOST}', environment: false, timeoutMs: 500,
    checks: [{ url: '/a' }, {
      name: 'Order', url: '/b', method: 'post', headers: { A: 'b' }, body: '{}\n', status: '201', maxMs: 5, text: 'x', json: ['a = 1'],
    }],
  });
  assert.deepEqual(normalizeSuite(JSON.parse(exportSuite(suite))), suite);
  assert.deepEqual(variableNames(suite), ['HOST']);
});

test('many checks keep their order', async () => {
  const suite = normalizeSuite({
    baseUrl: base, checks: Array.from({ length: 100 }, (_, index) => ({ name: `Check ${index}`, url: index % 10 ? '/health' : '/missing' })),
  });
  const progress = [];
  const results = await runSuite(suite, { onProgress: (done) => progress.push(done) });
  assert.deepEqual(results.map(({ name }) => name), suite.checks.map(({ name }) => name));
  assert.equal(results.filter(({ passed }) => passed).length, 90);
  assert.equal(progress.at(-1), 100);
});

// A browser window whose fetch refuses to show answers from other sites
function browser({ onLine = true, reachable = true, href = 'https://qa.example/' } = {}) {
  const requests = [];
  return {
    requests,
    navigator: { onLine },
    location: new URL(href),
    async fetch(url, { mode, method }) {
      requests.push(`${method ?? 'GET'} ${mode ?? 'cors'} ${url}`);
      if (mode === 'no-cors' && reachable) return { type: 'opaque' };
      throw new TypeError('Failed to fetch');
    },
  };
}

test('in a browser CORS is told apart from a dead server', async () => {
  const url = 'https://api.example/a';
  const blocked = await run({ url }, { win: browser() });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.passed, false);
  assert.match(blocked.detail, /CORS/);

  const dead = await run({ url }, { win: browser({ reachable: false }) });
  assert.equal(dead.blocked, undefined);
  assert.match(dead.detail, /^no connection/);

  assert.equal((await run({ url }, { win: browser({ onLine: false }) })).detail, 'the browser is offline');
  const insecure = await run({ url: 'http://api.example/a' }, { win: browser() });
  assert.equal(insecure.blocked, true);
  assert.match(insecure.detail, /https/);
});

test('a request that changes data is never repeated', async () => {
  const win = browser();
  await run({ url: 'https://api.example/orders', method: 'POST' }, { win });
  assert.deepEqual(win.requests, ['POST cors https://api.example/orders', 'GET no-cors https://api.example']);
});
