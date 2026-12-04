import { defineConfig } from "vite";

export default defineConfig({
  // Relative base so the built site works at a repository subpath (GitHub Pages)
  // as well as at a domain root (Netlify).
  base: "./",
  // The playground imports src/core and src/diff directly; both are isomorphic.
  // Vite has to be allowed to read them, since they sit above this root.
  server: { fs: { allow: [".."] } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
