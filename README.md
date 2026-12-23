# Crochet 3D

Turn American crochet patterns into a live 3D model, so you can see what a piece will look like before you make it. The model updates as you type, problems are underlined in the editor, and several pieces can be shown side by side to compare their sizes.

## Running

```sh
npm install
npm run dev       # local development server
npm run build     # static site in dist/ (works from any sub-path)
npm run preview   # serve the built site
npm test          # unit tests
npm run check     # type check
```

### Deploying

`.github/workflows/deploy.yml` builds, tests and deploys the site to GitHub Pages on every push to `main` (or when run by hand from the Actions tab). One-time setup: in the repository on GitHub, go to **Settings → Pages** and set **Source** to **GitHub Actions**.

## Using it

- Each panel on the left is one piece. **Add piece** creates another one.
- Per panel: name, colour, show/hide, delete, piece type (Auto / Rounds / Rows) and **Stuffed**.
- Errors get a red underline and stop the 3D model from updating. The model keeps the last valid version and is marked **out of date**. Warnings (yellow) don't stop the model, e.g. when a stitch count such as `(18)` doesn't match what the round makes.
- **Menu**: instant result or animated relaxing, stitch grid overlay, copy share link, reset view.
- Everything is autosaved in the browser. A share link holds all panels in the URL. Opening one keeps your own patterns and lets you restore them.
- On phones, the editor and the 3D view are separate tabs.

All pieces use the same stitch size (1 unit = 1 stitch width; the floor grid has one square per stitch), so sizes are relative.

## Pattern notation

```
R1: MR, 6 sc (6)                 Rnd 1: 6 sc in MR [6]
R2: inc x6 (12)                  2 sc in each st around
R3: (sc, inc) x6 (18)            [sc, inc] * 6      (sc, inc) 6 times
                                 *sc, inc; rep from * 5 more times
R4-8: sc around (18)             Rnds 4-8: sc in each st around
R9: (sc, dec) x6 (12)            sc2tog, invdec, hdc2tog, dc dec
sc 3 / 3 sc                      sc in next 3 sts
3 sc in next st                  dc in same st      sk 1
Change to color B                with B: …          Color white:
Ch 11.
Row 1: sc in 2nd ch from hook and across (10). Ch 1, turn.
Rnd 3: …, join with sl st to first sc, ch 1 (joined round)
Rnd 2: ch 3 (counts as dc), dc in each st around, join (24)
Ch 6, join to form a ring.       (chain ring start)
Ch 6. R1: sc in 2nd ch from hook, sc 3, 3 sc in last ch, sc 3, inc (12)   (oval start)
R5: rep R4                       repeat previous round
// comment                       # comment
Head:                            (headings are ignored)
Stuff firmly. Fasten off.        (notes are ignored)
```

Matching is case-insensitive. Stitches: MR, ch, sl st, sc, hdc, dc, tr, inc, dec (sc2tog/invdec), and `<st>2tog`/`<st> inc`. Heights relative to sc: hdc 1.5, dc 2, tr 3. Colours can be letters (A is the panel colour), `MC`/`CC1`, or names such as `white` or `light blue`.

Not supported yet: FLO/BLO, bobbles/popcorns/puffs, UK notation, real-world sizes (yarn/hook/gauge), export, and sewing pieces together.

## How it works

```
text ─► parser ─► statements + diagnostics        src/pattern/parser.ts
          │
          ▼
       expander ─► stitches with parent links      src/pattern/expand.ts
          │
          ▼
     stitch graph ─► springs, triangles, start     src/model/graph.ts
          │
          ▼
   solver (Web Worker) ─► node positions           src/model/solver.ts, solver.worker.ts
          │
          ▼
  mesh (Loop subdivision, grid) ─► Three.js scene  src/render/mesh.ts, scene.ts
```

- **Parser**: tokenizer plus a hand-written recursive-descent parser. Every item keeps its text range. After an error it skips to the next comma or line, so later problems are still reported.
- **Expander**: expands repeats and ranges, works out which stitch of the previous round each new stitch goes into (rows turn, ovals continue along the other side of the chain, spirals carry on into the current round), and checks counts.
- **Graph**: one node per stitch. Springs along the yarn (stitch width), down to the parent stitch (stitch height), diagonals for shear, and weak bending springs. Increases give a parent two children, decreases give a child two parents; that's what makes the shape. A small last round is closed off as if fastened off.
- **Solver**: position-based dynamics. Rounds start as stacked circles, rows as a flat grid. Stuffing is an outward pressure. Runs in a worker; a newer edit cancels the old run.
- **State**: Svelte 5 runes (`src/state/app.svelte.ts`), autosaved to `localStorage`, share links compressed with lz-string.
