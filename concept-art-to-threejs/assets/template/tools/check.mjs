// Validate every asset module against the contract and the manifest.
//   node tools/check.mjs            all assets
//   node tools/check.mjs --id tree  one asset
//   node tools/check.mjs --json     machine-readable
// Exit code 1 when any FAIL.
import { spatialWarnings } from '../src/lib/spatial.js';
import { place } from '../src/lib/scene-definition.js';
import { isDeepStrictEqual } from 'node:util';
import { snapshotAsset } from './_snapshot.mjs';
import { stats } from '../src/lib/kit.js';
import { buildAsset, listAssetFiles, loadManifest, loadScene, parseArgs } from './_load.mjs';

const EXPORT_SAFE = new Set(['MeshStandardMaterial', 'MeshPhysicalMaterial', 'MeshBasicMaterial']);
const args = parseArgs();
const manifest = await loadManifest();
const targets = args.id ? manifest.assets.filter((a) => a.id === args.id) : manifest.assets;
if (args.id && !targets.length) { console.error(`no asset "${args.id}" in assets.json`); process.exit(1); }

function checkGeometry(a, obj, r) {
  const s = (r.stats = stats(obj));

  let invalid = false;
  obj.traverse((o) => {
    if (!o.isMesh || invalid) return;
    const p = o.geometry.getAttribute('position');
    if (!p || p.itemSize < 3) { invalid = true; return; }
    for (let i = 0; i < p.count; i++) {
      if (![p.getX(i), p.getY(i), p.getZ(i)].every(Number.isFinite)) { invalid = true; break; }
    }
  });
  if (invalid) r.fail.push('missing position attribute or NaN/Infinity in vertex positions');
  if (s.triangles === 0) r.fail.push('no triangles');
  if (![...s.min, ...s.max, ...s.size].every(Number.isFinite)) r.fail.push('invalid bounding box');

  const h = s.size[1] || 1;
  const pivotY = a.pivotMinY ?? 0;
  if (!Number.isFinite(pivotY)) r.fail.push('pivotMinY must be a finite number in meters');
  else if (Math.abs(s.min[1] - pivotY) > Math.max(0.01, h * 0.01)) {
    const hint = a.pivotMinY === undefined ? 'should be 0, call finalize()' : `expected ${pivotY.toFixed(3)} m from the anchor`;
    r.fail.push(`pivot: min.y = ${s.min[1].toFixed(3)} (${hint})`);
  }
  const cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[2] + s.max[2]) / 2;
  if (Math.hypot(cx, cz) > Math.max(0.05, Math.max(s.size[0], s.size[2]) * 0.1)) r.warn.push(`pivot not centered in x/z (${cx.toFixed(2)}, ${cz.toFixed(2)})`);

  if (Array.isArray(a.dims)) {
    const axes = ['w', 'h', 'd'];
    a.dims.forEach((want, i) => {
      if (!want) return;
      const ratio = s.size[i] / want;
      const msg = `${axes[i]} ${s.size[i].toFixed(2)} m vs planned ${want} m (${Math.round(ratio * 100)}%)`;
      if (ratio < 0.5 || ratio > 1.5) r.fail.push('size ' + msg);
      else if (ratio < 0.8 || ratio > 1.2) r.warn.push('size ' + msg);
    });
  } else r.warn.push('no dims in assets.json');

  if (a.triBudget) {
    const msg = `triangles ${s.triangles} > budget ${a.triBudget}`;
    if (s.triangles > a.triBudget * 1.1) r.fail.push(msg);
    else if (s.triangles > a.triBudget) r.warn.push(msg);
    else if (s.triangles < a.triBudget * 0.05) r.warn.push(`triangles ${s.triangles} is under 5% of budget ${a.triBudget} - probably too crude`);
  }

  for (const t of s.materialTypes) if (!EXPORT_SAFE.has(t)) r.warn.push(`material ${t} is not glTF-safe (use mat())`);
  if (s.textures) r.warn.push(`${s.textures} texture map(s): Node GLB export cannot encode canvas images`);
  if (s.meshes > 40) r.warn.push(`${s.meshes} meshes - call finalize() (merge) or merge parts`);
  const names = [];
  obj.traverse((o) => { if (o.isMesh) names.push(o.name); });
  if (names.some((n) => !n || n === 'part')) r.warn.push('unnamed meshes (pass a name to part()/mesh())');
}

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
