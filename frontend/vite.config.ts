import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

const isVitest = Boolean(process.env.VITEST);

export default defineConfig({
  plugins: [
    react(),
    ...(isVitest
      ? []
      : [
          nodePolyfills({
            globals: {
              Buffer: true,
              global: true,
              process: true,
            },
          }),
        ]),
  ],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
});
