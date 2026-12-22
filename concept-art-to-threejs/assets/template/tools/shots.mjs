// Render screenshots with an installed Chrome/Edge (playwright-core, no browser download).
//   node tools/shots.mjs                 every asset (3q + front) + scene + scene overlay + gallery
//   node tools/shots.mjs --id tree       one asset (also renders its variants if any)
//   node tools/shots.mjs --scene         only scene shots
//   node tools/shots.mjs --views 3q,front,side,top,bottom,back
//   node tools/shots.mjs --inspect --id tree   independent 4-view PNGs + contact sheets for every variant
// Browser: env BROWSER_PATH, else Chrome, else Edge. Output: shots/*.png
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { stats } from '../src/lib/kit.js';
import { startServer } from './serve.mjs';
import { ROOT, buildAsset, loadManifest, parseArgs } from './_load.mjs';

const args = parseArgs();
const manifest = await loadManifest();
const profile = Boolean(args.inspect);
if (profile && args.scene) {
  console.error('--inspect and --scene are separate modes');
  process.exit(1);
}
const views = String(args.views || (profile ? '3q,side,bottom,back' : '3q,front')).split(',').map((s) => s.trim());
const allowed = new Set(['3q','front','side','top','bottom','back']);
if (views.some((v) => !allowed.has(v))) {
  console.error('Unknown camera view: ' + views.filter((v) => !allowed.has(v)).join(', '));
  process.exit(1);
}
const subdir = profile ? 'shots/inspect' : 'shots';
const OUT = join(ROOT, subdir);
await mkdir(OUT, { recursive: true });

const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
async function launch() {
  const tries = [];
  if (process.env.BROWSER_PATH) tries.push({ executablePath: process.env.BROWSER_PATH });
  tries.push({ channel: 'chrome' }, { channel: 'msedge' }, {});
  const errs = [];
  for (const t of tries) {
    if (t.executablePath && !existsSync(t.executablePath)) { errs.push(`BROWSER_PATH not found: ${t.executablePath}`); continue; }
    try { return await chromium.launch({ ...t, headless: true, args: GL_ARGS }); } catch (e) { errs.push(`${JSON.stringify(t)}: ${e.message.split('\n')[0]}`); }
  }
  throw new Error('No usable browser. Install Chrome or Edge, or set BROWSER_PATH.\n' + errs.join('\n'));
}

const { server, url } = await startServer(0);
const browser = await launch().catch((e) => { server.close(); throw e; });
const page = await browser.newPage({ viewport: { width: Number(args.width) || (profile ? 540 : 1280), height: Number(args.height) || (profile ? 420 : 800) } });
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text()); });
page.on('response', (res) => {
  if (res.status() >= 400) {
    const msg = `HTTP ${res.status()} ${new URL(res.url()).pathname}`;
    if (!consoleErrors.includes(msg)) consoleErrors.push(msg);
  }
});
page.on('pageerror', (e) => consoleErrors.push(e.message));

const written = [];
const problems = [];
async function shot(query, file) {
  await page.goto(`${url}/index.html?${query}&shot=1`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  const errs = await page.evaluate(() => window.__errors || []);
  if (errs.length) problems.push(`${file}: ${errs.join(' | ')}`);
  const bytes = await page.locator('#frame').screenshot({ path: join(OUT, file) });
  written.push(`${subdir}/${file}`);
  return bytes;
}

async function commonFrame(a, count) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < count; v++) {
    const box = stats(await buildAsset(manifest, a, { variant: v }));
    if (!box.triangles || ![...box.min, ...box.max].every(Number.isFinite)) throw new Error('invalid inspection bounds');
    for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], box.min[i]); max[i] = Math.max(max[i], box.max[i]); }
  }
  return [...min.map((v, i) => (v + max[i]) / 2), Math.hypot(...max.map((v, i) => v - min[i])) / 2].join(',');
}

async function inspectAsset(a) {
  const count = a.variants ?? 1;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('variants must be a positive integer');
  const frame = await commonFrame(a, count);
  for (let variant = 0; variant < count; variant++) {
    const name = `${a.id}_v${variant}`, images = [];
    for (const angle of views) {
      const query = new URLSearchParams({ view: 'asset', id: a.id, cam: angle, inspect: '1', variant: String(variant), frame });
      images.push(PNG.sync.read(await shot(query, `${name}_${angle}.png`)));
    }
    const [first] = images, cols = Math.min(2, images.length);
    const sheet = new PNG({ width: first.width * cols, height: first.height * Math.ceil(images.length / cols) });
    for (let p = 0; p < sheet.data.length; p += 4) sheet.data.writeUInt32BE(0xe6e9eeff, p);
    for (let i = 0; i < images.length; i++) {
      const im = images[i];
      for (let y = 0; y < im.height; y++) {
        const xSheet = i % cols * im.width, ySheet = Math.floor(i / cols) * im.height + y;
        im.data.copy(sheet.data, (ySheet * sheet.width + xSheet) * 4, y * im.width * 4, (y + 1) * im.width * 4);
      }
    }
    const filename = `${name}_sheet.png`;
    await writeFile(join(OUT, filename), PNG.sync.write(sheet));
    written.push(`${subdir}/${filename}`);
  }
}

try {
  const sceneOnly = !!args.scene;
  const ids = args.id ? [args.id] : sceneOnly ? [] : manifest.assets.map((a) => a.id);
  for (const id of ids) {
    const a = manifest.assets.find((x) => x.id === id);
    if (!a) { problems.push(`unknown asset ${id}`); continue; }
    if (profile) {
      try { await inspectAsset(a); } catch (e) { problems.push(`${id}: ${e.message}`); }
      continue;
    }
    for (const v of views) await shot(`view=asset&id=${id}&cam=${v}`, `${id}_${v}.png`);
    if ((a.variants ?? 1) > 1) await shot(`view=asset&id=${id}&cam=3q&variants=1`, `${id}_variants.png`);
  }
  if (!profile && !args.id) {
    await shot('view=scene', 'scene.png');
    if (manifest.reference) await shot('view=scene&overlay=0.5', 'scene_overlay.png');
    if (!sceneOnly) await shot('view=gallery&cam=front', 'gallery.png');
  }
} finally {
  await browser.close();
  server.close();
}

console.log(written.map((f) => '  ' + f).join('\n'));
const all = [...problems, ...consoleErrors.map((e) => 'console: ' + e)];
if (all.length) { console.log('\nProblems:\n' + all.map((p) => '  ' + p).join('\n')); process.exit(1); }
