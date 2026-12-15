// Coordinates are in pixels on the upright page, with the origin at the top left.
export type Box = [left: number, top: number, right: number, bottom: number]
export interface Word {
  text: string
  box: Box
}
export interface Line extends Word {
  confidence: number | null
  words: Word[]
}

export const labels = [
  "paragraph",
  "heading",
  "header",
  "footer",
  "list",
  "table",
  "caption",
  "footnote",
  "contents",
  "form",
] as const
export type Label = (typeof labels)[number]

export interface Cell {
  row: number
  column: number
  rowSpan: number
  columnSpan: number
  text: string
}
export interface Table {
  preface?: string
  rows: number
  columns: number
  headerRows: number
  cells: Cell[]
}

interface Region {
  box: Box
  lines: Line[]
  text: string
}
export type Block = Region &
  (
    | { kind: "heading"; level: 1 | 2 }
    | { kind: "table"; table: Table }
    | { kind: "figure"; file: string }
    | { kind: Exclude<Label, "heading" | "table"> }
  )

export interface Page {
  number: number
  width: number
  height: number
  rotation: number
  source: "ocr" | "pdf" | "mixed"
  blocks: Block[]
  elapsedMs: number
}
export interface RenderedPage {
  page: Page
  preview: Blob
}
export interface Settings {
  autoRotate: boolean
  forceOcr: boolean
  keepMargins: boolean
  includeFigures: boolean
}
export const defaults: Settings = {
  autoRotate: true,
  forceOcr: false,
  keepMargins: false,
  includeFigures: true,
}

export type Stage =
  "opening" | "rendering" | "loading" | "detecting" | "reading" | "layout" | "tables"

export interface PageInput {
  bitmap: ImageBitmap
  number: number
  layer: Line[]
  figures: Box[]
  autoRotate: boolean
}
export type WorkerReply =
  | { kind: "page"; data: RenderedPage }
  | { kind: "progress"; stage: Stage }
  | { kind: "error"; message: string }
