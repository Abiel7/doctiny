import { lstatSync, readFileSync } from "node:fs"
import { type Zippable, zipSync } from "fflate"
import type { Plugin } from "vite"

const archive = "doctiny-template.zip"
const notices = ["LICENSE", "NOTICE", "THIRD_PARTY"]

/** A checked-in allowlist keeps personal files and untracked local tools out
 * of the download. The archive has exactly the same contents in dev and CI. */
export function templateArchive() {
  const entries: Zippable = {}
  const manifest = "template-files.txt"
  const files = readFileSync(manifest, "utf8").trim().split(/\r?\n/)
  if (!files.includes(manifest)) throw new Error("The template must include its own file list.")
  for (const path of files) {
    if (
      !/^[\w./-]+$/.test(path) ||
      path.startsWith("/") ||
      path.split("/").some((part) => part === ".." || part === "." || part === "")
    ) {
      throw new Error(`Invalid template path ${path}`)
    }
    if (!lstatSync(path).isFile()) throw new Error(`Not a regular template file ${path}`)
    entries[`doctiny/${path}`] = readFileSync(path)
  }
  return zipSync(entries, { level: 5, mtime: new Date("2026-01-01T12:00:00Z") })
}

export function distribute(): Plugin {
  return {
    name: "doctiny-source",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split("?")[0]
        if (name === `/${archive}`) {
          res.setHeader("Content-Type", "application/zip")
          res.setHeader("Content-Disposition", `attachment; filename=${archive}`)
          res.end(templateArchive())
          return
        }
        for (const notice of notices) {
          if (name !== `/${notice}.txt`) continue
          res.setHeader("Content-Type", "text/plain; charset=utf-8")
          res.end(readFileSync(notice))
          return
        }
        next()
      })
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: archive, source: templateArchive() })
      for (const name of notices)
        this.emitFile({ type: "asset", fileName: `${name}.txt`, source: readFileSync(name) })
    },
  }
}
