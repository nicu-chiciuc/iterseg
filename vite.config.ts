import solid from "@solidjs/vite-plugin";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solid()],
  // UI SDK's components throw in development when its core is pre-bundled apart from them.
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  worker: { format: "es" },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        three: resolve(import.meta.dirname, "3d/index.html"),
        lab: resolve(import.meta.dirname, "lab/index.html"),
      },
    },
  },
});
