# Webroot browser tests

Playwright tests that drive the real `webroot/` pages in headless Chromium with
the Admin API mocked. They check that participant-controlled strings (site,
app, domain, API key and key pair names) render as text and never run script.

```
cd webroot-tests
npm ci
npx playwright install chromium
npm test
```

The pages load jQuery, Bootstrap, Fuse.js and Grid.js from CDNs, so the run needs network access.

Set `WEBROOT_DIR` to test another copy of the webroot. Set `SHOT_DIR` (and optionally `SHOT_LABEL`) to save a screenshot per page.

## Proving each fix is protected

```
node revert-proof.mjs
```

Copies `webroot/` to a temp dir, reverts one fix at a time and runs the suite against the copy with `WEBROOT_DIR`. The unmodified copy must pass and every revert must fail.
