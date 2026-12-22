import { MeshStandardMaterial, Vector2 } from 'three';

// Keep a single immutable baseline outside the export group. Both passes use the
// same camera, lights and world coordinates, including when the camera moves.
export function comparison({ renderer, camera, scene, content }) {
  const clay = new MeshStandardMaterial({ color: 0xd4d1c9, roughness: 0.88 });
  const size = new Vector2();
  let baseline = null;

  function clear() {
    if (!baseline) return;
    scene.remove(baseline);
    baseline.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const mat of [].concat(o.material)) mat.dispose();
    });
    baseline = null;
  }

  function pin(object) {
    clear();
    baseline = object.clone(true);
    baseline.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry = o.geometry.clone();
      o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
    });
    baseline.visible = false;
    scene.add(baseline);
  }

  function draw(mode, fraction, neutral) {
    if (mode === 'off' && !neutral) return false;
    renderer.getSize(size);
    const { x: w, y: h } = size;
    const previous = scene.overrideMaterial;
    if (neutral) scene.overrideMaterial = clay;
    try {
      if (!baseline || mode === 'off') {
        renderer.render(scene, camera);
        return true;
      }
      const split = mode === 'split';
      const cut = Math.round(w * (split ? 0.5 : fraction));
      renderer.setScissorTest(true);
      for (const before of [true, false]) {
        const x = before ? 0 : cut, width = before ? cut : w - cut;
        if (!width) continue;
        baseline.visible = before;
        content.visible = !before;
        if (split) renderer.setViewport(x, 0, width, h);
        renderer.setScissor(x, 0, width, h);
        renderer.render(scene, camera);
      }
      return true;
    } finally {
      if (baseline) baseline.visible = false;
      content.visible = true;
      scene.overrideMaterial = previous;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
    }
  }

  return { pin, clear, draw };
}
