import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Renderer only. Main and preload are bundled by scripts/build-main.mjs.
export default defineConfig({
  root: "src/renderer",
  base: "./",
  plugins: [react()],
  build: { outDir: "../../out/renderer", emptyOutDir: true, target: "chrome140" },
});
