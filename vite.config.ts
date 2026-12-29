import { defineConfig } from "vite";
import { readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

function htmlInputs(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  function walk(current: string) {
    for (const name of readdirSync(current)) {
      if (name === "node_modules" || name === "dist" || name === "public" || name === ".git") continue;
      const p = join(current, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (extname(name) === ".html") {
        const rel = relative(dir, p).replaceAll("\\", "/");
        const key = rel.replace(/\.html$/, "");
        out[key === "index" ? "main" : key] = p;
      }
    }
  }
  walk(dir);
  return out;
}

export default defineConfig({
  appType: "mpa",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: htmlInputs(root),
    },
  },
  publicDir: "public",
});
