import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [solid()],
  // UI SDK's components throw in development when its core is pre-bundled apart from them.
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  worker: { format: "es" },
});
