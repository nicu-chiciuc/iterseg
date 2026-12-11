import solid from "@solidjs/vite-plugin";
import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solid()],
  // UI SDK's components throw in development when its core is pre-bundled apart from them.
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  worker: { format: "es" },
  // Two pages: the 2D editor at /, and the 3D one at /3d/.
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        three: resolve(import.meta.dirname, "3d/index.html"),
      },
    },
  },
});
