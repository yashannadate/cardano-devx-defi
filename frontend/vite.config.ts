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
    commonjsOptions: {
      strictRequires: true,
      transformMixedEsModules: true,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/@harmoniclabs") ||
            id.includes("node_modules/@meshsdk") ||
            id.includes("node_modules/@cardano-sdk") ||
            id.includes("node_modules/@contracts-library") ||
            id.includes("node_modules/scalus")
          ) {
            return "cardano-mesh";
          }
        },
      },
    },
  },
});
