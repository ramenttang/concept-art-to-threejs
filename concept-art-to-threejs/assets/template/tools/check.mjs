// Validate every asset module against the contract and the manifest.
//   node tools/check.mjs            all assets
//   node tools/check.mjs --id tree  one asset
//   node tools/check.mjs --json     machine-readable
// Exit code 1 when any FAIL.
import { spatialWarnings } from '../src/lib/spatial.js';
import { place } from '../src/lib/scene-definition.js';
import { isDeepStrictEqual } from 'node:util';
import { snapshotAsset } from './_snapshot.mjs';
import { checkGeometry } from '../src/lib/geometry-check.js';
import { buildAsset, listAssetFiles, loadManifest, loadScene, parseArgs } from './_load.mjs';

const args = parseArgs();
const manifest = await loadManifest();
const targets = args.id ? manifest.assets.filter((a) => a.id === args.id) : manifest.assets;
if (args.id && !targets.length) { console.error(`no asset "${args.id}" in assets.json`); process.exit(1); }

async function checkBuild(asset, variant, result) {
  const settings = { variant };
  try {
    const obj = await buildAsset(manifest, asset, settings);
    checkGeometry(asset, obj, result);
    const first = snapshotAsset(obj); // Capture before build() can mutate any shared data.
    const again = await buildAsset(manifest, asset, settings);
    again.updateMatrixWorld(true);
    if (!isDeepStrictEqual(first, snapshotAsset(again))) {
      result.fail.push('not deterministic: same seed changed geometry, transform, material or object structure (use rng(seed), not Math.random)');
    }
  } catch (e) {
    result.fail.push(`build/validation threw: ${e.message}`);
  }
}

const results = [];
for (const a of targets) {
  const r = { id: a.id, fail: [], warn: [], stats: null, variants: [] };
  results.push(r);
  const n = a.variants ?? 1;
  if (!Number.isSafeInteger(n) || n < 1) {
    r.fail.push('variants must be a positive integer');
    continue;
  }
  await checkBuild(a, 0, r);
  for (let variant = 1; variant < n; variant++) {
    const v = { variant, fail: [], warn: [], stats: null };
    r.variants.push(v);
    await checkBuild(a, variant, v);
    r.fail.push(...v.fail.map((message) => `variant ${variant}: ${message}`));
    r.warn.push(...v.warn.map((message) => `variant ${variant}: ${message}`));
  }
}

// project-level checks
const project = { warn: [], fail: [] };
if (!args.id) {
  const files = await listAssetFiles();
  const ids = new Set(manifest.assets.map((a) => a.id));
  for (const f of files) if (!ids.has(f)) project.warn.push(`src/assets/${f}.js is not registered in assets.json`);
  for (const a of manifest.assets) if (!a.module && !files.includes(a.id)) project.fail.push(`asset "${a.id}" has no src/assets/${a.id}.js`);
  try {
    const scene = await loadScene(manifest);
    if (args.spatial) {
      const objects = [];
      for (const inst of scene.instances ?? []) {
        const asset = manifest.assets.find((a) => a.id === inst.asset);
        objects.push(place(await buildAsset(manifest, asset, inst), inst));
      }
      project.warn.push(...spatialWarnings(scene, objects));
    }
    for (const a of manifest.assets) if (!(scene.instances || []).some((i) => i.asset === a.id)) project.warn.push(`asset "${a.id}" is not placed in scene.json`);
  } catch (e) {
    project.fail.push(e.message);
  }
}

const failed = results.some((r) => r.fail.length) || project.fail.length > 0;
if (args.json) {
  console.log(JSON.stringify({ ok: !failed, assets: results, project }, null, 2));
} else {
  for (const r of results) {
    if (args.brief && !r.fail.length && !r.warn.length) continue;
    const tag = r.fail.length ? 'FAIL' : r.warn.length ? 'WARN' : ' OK ';
    const s = r.stats;
    console.log(`[${tag}] ${r.id}${s ? `  ${s.size.map((v) => v.toFixed(2)).join('x')} m  ${s.triangles} tris  ${s.meshes} meshes  ${s.materials} mats` : ''}`);
    for (const m of r.fail) console.log(`       FAIL ${m}`);
    for (const m of r.warn) console.log(`       warn ${m}`);
  }
  for (const m of project.fail) console.log(`[FAIL] project: ${m}`);
  for (const m of project.warn) console.log(`[WARN] project: ${m}`);
  if (!results.length) console.log('assets.json has no assets.');
  else if (args.brief) console.log(`${results.length} assets checked, ${results.filter((r) => r.fail.length).length} failed`);
  console.log(failed ? '\nResult: FAIL' : '\nResult: OK');
}
process.exit(failed ? 1 : 0);
