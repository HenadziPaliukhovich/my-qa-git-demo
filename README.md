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

## Structure

- `app/` – the page (HTML, CSS, JS)
- `app/checks.js` – the smoke checks, separate from the page code so they can be unit tested
- `tests/` – unit tests for the smoke checks
- `scripts/` – Node.js scripts behind the npm commands
- `.github/workflows/ci-cd.yml` – CI pipeline

## Usage

Requires Node.js (CI uses version 20). There are no dependencies to install.

```bash
npm run lint    # check JS syntax and that app.js attaches an event listener
npm run test    # check the page title and success text, run unit tests
npm run build   # copy app/ files to dist/
```

To see the app, open `app/index.html` (or `dist/index.html` after a build) in a browser.

## CI

The pipeline runs lint, tests and build, then checks the built artifact. On `main` it
also runs simulated deploy and post-deploy steps; nothing is actually deployed.
