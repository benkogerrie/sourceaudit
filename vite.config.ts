import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  appType: "mpa",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        methodology: resolve(__dirname, "methodology.html"),
        servers: resolve(__dirname, "servers.html"),
      },
    },
  },
  publicDir: "public",
});
