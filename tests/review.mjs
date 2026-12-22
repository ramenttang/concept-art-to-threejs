import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// glTF nodes can encode placement in either a TRS vector or a column-major matrix.
export const translation = (node) => node.translation ?? node.matrix?.slice(12, 15) ?? [0, 0, 0];

export async function review({ page, project, layout, glbMeta }) {
  const ready = () => page.waitForFunction(() => window.__ready === true);
  const click = async (selector) => { await page.locator(selector).click(); await ready(); };
  const value = (id) => page.locator('#' + id).inputValue();
  const select = async (id, v) => { await page.locator('#' + id).selectOption(v); await ready(); };
  const getDownload = async (id) => {
    const pending = page.waitForEvent('download');
    await click('#' + id);
    const file = await pending;
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
  };
  const pick = async (u, v) => {
    const { x, y, width, height } = await page.locator('#c').boundingBox();
    await page.mouse.click(x + u * width, y + v * height);
    await ready();
  };
  const lazy = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter((r) => r.name.endsWith('/review.js')).length);
  assert.equal(await lazy(), 0, 'review code loaded without a request');
  const original = await readFile(join(project, 'assets.json'));
  const file = join(project, 'scene.json');
  // Put an explicit zero seed on the middle house and pick it at gameplay scale.
  const scene = { ...layout, instances: [{ asset: 'house_small', variant: 1, seed: 0 }] };
  await writeFile(file, JSON.stringify(scene));
  await click('#rebuild');
  await click('#reviewToggle');
  assert.equal(await lazy(), 1);
  await pick(0.5, 0.5);
  assert.equal(await value('reviewAsset'), 'house_small');
  assert.equal(await value('seed'), '0');
  assert.equal(await value('variant'), '1');
  assert.match(await page.locator('#origin').textContent(), /Scene #1/);
  await click('#pin');
  // The left image must stay pinned while the right image actually changes.
  const halves = () => page.evaluate(() => {
    const source = document.querySelector('#c'), target = document.createElement('canvas');
    target.width = 128; target.height = 192;
    const ctx = target.getContext('2d');
    return [0, 1].map((i) => {
      ctx.drawImage(source, i * source.width / 2, 0, source.width / 2, source.height, 0, 0, 128, 192);
      return target.toDataURL();
    });
  });
  const [pinned, current] = await halves();
  await click('#bevelRatio');
  const [before, after] = await halves();
  assert.ok(before === pinned, 'the baseline changed during a live edit');
  assert.ok(after !== current, 'style settings did not reach the rendered model');
  assert.match(await page.locator('#validation').innerText(), /Fail.*budget/s);
  const delta = await page.locator('#delta').innerText();
  const counts = delta.match(/Triangles (\d+) → (\d+)/);
  assert.ok(Number(counts[2]) > Number(counts[1]));
  await click('#clay');
  await pick(0.75, 0.5);
  await page.locator('#pointMarker').waitFor({ state: 'visible' });
  await click('#saveReview');
  assert.match(await page.locator('#reviewMessage').innerText(), /Describe/);
  await page.locator('#feedback').fill('문을 조금 넓혀 주세요');
  const { name, bytes } = await getDownload('saveReview');
  assert.equal(name, 'review.json');
  const record = JSON.parse(bytes.toString());
  assert.equal(record.comments[0].message, '문을 조금 넓혀 주세요');
  assert.equal(record.comments[0].position.length, 3);
  assert.ok(record.comments[0].part);
  assert.equal(record.origin.index, 0);
  assert.equal(record.seed, 0);
  assert.equal(record.variant, 1);
  assert.equal(record.status, 'revision_requested');
  assert.equal(record.geometryCheck, 'Fail');
  assert.ok(record.style.geometry.bevelRatio > 0);
  assert.ok(record.pinned.triangles < record.triangles);
  const meta = await glbMeta((await getDownload('expOne')).bytes);
  assert.equal(meta.meshes.length, 5, 'pin and helpers must not be exported');
  assert.ok(meta.materials.length > 1, 'clay is view-only');
  await select('compareMode', 'wipe');
  assert.ok(await page.locator('#wipe').isVisible());
  await select('decision', 'approved');
  await click('#resetStyle');
  assert.equal(await value('decision'), 'revision_requested', 'approval carried into changed geometry');
  assert.equal(await value('bevelRatio'), '0');
  assert.ok(await page.locator('#pointMarker').isHidden());
  await select('variant', '0');
  assert.equal(await value('seed'), '1');
  assert.equal(await value('feedback'), '');
  await click('#rebuild');
  assert.ok(await page.locator('#comparison').isVisible(), 'rebuild discarded the pin');
  await click('#unpin');
  await select('decision', 'approved');
  const approved = JSON.parse((await getDownload('saveReview')).bytes.toString());
  assert.equal(approved.status, 'approved');
  assert.deepEqual(approved.comments, []);
  assert.deepEqual(await readFile(join(project, 'assets.json')), original);
  await select('reviewAsset', 'tree_round');
  assert.ok(await page.locator('#radialSegments').isVisible());
  assert.equal(await page.locator('#bevelRatio').count(), 0);
  // Authoring a standalone Mesh with a nonzero root is valid. Unlike a gallery
  // offset, that translation must survive an export of the reviewed object.
  const barrel = join(project, 'src/assets/barrel.js');
  const source = await readFile(barrel);
  try {
    await writeFile(barrel, `import { Mesh, BoxGeometry, MeshStandardMaterial } from 'three';
export function build() {
  const obj = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  obj.position.y = 0.5;
  return obj;
}`);
    await click('#rebuild');
    await select('reviewAsset', 'barrel');
    const model = await glbMeta((await getDownload('expOne')).bytes);
    const root = model.nodes[model.scenes[0].nodes[0]];
    assert.deepEqual(translation(root), [0, 0.5, 0]);
  } finally {
    await writeFile(barrel, source);
  }
  await click('#rebuild');
  await page.setViewportSize({ width: 390, height: 844 });
  await click('[data-cam=side]');
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth &&
    document.querySelector('#side').scrollWidth <= document.querySelector('#side').clientWidth));
  await click('#reviewToggle');
  assert.ok(await page.locator('#inspector').isHidden());
  await click('[data-mode=gallery]');
  await writeFile(file, JSON.stringify(layout));
  console.log('PASS: optional Review, scene picking, variants, style, compare, point notes, GLB isolation, mobile, return');
}
