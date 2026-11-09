import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.{ts,tsx}"],
    // El detector carga un modelo ONNX: la primera vez tarda un poco.
    testTimeout: 30_000,
  },
  resolve: {
    // Los tests corren sobre el código fuente y no sobre dist, para no tener
    // que compilar antes de poder ver un fallo.
    alias: {
      "@pseudoanon/pseudonymizer": src("./packages/pseudonymizer/src/index.ts"),
      "@pseudoanon/name-detector": src("./packages/name-detector/src/index.ts"),
      "@pseudoanon/guard": src("./packages/guard/src/index.ts"),
    },
  },
});
