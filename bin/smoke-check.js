#!/usr/bin/env node
// Runs a check set exported from the page. No browser, so no CORS limits.
const fs = require('node:fs');
const { parseArgs } = require('node:util');
const { version } = require('../package.json');
const { normalizeSuite, runSuite, variableNames } = require('../app/target.js');
const { checkLabel, formatJUnit, formatReport, hasPassed } = require('../app/report.js');

const HELP = `Usage: qa-smoke-check [options] FILE

Runs the check set in FILE, a JSON file exported from the QA Git Demo page.

  --base-url URL     check another server, for example a local one or a preview
  --markdown FILE    also write a Markdown report, - prints it instead of the usual output
  --junit FILE       also write a JUnit XML report
  --retries N        repeat a failed check up to N times (0 by default, at most 10)
  --help, --version

\${NAME} in the set is replaced with the environment variable NAME.
Exit codes: 0 all checks passed, 1 some failed, 2 wrong options or check set.`;

class UsageError extends Error {}

function readOptions(argv) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'base-url': { type: 'string' },
        markdown: { type: 'string' },
        junit: { type: 'string' },
        retries: { type: 'string', default: '0' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' },
      },
    });
    if (!values.help && !values.version && positionals.length !== 1) throw new Error('name one file with checks');
    if (!/^(\d|10)$/.test(values.retries)) throw new Error('--retries must be from 0 to 10');
    const empty = ['base-url', 'markdown', 'junit'].find((name) => values[name] === '');
    if (empty) throw new Error(`--${empty} is empty`);
    return { ...values, file: positionals[0] };
  } catch (error) {
    throw new UsageError(`${error.message}\n\n${HELP}`);
  }
}

function readSuite(file, baseUrl) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return normalizeSuite(baseUrl ? { ...data, baseUrl } : data);
  } catch (error) {
    throw new UsageError(`${file}: ${error.message}`);
  }
}

function writeReport(file, text) {
  try {
    fs.writeFileSync(file, text);
  } catch (error) {
    throw new UsageError(`cannot write the report: ${error.message}`);
  }
}

async function main(argv) {
  const options = readOptions(argv);
  if (options.help || options.version) {
    console.log(options.help ? HELP : version);
    return 0;
  }
  const suite = readSuite(options.file, options['base-url']);
  if (!suite.checks.length) throw new UsageError(`${options.file}: the set has no checks of web addresses`);

  const variables = Object.fromEntries(variableNames(suite).map((name) => [name, process.env[name]]));
  const run = {
    suite: suite.name,
    date: new Date().toISOString(),
    runner: `qa-smoke-check ${version}, Node.js ${process.version}`,
    checks: await runSuite(suite, { variables }),
  };
  for (let attempt = 0; attempt < Number(options.retries) && !hasPassed(run); attempt += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
    const failed = run.checks.flatMap(({ passed }, index) => (passed ? [] : [index]));
    const repeated = await runSuite({ ...suite, checks: failed.map((index) => suite.checks[index]) }, { variables });
    failed.forEach((index, position) => { run.checks[index] = repeated[position]; });
  }

  if (options.junit) writeReport(options.junit, formatJUnit(run));
  if (options.markdown === '-') {
    process.stdout.write(formatReport(run));
  } else {
    if (options.markdown) writeReport(options.markdown, formatReport(run));
    for (const check of run.checks) {
      const facts = [check.httpStatus, check.ms !== undefined && `${check.ms} ms`, check.detail].filter(Boolean);
      console.log(`${checkLabel(check)}  ${check.name}  (${facts.join(', ')})`);
    }
    console.log(`\n${run.checks.filter(({ passed }) => passed).length} of ${run.checks.length} checks passed`);
  }
  return hasPassed(run) ? 0 : 1;
}

main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
}, (error) => {
  console.error(error instanceof UsageError ? error.message : error);
  process.exitCode = 2;
});
