import assert from 'node:assert/strict';
import { reliability, testFailedReload } from './reliability.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtemp, cp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { forms } from './forms.mjs';
import { review, translation } from './review.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const skillFile = 'concept-art-to-threejs';
const task = join(repo, skillFile);
const temp = await mkdtemp(join(tmpdir(), 'concept-skill-smoke-'));
const project = join(temp, '장면 test');
const wantsBrowser = process.argv.includes('--browser');
function run(cmd, args, { cwd = temp, reject, shell = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, shell, encoding: 'utf8', timeout: 160000 });
  if (r.error) throw r.error;
  const result = r.stdout + r.stderr;
  if (reject) {
    assert.notEqual(r.status, 0, result); assert.match(result, reject);
  } else assert.equal(r.status, 0, result);
  return result;
}
const node = (args, options) => run(process.execPath, args, options);
const install = join(task, 'scripts/install.mjs');
const listNames = async (root) => (await readdir(root)).filter((x) => x.endsWith('.glb'));
const dims = {
  barrel: [[0.68, 0.86, 0.70], 619],
  fence_segment: [[2.13, 1.10, 0.155], 63],
  house_small: [[4.99, 6.00, 4.36], 182],
  rock_cluster: [[1.90, 1.19, 1.66], 416],
  tree_round: [[3.16, 4.66, 2.79], 666],
};
async function glbMeta(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(bytes.readUInt32LE(4), 2);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
}

try {
  const a = ['--target', 'codex', '--project', join(temp, 'fake repository')];
  const b = ['--target', 'claude', '--home', join(temp, 'fake home')];
  node([install, ...a]);
  node([install, ...b]);
  node([install, '--uninstall'], { reject: /Unknown option/ });
  const codex = join(a[3], '.agents', 'skills', skillFile);
  const claude = join(b[3], '.claude', 'skills', skillFile);
  for (const path of [codex, claude]) {
    const original = join('references/vendor/cloudai-x/threejs-skills', 'LICENSE');
    assert.deepEqual(await readFile(join(path, original)), await readFile(join(task, original)));
    assert.equal((await readdir(join(path, 'references/vendor/cloudai-x/threejs-skills'))).filter((x) => x.startsWith('threejs-')).length, 5);
  }
  const keep = join(codex, 'marker.txt');
  await writeFile(keep, 'keep existing');
  node([install, ...a], { reject: /destination already exists/ });
  assert.equal(await readFile(keep, 'utf8'), 'keep existing');
  console.log('PASS: two isolated skill scopes, notices retained, existing destination untouched');

  const input = join(temp, 'synthetic palette.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAYAAAAECAIAAAAiZtkUAAAAJ0lEQVR4nGNUcbRU0BNWVJZKco6IzalW0BNmYsAATGhKFJWlsKgCAHKUB8Y8qMAZAAAAAElFTkSuQmCC', 'base64');
  await writeFile(input, png);
  const init = join(codex, 'scripts/init_project.mjs');
  node([init, project, '--image', input, '--name', 'Smoke Scene']);
  assert.deepEqual(await readFile(join(project, 'reference/concept.png')), png);
  assert.match(await readFile(join(project, '.gitignore'), 'utf8'), /^\/reference\/$/m);
  node([init, project, '--image', input], { reject: /is not empty/ });
  const win = process.platform === 'win32';
  run(win ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: project, shell: win });
  const cmd = (tool, args = [], opts = {}) => node(['tools/' + tool + '.mjs', ...args], { cwd: project, ...opts });
  assert.deepEqual(JSON.parse(cmd('palette', ['--json'])).colors.map((x) => x.hex).sort(), ['#244139', '#446f4c', '#659266', '#c7d5be']);
  const manifestFile = join(project, 'assets.json');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  const ids = Object.keys(dims);
  manifest.assets = ids.map((id) => ({ id, dims: dims[id][0], triBudget: dims[id][1], variants: 2 }));
  // One planned asset with the optional metadata and four older assets without it.
  manifest.assets[0].identity = {
    kind: 'container', subtype: 'barrel', role: 'standalone prop',
    observed: ['rounded sides', 'hoops'], cues: ['closed lid', 'contact base'],
    inferred: ['continuous curved back'], styleIntent: ['rounded silhouette'],
    confidence: 'high', checks: ['read support from side and underside'],
  };
  const saveManifest = () => writeFile(manifestFile, JSON.stringify(manifest));
  for (const id of ids) await cp(join(codex, 'references/examples', id + '.js'), join(project, 'src/assets', id + '.js'));
  await saveManifest();
  const layoutFile = join(project, 'scene.json');
  const layout = JSON.parse(await readFile(layoutFile, 'utf8'));
  layout.instances = ids.map((asset, i) => ({ asset, pos: [(i - 2)*3, 0, 0] }));
  layout.camera = { pos: [0, 5, 19], target: [0, 1.5, 0], fov: 45 };
  await writeFile(layoutFile, JSON.stringify(layout));
  assert.match(cmd('check'), /Result: OK/);
  cmd('export_glb', ['--scene', '--variants']);
  const exports = join(project, 'exports'), names = await listNames(exports);
  assert.equal(names.length, 11);
  const loaderURL = pathToFileURL(join(project, 'node_modules/three/examples/jsm/loaders/GLTFLoader.js')).href;
  const { GLTFLoader } = await import(loaderURL);
  for (const name of names) {
    const bytes = await readFile(join(exports, name));
    const meta = await glbMeta(bytes);
    assert.ok(meta.meshes.length);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
    let count = 0;
    scene.traverse((x) => { if (x.isMesh) count++; });
    assert.ok(count, 'GLB without any loaded mesh: ' + name);
  }
  console.log('PASS: npm ci, palette, 5 examples, 11 GLBs reloaded');

  await reliability({ project, cmd, manifest, layout, exports, glbMeta });
  await unlink(layoutFile);
  assert.match(cmd('check'), /Result: OK/);
  await writeFile(layoutFile, '{ broken');
  cmd('check', [], { reject: /scene.json/ });
  cmd('export_glb', ['--scene'], { reject: /scene.json/ });
  await writeFile(layoutFile, JSON.stringify(layout));
  const testId = 'barrel', barrel = join(project, 'src/assets/barrel.js');
  const original = await readFile(barrel, 'utf8');
  await writeFile(barrel, "import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';\nlet n=0;\nexport function build(){ const m=new Mesh(new BoxGeometry(1,1,1),new MeshStandardMaterial({color: ++n})); m.position.y=.5; return m; }\n");
  manifest.assets[0] = { id: testId, dims: [1,1,1], triBudget: 12, variants: 2 };
  await saveManifest();
  cmd('check', ['--id', testId], { reject: /not deterministic/ });
  for (const change of [
    "m.rotation.y = (n++ % 2) * Math.PI;",
    "m.geometry.getAttribute('position').array[0] += (n++ % 2) * -0.023;",
  ]) {
    await writeFile(barrel, "import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';\nlet n=0;\nexport function build(){const m=new Mesh(new BoxGeometry(1,1,1),new MeshStandardMaterial());m.position.y=.5;" + change + "return m;}\n");
    cmd('check', ['--id', testId], { reject: /not deterministic/ });
  }
  await writeFile(barrel, "import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';\nexport function build({variant}){const d=variant?100:1; const s=variant?5:1; const m=new Mesh(new BoxGeometry(d,d,d,s,s,s),new MeshStandardMaterial()); m.position.y=d/2; return m;}\n");
  const failure = cmd('check', ['--id', testId], { reject: /variant 1: size/ });
  assert.match(failure, /variant 1: triangles .* > budget/);
  await writeFile(barrel, original);
  manifest.assets[0] = { id: testId, dims: dims[testId][0], triBudget: dims[testId][1], variants: 2 };
  await saveManifest();
  console.log('PASS: absent and malformed scene distinguished; nondeterministic color, transform and vertices, and oversized/overbudget variants rejected');

  await forms({ project, manifest, saveManifest, cmd, glbMeta });

  if (wantsBrowser) {
    cmd('shots', ['--inspect', '--id', 'barrel', '--width', '280', '--height', '220']);
    cmd('shots', ['--scene', '--width', '640', '--height', '420']);
    for (const image of ['inspect/barrel_v0_sheet.png', 'inspect/barrel_v1_sheet.png', 'scene.png', 'scene_overlay.png']) {
      assert.ok((await stat(join(project, 'shots', image))).size > 1000);
    }
    const importLocal = (path) => import(pathToFileURL(join(project, path)).href);
    const { chromium } = await importLocal('node_modules/playwright-core/index.mjs');
    const { startServer } = await importLocal('tools/serve.mjs');
    const { server, url } = await startServer(0);
    let browser;
    try {
      browser = await chromium.launch({
        ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: 'chrome' }),
        headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
      });
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto(url + '/?view=gallery');
      await page.waitForFunction(() => window.__ready === true);
      await page.getByRole('button', { name: 'Scene', exact: true }).click();
      await page.waitForFunction(() => window.__ready === true);
      const download = page.waitForEvent('download');
      await page.locator('#expOne').click();
      const path = await (await download).path();
      const json = await glbMeta(await readFile(path));
      const rootNode = json.nodes[json.scenes[0].nodes[0]];
      assert.ok(translation(rootNode).every((n) => Math.abs(n) < 1e-5), 'Gallery offset survived Scene switch');
      await testFailedReload(page, layoutFile, layout);
      await review({ page, project, layout, glbMeta });
      assert.deepEqual(await page.evaluate(() => window.__errors), []);
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      server.close();
    }
    console.log('PASS: Chromium standalone/contact sheets, overlay, Gallery → Scene export transform');
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
