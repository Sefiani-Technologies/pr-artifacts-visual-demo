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

const VIEWS = [
  ['side', 'Side by side'],
  ['swipe', 'Swipe'],
  ['blend', 'Difference'],
  ['onion', 'Onion skin'],
];

function card(c, i) {
  const id = `c${i}`;
  const w = Math.max(c.before.width, c.after.width);
  const h = Math.max(c.before.height, c.after.height);
  const sized = c.before.width !== c.after.width || c.before.height !== c.after.height;
  const sizeNote = sized
    ? `<span class="tag warn">size ${c.before.width}×${c.before.height} → ${c.after.width}×${c.after.height}</span>`
    : `<span class="tag">${c.after.width}×${c.after.height}</span>`;
  const radios = VIEWS.map(
    ([key, label], n) =>
      `<input class="vh" type="radio" name="${id}" id="${id}-${key}" data-v="${key}"${n === 0 ? ' checked' : ''}><label for="${id}-${key}">${label}</label>`,
  ).join('');
  const before = `<img src="${c.before.uri}" width="${c.before.width}" height="${c.before.height}" alt="Before: ${esc(c.name)}">`;
  const after = `<img src="${c.after.uri}" width="${c.after.width}" height="${c.after.height}" alt="After: ${esc(c.name)}">`;
  return `
<section class="shot" id="${id}">
  <header>
    <h2>${esc(c.name)}</h2>
    <p class="sub"><span class="tag">${esc(c.env)}</span>${sizeNote}<span class="path">${esc(c.testFile)}</span></p>
  </header>
  <div class="views" role="radiogroup" aria-label="Comparison view">${radios}
    <div class="stage">
      <div class="v v-side">
        <figure><figcaption>Before</figcaption><div class="frame">${before}</div></figure>
        <figure><figcaption>After</figcaption><div class="frame">${after}</div></figure>
      </div>
      <div class="v v-swipe">
        <div class="frame stack" style="width:${w}px;height:${h}px;--pos:50%">
          ${after}<div class="clip">${before}</div><i class="bar"></i>
          <input type="range" min="0" max="100" value="50" aria-label="Swipe between before and after" oninput="this.parentNode.style.setProperty('--pos', this.value + '%')">
        </div>
        <p class="hint">Left of the line: before. Right: after. Drag to compare.</p>
      </div>
      <div class="v v-blend">
        <div class="frame stack dark" style="width:${w}px;height:${h}px">${before}<div class="mix">${after}</div></div>
        <p class="hint">Black means identical. Anything lit has changed.</p>
      </div>
      <div class="v v-onion">
        <div class="frame stack" style="width:${w}px;height:${h}px;--mix:0.5">
          ${before}<div class="fade">${after}</div>
        </div>
        <label class="mixer">Before <input type="range" min="0" max="100" value="50" aria-label="Blend between before and after" oninput="this.closest('.v').querySelector('.stack').style.setProperty('--mix', this.value / 100)"> After</label>
      </div>
    </div>
  </div>
</section>`;
}

function addedCard(a) {
  return `
<section class="shot">
  <header><h2>${esc(a.name)}</h2><p class="sub"><span class="tag new">new</span><span class="tag">${a.after.width}×${a.after.height}</span><span class="path">${esc(a.testFile)}</span></p></header>
  <div class="frame"><img src="${a.after.uri}" width="${a.after.width}" height="${a.after.height}" alt="New screenshot: ${esc(a.name)}"></div>
</section>`;
}

const total = changed.length + added.length;
const summary = total === 0
  ? 'No visual changes'
  : [changed.length && `${changed.length} changed`, added.length && `${added.length} new`].filter(Boolean).join(', ');

const index = changed.length > 1
  ? `<nav class="index" aria-label="Changed screenshots">${changed.map((c, i) => `<a href="#c${i}">${esc(c.name)}</a>`).join('')}</nav>`
  : '';

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual changes${meta.pr ? ` · PR #${esc(meta.pr)}` : ''}</title>
<style>
  /* Same palette as the buttons under test. Every text pair is at least 4.5:1, control borders at least 3:1. */
  :root { color-scheme: light dark; --bg: #eff0ee; --panel: #f6f7f5; --ink: #111413; --muted: #565e5b; --rule: #c9cdc9; --line: #6f7773; --accent: #a63608; --signal: #f2590d; --check: #e5e7e4; --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0e100f; --panel: #171a19; --ink: #e6e9e6; --muted: #9aa29f; --rule: #272c2a; --line: #6b7370; --accent: #ff7a3d; --signal: #ff7a3d; --check: #1f2423; } }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px clamp(16px, 4vw, 40px) 56px; background: var(--bg); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif; }
  h1 { margin: 0; font-size: 22px; line-height: 1.25; font-weight: 500; letter-spacing: -0.015em; }
  h2 { margin: 0; font: 400 14px/1.3 var(--mono); }
  h2::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 9px; vertical-align: 0.12em; background: var(--signal); }
  .top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; padding-bottom: 18px; border-bottom: 1px solid var(--ink); }
  .top p { margin: 0; color: var(--muted); font: 12px/1.5 var(--mono); }
  .count { color: var(--accent); }
  .index { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 16px; }
  .index a { padding: 4px 10px; border: 1px solid var(--line); border-radius: 2px; color: inherit; text-decoration: none; font: 12px/1.4 var(--mono); }
  .index a:hover, .index a:focus-visible { border-color: var(--ink); }
  :focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  .shot { margin-top: 24px; padding: 20px; background: var(--panel); border: 1px solid var(--rule); border-radius: 4px; scroll-margin-top: 16px; }
  .sub { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 0; font: 12px/1.5 var(--mono); color: var(--muted); }
  .tag { padding: 1px 7px; border: 1px solid var(--rule); border-radius: 2px; }
  .tag.warn, .tag.new { color: var(--accent); border-color: currentColor; }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .views { margin-top: 16px; }
  .views > label { display: inline-block; margin: 0 4px 4px 0; padding: 6px 12px; border: 1px solid var(--line); border-radius: 2px; font: 12px/1.5 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; cursor: pointer; user-select: none; }
  .views > label:hover { border-color: var(--ink); }
  .views > input:checked + label { color: var(--bg); background: var(--ink); border-color: var(--ink); }
  .views > input:focus-visible + label { outline: 2px solid var(--ink); outline-offset: 2px; }
  .stage { margin-top: 12px; overflow-x: auto; }
  .v { display: none; }
  .views:has([data-v="side"]:checked) .v-side { display: flex; flex-wrap: wrap; gap: 20px; }
  .views:has([data-v="swipe"]:checked) .v-swipe,
  .views:has([data-v="blend"]:checked) .v-blend,
  .views:has([data-v="onion"]:checked) .v-onion { display: block; }
  figure { margin: 0; }
  figcaption { margin-bottom: 6px; font: 11px/1.5 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
  /* Checkerboard shows where a screenshot is transparent or smaller than its neighbour. */
  .frame { display: inline-block; max-width: 100%; border: 1px solid var(--rule); border-radius: 2px; overflow: hidden; line-height: 0;
    background: repeating-conic-gradient(var(--check) 0% 25%, transparent 0% 50%) 0 0 / 16px 16px; }
  .frame img { display: block; max-width: none; }
  .stack { position: relative; }
  .stack > img, .stack > div { position: absolute; top: 0; left: 0; }
  .clip { width: var(--pos); height: 100%; overflow: hidden; }
  .bar { position: absolute; top: 0; bottom: 0; left: var(--pos); width: 2px; margin-left: -1px; background: var(--signal); pointer-events: none; }
  .stack input[type="range"] { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: ew-resize; }
  .dark { background: #000; }
  .mix { mix-blend-mode: difference; }
  .fade { opacity: var(--mix); }
  .hint, .mixer { display: block; margin: 10px 0 0; font-size: 13px; color: var(--muted); }
  .mixer input { vertical-align: middle; width: 200px; margin: 0 8px; accent-color: var(--ink); }
  .empty { margin-top: 24px; padding: 28px 20px; background: var(--panel); border: 1px solid var(--rule); border-radius: 4px; color: var(--muted); }
  h3 { margin: 32px 0 0; font: 12px/1.5 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
</style>
</head>
<body>
<header class="top">
  <h1>Visual changes: <span class="count">${esc(summary)}</span></h1>
  <p>${[meta.repo && esc(meta.repo), meta.pr && `PR #${esc(meta.pr)}`, meta.sha && `commit ${esc(meta.sha)}`, meta.date].filter(Boolean).join(' · ')}</p>
</header>
${index}
${total === 0 ? '<p class="empty">Every screenshot matches its reference.</p>' : ''}
${changed.map(card).join('\n')}
${added.length ? `<h3>New screenshots</h3>${added.map(addedCard).join('\n')}` : ''}
</body>
</html>
`;

writeFileSync(join(root, outFile), html);
const kb = Math.round(Buffer.byteLength(html) / 1024);
console.log(`${summary}. Wrote ${outFile} (${kb} kB).`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.length}\nadded=${added.length}\ntotal=${total}\n`);
}
