# iterseg

Draw a shape from segments. Each segment of a rule is drawn again with the rule its link names,
down to a depth or until segments get shorter than a few pixels.

- `src/engine.ts` draws a doc: the start shape, then each rule in place of its segments. Random
  wobble depends only on a segment's place in the tree, so a picture stays the same when the view
  moves.
- `src/render.worker.ts` draws in a Web Worker on the visible canvas. While a new drawing runs,
  the last finished one is shown moved to the new view.
- `src/share.ts` keeps the whole doc in the link as readable query parameters (its top comment
  shows the format), and the view in `v`.
- `src/App.tsx`, `src/Panels.tsx` and `src/Editor.tsx` are the interface, in Solid with
  [UI SDK](https://ui-sdk.dev/).
- `src/presets.ts` holds the examples: known curves written as their published L-systems
  (Koch, Cesàro, Lévy, Heighway, Peano, Gosper, McWorter, and the figures of *The Algorithmic
  Beauty of Plants*, chapter 1), which `src/lsystem.ts` turns into rules, and the examples of
  [the iterseg book](https://github.com/nicu-chiciuc/iterseg-book).
- `src/three/` is the 3D version at `/3d/` (`3d/index.html`), drawn with three.js. Each segment
  also carries an up direction, so a rule knows how to turn around it; links have a twist. A flat
  rule draws what the 2D engine draws, segment for segment. Depth stops early to stay under a
  segment budget. Lines and boxes reuse the same geometry when the camera moves.
  A segment can be drawn as a box showing its frame. With the box on a corner, each rule is an
  iterated function system of cubes: the input cube, and smaller cubes its links hand on, as in
  the Menger sponge, the Jerusalem cube or the Pythagoras tree.
- **Surface** uses the same editable rules. A worker refines the largest visible segments
  first, skipping branches outside the camera using conservative bounds that include wobble.
  The depth slider sets a maximum. Refinement stops around four CSS pixels or at the piece
  limit. A cropped view falls back to a complete preview during camera movement.
  The WebGL shader evaluates a rounded box distance function inside each segment's frame.
  Centred strokes extend their caps to meet at joints. Corner shapes stay in their frame.
  A depth pass darkens recesses and lets you double-click a visible surface to zoom to it.
  Each segment is shaded independently. There is no blending of the distance fields at joints.
  Run `bun test tests/detail.test.ts` to compare both expansion paths and check zoom and sharing.
- **Shader lab** at `/lab/` draws a full-screen WebGL 2 triangle. The Jerusalem formula skips
  rectangular voids by ray intersection. The other studies use distance estimates for
  repeated folds. Each camera input starts a new image immediately. Eight more samples
  antialias the same view. The lab trades arbitrary rules for a small set of formulas.
  Jerusalem can open as twenty editable links in the 3D editor.
  The approach draws on [Fragmentarium](https://syntopia.github.io/Fragmentarium/usage.html)
  and [Tom Lowe's Mandelbox](https://mathworld.wolfram.com/Mandelbox.html).
  Run `bun test tests/lab.test.ts` to check the cube construction, camera and links.
- `public/2014/` is the 2014 version in CoffeeScript, served as it was at `/2014/`.

```sh
pnpm install
pnpm dev
```

## Deployment

GitHub Actions runs `.github/workflows/alchemy.yml`. Pushes to `master` deploy the
existing `iterseg` Worker at https://iterseg.tsx.md. Links to
https://iterseg.pfp.workers.dev still work. Pull requests from
this repository deploy `iterseg-pr-<number>` and get a comment with the preview
URL. Closing the pull request deletes its preview Worker. Forks get no secrets
and no preview.

The workflow runs `pnpm run build`, and the Worker serves `dist`. The Alchemy stack is `nicu-chiciuc/iterseg`; its stage state is stored in
the Cloudflare account's state store. Deployment needs the repository secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. The site itself has no
runtime secrets.

For the first migration of an existing Worker, dispatch Alchemy on `master` with
`adopt=true` and `plan=true`. Review the plan before dispatching with
`adopt=true` and `plan=false`. Production has a retain policy; the workflow
only destroys stages named `pr-<number>`. Workers Builds and automatic deployments
on the legacy Pages project are disabled. GitHub Actions deploys the Worker.
