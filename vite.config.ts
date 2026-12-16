import { gzipSync } from "node:zlib"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { viteStaticCopy } from "vite-plugin-static-copy"
import { distribute } from "./scripts/distribute.ts"

// Ship one compressed copy per worker asset, including on plain static hosts.
function compressWorkerAssets(): Plugin {
  return {
    name: "doctiny-worker-assets",
    generateBundle(_, bundle) {
      for (const asset of Object.values(bundle)) {
        if (asset.type === "asset" && /\.(wasm|onnx)\.gz$/.test(asset.fileName))
          asset.source = gzipSync(asset.source, { level: 9 })
      }
    },
  }
}

export default defineConfig({
  base: "./",
  publicDir: "web/public",
  plugins: [
    react(),
    distribute(),
    viteStaticCopy({
      targets: ["cmaps", "standard_fonts", "wasm", "iccs"].map((folder) => ({
        src: `node_modules/pdfjs-dist/${folder}`,
        dest: "pdfjs",
        rename: { stripBase: 2 },
      })),
    }),
  ],
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.agents/**",
        "**/.claude/**",
        "**/skills-lock.json",
        "**/.venv/**",
        "**/.cache-art/**",
        "**/.taste-skill/**",
      ],
    },
  },
  worker: {
    format: "es",
    plugins: () => [compressWorkerAssets()],
    rolldownOptions: {
      output: {
        assetFileNames: ({ names }) =>
          /\.(wasm|onnx)$/.test(names[0])
            ? "assets/[name]-[hash][extname].gz"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  build: {
    target: "es2023",
    license: { fileName: "DEPENDENCIES.md" },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules\/(?:react|react-dom|scheduler)\// },
            { name: "tanstack", test: /node_modules\/@tanstack\// },
            { name: "motion", test: /node_modules\/(?:framer-motion|motion-dom|motion-utils)\// },
          ],
        },
      },
    },
  },
  optimizeDeps: { exclude: ["onnxruntime-web", "pdfjs-dist", "@llamaindex/liteparse-wasm"] },
})
