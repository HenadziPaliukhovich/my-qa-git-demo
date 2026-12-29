# Changelog

## Unreleased

### Fixed

- A header value that cannot be sent, for example with Cyrillic letters, is named in the result. Before,
  the page said that the server blocks the answer.
- An answer that breaks off is reported in words instead of "terminated" or "Network error".
- A check without a name keeps following its address when you change the address.

## 2.0.1

### Fixed

- JSON rules with `==`, `!==`, single or curly quotes compare the value instead of passing or failing
  every time; the order of fields in an object no longer matters.
- A check set with an unknown field is rejected, so a misspelled expectation is not skipped.
- The result names the page that answered after a redirect.
- Placeholders work in the expected text, in JSON rules and as a port, and are put back in every part
  of a report.
- `--base-url`, `--markdown` and `--junit` with an empty value stop with exit code 2.
- Checks with the same name are compared with their own previous result.
- A run that finishes after you opened another set is not shown there, and an open form does not
  overwrite changes from another tab.
- The documented `npx` command and the help link point to the `main` branch.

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
