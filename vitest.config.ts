import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@convex": fileURLToPath(new URL("./convex", import.meta.url)),
    },
  },
  test: {
    globals: true,
    include: ["tests/**/*.test.ts"],
    // convex-test needs the edge runtime; pure-logic tests are happy there too.
    environment: "edge-runtime",
    server: { deps: { inline: ["convex-test"] } },
  },
});
