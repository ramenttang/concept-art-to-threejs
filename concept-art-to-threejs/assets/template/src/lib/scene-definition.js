// The viewer, inspection shots and Node exports use the same instance contract.
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const vector = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

export function buildOptions(asset, { variant = 0, seed = variant + 1 } = {}) {
  const count = asset.variants ?? 1;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('variants must be a positive integer');
  if (!Number.isSafeInteger(variant) || variant < 0 || variant >= count) {
    throw new Error(`variant must be an integer in 0..${count - 1}`);
  }
  if (!Number.isSafeInteger(seed)) throw new Error('seed must be a safe integer');
  return { variant, seed };
}

// GLTFExporter skips invisible subtrees. Check each build, not the total for a scene.
export function requireVisibleMesh(obj, label) {
  let found = false;
  obj.traverseVisible((node) => {
    if (found || !node.isMesh || (node.isInstancedMesh && !node.count)) return;
    const g = node.geometry;
    const count = g.index?.count ?? g.attributes.position?.count ?? 0;
    if (Math.min(count - g.drawRange.start, g.drawRange.count) >= 3) found = true;
  });
  if (!found) throw new Error(`${label}: no visible triangles`);
}

export function place(obj, { pos = [0, 0, 0], rotY = 0, scale = 1 }) {
  obj.position.fromArray(pos);
  obj.rotation.y = rotY * Math.PI / 180;
  if (Array.isArray(scale)) obj.scale.fromArray(scale);
  else obj.scale.setScalar(scale);
  return obj;
}

export function parseScene(text, manifest) {
  let scene;
  try { scene = JSON.parse(text); }
  catch (e) { throw new Error(`invalid JSON - ${e.message}`); }
  if (!record(scene)) throw new Error('expected a scene object');
  const { instances = [], camera = {}, ground } = scene;
  if (!Array.isArray(instances)) throw new Error('expected instances to be an array of objects');
  if (!record(camera)) throw new Error('expected a camera object');
  const { pos = [0, 1.7, 12], target = [0, 1, 0], fov = 40 } = camera;
  if (!vector(pos) || !vector(target)) throw new Error('camera.pos and camera.target must be finite [x,y,z]');
  if (pos.every((n, i) => n === target[i])) throw new Error('camera.pos must differ from camera.target');
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) throw new Error('camera.fov must be between 0 and 180 degrees');
  if (ground != null && (!record(ground) || (ground.size !== undefined && !(Number.isFinite(ground.size) && ground.size > 0)))) {
    throw new Error('expected ground object with optional positive size');
  }
  if (scene.keepClear !== undefined) {
    if (!Array.isArray(scene.keepClear)) throw new Error('keepClear must be an array of boxes');
    for (const [i, zone] of scene.keepClear.entries()) {
      if (!vector(zone?.min) || !vector(zone.max) || zone.min.some((v, k) => v >= zone.max[k])) {
        throw new Error(`keepClear[${i}] needs finite min and max vectors with min < max`);
      }
    }
  }
  const assets = manifest && new Map(manifest.assets.map((a) => [a.id, a]));
  for (const [i, inst] of instances.entries()) {
    const fail = (message) => { throw new Error(`instances[${i}].${message}`); };
    if (!record(inst) || typeof inst.asset !== 'string' || !inst.asset) fail('asset must name an asset');
    const asset = assets?.get(inst.asset);
    if (assets && !asset) fail(`asset: unknown asset "${inst.asset}"`);
    // Without a manifest only structural validation is possible.
    try { buildOptions(asset ?? { variants: Number.MAX_SAFE_INTEGER }, inst); }
    catch (e) { fail(e.message); }
    if (inst.pos !== undefined && !vector(inst.pos)) fail('pos must be finite [x,y,z]');
    if (inst.rotY !== undefined && !Number.isFinite(inst.rotY)) fail('rotY must be a finite angle');
    if (inst.groundY !== undefined && !Number.isFinite(inst.groundY)) fail('groundY must be finite');
    if (inst.skipSpatial !== undefined && typeof inst.skipSpatial !== 'boolean') fail('skipSpatial must be boolean');
    const { scale = 1 } = inst;
    if (!(Number.isFinite(scale) && scale !== 0) && !(vector(scale) && scale.every((n) => n !== 0))) {
      fail('scale must be a nonzero finite number or three nonzero components');
    }
  }
  return scene;
}
