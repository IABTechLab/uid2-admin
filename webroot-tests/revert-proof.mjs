// Copies webroot/ to a temp dir, reverts one fix at a time and runs the suite against the copy.
// Every revert must make the suite fail; the unmodified copy must pass.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = path.resolve(here, '..', 'webroot');
const summary = 'js/component/participantSummary.js';

function inFunction(file, name, from, to) {
  return (root) => {
    const p = path.join(root, file);
    const text = fs.readFileSync(p, 'utf8');
    const start = text.indexOf(`function ${name}(`);
    const end = text.indexOf('\nfunction ', start + 1);
    const body = text.slice(start, end === -1 ? undefined : end);
    if (start === -1 || !body.includes(from)) throw new Error(`revert target not found: ${name}`);
    fs.writeFileSync(p, text.slice(0, start) + body.replace(from, to) + (end === -1 ? '' : text.slice(end)));
  };
}

function replaceOnce(file, from, to) {
  return (root) => {
    const p = path.join(root, file);
    const text = fs.readFileSync(p, 'utf8');
    if (!text.includes(from)) throw new Error(`revert target not found: ${from}`);
    fs.writeFileSync(p, text.replace(from, to));
  };
}

const originalAutocomplete = (root) => {
  const p = path.join(root, summary);
  const text = fs.readFileSync(p, 'utf8');
  const re = /const result = fuse\.search\(searchString\)\.map\(\(site\) => \{[\s\S]*?resultsElement\.replaceChildren\(\.\.\.result\);/;
  if (!re.test(text)) throw new Error('autocomplete block not found');
  fs.writeFileSync(p, text.replace(re, `const result = fuse.search(searchString).map((site) => {
        return \`<a class="dropdown-item" href="#" onclick="setSearchValue('\${site.item.name}')">\${site.item.name} (\${site.item.id})</a>\`;
    });
    resultsElement.innerHTML = result.join('');`));
};

const reverts = [
  ['none (unmodified webroot)', () => {}],
  ['API key contact encodeURIComponent', replaceOnce(summary, 'var-Contact=${encodeURIComponent(item.contact)}', 'var-Contact=${item.contact}')],
  ['CSTG site name encodeURIComponent', replaceOnce(summary, 'var-site_name=${encodeURIComponent(site.name)}', 'var-site_name=${site.name}')],
  ['encryption key escapeHtmlText', inFunction(summary, 'loadEncryptionKeysCallback', 'escapeHtmlText(prettifyJson(JSON.stringify(filteredResults)))', 'prettifyJson(JSON.stringify(filteredResults))')],
  ['operator key escapeHtmlText', inFunction(summary, 'loadOperatorKeysCallback', 'escapeHtmlText(prettifyJson(JSON.stringify(filteredResults)))', 'prettifyJson(JSON.stringify(filteredResults))')],
  ['error handler textContent', inFunction(summary, 'participantSummaryErrorHandler', 'element.textContent = errorMessage', 'element.innerHTML = errorMessage')],
  ['highlightJSON escapeHtmlText', replaceOnce('js/component/output.js', 'return escapeHtmlText(json)', 'return json')],
  ['autocomplete addEventListener rewrite', originalAutocomplete],
];

let failed = false;
for (const [name, revert] of reverts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'webroot-revert-'));
  fs.cpSync(source, root, { recursive: true });
  revert(root);
  const run = spawnSync('npm', ['test'], { cwd: here, env: { ...process.env, WEBROOT_DIR: root }, encoding: 'utf8' });
  fs.rmSync(root, { recursive: true, force: true });
  const suitePassed = run.status === 0;
  const expectPass = revert === reverts[0][1];
  const ok = suitePassed === expectPass;
  failed ||= !ok;
  const failing = [...run.stdout.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]).join('; ');
  console.log(`${ok ? 'OK  ' : 'BAD '} ${name}: suite ${suitePassed ? 'passed' : 'failed'}${failing ? ` (${failing})` : ''}`);
}
process.exit(failed ? 1 : 0);
