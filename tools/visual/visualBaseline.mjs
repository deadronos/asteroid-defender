#!/usr/bin/env node
/**
 * Visual baseline harness (#177).
 *
 * Captures the deterministic `?visual=1` scenes from the dev server with
 * Playwright + software WebGL, then compares them against the committed
 * baselines in `docs/visual-baseline/` with pixelmatch.
 *
 * Usage:
 *   npm run visual:baseline          # capture and compare (software WebGL)
 *   npm run visual:baseline:update   # rewrite the committed baselines
 *   node tools/visual/visualBaseline.mjs --only=menu
 *   node tools/visual/visualBaseline.mjs --gpu          # fast local capture
 *   node tools/visual/visualBaseline.mjs --gpu --headed # watch it render
 *
 * `--gpu` uses the installed Chrome with the real GPU instead of SwiftShader.
 * It is much faster for local iteration, but its output can differ from the
 * software renderer, so the committed baselines stay software-captured.
 *
 * On-demand only: this is deliberately not wired into per-PR CI. Software
 * WebGL output is stable on one machine, but a different GPU/driver stack can
 * shift antialiasing and bloom, so baselines are a local/nightly tool, not a
 * merge gate.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { chromium } from "playwright";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const baselineDir = path.join(repoRoot, "docs", "visual-baseline");
const outputDir = path.join(os.tmpdir(), "asteroid-defender-visual");
const port = Number(process.env.VISUAL_PORT ?? 5199);
let baseUrl = process.env.VISUAL_BASE_URL ?? null;
const viewport = { width: 1280, height: 720 };
/** Share of differing pixels tolerated (antialiasing, bloom shimmer). */
const maxDiffRatio = 0.02;
const pixelThreshold = 0.1;
const update = process.argv.includes("--update");
const gpu = process.argv.includes("--gpu");
const headed = process.argv.includes("--headed");
const onlyArg = process.argv.find((arg) => arg.startsWith("--only="));
const only = onlyArg?.slice("--only=".length);

/**
 * Fixed states. `frames` is the deterministic 60 Hz frame budget: the scene
 * freezes after that many frames, so the screenshot is always the same frame.
 */
const scenes = [
  {
    name: "menu",
    query: "scene=menu&quality=full&camera=static&frames=30",
  },
  {
    name: "playing-reduced-static",
    query: "scene=playing&quality=reduced&camera=static&asteroids=20&frames=40",
  },
  {
    name: "playing-full-orbit",
    query: "scene=playing&quality=full&camera=cinematic&asteroids=20&frames=180",
  },
];

function startDevServer() {
  const bin = process.platform === "win32" ? "vp.cmd" : "vp";
  const localBin = path.join(repoRoot, "node_modules", ".bin", bin);
  const command = existsSync(localBin) ? localBin : bin;
  const child = spawn(command, ["dev", "--port", String(port)], {
    cwd: repoRoot,
    stdio: ["ignore", "pipe", "pipe"],
    // Own process group, so cleanup can stop the vite grandchild too.
    detached: process.platform !== "win32",
  });

  // Vite picks the next free port when the preferred one is taken, so read the
  // URL it actually prints instead of assuming the port.
  const url = new Promise((resolve, reject) => {
    let output = "";
    const onData = (chunk) => {
      output += chunk.toString();
      process.stdout.write(chunk);
      const match = output.match(/http:\/\/localhost:(\d+)\/asteroid-defender\//);
      if (match) {
        resolve(match[0]);
      }
    };

    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => {
      onData(chunk);
    });
    child.on("exit", (code) => {
      reject(new Error(`Dev server exited before printing its URL (code ${code})`));
    });
  });

  return { child, url };
}

function stopDevServer(server) {
  if (!server) {
    return;
  }

  const { child } = server;
  try {
    if (process.platform === "win32") {
      child.kill("SIGTERM");
    } else {
      // Negative pid targets the whole process group (vp + its vite child).
      process.kill(-child.pid, "SIGTERM");
    }
  } catch {
    child.kill("SIGTERM");
  }

  // The grandchild inherits these pipes; destroy them so node can exit.
  child.stdout?.destroy();
  child.stderr?.destroy();
  child.unref();
}

async function waitForServer(url, timeoutMs = 120_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch {
      // Server not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Dev server did not answer at ${url} within ${timeoutMs}ms`);
}

async function capture(page, scene, outputPath) {
  const url = `${baseUrl}?visual=1&${scene.query}`;
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => typeof window.__VISUAL_START__ === "function", null, {
    timeout: 60_000,
  });
  // Lazy chunks (post-processing, background) must be in before the clock starts,
  // or their first frame would land at a different virtual time between runs.
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForSelector("canvas");
  await page.evaluate(() => window.__VISUAL_START__());
  await page.waitForFunction(() => window.__VISUAL_READY__ === true, null, {
    timeout: 600_000,
  });
  // CSS motion is disabled in visual mode, so the page is already static.
  await page.screenshot({ path: outputPath });
  return url;
}

function comparePng(expectedPath, actualPath, diffPath) {
  const expected = PNG.sync.read(readFileSync(expectedPath));
  const actual = PNG.sync.read(readFileSync(actualPath));

  if (expected.width !== actual.width || expected.height !== actual.height) {
    return {
      ok: false,
      reason: `size ${actual.width}x${actual.height} != baseline ${expected.width}x${expected.height}`,
    };
  }

  const diff = new PNG({ width: expected.width, height: expected.height });
  const diffPixels = pixelmatch(
    expected.data,
    actual.data,
    diff.data,
    expected.width,
    expected.height,
    { threshold: pixelThreshold },
  );
  const ratio = diffPixels / (expected.width * expected.height);
  if (diffPixels > 0) {
    writeFileSync(diffPath, PNG.sync.write(diff));
  }

  return {
    ok: ratio <= maxDiffRatio,
    reason: `${(ratio * 100).toFixed(2)}% differing pixels (${diffPixels} px, tolerance ${(maxDiffRatio * 100).toFixed(0)}%)`,
  };
}

async function main() {
  const selected = only ? scenes.filter((scene) => scene.name === only) : scenes;
  if (selected.length === 0) {
    throw new Error(
      `Unknown scene "${only}". Known scenes: ${scenes.map((s) => s.name).join(", ")}`,
    );
  }

  await mkdir(outputDir, { recursive: true });
  if (update) {
    await mkdir(baselineDir, { recursive: true });
  }

  const server = process.env.VISUAL_BASE_URL ? null : startDevServer();
  let browser;

  try {
    if (server) {
      baseUrl = await server.url;
      await waitForServer(baseUrl);
    }

    const failures = [];

    for (const scene of selected) {
      // A fresh browser process per scene. Shared GPU/shader state made a
      // scene render differently when it ran after other scenes than alone.
      browser = await chromium.launch({
        // --gpu runs the installed Chrome on the real GPU; the default keeps
        // the reproducible software renderer used for the committed baselines.
        ...(gpu ? { channel: "chrome" } : {}),
        headless: !headed,
        args: gpu
          ? ["--disable-dev-shm-usage"]
          : [
              "--use-gl=angle",
              "--use-angle=swiftshader",
              "--enable-unsafe-swiftshader",
              "--disable-dev-shm-usage",
            ],
      });

      try {
        const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (error) => pageErrors.push(error.message));

        const outputPath = path.join(outputDir, `${scene.name}.png`);
        const url = await capture(page, scene, outputPath);
        await context.close();
        console.log(`\n${scene.name}: ${url}`);

        if (pageErrors.length > 0) {
          failures.push(`${scene.name}: page errors: ${pageErrors.join("; ")}`);
          continue;
        }

        const baselinePath = path.join(baselineDir, `${scene.name}.png`);
        if (!existsSync(baselinePath)) {
          if (update) {
            await writeFile(baselinePath, await readFile(outputPath));
            console.log(`  baseline written: ${path.relative(repoRoot, baselinePath)}`);
          } else {
            failures.push(`${scene.name}: no baseline (run with --update to create it)`);
          }
          continue;
        }

        if (update) {
          await writeFile(baselinePath, await readFile(outputPath));
          console.log(`  baseline updated: ${path.relative(repoRoot, baselinePath)}`);
          continue;
        }

        const result = comparePng(
          baselinePath,
          outputPath,
          path.join(outputDir, `${scene.name}.diff.png`),
        );
        console.log(`  ${result.ok ? "PASS" : "FAIL"} ${result.reason}`);
        if (!result.ok) {
          failures.push(`${scene.name}: ${result.reason}`);
        }
      } finally {
        await browser.close();
        browser = null;
      }
    }

    console.log(`\nScreenshots: ${outputDir}`);
    if (failures.length > 0) {
      console.error("\nVisual baseline failures:");
      for (const failure of failures) {
        console.error(`  - ${failure}`);
      }
      process.exitCode = 1;
    } else {
      console.log(update ? "Baselines updated." : "All visual baselines match.");
    }
  } finally {
    await browser?.close();
    stopDevServer(server);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
