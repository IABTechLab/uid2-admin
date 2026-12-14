import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const webroot = path.resolve(process.env.WEBROOT_DIR || path.join(here, '..', 'webroot'));
const shotDir = process.env.SHOT_DIR;
const shotLabel = process.env.SHOT_LABEL || 'run';

const PAYLOAD = '<img src=x onerror=window.__xss=1>';
const SITE_ID = 5;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const apiResponses = {
  '/api/userinfo': { email: 'eng@example.com', groups: ['admin'] },
  '/api/site/list': [{ id: SITE_ID, name: PAYLOAD, description: 'd', clientTypes: ['PUBLISHER'], enabled: true, created: 1700000000 }],
  [`/api/site/${SITE_ID}`]: {
    id: SITE_ID, name: PAYLOAD, description: 'd', clientTypes: ['PUBLISHER'], enabled: true,
    domain_names: [PAYLOAD], app_names: [PAYLOAD],
  },
  [`/api/client/list/${SITE_ID}`]: [
    { key_id: 'UID2-C-L-1', name: PAYLOAD, contact: PAYLOAD, site_id: SITE_ID, roles: ['GENERATOR'], disabled: true, created: 1700000000 },
  ],
  '/api/client/list': [
    { key_id: 'UID2-C-L-1', name: PAYLOAD, contact: PAYLOAD, site_id: SITE_ID, roles: ['GENERATOR'], created: 1700000000 },
  ],
  '/api/client_side_keypairs/list': [{ subscription_id: 'abc', site_id: SITE_ID, name: PAYLOAD, disabled: false }],
  '/api/key/list': [],
  '/api/operator/list': [],
  '/api/partner_config/get': [],
  '/api/sharing/keysets/related': [{ keyset_id: 9, name: PAYLOAD, site_id: SITE_ID, allowed_sites: null, allowed_types: ['DSP'] }],
  '/api/cloud-encryption-key/list': {
    cloudEncryptionKeys: [{ id: 1, siteId: SITE_ID, activates: 1700000000000, created: 1700000000000 }],
  },
  '/api/search': { name: PAYLOAD, secret: 'needle' },
};

let server;
let base;
let browser;

before(async () => {
  server = http.createServer((req, res) => {
    const file = path.join(webroot, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(webroot) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.close();
});

async function openPage(urlPath) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } });
  const dialogs = [];
  const pageErrors = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.route('**/api/**', (route) => {
    const { pathname } = new URL(route.request().url());
    const body = apiResponses[pathname];
    if (body === undefined) return route.fulfill({ status: 404, body: '{"message":"not mocked"}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(base + urlPath);
  return { page, dialogs, pageErrors };
}

async function assertNoScriptRan({ page, dialogs }) {
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'payload onerror handler ran');
  assert.deepEqual(dialogs, []);
}

async function shot(page, name) {
  if (!shotDir) return;
  fs.mkdirSync(shotDir, { recursive: true });
  await page.screenshot({ path: path.join(shotDir, `${shotLabel}-${name}.png`), fullPage: true });
}

async function assertLiteral(page, selector) {
  const text = await page.locator(selector).first().textContent();
  assert.ok(text.includes(PAYLOAD), `${selector} should show the payload as text, got: ${text}`);
}

test('participant summary renders participant strings as text', async () => {
  const ctx = await openPage('/adm/oncall/participant-summary.html');
  const { page } = ctx;
  await page.fill('#site-search', 'img');
  await page.keyboard.press('End');
  await page.locator('.dropdown-item').first().waitFor();
  await shot(page, 'participant-summary-autocomplete');
  await assertNoScriptRan(ctx);
  assert.ok((await page.locator('.dropdown-item').first().textContent()).includes(PAYLOAD));
  await page.locator('.dropdown-item').first().click();
  await page.locator('#siteStandardOutput', { hasText: 'enabled' }).waitFor();
  await page.locator('#participantKeysStandardOutput', { hasText: 'API Calls by Key' }).waitFor();
  await page.locator('#keyPairsStandardOutput', { hasText: 'subscription_id' }).waitFor();
  await page.locator('#relatedKeysetsStandardOutput', { hasText: 'keyset_id' }).waitFor();
  await shot(page, 'participant-summary');
  await assertNoScriptRan(ctx);

  assert.equal(await page.inputValue('#site-search'), PAYLOAD, 'autocomplete click selects the exact site name');
  for (const id of ['siteStandardOutput', 'domainNamesStandardOutput', 'appNamesStandardOutput',
    'participantKeysStandardOutput', 'keyPairsStandardOutput', 'relatedKeysetsStandardOutput']) {
    await assertLiteral(page, `#${id}`);
  }
  assert.equal(await page.locator('#participantKeysStandardOutput a').getAttribute('href').then((h) => h.startsWith('https://')), true);
  assert.equal(await page.locator('#participantKeysStandardOutput a').textContent(), 'API Calls by Key');
  assert.equal(await page.locator('#participantKeysStandardOutput a').count(), 1);
  assert.equal(await page.locator('#participantKeysStandardOutput span[style*="orange"]').textContent(), '"disabled": true');
  assert.ok(await page.locator('#relatedKeysetsStandardOutput span[style*="orange"]').count() >= 2, 'related keyset highlights remain');
  assert.equal(await page.locator('#participantKeysStandardOutput img, #siteStandardOutput img, .dropdown-menu img').count(), 0);
});

test('operation output (site list) renders as text and keeps JSON highlighting', async () => {
  const ctx = await openPage('/adm/site.html');
  const { page } = ctx;
  await page.locator('#listSites').click();
  await page.locator('#standardOutput .json-key').first().waitFor();
  await shot(page, 'site-list-output');
  await assertNoScriptRan(ctx);
  await assertLiteral(page, '#standardOutput');
  assert.ok(await page.locator('#standardOutput .json-key').count() > 0);
  assert.ok(await page.locator('#standardOutput .json-string').count() > 0);
  assert.ok(await page.locator('#standardOutput .json-number').count() > 0);
  assert.ok(await page.locator('#standardOutput .json-boolean').count() > 0);
  assert.equal(await page.locator('#standardOutput img').count(), 0);
});

test('cloud encryption key grid renders site name as text', async () => {
  const ctx = await openPage('/adm/cloud-encryption-key.html');
  const { page } = ctx;
  await page.locator('#listCloudEncryptionKeys').click();
  // Data cells only: the "No matching records found" empty state is also a td, but has class gridjs-message.
  await page.locator('#output-table td.gridjs-td').first().waitFor();
  // Wait for the Grid.js theme stylesheet so the screenshot shows a styled grid.
  await page.waitForFunction(() => {
    const td = document.querySelector('#output-table td.gridjs-td');
    return td && getComputedStyle(td).paddingLeft !== '0px';
  });
  await shot(page, 'cloud-encryption-key');
  await assertNoScriptRan(ctx);
  assert.ok((await page.locator('#output-table').textContent()).includes(PAYLOAD));
  assert.equal(await page.locator('#output-table img').count(), 0);
});

test('oncall search highlights the searched key and renders the rest as text', async () => {
  const ctx = await openPage('/adm/oncall/search.html');
  const { page } = ctx;
  await page.fill('#key', 'needle');
  await page.locator('#doSearch').click();
  await page.locator('#standardOutput span[style*="yellow"]').waitFor();
  await shot(page, 'oncall-search');
  await assertNoScriptRan(ctx);
  await assertLiteral(page, '#standardOutput');
  assert.equal(await page.locator('#standardOutput span[style*="yellow"]').textContent(), 'needle');
  assert.equal(await page.locator('#standardOutput img').count(), 0);
});

for (const [name, urlPath] of [
  ['generate-api-key-secret', '/adm/oncall/generate-api-key-secret.html'],
  ['generate-cstg-keypair', '/adm/oncall/generate-cstg-keypair.html'],
]) {
  test(`${name} participant search renders as text and keeps the site id link`, async () => {
    const ctx = await openPage(urlPath);
    const { page } = ctx;
    await page.fill('#participantName', 'img');
    await page.locator('#searchParticipant').click();
    await page.locator('#searchResultsTableBody tr').first().waitFor();
    await page.waitForTimeout(300);
    await shot(page, name);
    await assertNoScriptRan(ctx);
    assert.ok((await page.locator('#searchResultsTableBody').textContent()).includes(PAYLOAD));
    assert.equal(await page.locator('#searchResultsTableBody img').count(), 0);
    const link = page.locator('#searchResultsTableBody a[siteIdData]').first();
    assert.equal(await link.getAttribute('siteIdData'), String(SITE_ID));
    await link.evaluate((el) => el.click());
    assert.equal(await page.inputValue('#updateSite-workflow-siteId'), String(SITE_ID));
  });
}
