#!/usr/bin/env node
// Builds one self-contained HTML report from the screenshots Vitest left behind after a
// failed visual run. Meant to be published as a pull request artifact.
//
// Constraints of HTML artifacts on GitHub (public preview, December 2026):
//   - <script> blocks are reported not to run, so every control here is CSS (radio inputs)
//     or an inline handler (the swipe slider).
//   - External files are blocked, so images are embedded as base64 and no web fonts are used.
//
// Usage: node scripts/visual-report.mjs [--out visual-report.html] [--attachments .vitest/attachments]
// Exit code is always 0. The number of changed screenshots is printed and, in GitHub Actions,
// written to $GITHUB_OUTPUT as `changed` and `added`.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const root = process.cwd();
const attachmentsDir = opt('attachments', '.vitest/attachments');
const screenshotDir = opt('screenshots', '__screenshots__');
const outFile = opt('out', 'visual-report.html');

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function png(file) {
  const buf = readFileSync(file);
  // Width and height sit at fixed offsets in the IHDR chunk.
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length, uri: `data:image/png;base64,${buf.toString('base64')}` };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Vitest writes `<name>-actual-<browser>-<platform>.png` under
// `<attachments>/<test dir>/<test file>/`. The reference lives at
// `<test dir>/__screenshots__/<test file>/<name>-<browser>-<platform>.png`.
const changed = walk(join(root, attachmentsDir))
  .filter((f) => /-actual-[a-z]+-[a-z0-9]+\.png$/.test(f))
  .map((actual) => {
    const rel = relative(join(root, attachmentsDir), actual).split(sep);
    const file = rel.pop();
    const testFile = rel.pop();
    const [, name, env] = file.match(/^(.*)-actual-([a-z]+-[a-z0-9]+)\.png$/);
    const reference = join(root, ...rel, screenshotDir, testFile, `${name}-${env}.png`);
    const diff = join(dirname(actual), `${name}-diff-${env}.png`);
    return {
      name,
      env,
      testFile: [...rel, testFile].join('/'),
      before: existsSync(reference) ? png(reference) : null,
      after: png(actual),
      diff: existsSync(diff) ? png(diff) : null,
    };
  })
  .filter((c) => c.before)
  .sort((a, b) => a.name.localeCompare(b.name));

// A screenshot with no reference yet: Vitest creates the reference and fails the test.
// In a clean CI checkout those show up as untracked files.
let added = [];
try {
  added = execFileSync('git', ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .filter((f) => f.includes(`${screenshotDir}/`) && f.endsWith('.png'))
    .map((f) => ({ name: basename(f, '.png'), testFile: basename(dirname(f)), after: png(join(root, f)) }));
} catch {
  // Not a git checkout: skip the "new" section.
}

const meta = {
  pr: process.env.PR_NUMBER || '',
  sha: (process.env.HEAD_SHA || process.env.GITHUB_SHA || '').slice(0, 7),
  repo: process.env.GITHUB_REPOSITORY || '',
  date: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
};

// How many device pixels one CSS pixel was when the screenshots were taken (see vitest.config.ts).
const DPR = Number(opt('dpr', '1')) || 1;

const VIEWS = [
  ['swipe', 'Swipe', 'Drag the line. Left of it is before, right of it is after.'],
  ['side', 'Side by side', 'Before on the left, after on the right.'],
  ['onion', 'Onion skin', 'Use the slider to fade from before to after.'],
  ['diff', 'Difference', 'Black means identical. Anything lit has changed.'],
];

// Small components are shown at twice their size, so a 2px change is easy to see.
function box(c) {
  const w = Math.max(c.before?.width ?? 0, c.after.width) / DPR;
  const h = Math.max(c.before?.height ?? 0, c.after.height) / DPR;
  const zoom = w < 360 ? 2 : 1;
  return { w: w * zoom, h: h * zoom, zoom };
}
const css = (n) => `${Math.round(n * 100) / 100}px`;
const img = (p, label, zoom) =>
  `<img src="${p.uri}" alt="${esc(label)}" style="width:${css((p.width / DPR) * zoom)};height:${css((p.height / DPR) * zoom)}">`;
const dims = (p) => `${Math.round(p.width / DPR)}×${Math.round(p.height / DPR)}`;

function pane(c, i) {
  const { w, h, zoom } = box(c);
  const before = img(c.before, `Before: ${c.name}`, zoom);
  const after = img(c.after, `After: ${c.name}`, zoom);
  const resized = c.before.width !== c.after.width || c.before.height !== c.after.height;
  return `
<section class="pane" data-i="${i}" aria-label="${esc(c.name)}">
  <header class="pane-head">
    <h2>${esc(c.name)}</h2>
    <p>${resized ? `<b>${dims(c.before)} to ${dims(c.after)}</b>` : dims(c.after)}${zoom > 1 ? `<span>shown at ${zoom}×</span>` : ''}<span>${esc(c.testFile)}</span></p>
  </header>
  <div class="stage">
    <div class="cmp" style="--w:${css(w)};--h:${css(h)};--pos:50%;--mix:0.5">
      <div class="layer before" data-label="Before">${before}</div>
      <div class="layer after" data-label="After">${after}</div>
      <i class="bar"></i>
      <input type="range" min="0" max="100" value="50" aria-label="Move between before and after" oninput="var s = this.parentNode.style; s.setProperty('--pos', this.value + '%'); s.setProperty('--mix', this.value / 100)">
    </div>
  </div>
</section>`;
}

function addedPane(a, i) {
  const { zoom } = box(a);
  return `
<section class="pane" data-i="${i}" aria-label="${esc(a.name)}">
  <header class="pane-head"><h2>${esc(a.name)}</h2><p><b>New screenshot</b><span>${dims(a.after)}</span><span>${esc(a.testFile)}</span></p></header>
  <div class="stage"><div class="only">${img(a.after, `New: ${a.name}`, zoom)}</div></div>
</section>`;
}

const items = [...changed.map((c) => ({ ...c, kind: 'changed' })), ...added.map((a) => ({ ...a, kind: 'new' }))];
const total = items.length;
const summary = total === 0
  ? 'No visual changes'
  : [changed.length && `${changed.length} changed`, added.length && `${added.length} new`].filter(Boolean).join(', ');

// Everything is switched with radio inputs and sibling selectors: which screenshot is open, and which view.
const shotRadios = items.map((_, i) => `<input class="vh" type="radio" name="shot" id="s${i}"${i === 0 ? ' checked' : ''}>`).join('');
const viewRadios = VIEWS.map(([k], n) => `<input class="vh" type="radio" name="view" id="v-${k}"${n === 0 ? ' checked' : ''}>`).join('');
const switchCss = [
  ...items.map((_, i) => `#s${i}:checked ~ .app .pane[data-i="${i}"] { display: block; }
  #s${i}:checked ~ .app label[for="s${i}"] { background: var(--ink); color: var(--bg); }
  #s${i}:checked ~ .app label[for="s${i}"] small { color: inherit; }
  #s${i}:focus-visible ~ .app label[for="s${i}"] { outline: 2px solid var(--accent); outline-offset: 2px; }`),
  ...VIEWS.map(([k]) => `#v-${k}:checked ~ .app .hint-${k} { display: block; }
  #v-${k}:checked ~ .app label[for="v-${k}"] { background: var(--ink); color: var(--bg); }
  #v-${k}:focus-visible ~ .app label[for="v-${k}"] { outline: 2px solid var(--accent); outline-offset: 2px; }`),
].join('\n  ');

const list = items.map((c, i) => `<label for="s${i}"><span>${esc(c.name)}</span><small>${c.kind === 'new' ? 'New' : 'Changed'}</small></label>`).join('');
const seg = VIEWS.map(([k, label]) => `<label for="v-${k}">${label}</label>`).join('');
const hints = VIEWS.map(([k, , hint]) => `<span class="hint-${k}">${hint}</span>`).join('');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual changes${meta.pr ? ` · PR #${esc(meta.pr)}` : ''}</title>
<style>
  /* Every text pair is at least 4.5:1, control borders at least 3:1, in both themes. */
  :root { color-scheme: light dark; --bg: #eff0ee; --panel: #f6f7f5; --stage: #e5e7e4; --ink: #111413; --muted: #565e5b; --rule: #c9cdc9; --line: #6f7773; --accent: #a63608; --signal: #f2590d; --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0e100f; --panel: #131615; --stage: #1b1f1e; --ink: #e6e9e6; --muted: #9aa29f; --rule: #272c2a; --line: #6b7370; --accent: #ff7a3d; --signal: #ff7a3d; } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  label { cursor: pointer; user-select: none; }

  .app { display: grid; grid-template-columns: 232px minmax(0, 1fr); grid-template-rows: auto 1fr; min-height: 100vh; }
  .top { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 24px; padding: 18px 24px 16px; border-bottom: 1px solid var(--rule); }
  .top h1 { margin: 0; font-size: 17px; line-height: 1.3; font-weight: 600; letter-spacing: -0.01em; }
  .top h1 span { margin-left: 10px; font-weight: 400; color: var(--muted); }
  .top p { margin: 0; font: 12px/1.5 var(--mono); color: var(--muted); }

  .list { padding: 16px 12px; border-right: 1px solid var(--rule); }
  .list h2 { margin: 0 0 8px; padding: 0 10px; font: 11px/1.5 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .list label { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 10px; border-radius: 3px; font: 13px/1.4 var(--mono); }
  .list label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .list label small { flex: none; font-size: 11px; color: var(--muted); }
  .list label:hover { background: var(--stage); }

  .main { min-width: 0; padding: 16px 24px 32px; }
  .tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 20px; }
  .seg { display: inline-flex; padding: 3px; border: 1px solid var(--line); border-radius: 4px; }
  .seg label { padding: 5px 12px; border-radius: 2px; font-size: 13px; line-height: 1.4; }
  .seg label:hover { background: var(--stage); }
  .hints { font-size: 13px; color: var(--muted); }
  .hints span { display: none; }

  .pane { display: none; margin-top: 16px; }
  .pane-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; }
  .pane-head h2 { margin: 0; font: 400 14px/1.4 var(--mono); }
  .pane-head h2::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 9px; vertical-align: 0.1em; background: var(--signal); }
  .pane-head p { display: flex; flex-wrap: wrap; gap: 2px 14px; margin: 0; font: 12px/1.5 var(--mono); color: var(--muted); }
  .pane-head b { font-weight: 400; color: var(--accent); }

  /* The stage: a quiet dotted field, so the edge of a screenshot is always visible. */
  .stage { margin-top: 12px; padding: 40px 24px; overflow-x: auto; border: 1px solid var(--rule); border-radius: 4px;
    background: radial-gradient(var(--rule) 1px, transparent 1.5px) 0 0 / 14px 14px, var(--stage); }
  .only { display: flex; justify-content: center; min-width: min-content; }
  .stage img { display: block; max-width: none; }
  .only img { box-shadow: 0 0 0 1px var(--rule), 0 8px 24px -12px rgba(0, 0, 0, 0.35); }

  /* One pair of images per screenshot. The view only changes how the "after" layer sits on the "before" layer. */
  .cmp { position: relative; flex: none; width: var(--w); height: var(--h); margin: 0 auto; box-shadow: 0 0 0 1px var(--rule), 0 8px 24px -12px rgba(0, 0, 0, 0.35); }
  .layer { position: absolute; top: 0; left: 0; }
  .layer::before { display: none; content: attr(data-label); margin-bottom: 8px; font: 11px/1.5 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  .cmp .bar, .cmp input { display: none; }
  .cmp .bar { position: absolute; top: 0; bottom: -26px; left: var(--pos); width: 2px; margin-left: -1px; background: var(--signal); pointer-events: none; }
  /* Square handle below the image, so it never covers what you are comparing. */
  .cmp .bar::after { content: ""; position: absolute; bottom: 0; left: 50%; width: 20px; height: 20px; margin-left: -10px; border-radius: 2px;
    background: linear-gradient(90deg, transparent 6px, #111413 6px 8px, transparent 8px 12px, #111413 12px 14px, transparent 14px) center / 100% 8px no-repeat, var(--signal); }
  .cmp input { position: absolute; margin: 0; }

  #v-swipe:checked ~ .app .cmp { margin-bottom: 26px; }
  #v-swipe:checked ~ .app .after { clip-path: inset(0 0 0 var(--pos)); }
  #v-swipe:checked ~ .app .cmp .bar { display: block; }
  #v-swipe:checked ~ .app .cmp input { display: block; inset: 0 0 -26px; width: 100%; height: calc(100% + 26px); opacity: 0; cursor: ew-resize; }

  #v-side:checked ~ .app .cmp { display: flex; flex-wrap: wrap; justify-content: center; gap: 28px; width: auto; height: auto; box-shadow: none; }
  #v-side:checked ~ .app .layer { position: static; }
  #v-side:checked ~ .app .layer::before { display: block; }
  #v-side:checked ~ .app .layer img { box-shadow: 0 0 0 1px var(--rule), 0 8px 24px -12px rgba(0, 0, 0, 0.35); }

  #v-onion:checked ~ .app .cmp { margin-bottom: 44px; }
  #v-onion:checked ~ .app .after { opacity: var(--mix); }
  #v-onion:checked ~ .app .cmp input { display: block; top: calc(100% + 22px); left: 50%; width: min(240px, 100%); transform: translateX(-50%); accent-color: var(--ink); cursor: pointer; }

  #v-diff:checked ~ .app .cmp { background: #000; }
  #v-diff:checked ~ .app .after { mix-blend-mode: difference; }
  .empty { margin: 16px 24px; padding: 40px 24px; text-align: center; border: 1px solid var(--rule); border-radius: 4px; color: var(--muted); grid-column: 1 / -1; }

  ${switchCss}

  @media (max-width: 760px) {
    .app { grid-template-columns: minmax(0, 1fr); }
    .list { display: flex; gap: 4px; overflow-x: auto; padding: 10px 16px; border-right: 0; border-bottom: 1px solid var(--rule); }
    .list h2 { display: none; }
    .list label { flex: none; }
    .main { padding: 14px 16px 28px; }
    .top { padding: 14px 16px; }
    .stage { padding: 28px 16px; }
  }
</style>
</head>
<body>
${shotRadios}${viewRadios}
<div class="app">
  <header class="top">
    <h1>Visual changes<span>${esc(summary)}</span></h1>
    <p>${[meta.pr && `PR #${esc(meta.pr)}`, meta.sha && esc(meta.sha), meta.date].filter(Boolean).join(' · ')}</p>
  </header>
${total === 0 ? '  <p class="empty">Every screenshot matches its reference.</p>' : `  <nav class="list" aria-label="Screenshots"><h2>Screenshots</h2>${list}</nav>
  <main class="main">
    <div class="tools"><div class="seg" role="group" aria-label="Comparison view">${seg}</div><p class="hints" style="margin:0">${hints}</p></div>
${changed.map(pane).join('\n')}
${added.map((a, i) => addedPane(a, changed.length + i)).join('\n')}
  </main>`}
</div>
</body>
</html>
`;

writeFileSync(join(root, outFile), html);
const kb = Math.round(Buffer.byteLength(html) / 1024);
console.log(`${summary}. Wrote ${outFile} (${kb} kB).`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.length}\nadded=${added.length}\ntotal=${total}\n`);
}
