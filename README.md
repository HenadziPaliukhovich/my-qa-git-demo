# My QA Git Demo

A smoke-check page for testers. List your pages and API endpoints, press one button after a
deployment and see what works, what broke since the last run and what got slower. The same
list runs from the command line in CI.

There is no server and nothing to install: checks go straight from your browser to the
addresses you enter, and sets and history stay in that browser. The repository also serves
for practising Git branching and CI/CD.

## The page

Open `app/index.html` in a browser, then:

1. **Add check** – enter an address and what to expect:
   - status: `200`, `2xx` or a list like `200, 404`; `2xx` by default. Redirects are
     followed, and the result names the page that answered;
   - the slowest acceptable answer in milliseconds, measured until the whole answer has arrived;
   - text that the answer contains;
   - JSON rules, one per line: `status = "ok"`, `items[0].id` (the field exists),
     `items.length >= 1`. Operators: `=` `!=` `<` `<=` `>` `>=`.
2. **Run UI Check** – "UI smoke check passed" appears only if every check passes.
3. **Download report** (Markdown, ready for a task or a pull request) or **Download JUnit**.

**Settings** has the base URL: with it checks have short addresses like `/health`, and the
whole set moves from staging to production with one change. A set can also check the browser
itself: the page has loaded, `localStorage` works, the browser is online, the viewport is at
least 320px wide.

**Secrets.** Write a token in a header, address, body, text or JSON rule as `${TOKEN}`. The page asks for the
value, keeps it until you close the tab, and puts the placeholder in reports and exported
files. A token written directly into a check is saved and exported like any other text.

**History** keeps the last 50 runs of each set. Click a run to see its results or download its
report. Clearing the browser's site data deletes sets and history: use **Export** to keep or
share a set, **Import** to load it.

### What a browser cannot check

A page can read answers only from its own site and from servers that allow it with CORS
headers. Everything else is shown as BLOCKED, neither passed nor failed: the server answered,
but the browser hides the status and the content. A preflight request that fails with an error
looks the same. An `https://` page also cannot open `http://` addresses, except on this computer,
and Chrome asks for permission before a published page reaches your local network. Headers
that browsers keep for themselves, such as `Cookie`, `Host` and `Origin`, are left out of the request.

To tell a blocked answer from a dead server the page asks for the address once more with GET.
Requests with other methods are never repeated.

For such servers use the command line tool. It has none of these limits.

## Command line

Needs Node.js 20 or later. Export a set from the page, or start with
[`examples/checks.json`](examples/checks.json):

```bash
npx github:HenadziPaliukhovich/my-qa-git-demo#main checks.json
```

From a clone it is `node bin/smoke-check.js checks.json`.

| Option | |
| --- | --- |
| `--base-url URL` | check another server, for example a preview; complete addresses in the set stay as they are |
| `--retries N` | repeat a failed check up to N times, a second apart. Mind checks that change data |
| `--markdown FILE` | write a Markdown report; `-` prints it instead of the usual output |
| `--junit FILE` | write a JUnit XML report |

`${TOKEN}` is replaced with the environment variable `TOKEN`. Exit codes: `0` all checks
passed, `1` some failed, `2` wrong options or a mistake in the file. Checks of the browser
itself are skipped.

A GitHub Actions step after a deployment:

```yaml
- run: npx --yes github:HenadziPaliukhovich/my-qa-git-demo#main checks.json --retries 2 --markdown - >> "$GITHUB_STEP_SUMMARY"
  env:
    TOKEN: ${{ secrets.STAGING_TOKEN }}
```

## Check set file

```json
{
  "format": "qa-smoke-checks",
  "version": 1,
  "name": "Shop staging",
  "baseUrl": "https://staging.example.com",
  "environment": false,
  "timeoutMs": 10000,
  "checks": [
    { "name": "Home page", "url": "/", "text": "Welcome", "maxMs": 2000 },
    {
      "name": "Create an order",
      "url": "/api/orders",
      "method": "POST",
      "headers": { "Authorization": "Bearer ${TOKEN}", "Content-Type": "application/json" },
      "body": "{\"product\": 1}",
      "status": "201",
      "json": ["id > 0"]
    }
  ]
}
```

Only `checks` and the `url` of each are required. An unknown field is a mistake, so a typo cannot
switch an expectation off. A set has up to 200 checks, an answer may
be up to 5 MB, and four checks run at a time.

## Development

- `app/` – the page. `target.js` (running checks, file format) and `report.js` (reports,
  history) are shared with the command line tool in `bin/`
- `tests/` – unit tests, and `smoke.js`, which uses the built page in a real browser
- `scripts/` – Node.js scripts behind the npm commands

These three commands need no dependencies:

```bash
npm run lint    # check JS syntax and that app.js attaches an event listener
npm run test    # check the page title and success text, run unit tests
npm run build   # copy app/ files to dist/
```

The browser test needs Playwright and its Chromium, installed once:

```bash
npm ci
npx playwright install chromium
npm run smoke   # use dist/ in Chromium like a visitor would
```

To use a Chromium or Chrome that is already installed, set `CHROMIUM_PATH` to its
executable instead of running `npx playwright install`.

## CI and publishing

On every push and pull request the pipeline runs lint, tests and build, then checks the
built artifact: first its content, then in a real browser with `npm run smoke`.

Nothing is published automatically. To publish the page to GitHub Pages, the repository
owner has to:

1. Select "GitHub Actions" as the source in Settings → Pages (needed once).
2. Run the CI-CD workflow manually on `main` (Actions → CI-CD → Run workflow).

The `deploy` job then publishes the tested artifact, and `post_deploy_check` runs the
same browser test against the published address. In all other runs both are skipped.
