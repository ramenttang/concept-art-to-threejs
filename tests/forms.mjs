import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFile, unlink, readFile } from 'node:fs/promises';

export async function forms({ project, manifest, saveManifest, cmd, glbMeta }) {
  const kit = await import(pathToFileURL(join(project, 'src/lib/kit.js')));
  const { THREE, modeling, arrayAlongCurve, roundedBox, loft, sweep, irregularPrism, taperedBox, bentCylinder } = kit;
  const points = [[-1,-1], [1,-1], [1,1], [-1,1]];
  const path = [[0,0,0], [0,2,0]];
  const bounds = (g) => { g.computeBoundingBox(); return g.boundingBox; };
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`);
  function checkSolid(g, expectedVolume) {
    const pos = g.attributes.position;
    const normal = g.attributes.normal;
    let volume = 0;
    const edges = new Map();
    for (let i = 0; i < pos.count; i += 3) {
      const tri = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, i + j));
      for (let j = 0; j < 3; j++) {
        const a = tri[j].toArray().join(','), b = tri[(j + 1) % 3].toArray().join(',');
        const key = a < b ? a + ':' + b : b + ':' + a;
        edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
      }
      close(new THREE.Vector3().fromBufferAttribute(normal, i).length(), 1);
      volume += tri[0].dot(tri[1].cross(tri[2])) / 6;
    }
    assert.ok([...edges.values()].every((v) => v === 0), 'open seam or inverted face');
    assert.ok(volume > 0);
    if (expectedVolume) close(volume, expectedVolume);
  }
  for (const outline of [points, [...points].reverse()]) {
    checkSolid(loft([{ points: outline, y: 0 }, { points: outline, y: 2 }]), 8);
    checkSolid(sweep(path, outline, { seg: 2 }), 8);
  }
  checkSolid(irregularPrism([[0,0],[2,0],[2,1],[1,1],[1,2],[0,2]], 2), 6);
  checkSolid(taperedBox(2, 3, 2, { topScale: 0.5, offset: [1, 0] }), 7);
  checkSolid(bentCylinder([[0,0,0], [0,2,0], [1,3,0]], 0.2, { endScale: 0.5 }));
  assert.throws(() => loft([{ y: 0, points }, { y: 1, points: points.slice(1) }]), /matching/);
  assert.throws(() => sweep(path, points, { seg: 0 }), /seg/);
  close(bounds(roundedBox(2, 3, 4)).min.y, 0);
  const row = arrayAlongCurve([[0,0,0], [4,0,0]], 3);
  close(row[1].pos[0], 2);
  close(row[1].rot[1], Math.PI / 2);
  const noise = () => kit.vertexNoise(kit.box(1, 1, 1), { seed: 8 }).attributes.position.array;
  assert.deepEqual(noise(), noise());
  const style = { geometry: { bevelRatio: 0.1, radialSegments: 7 }, material: { roughness: 0.4, metalness: 0.2 } };
  const { M, box, cyl } = modeling(style);
  assert.equal(M('#123456').roughness, 0.4);
  assert.equal(M('#123456', { metalness: 0 }).metalness, 0);
  assert.equal(M('#123456').color.getHexString(), '123456');
  assert.equal(kit.materials({ flatShading: true })('#123456').flatShading, true);
  assert.equal(cyl(1, 1, 2).parameters.radialSegments, 7);
  assert.equal(box(1, 1, 1, { r: 0 }).type, 'BoxGeometry');
  assert.ok(box(1, 1, 1).attributes.position.count > 24);
  assert.throws(() => modeling({ geometry: { radialSegments: 0 } }), /radialSegments/);
  const module = join(project, 'src/assets/rail.js');
  await writeFile(module, `import { modeling, group, part, bentCylinder, finalize } from '../lib/kit.js';
export function build({ style }) {
  const root = group('rail'), { M, box } = modeling(style);
  part(root, box(1,1,1), M('#884411'), 'base');
  part(root, bentCylinder([[0,1,0],[0,2,0],[1,2,0]], 0.1), M('#884411'), 'pipe');
  return finalize(root);
}`);
  const original = manifest.style;
  manifest.style = style;
  manifest.assets.push({ id: 'rail' });
  await saveManifest();
  cmd('check', ['--id', 'rail']);
  cmd('export_glb', ['--id', 'rail']);
  const json = await glbMeta(await readFile(join(project, 'exports/rail.glb')));
  assert.equal(json.meshes.length, 1);
  assert.equal(json.materials[0].pbrMetallicRoughness.roughnessFactor, 0.4);
  manifest.assets.pop();
  manifest.style = original;
  await saveManifest();
  await unlink(module);
  console.log('PASS: closed outward forms, curve placement, deterministic noise, style defaults, merged GLB');
}
