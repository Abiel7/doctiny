import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import { viteStaticCopy } from "vite-plugin-static-copy"
import { distribute } from "./scripts/distribute.ts"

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
  worker: { format: "es" },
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
