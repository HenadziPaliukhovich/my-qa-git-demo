// Checks of web addresses: the file format, its validation and running the checks.
// The page and the command line tool (bin/smoke-check.js) share this file.
const FILE_FORMAT = 'qa-smoke-checks';
const FILE_VERSION = 1;
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'];
// id is added by the page to the sets that it saves
const SUITE_FIELDS = ['format', 'version', 'id', 'name', 'baseUrl', 'environment', 'timeoutMs', 'checks'];
const CHECK_FIELDS = ['name', 'url', 'method', 'headers', 'body', 'status', 'maxMs', 'text', 'json'];
const DEFAULT_TIMEOUT_MS = 10000;
const MAX_TIMEOUT_MS = 120000;
const MAX_CHECKS = 200;
const MAX_BODY_BYTES = 5 * 1024 * 1024;
const PARALLEL_CHECKS = 4;

const RULE = /^([\w$-]+(?:\.[\w$-]+|\[\d+\])*|(?:\[\d+\])(?:\.[\w$-]+|\[\d+\])*)\s*(?:(!={1,2}|>=|<=|={1,3}|>|<)\s*(.+))?$/;

// 'data.items[0].id = 5' -> { path: ['data', 'items', '0', 'id'], operator: '=', expected: 5 }
function parseRule(rule) {
  const match = RULE.exec(rule.trim());
  if (!match) {
    throw new Error(`"${rule}" is not a JSON rule, write for example: status = "ok"`);
  }
  const [, path, sign, value] = match;
  // == and !== are accepted as = and !=
  const operator = sign?.replace(/=+$/, '=');
  let expected = value;
  if (operator) {
    try {
      expected = JSON.parse(value);
    } catch {
      // Quotes around a word may be left out: status = ok. Phones turn straight quotes into curly ones.
      expected = value.replace(/^['‘’“”](.*)['‘’“”]$/, '$1');
    }
    if (/[<>]/.test(operator) && typeof expected !== 'number') {
      throw new Error(`"${rule}" needs a number after ${operator}`);
    }
  }
  return { path: path.match(/[\w$-]+/g), operator, expected };
}

// The same text for equal data, whatever the order of the fields is
function canonical(data) {
  return JSON.stringify(data, (key, value) => (value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));
}

// Returns a problem in words, or null if the data follows the rule. hide() removes secrets from the received data.
function checkRule(rule, data, hide = (text) => text) {
  const { path, operator, expected } = parseRule(rule);
  let actual = data;
  for (const key of path) {
    if (actual === null || typeof actual !== 'object' || !Object.hasOwn(actual, key)) {
      return `JSON has no ${path.join('.')}`;
    }
    actual = actual[key];
  }
  const same = canonical(actual) === canonical(expected);
  const matches = {
    '=': () => same,
    '!=': () => !same,
    '>': () => typeof actual === 'number' && actual > expected,
    '<': () => typeof actual === 'number' && actual < expected,
    '>=': () => typeof actual === 'number' && actual >= expected,
    '<=': () => typeof actual === 'number' && actual <= expected,
  };
  return !operator || matches[operator]() ? null : `${rule}: got ${shorten(hide(JSON.stringify(actual)))}`;
}

function shorten(text, length = 120) {
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

// '2xx, 304' -> true for 200 and 304
function isExpectedStatus(expected, status) {
  return expected.split(/[\s,]+/).filter(Boolean)
    .some((item) => (/xx$/i.test(item) ? Math.floor(status / 100) === Number(item[0]) : Number(item) === status));
}

function variableNames(suite) {
  const text = JSON.stringify([suite.baseUrl, suite.checks.map(({ name, ...check }) => check)]);
  return [...new Set([...text.matchAll(/\$\{([A-Za-z_]\w*)\}/g)].map(([, name]) => name))];
}

function fillVariables(text, variables) {
  return text.replace(/\$\{([A-Za-z_]\w*)\}/g, (placeholder, name) => variables[name] || placeholder);
}

// Reports get placeholders back instead of tokens and passwords
function hideVariables(text, variables) {
  return Object.entries(variables)
    // Hiding a value like 1 would garble the report without protecting anything
    .filter(([, value]) => value?.length >= 4)
    .sort(([, a], [, b]) => b.length - a.length)
    .flatMap(([name, value]) => [value, escapeJson(value), encodeURIComponent(value), encodeURI(value)].map((form) => [name, form]))
    .reduce((result, [name, form]) => result.replaceAll(form, `\${${name}}`), text);
}

function escapeJson(value) {
  return JSON.stringify(value).slice(1, -1);
}

function resolveUrl(url, baseUrl) {
  if (/^https?:\/\//i.test(url)) return url;
  return `${baseUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
}

function urlProblem(url) {
  try {
    const sample = url.replace(/:\$\{[A-Za-z_]\w*\}(?=[/?#]|$)/, ':1');
    const { protocol, username, password } = new URL(fillVariables(sample, new Proxy({}, { get: () => 'x' })));
    if (!/^https?:$/.test(protocol)) return 'must start with http:// or https://';
    if (username || password) return 'must not contain a password, use an Authorization header';
    return null;
  } catch {
    return 'is not a web address';
  }
}

// Turns data from a file or a form into a complete check set. Throws an error that lists every problem.
function normalizeSuite(data) {
  const problems = [];
  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isObject(data) || !Array.isArray(data.checks)) {
    throw new Error('This is not a check set: there is no list of checks');
  }
  if (data.format !== undefined && data.format !== FILE_FORMAT) {
    throw new Error(`This is not a check set: the format is ${shorten(String(data.format), 40)}`);
  }
  if (data.version !== undefined && data.version !== FILE_VERSION) {
    throw new Error(`The check set has version ${shorten(String(data.version), 40)}, this tool reads version ${FILE_VERSION}`);
  }
  // A misspelled expectation would be skipped, and the check would pass without it
  const rejectUnknown = (item, known, prefix = '') => {
    for (const key of Object.keys(item)) if (!known.includes(key)) problems.push(`${prefix}unknown field ${shorten(key, 40)}`);
  };
  rejectUnknown(data, SUITE_FIELDS);
  if (data.checks.length > MAX_CHECKS) problems.push(`more than ${MAX_CHECKS} checks`);

  const text = (value, label, fallback = '') => {
    if (value === undefined || value === null) return fallback;
    if (typeof value !== 'string') problems.push(`${label} must be text`);
    return String(value).trim();
  };
  const number = (value, label, fallback) => {
    if (value === undefined || value === null || value === '') return fallback;
    if (!Number.isInteger(value) || value < 1 || value > MAX_TIMEOUT_MS) {
      problems.push(`${label} must be a whole number from 1 to ${MAX_TIMEOUT_MS}`);
    }
    return value;
  };

  const suite = {
    name: text(data.name, 'name') || 'Imported checks',
    baseUrl: text(data.baseUrl, 'baseUrl'),
    environment: data.environment !== false,
    timeoutMs: number(data.timeoutMs, 'timeoutMs', DEFAULT_TIMEOUT_MS),
  };
  if (suite.baseUrl && urlProblem(suite.baseUrl)) problems.push(`base URL ${urlProblem(suite.baseUrl)}`);

  suite.checks = data.checks.slice(0, MAX_CHECKS).map((item, index) => {
    const label = `check ${index + 1}`;
    if (!isObject(item)) {
      problems.push(`${label} must be an object`);
      return null;
    }
    rejectUnknown(item, CHECK_FIELDS, `${label}: `);
    const check = {
      name: text(item.name, `${label}: name`),
      url: text(item.url, `${label}: url`),
      method: text(item.method, `${label}: method`, 'GET').toUpperCase(),
      headers: {},
      body: typeof item.body === 'string' ? item.body : '',
      status: text(String(item.status ?? ''), `${label}: status`) || '2xx',
      maxMs: number(item.maxMs, `${label}: maxMs`, null),
      text: text(item.text, `${label}: text`),
      json: [],
    };
    check.name ||= check.url || label;

    if (!check.url) problems.push(`${label}: url is missing`);
    else if (!/^https?:\/\//i.test(check.url) && !suite.baseUrl) problems.push(`${label}: url must be complete, because the set has no base URL`);
    else if (urlProblem(resolveUrl(check.url, suite.baseUrl))) problems.push(`${label}: url ${urlProblem(resolveUrl(check.url, suite.baseUrl))}`);

    if (!METHODS.includes(check.method)) problems.push(`${label}: method must be one of ${METHODS.join(', ')}`);
    if (item.body !== undefined && typeof item.body !== 'string') problems.push(`${label}: body must be text`);
    if (check.body && ['GET', 'HEAD'].includes(check.method)) problems.push(`${label}: ${check.method} requests have no body`);
    if (!/^([1-5]xx|[1-5]\d\d)([\s,]+([1-5]xx|[1-5]\d\d))*$/i.test(check.status)) {
      problems.push(`${label}: status must look like 200, 2xx or 200, 404`);
    }

    if (item.headers !== undefined && !isObject(item.headers)) problems.push(`${label}: headers must be an object`);
    for (const [name, value] of Object.entries(isObject(item.headers) ? item.headers : {})) {
      if (!/^[\w!#$%&'*+.^`|~-]+$/.test(name) || typeof value !== 'string' || /[\r\n]/.test(value)) {
        problems.push(`${label}: header ${shorten(name, 40)} is not valid`);
      } else {
        check.headers[name] = value;
      }
    }

    if (item.json !== undefined && !Array.isArray(item.json)) problems.push(`${label}: json must be a list of rules`);
    for (const rule of Array.isArray(item.json) ? item.json : []) {
      try {
        parseRule(String(rule));
        check.json.push(String(rule).trim());
      } catch (error) {
        problems.push(`${label}: ${error.message}`);
      }
    }
    if (check.method === 'HEAD' && (check.text || check.json.length)) problems.push(`${label}: HEAD answers have no text to check`);
    return check;
  });

  if (problems.length) throw new Error(problems.join('\n'));
  return suite;
}

// The set as it is written to a file: without empty and default values
function exportSuite(suite) {
  const checks = suite.checks.map((check) => Object.fromEntries(Object.entries({
    ...check,
    method: check.method === 'GET' ? '' : check.method,
    status: check.status === '2xx' ? '' : check.status,
  }).filter(([, value]) => value && (typeof value !== 'object' || Object.keys(value).length))));
  const { name, baseUrl, environment, timeoutMs } = suite;
  return `${JSON.stringify({
    format: FILE_FORMAT, version: FILE_VERSION, name, ...(baseUrl && { baseUrl }), environment, timeoutMs, checks,
  }, null, 2)}\n`;
}

async function readText(response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    // The reasons that browsers and Node.js give, "network error" and "terminated", explain nothing
    const { done, value } = await reader.read().catch(() => { throw new Error('the connection broke off in the middle of the answer'); });
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      reader.cancel().catch(() => {});
      throw new Error(`the answer is larger than ${MAX_BODY_BYTES / 1024 / 1024} MB`);
    }
    text += decoder.decode(value, { stream: true });
  }
}

function findProblems(check, status, ms, body, hide) {
  const problems = [];
  if (!isExpectedStatus(check.status, status)) problems.push(`status ${status}, expected ${check.status}`);
  if (check.maxMs && ms > check.maxMs) problems.push(`took ${ms} ms, allowed ${check.maxMs} ms`);
  if (check.text && !body.includes(check.text)) problems.push(`no text "${shorten(hide(check.text))}" in the answer`);
  if (check.json.length) {
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return [...problems, 'the answer is not JSON'];
    }
    problems.push(...check.json.map((rule) => checkRule(rule, data, hide)).filter(Boolean));
  }
  return problems;
}

// Tells what stopped a request in a browser. Browsers hide the reason, so ask for the address again in a mode
// that gives access to nothing but shows whether the server answers. Only GET is repeated, it changes nothing.
async function explainBrowserFailure(url, check, win, signal) {
  if (!win.navigator.onLine) return { detail: 'the browser is offline' };
  const target = new URL(url);
  if (target.origin !== win.location.origin) {
    const probe = ['GET', 'HEAD'].includes(check.method) ? url : target.origin;
    try {
      await win.fetch(probe, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal });
      return {
        blocked: true,
        detail: 'the server answers, but does not let this page read the answer (CORS). Run this set with the command line tool',
      };
    } catch {
      // The server does not answer at all
    }
  }
  return { detail: 'no connection: check the address, the server and its certificate' };
}

// Runs one check. In a browser pass its window; in Node.js leave it out.
async function runCheck(check, suite, { variables = {}, win = null } = {}) {
  const template = resolveUrl(check.url, suite.baseUrl);
  const result = { name: check.name, passed: false, method: check.method, url: template };
  const hide = (text) => hideVariables(text, variables);
  const fail = (detail, extra = {}) => ({ ...result, ...extra, detail: hide(detail) });

  const missing = variableNames({ baseUrl: suite.baseUrl, checks: [check] }).filter((name) => !variables[name]);
  if (missing.length) return fail(`no value for ${missing.join(', ')}`);

  const url = fillVariables(template, variables);
  if (urlProblem(url)) return fail(`the address ${urlProblem(url)}`);
  if (win?.location.protocol === 'https:' && /^http:\/\/(?!localhost\b|127\.|\[::1\])/i.test(url)) {
    return fail('browsers do not open http:// addresses from an https:// page. Run this set with the command line tool', { blocked: true });
  }

  const headers = Object.entries(check.headers).map(([name, value]) => [name, fillVariables(value, variables)]);
  // fetch() refuses such a header before it sends anything, which looks like a server that does not answer
  const wrong = headers.find(([, value]) => /[^\t\x20-\x7E\x80-\xFF]/.test(value.trim()));
  if (wrong) return fail(`the value of the header ${wrong[0]} has characters that a header cannot carry, only Latin ones are allowed`);

  const signal = AbortSignal.timeout(suite.timeoutMs);
  const request = win ? win.fetch.bind(win) : fetch;
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  try {
    const response = await request(url, {
      method: check.method,
      headers: Object.fromEntries(headers),
      body: check.body ? fillVariables(check.body, variables) : undefined,
      // The same conditions for everyone: no cookies of the person who runs the check and no cached answers
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal,
    });
    Object.assign(result, { httpStatus: response.status });
    const body = await readText(response);
    result.ms = elapsed();
    const quoted = Object.fromEntries(Object.entries(variables).map(([name, value]) => [name, value && escapeJson(value)]));
    const expected = {
      ...check, text: fillVariables(check.text, variables), json: check.json.map((rule) => fillVariables(rule, quoted)),
    };
    const problems = findProblems(expected, response.status, result.ms, body, hide);
    // A login page instead of the requested one also answers 200. The query may hold tokens, so it is left out.
    const { origin, pathname } = new URL(response.url || url);
    const redirect = response.redirected ? [`answered by ${origin}${pathname} after a redirect`] : [];
    if (problems.length) return fail([...problems, ...redirect].join('; '));
    return { ...result, passed: true, ...(redirect.length && { detail: hide(redirect[0]) }) };
  } catch (error) {
    if (signal.aborted) return fail(`no complete answer within ${suite.timeoutMs} ms`);
    if (result.httpStatus) return fail(error.message);
    if (win) {
      const { detail, blocked } = await explainBrowserFailure(url, check, win, signal);
      return fail(detail, blocked && { blocked });
    }
    return fail(`no connection: ${error.cause?.code || error.cause?.message || error.message}`);
  }
}

// Runs all checks, a few at a time, and returns the results in the order of the set
async function runSuite(suite, options = {}) {
  const results = new Array(suite.checks.length);
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < suite.checks.length) {
      const index = next;
      next += 1;
      results[index] = await runCheck(suite.checks[index], suite, options);
      finished += 1;
      options.onProgress?.(finished, suite.checks.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_CHECKS }, worker));
  return results;
}

// Lets Node.js load this file; in the browser it is a plain script
if (typeof module !== 'undefined') {
  module.exports = {
    METHODS, normalizeSuite, exportSuite, parseRule, checkRule, isExpectedStatus, variableNames, runCheck, runSuite,
  };
}
