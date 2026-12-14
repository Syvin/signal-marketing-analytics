import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

/**
 * Builds the dashboard against sample data instead of a Convex deployment.
 *
 * Identical to `vite.config.ts` except for three aliases: `convex/react`,
 * `@convex-dev/auth/react` and `@convex/_generated/api` are swapped for the
 * modules in `preview/`. Nothing under `src/` changes — the components keep
 * their real imports and never learn they are being previewed.
 *
 * `base: "./"` because the output is served from an arbitrary subpath, and the
 * app routes in memory (see `preview/main.tsx`) for the same reason.
 */

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: here("./preview"),
  base: "./",
  // The real `public/` still holds the favicon; `preview/` has no assets of its own.
  publicDir: here("./public"),
  resolve: {
    alias: [
      // Order matters: the mock aliases are exact-match regexes, so they win
      // before the `@convex` prefix alias below can rewrite the generated api.
      { find: /^convex\/react$/, replacement: here("./preview/mockConvex.tsx") },
      { find: /^@convex-dev\/auth\/react$/, replacement: here("./preview/mockAuth.tsx") },
      { find: /^@convex\/_generated\/api$/, replacement: here("./preview/mockApi.ts") },
      { find: "@convex", replacement: here("./convex") },
      { find: "@", replacement: here("./src") },
    ],
  },
  build: {
    outDir: here("./dist-preview"),
    emptyOutDir: true,
  },
});
