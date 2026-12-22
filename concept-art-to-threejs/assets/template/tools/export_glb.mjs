// Export assets to GLB in Node (no browser needed).
//   node tools/export_glb.mjs                 exports/<id>.glb for every asset
//   node tools/export_glb.mjs --id tree       one asset
//   node tools/export_glb.mjs --variants      also exports/<id>_v<n>.glb
//   node tools/export_glb.mjs --scene         also exports/scene.glb (all scene.json instances)
//   node tools/export_glb.mjs --gltf          .gltf (JSON, embedded buffers) instead of .glb
import { mkdir, mkdtemp, lstat, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { ROOT, buildAsset, loadManifest, loadScene, parseArgs } from './_load.mjs';
import { buildOptions, place, requireVisibleMesh } from '../src/lib/scene-definition.js';
import { stats } from '../src/lib/kit.js';

// GLTFExporter uses FileReader to turn Blobs into ArrayBuffers / data URLs. Node has Blob but not FileReader.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) { blob.arrayBuffer().then((b) => { this.result = b; this.onload?.({ target: this }); this.onloadend?.({ target: this }); }); }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((b) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(b).toString('base64')}`;
        this.onload?.({ target: this }); this.onloadend?.({ target: this });
      });
    }
  };
}

const args = parseArgs();
const manifest = await loadManifest();
const OUT = join(ROOT, 'exports');
const exporter = new GLTFExporter();
const ext = args.gltf ? 'gltf' : 'glb';

function planExports(scene) {
  const assets = new Map(manifest.assets.map((a) => [a.id, a]));
  if (args.id && !assets.has(args.id)) throw new Error(`no asset "${args.id}"`);
  const plan = new Map();
  function add(name, build) {
    const file = `${name}.${ext}`;
    if (plan.has(file)) throw new Error(`output collision: ${file}`);
    plan.set(file, build);
  }
  for (const a of assets.values()) {
    buildOptions(a);
    // Reserve names across separate --id, --variants and --scene runs too.
    const match = a.id.match(/^(.+)_v([1-9]\d*)$/);
    if (a.id === 'scene' || (match && Number(match[2]) < (assets.get(match[1])?.variants ?? 1))) {
      throw new Error(`output collision: rename asset "${a.id}" (reserved output name)`);
    }
    if (args.id && args.id !== a.id) continue;
    add(a.id, () => buildAsset(manifest, a));
    if (args.variants) {
      for (let variant = 1; variant < (a.variants ?? 1); variant++) {
        add(`${a.id}_v${variant}`, () => buildAsset(manifest, a, { variant }));
      }
    }
  }
  if (scene) {
    if (!scene.instances?.length) throw new Error('scene.json: no instances to export');
    add('scene', async () => {
      const root = new THREE.Group();
      root.name = manifest.project || 'scene';
      for (const [i, inst] of scene.instances.entries()) {
        const obj = await buildAsset(manifest, assets.get(inst.asset), inst);
        requireVisibleMesh(obj, `scene.json instances[${i}] ${inst.asset}`);
        root.add(place(obj, inst));
      }
      return root;
    });
  }
  return plan;
}

async function exportAll() {
  const plan = planExports(args.scene ? await loadScene(manifest) : null);
  await mkdir(OUT, { recursive: true });
  for (const file of plan.keys()) {
    const prior = await lstat(join(OUT, file)).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (prior && !prior.isFile()) throw new Error(`exports/${file} is not a file`);
  }
  // Stage on the same filesystem. A build or serialization failure publishes nothing.
  const stage = await mkdtemp(join(OUT, '.pending-'));
  try {
    const messages = [];
    for (const [file, build] of plan) {
      const obj = await build();
      requireVisibleMesh(obj, file);
      const s = stats(obj);
      if (!s.triangles || !s.size.every(Number.isFinite)) throw new Error(`${file}: invalid or empty geometry`);
      const res = await exporter.parseAsync(obj, { binary: !args.gltf, onlyVisible: true });
      const data = args.gltf ? JSON.stringify(res) : Buffer.from(res);
      await writeFile(join(stage, file), data);
      messages.push(`  exports/${file}  ${(data.length / 1024).toFixed(1)} KB  ${s.triangles} tris  ${s.size.map((v) => v.toFixed(2)).join('x')} m`);
    }
    for (const file of plan.keys()) await rename(join(stage, file), join(OUT, file));
    for (const message of messages) console.log(message);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

try { await exportAll(); }
catch (e) { console.error(e.message); process.exitCode = 1; }
