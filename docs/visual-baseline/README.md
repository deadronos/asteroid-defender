# Visual baselines

Screenshots of fixed, deterministic scenes, compared against the PNGs committed
here. They exist because palette, bloom and depth-of-field changes are otherwise
only verifiable by a human remembering what the game looked like before (#177).

## Running

```sh
npm run visual:baseline          # capture and compare against docs/visual-baseline/
npm run visual:baseline:update   # rewrite the committed baselines
node tools/visual/visualBaseline.mjs --only=menu
```

The harness starts `vp dev` itself (on `VISUAL_PORT`, default 5199, or the next
free port), drives Chromium with software WebGL
(`--use-gl=angle --use-angle=swiftshader`), writes screenshots and diff images to
`$TMPDIR/asteroid-defender-visual/`, and exits non-zero when a scene differs by
more than 2% of its pixels (per-pixel threshold 0.1 in pixelmatch).

Set `VISUAL_BASE_URL` to reuse an already-running server instead. The first run
needs a browser: `npx playwright install chromium`.

### Fast local capture

Software WebGL is slow. On a machine with a real GPU and Chrome installed, add
`--gpu` (and optionally `--headed` to watch it) for a much faster capture:

```sh
node tools/visual/visualBaseline.mjs --gpu
node tools/visual/visualBaseline.mjs --gpu --headed --only=menu
```

The committed baselines stay software-captured, because that is the
reproducible stack. A GPU capture can differ slightly in antialiasing and
bloom, so use `--gpu` to iterate quickly and re-check with the default software
mode before committing a baseline.

## Scenes

Defined in `tools/visual/visualBaseline.mjs`:

| Scene                    | State                                                 |
| ------------------------ | ----------------------------------------------------- |
| `menu`                   | Menu, full quality tier, static camera                |
| `playing-reduced-static` | 20 asteroids, reduced tier, static camera, paused     |
| `playing-full-orbit`     | 20 asteroids, full tier, cinematic orbit shot, paused |

## Determinism

The scenes run with `?visual=1` (see `src/visual/visualTestMode.ts`). That mode:

- seeds the background's `Math.random` and the gameplay RNG with `seed`, and
  re-seeds the cosmetic stream right before the fixed asteroid field is posed;
- pins the quality tier, so `PerformanceMonitor` cannot change it mid-run;
- pins the camera and spawns a fixed asteroid field through the normal pool;
- pauses the run in the same frame the field is activated;
- renders without `StrictMode`, whose dev double-mounting changes how many times
  cosmetic randomness is drawn;
- replaces `performance.now`, `Date.now` and (once running) `setTimeout` with a
  fixed 60 Hz clock, so animations, physics and timers all stop on the same frame;
- disables CSS animations and transitions;
- hides the dev telemetry overlay, onboarding dialog and pause overlay.

`window.__VISUAL_START__()` is called by the harness after the page is idle, but
the clock only starts when `VisualTestDriver` asks it to, after the asteroid pool
has mounted. That makes the captured frame independent of effect-flush timing.
`window.__VISUAL_READY__` then flips once the fixed frame budget has run. The
budget lives in the scene's `frames` query parameter.

Full URL parameters: `visual=1`, `scene=menu|playing`,
`quality=full|reduced|off`, `camera=static|cinematic`,
`asteroids=<n>`, `frames=<n>`, `seed=<n>`.

## Caveats

- Baselines are tied to the renderer stack. A SwiftShader capture on one machine
  can differ from a real GPU or another platform's driver, so this is an
  on-demand / nightly tool, not a per-PR merge gate. Regenerate baselines when an
  intentional visual change lands, and review the diff images before committing
  them.
- The tolerated 2% absorbs antialiasing and bloom shimmer; a larger diff is a
  real change until proven otherwise.
