// Bundles the Electron main process and the preload script (CommonJS, Node target).
import { build } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  external: ["electron"],
  sourcemap: "linked",
  logLevel: "info",
  define: { "process.env.ERGON_BUILD": JSON.stringify(process.env.ERGON_BUILD ?? "release") },
};

await build({ ...common, entryPoints: ["src/main/main.ts"], outfile: "out/main/main.js" });
await build({ ...common, entryPoints: ["src/preload/preload.ts"], outfile: "out/preload/preload.js" });
