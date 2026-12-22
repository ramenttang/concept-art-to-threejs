import assert from 'node:assert/strict';
import { readFile, writeFile, readdir, mkdir, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function testFailedReload(page, layoutFile, layout) {
  await writeFile(layoutFile, JSON.stringify({ instances: [{ asset: 'missing' }] }));
  await page.locator('#rebuild').click();
  await page.waitForFunction(() => window.__errors.some((m) => m.includes('unknown asset')));
  await page.locator('[data-mode=gallery]').click();
  await page.waitForFunction(() => window.__ready === true);
  assert.ok(await page.locator('#expOne').isDisabled(), 'stale model can be exported after a failed rebuild');
  assert.ok(await page.locator('#expAll').isDisabled());
  assert.match(await page.locator('#errors').textContent(), /unknown asset/);
  await writeFile(layoutFile, JSON.stringify(layout));
  await page.locator('#rebuild').click();
  await page.waitForFunction(() => window.__ready && !window.__errors.length);
  assert.ok(await page.locator('#expOne').isEnabled());
  await page.locator('[data-mode=scene]').click();
  await page.waitForFunction(() => window.__ready === true);
}

export async function reliability({ project, cmd, manifest, layout, exports, glbMeta }) {
  const scene = join(project, 'scene.json'), assets = join(project, 'assets.json');
  const output = (name) => join(exports, name);
  const save = (file, data) => writeFile(file, JSON.stringify(data));
  const initial = await readFile(output('scene.glb'));
  const { parseScene } = await import(pathToFileURL(join(project, 'src/lib/scene-definition.js')));
  for (const [field, bad] of Object.entries({
    pos: [1, 2], scale: 'large', variant: 2, seed: 2.1, rotY: 'hello', asset: 'not_here',
  })) {
    const data = { instances: [{ asset: 'barrel', [field]: bad }] };
    assert.throws(() => parseScene(JSON.stringify(data), manifest), new RegExp('instances\\[0\\].*' + field));
  }
  for (const camera of [{ fov: 180 }, { pos: [0] }, { target: null }, { pos: [1,2,3], target: [1,2,3] }]) {
    assert.throws(() => parseScene(JSON.stringify({ camera }), manifest), /camera/);
  }
  await save(scene, {
    instances: [{ asset: 'barrel', groundY: -2 }, { asset: 'barrel' }, { asset: 'barrel', skipSpatial: true }],
    keepClear: [{ min: [-1, 0, -1], max: [1, 2, 1] }],
  });
  const spatial = JSON.parse(cmd('check', ['--json', '--spatial'])).project.warn;
  assert.equal(spatial.filter((m) => m.includes('bounds overlap')).length, 1);
  assert.equal(spatial.filter((m) => m.includes('keepClear')).length, 2);
  assert.ok(spatial.some((m) => m.includes('groundY')));
  assert.doesNotMatch(cmd('check'), /bounds overlap/);
  await save(scene, { instances: [{ asset: 'barrel' }, { asset: 'missing' }] });
  cmd('check', [], { reject: /unknown asset/ });
  cmd('export_glb', ['--scene'], { reject: /unknown asset/ });
  assert.deepEqual(await readFile(output('scene.glb')), initial);

  // Test visible geometry, not the implementation of the default seed rule.
  const probe = join(project, 'src/assets/probe.js');
  await writeFile(probe, `import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
export function build({ seed }) {
  if (seed === 99) throw new Error('late failure');
  const mesh = new Mesh(new BoxGeometry(seed + 1, 1, 1), new MeshStandardMaterial());
  mesh.visible = seed !== 13;
  return mesh;
}`);
  const model = { id: 'probe', variants: 2 };
  await save(assets, { assets: [model] });
  await save(scene, { instances: [{ asset: 'probe', variant: 1 }, { asset: 'probe', variant: 1, seed: 0 }] });
  cmd('export_glb', ['--scene', '--variants']);
  const read = async (name) => glbMeta(await readFile(output(name)));
  const widths = (json) => json.meshes.map((m) => {
    const a = json.accessors[m.primitives[0].attributes.POSITION];
    return a.max[0] - a.min[0];
  });
  assert.deepEqual(widths(await read('probe_v1.glb')), [3]);
  assert.deepEqual(widths(await read('scene.glb')), [3, 1]);
  for (const id of ['probe_v1', 'scene']) {
    await save(assets, { assets: [model, { id, module: 'src/assets/probe.js' }] });
    cmd('export_glb', ['--scene', '--variants'], { reject: /collision/ });
  }
  await save(assets, { assets: [model] });
  const good = await readFile(output('scene.glb'));
  await save(scene, { instances: [{ asset: 'probe', seed: 99 }] });
  await writeFile(output('probe.glb'), 'prior version');
  cmd('export_glb', ['--scene'], { reject: /late failure/ });
  assert.deepEqual(await readFile(output('scene.glb')), good);
  assert.equal(await readFile(output('probe.glb'), 'utf8'), 'prior version');
  // The first instance is visible. An aggregate triangle count alone would pass.
  await save(scene, { instances: [{ asset: 'probe' }, { asset: 'probe', seed: 13 }] });
  cmd('export_glb', ['--scene'], { reject: /instances\[1\].*no visible triangles/ });
  assert.deepEqual(await readFile(output('scene.glb')), good);
  assert.equal(await readFile(output('probe.glb'), 'utf8'), 'prior version');
  assert.ok(!(await readdir(exports)).some((name) => name.startsWith('.pending-')));
  await mkdir(output('probe_v1.gltf'));
  cmd('export_glb', ['--variants', '--gltf'], { reject: /not a file/ });
  assert.ok(!(await readdir(exports)).includes('probe.gltf'));
  await rmdir(output('probe_v1.gltf'));
  await unlink(probe);
  await save(assets, manifest);
  await save(scene, layout);
  assert.match(cmd('check', ['--brief']), /Result: OK/);
  console.log('PASS: scene contract, seed parity including zero, collision and late failure preservation');
}
