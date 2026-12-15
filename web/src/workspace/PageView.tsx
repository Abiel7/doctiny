import { ChevronLeft, ChevronRight, Focus, Scan, ZoomIn, ZoomOut } from "lucide-react"
import { useState } from "react"
import type { Page } from "../ocr/document"
import type { Selection } from "../ui/output"
import { Tip } from "./Toolbar"

export interface Pages {
  current: number
  total: number
  available: number
  goto: (page: number) => void
}

export function PageNav({ current, total, available, goto }: Pages) {
  return (
    <div className="page-nav">
      <button
        type="button"
        className="icon-button"
        aria-label="Previous page"
        disabled={current <= 1}
        onClick={() => goto(current - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span>
        <span className="sr-only">Page </span>
        {current} <span>/</span> {total}
      </span>
      <button
        type="button"
        className="icon-button"
        aria-label="Next page"
        disabled={current >= available}
        onClick={() => goto(current + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  )
}

function Regions({ page, selection }: { page: Page; selection: Selection }) {
  return page.blocks.map(({ kind, box: [x1, y1, x2, y2] }, index) => {
    const active = selection.active === index
    return (
      <button
        key={`${kind}-${x1}-${y1}`}
        type="button"
        className="region"
        data-kind={kind}
        data-block={index}
        data-active={active}
        aria-label={`Show ${kind} ${index + 1} in output`}
        style={{
          left: `${(x1 / page.width) * 100}%`,
          top: `${(y1 / page.height) * 100}%`,
          width: `${((x2 - x1) / page.width) * 100}%`,
          height: `${((y2 - y1) / page.height) * 100}%`,
        }}
        onFocus={() => selection.activate(index)}
        onBlur={() => selection.activate(null)}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") selection.activate(index)
        }}
        onPointerLeave={() => selection.activate(null)}
        onClick={() => selection.select(index)}
      >
        <span className="region-label">
          {index + 1}
          {active && <span>{kind}</span>}
        </span>
      </button>
    )
  })
}

export function PageView({
  url,
  page,
  navigation,
  selection,
  layout,
  toggleLayout,
}: {
  url: string | undefined
  page: Page
  navigation: Pages
  selection: Selection
  layout: boolean
  toggleLayout: () => void
}) {
  const [zoom, setZoom] = useState(100)
  const fit = `min(100cqw - 56px, (100cqh - 52px) * ${page.width / page.height})`
  return (
    <div className="original">
      <div className="original-bar">
        <h2>Original</h2>
        <button
          type="button"
          className="tool-button layout-button"
          aria-pressed={layout}
          onClick={toggleLayout}
        >
          <Scan size={16} /> Layout
        </button>
      </div>
      <div className="canvas-scroll" key={page.number}>
        <div className="page-centering">
          <div
            className="paper"
            style={{
              width: `calc(${fit} * ${zoom / 100})`,
              aspectRatio: `${page.width} / ${page.height}`,
            }}
          >
            {url && (
              <img
                src={url}
                width={page.width}
                height={page.height}
                alt={`Page ${page.number} of the original document`}
                draggable={false}
              />
            )}
            {layout && <Regions page={page} selection={selection} />}
          </div>
        </div>
      </div>
      <div className="original-foot">
        <PageNav {...navigation} />
        <div className="zoom">
          <Tip label="Zoom out">
            <button
              type="button"
              className="icon-button"
              disabled={zoom <= 50}
              aria-label="Zoom out"
              onClick={() => setZoom(zoom - 25)}
            >
              <ZoomOut size={16} />
            </button>
          </Tip>
          <span>{zoom}%</span>
          <Tip label="Zoom in">
            <button
              type="button"
              className="icon-button"
              disabled={zoom >= 300}
              aria-label="Zoom in"
              onClick={() => setZoom(zoom + 25)}
            >
              <ZoomIn size={16} />
            </button>
          </Tip>
          <Tip label="Fit page">
            <button
              type="button"
              className="icon-button fit-page"
              aria-label="Fit page"
              onClick={() => setZoom(100)}
            >
              <Focus size={16} />
            </button>
          </Tip>
        </div>
      </div>
    </div>
  )
}
