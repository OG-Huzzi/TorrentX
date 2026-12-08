/**
 * Renders the screens the other harnesses never touch: the detail view and the
 * compact (narrow-terminal / mobile) layout.
 *
 * Ink takes its width from `process.stdout`, not from render options, so the
 * terminal size is forced before each render.
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/layout-shot.tsx
 *   MOBILE=1 node node_modules/tsx/dist/cli.mjs scripts/layout-shot.tsx   # force compact rows
 */
import { render } from "ink-testing-library";
import { createElement } from "react";
import { createConfig } from "../src/core/config.js";
import { SearchEngine } from "../src/core/search-engine.js";
import { createDefaultSources } from "../src/sources/index.js";
import { TorrentXApp } from "../src/ui/app.js";

const config = createConfig({ cacheTtlMs: 0 });
const engine = new SearchEngine(createDefaultSources(config), config);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function forceSize(columns: number, rows: number): void {
  Object.defineProperty(process.stdout, "columns", { value: columns, configurable: true });
  Object.defineProperty(process.stdout, "rows", { value: rows, configurable: true });
}

async function shot(
  label: string,
  columns: number,
  rows: number,
  script: (app: ReturnType<typeof render>) => Promise<void>,
): Promise<void> {
  forceSize(columns, rows);
  const app = render(
    createElement(TorrentXApp, { engine, options: { cache: false, enrich: false, mobile: process.env.MOBILE === "1" } }),
  );
  await sleep(250);
  await script(app);
  const frame = app.lastFrame() ?? "";
  console.log(`\n================ ${label} (${columns}x${rows}) ================`);
  console.log(frame);

  // Anything wider than the terminal will wrap and garble in a real window.
  const widest = Math.max(...frame.split("\n").map((line) => line.length));
  console.log(`--- widest line: ${widest} columns (terminal ${columns}) ${widest > columns ? "OVERFLOW" : "ok"}`);
  app.unmount();
}

async function typeAndOpen(app: ReturnType<typeof render>): Promise<void> {
  for (const char of "dune") {
    app.stdin.write(char);
    await sleep(25);
  }
  app.stdin.write("\r");
  await sleep(3000);
  app.stdin.write("\r");
  await sleep(4000);
}

await shot("COMPACT release picker", 60, 24, typeAndOpen);

await shot("COMPACT results list", 60, 24, async (app) => {
  await typeAndOpen(app);
  for (let index = 0; index < 3; index += 1) {
    app.stdin.write("\u001b[B");
    await sleep(80);
  }
  app.stdin.write("\r"); // "ALL"
  await sleep(800);
});

await shot("DETAIL", 100, 28, async (app) => {
  await typeAndOpen(app);
  for (let index = 0; index < 3; index += 1) {
    app.stdin.write("\u001b[B");
    await sleep(80);
  }
  app.stdin.write("\r");
  await sleep(800);
  app.stdin.write("\r"); // details of the highlighted release
  await sleep(400);
});

await shot("TINY (44 cols)", 44, 20, async (app) => {
  app.stdin.write("\r");
  await sleep(2500);
});

process.exit(0);
