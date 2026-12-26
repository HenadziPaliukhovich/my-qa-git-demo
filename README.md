# My QA Git Demo

Training repository for practising Git branching and CI/CD. The app is a static
page with a "Run UI Check" button that runs a checklist of smoke checks and shows
PASS or FAIL for each:

- the page has finished loading
- `localStorage` is available
- the browser is online
- the viewport is at least 320px wide

"UI smoke check passed" appears only if every check passes, otherwise the page shows
"UI smoke check failed".

"Download report" saves the results as a Markdown file with the date, page address,
browser and viewport, ready to attach to a task or a pull request. The last run is kept
in the browser and shown again when you reopen the page.

## Structure

- `app/` – the page (HTML, CSS, JS)
- `app/checks.js` – the smoke checks, separate from the page code so they can be unit tested
- `app/report.js` – saving the last run and building the report
- `tests/` – unit tests, and `smoke.js`, which uses the built page in a real browser
- `scripts/` – Node.js scripts behind the npm commands
- `.github/workflows/ci-cd.yml` – CI pipeline

## Usage

To see the app, open `app/index.html` in a browser; nothing has to be installed.

The npm commands require Node.js (CI uses version 20). These three need no dependencies:

```bash
npm run lint    # check JS syntax and that app.js attaches an event listener
npm run test    # check the page title and success text, run unit tests
npm run build   # copy app/ files to dist/
```

The browser test needs Playwright and its Chromium, installed once:

```bash
npm ci
npx playwright install chromium
npm run smoke   # open dist/ in Chromium, run the checks, download the report
```

To use a Chromium or Chrome that is already installed, set `CHROMIUM_PATH` to its
executable instead of running `npx playwright install`.

## CI

On every push and pull request the pipeline runs lint, tests and build, then checks the
built artifact: first its content, then in a real browser with `npm run smoke`.

Nothing is published automatically. To publish the page to GitHub Pages, the repository
owner has to:

1. Select "GitHub Actions" as the source in Settings → Pages (needed once).
2. Run the CI-CD workflow manually on `main` (Actions → CI-CD → Run workflow).

The `deploy` job then publishes the tested artifact, and `post_deploy_check` runs the
same browser test against the published address. In all other runs both are skipped.
