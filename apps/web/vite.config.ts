import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// En desarrollo (`pnpm --filter @pseudoanon/web dev`), la API la da el servidor local.
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: { proxy: { "/api": "http://127.0.0.1:4317" } },
});
