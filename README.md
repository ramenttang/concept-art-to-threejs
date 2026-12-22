# Concept Art to Three.js

[한국어](README.ko.md) · [Skill instructions](concept-art-to-threejs/SKILL.md) · [Change log](CHANGELOG.md)

Turn a 2D **environment concept** into reusable Three.js models and GLBs. Check each model on its own before assembling the scene, then compare the result against the concept and the intended gameplay view.

![Workflow: identify the asset, verify its shape alone, then assemble and export the scene](docs/workflow.svg)

**Three.js r188** · **Node.js 20+** · **Editor-friendly source + single-asset and scene GLBs**

[MIT License](LICENSE) · Copyright © 2026 ramenttang · [Third-party notices](THIRD_PARTY_NOTICES.md)

## What it does

- Turns terrain, buildings, props and modular kit pieces into reusable JavaScript assets with a clear type, size, pivot and visual role.
- Keeps the chosen shape style separate from the approved palette. It can soften or simplify a form without washing out the colors or changing what the object reads as.
- Adds a seeded generator, a standalone inspection viewer, a concept-overlay view and CLI exports to the generated project.
- Records which base assets and variants changed, stayed the same, or need a separate in-engine check.

## Install

You need **Node.js 20 or newer** and npm access (or an already populated npm cache). For screenshots, use Chrome/Edge with WebGL, or set `BROWSER_PATH` to a local Chromium executable.

Clone the repository or download and extract the [ZIP](https://github.com/ramenttang/concept-art-to-threejs/archive/refs/heads/main.zip). From the repository root, choose **one** target:

```sh
node concept-art-to-threejs/scripts/install.mjs --target codex
# or
node concept-art-to-threejs/scripts/install.mjs --target claude
# project-local example
node concept-art-to-threejs/scripts/install.mjs --target codex --project "/path/to/project"
```

The installer copies the skill to `~/.agents/skills/` for Codex or `~/.claude/skills/` for Claude Code. Project-local installs use `.agents/skills/` or `.claude/skills/` inside the specified project. It **stops if the destination already exists**; it never deletes or overwrites an existing install. For manual installation, copy only the inner `concept-art-to-threejs/` folder to the corresponding skills directory. The five bundled reference documents do not require a separate installation.

[Codex skill paths](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) · [Claude Code skills](https://code.claude.com/docs/en/skills)

## Quick start

1. In Codex, invoke `$concept-art-to-threejs` (Claude Code: `/concept-art-to-threejs`).
2. Attach a PNG or JPEG. Tell the agent the desired shape direction, which version supplies the colors, and what needs to stay clear.
3. Approve one representative model before expanding a new style, unless an approved example is already available.

> **Example:** “Start with this path's lamp only. Keep the reference colors and develop a soft, chunky shape with a clear glass lens and grounded base. Show it at gameplay size, enlarged, and from four directions. Once approved, build the remaining props and keep the central path clear.”

[More ready-to-copy prompts in Korean](concept-art-to-threejs/references/prompt-examples.md)

To generate an empty Three.js project without invoking an agent:

```sh
node concept-art-to-threejs/scripts/init_project.mjs my-scene --image ./concept.png
cd my-scene
npm ci --ignore-scripts
node tools/serve.mjs
```

Populate `src/assets/`, `assets.json` and `scene.json` before running the production checks and export. The repository includes five synthetic examples under [references/examples](concept-art-to-threejs/references/examples).

## What you get

```text
my-scene/
├── src/assets/              # editable procedural model modules
├── assets.json              # asset registry, sizes and style
├── scene.json               # instance placement and camera
├── reference/               # private input; git-ignored by default
├── shots/                   # inspection and concept-overlay captures
└── exports/                 # base, variant and/or assembled GLBs
```

```sh
node tools/check.mjs
node tools/shots.mjs --inspect --id <asset_id>
node tools/shots.mjs --scene
node tools/export_glb.mjs --scene --variants
```

### Quality gates

1. **Identify:** record what the thing is, the features that make it recognizable, and what to infer for hidden surfaces.
2. **Inspect:** read silhouettes and joins at four angles. For a revision, compare the base and variants in the same neutral material and framing. Use both gameplay-size and enlarged views.
3. **Assemble:** verify actual support, avoid unnecessary burial, and check that the playable area stays clear. Compare against the concept **after** these checks.

The checker tests the data contract, pivot, dimensions, triangle budget and determinism. It does not make art judgments or prove that meshes cannot intersect. [Detailed checklist](concept-art-to-threejs/references/review-checklist.md)

## Optional local review

The CLI works without the interface. Use `node tools/check.mjs --brief` for a short report or add `--spatial` for possible bounds overlaps, explicit ground heights and keep-clear boxes. These are hints, not collision tests. Missing seeds now default to `variant + 1`; set `seed: 1` explicitly to preserve the previous scene default. Reserve `scene` and generated variant names for exports.

For interactive review, run `node tools/serve.mjs` and click **Review**. Pick a model in the scene or select it by name. **Pin current** keeps a snapshot in this tab while you adjust style or use **Rebuild** after editing. Compare side by side or with a wipe, then click the current model to attach a local point. Download `review.json` to share a decision manually. Preview settings affect the current GLB download, not project files. No AI service runs in the viewer.

[Modeling recipes](concept-art-to-threejs/references/forms.md) · [Review notes (Korean)](concept-art-to-threejs/references/review.md)

## Limits and attribution

This is a **background modeling** workflow, not an image-to-mesh tool, character rigger, existing-GLB editor, FBX converter or game-engine integration. Viewer lighting and overlay effects do not automatically carry into exported GLBs. Inspect results in the target engine when needed; do not treat a browser preview as an engine test.

The [five reference documents](concept-art-to-threejs/references/threejs-reference-map.md) are by **CloudAI-X**, pinned at `208aaaf983468db1eb9d110ad3cb53afbd0039eb`, under MIT. [Third-party notices](THIRD_PARTY_NOTICES.md) · [Smoke tests](tests/README.md)
