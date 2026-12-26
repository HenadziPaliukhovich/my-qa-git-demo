# Changelog

## 2.0.0

The page checks addresses that you choose, not only the browser it runs in.

### Added

- Checks of pages and API endpoints: status, response time, text and JSON fields, with any method,
  headers and body.
- `${NAME}` placeholders for tokens. Their values are never saved to files or reports.
- Several check sets saved in the browser, with import and export as JSON.
- History of the last 50 runs of each set, with response times and what broke or was fixed.
- JUnit report.
- Command line tool `qa-smoke-check`, which runs an exported set without a browser.
- Dark theme and phone layout.

### Changed

- A check that the browser is not allowed to see is reported as BLOCKED, and the run as incomplete.
- The run saved by version 1 becomes the first one in the history.
