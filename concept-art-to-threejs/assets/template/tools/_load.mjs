// Shared Node helpers: read the manifest and build assets exactly like the viewer does.
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseScene, buildOptions } from '../src/lib/scene-definition.js';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

export async function readJSON(rel) {
  const text = (await readFile(join(ROOT, rel), 'utf8')).replace(/^\uFEFF/, ''); // tolerate a UTF-8 BOM (Windows editors)
  try { return JSON.parse(text); } catch (e) { throw new Error(`${rel}: invalid JSON - ${e.message}`); }
}

export async function loadManifest() {
  const m = await readJSON('assets.json');
  m.assets ||= [];
  const ids = new Set();
  for (const a of m.assets) {
    if (!a.id || !/^[a-z0-9_]+$/.test(a.id)) throw new Error(`assets.json: bad id "${a.id}" (use lower_snake_case)`);
    if (ids.has(a.id)) throw new Error(`assets.json: duplicate id "${a.id}"`);
    ids.add(a.id);
  }
  return m;
}

export async function loadScene(manifest) {
  let text;
  try {
    text = await readFile(join(ROOT, 'scene.json'), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return { instances: [] };
    throw new Error(`scene.json: ${e.message}`, { cause: e });
  }
  try { return parseScene(text.replace(/^\uFEFF/, ''), manifest); }
  catch (e) { throw new Error(`scene.json: ${e.message}`, { cause: e }); }
}

export async function listAssetFiles() {
  const dir = join(ROOT, 'src', 'assets');
  try {
    return (await readdir(dir)).filter((f) => f.endsWith('.js') && !f.startsWith('_')).map((f) => f.slice(0, -3));
  } catch { return []; }
}

let stamp = 0;
/** Build one asset. fresh=true re-imports the module (bypasses the ESM cache). */
export async function buildAsset(manifest, asset, options = {}) {
  const { seed, variant } = buildOptions(asset, options);
  const { fresh = false } = options;
  const path = asset.module || `src/assets/${asset.id}.js`;
  const url = pathToFileURL(join(ROOT, path)).href + (fresh ? `?v=${++stamp}` : '');
  const mod = await import(url);
  if (typeof mod.build !== 'function') throw new Error('module has no build() export');
  const palette = { ...(manifest.palette || {}), ...(asset.colors || {}) };
  const obj = await mod.build({ seed, variant, palette, style: manifest.style || {}, asset });
  if (!obj?.isObject3D) throw new Error('build() did not return an Object3D');
  obj.name ||= asset.id;
  return obj;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) out[k] = v;
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) out[k] = argv[++i];
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}
