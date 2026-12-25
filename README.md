# My QA Git Demo

Training repository for practising Git branching and CI/CD. The app is a static
page with a "Run UI Check" button that shows "UI smoke check passed" when clicked.

## Structure

- `app/` – the page (HTML, CSS, JS)
- `scripts/` – Node.js scripts behind the npm commands
- `.github/workflows/ci-cd.yml` – CI pipeline

## Usage

Requires Node.js (CI uses version 20). There are no dependencies to install.

```bash
npm run lint    # check that app.js attaches an event listener
npm run test    # check the page title and success text in the sources
npm run build   # copy app/ files to dist/
```

To see the app, open `app/index.html` (or `dist/index.html` after a build) in a browser.

## CI

The pipeline runs lint, tests and build, then checks the built artifact. On `main` it
also runs simulated deploy and post-deploy steps; nothing is actually deployed.
