import { useNavigate, useSearch } from "@tanstack/react-router"
import { Eye, SquareCode } from "lucide-react"
import { useRef, useState } from "react"
import type { Format } from "../documents/output"
import type { Reading } from "../documents/use-document"
import { animated, useBlobUrl } from "../ui/common"
import { Output } from "../ui/output"
import { PageNav, type Pages, PageView } from "./PageView"
import { Preview } from "./Preview"
import { Tip } from "./Toolbar"

const sourceLabel = { pdf: "PDF text", ocr: "OCR", mixed: "PDF text + OCR" }
type Side = "original" | "output"

export function Inspector({
  reading,
  format,
  setFormat,
}: {
  reading: Reading
  format: Format
  setFormat: (format: Format) => void
}) {
  const frame = useRef<HTMLDivElement>(null)
  const { page: number = 1 } = useSearch({ from: "/app" })
  const navigate = useNavigate({ from: "/app" })
  const [side, setSide] = useState<Side>("output")
  const [hover, setHover] = useState<number | null>(null)
  const [selected, select] = useState<number | null>(null)
  const [layout, setLayout] = useState(true)
  const [preview, setPreview] = useState(false)
  const index = Math.min(number, reading.pages.length) - 1
  const page = reading.pages[index]
  const url = useBlobUrl(reading.sources[index]?.preview)
  const active = hover ?? selected
  function show(region: number, direction: Side) {
    select(region)
    setSide(direction)
    if (direction === "original") setLayout(true)
    requestAnimationFrame(() => {
      const target = frame.current?.querySelector(
        `.${direction === "original" ? "paper" : "code-scroll"} [data-block="${region}"]`,
      )
      target?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: animated() ? "smooth" : "instant",
      })
    })
  }
  const navigation: Pages = {
    current: page.number,
    total: reading.progress.total,
    available: reading.pages.length,
    goto: (page) => {
      select(null)
      setHover(null)
      void navigate({
        search: (prev) => ({ ...prev, page }),
        replace: true,
        resetScroll: false,
      })
    },
  }
  const wordCount = page.blocks.reduce(
    (n, b) => n + (b.kind === "figure" ? 0 : b.text.split(/\s+/u).filter(Boolean).length),
    0,
  )
  return (
    <div className="inspector" data-side={side} ref={frame}>
      <div className="switch-side">
        <fieldset aria-label="Document view">
          <button
            type="button"
            aria-pressed={side === "original"}
            onClick={() => setSide("original")}
          >
            Original
          </button>
          <button type="button" aria-pressed={side === "output"} onClick={() => setSide("output")}>
            Output
          </button>
        </fieldset>
        <PageNav {...navigation} />
      </div>
      <PageView
        url={url}
        page={page}
        navigation={navigation}
        layout={layout}
        toggleLayout={() => setLayout(!layout)}
        selection={{ active, activate: setHover, select: (i) => show(i, "output") }}
      />
      <div className="result">
        <Output
          page={page}
          format={format}
          setFormat={(value) => {
            setFormat(value)
            setPreview(false)
          }}
          key={page.number}
          selection={{ active, activate: setHover, select: (i) => show(i, "original") }}
          aside={
            format === "markdown" ? (
              <Tip label={preview ? "Show Markdown" : "Preview Markdown"}>
                <button
                  aria-label="Preview Markdown"
                  aria-pressed={preview}
                  className="icon-button preview-button"
                  type="button"
                  onClick={() => setPreview(!preview)}
                >
                  {preview ? <SquareCode size={17} /> : <Eye size={17} />}
                </button>
              </Tip>
            ) : null
          }
        >
          {preview && format === "markdown" ? <Preview page={page} url={url} /> : undefined}
        </Output>
        <div className="result-foot">
          <span>
            {wordCount} {wordCount === 1 ? "word" : "words"} · {page.blocks.length}{" "}
            {page.blocks.length === 1 ? "block" : "blocks"}
          </span>
          <span>
            {sourceLabel[page.source]}
            {page.rotation !== 0 && ` · ${Math.round(page.rotation * 10) / 10}°`}
          </span>
        </div>
      </div>
    </div>
  )
}
