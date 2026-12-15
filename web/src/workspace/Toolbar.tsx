import { Menu } from "@base-ui/react/menu"
import { Tooltip } from "@base-ui/react/tooltip"
import {
  Braces,
  ChevronDown,
  Download,
  FileImage,
  FileText,
  LetterText,
  RefreshCw,
  X,
} from "lucide-react"
import { type ReactElement, useState } from "react"
import { toast } from "sonner"
import { exportDocument, hasFigures, saveFile } from "../documents/export"
import { extensions, type Format, formatNames, formats } from "../documents/output"
import { type Reading, stages } from "../documents/use-document"

const icons = { markdown: FileText, json: Braces, text: LetterText }

export function Tip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side="bottom" sideOffset={6} className="floating">
          <Tooltip.Popup className="tooltip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

function Export({ name, reading }: { name: string; reading: Reading }) {
  const [preparing, setPreparing] = useState(false)
  const figures = hasFigures(reading.pages)
  async function download(format: Format) {
    setPreparing(true)
    try {
      saveFile(await exportDocument(name, reading.pages, reading.sources, format))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export this file.")
    } finally {
      setPreparing(false)
    }
  }
  return (
    <Menu.Root>
      <Menu.Trigger className="tool-button dark export" disabled={!reading.complete || preparing}>
        {preparing ? <span className="spinner" /> : <Download size={16} />} Export{" "}
        <ChevronDown size={14} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={7} className="floating">
          <Menu.Popup className="export-options" aria-label="Export document">
            <Menu.Group>
              <Menu.GroupLabel className="export-title">
                Download{" "}
                {reading.pages.length > 1 ? `all ${reading.pages.length} pages` : "document"}
              </Menu.GroupLabel>
              {formats.map((format) => {
                const Icon = icons[format]
                const zip = format === "markdown" && figures
                return (
                  <Menu.Item
                    key={format}
                    className="export-choice"
                    onClick={() => void download(format)}
                  >
                    <Icon size={17} />
                    {zip ? "Markdown + images" : formatNames[format]}
                    <small>.{zip ? "zip" : extensions[format]}</small>
                  </Menu.Item>
                )
              })}
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function duration(ms: number) {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
}

function fileStatus(reading: Reading) {
  const { progress, bytes, elapsed, cancelled, busy, error } = reading
  if (cancelled) return "Processing cancelled"
  if (error) return "Couldn't read file"
  if (busy) {
    return (
      stages[progress.stage] +
      (progress.total > 1 ? ` · ${progress.current} / ${progress.total}` : "…")
    )
  }
  return `${progress.total} ${progress.total === 1 ? "page" : "pages"} · ${fileSize(bytes)} · ${duration(elapsed)}`
}

export function Toolbar({
  name,
  reading,
  close,
}: {
  name: string
  reading: Reading
  close: () => void
}) {
  const pdf = name.toLowerCase().endsWith(".pdf")
  const Icon = pdf ? FileText : FileImage
  return (
    <header className="file-toolbar">
      <span className="file-type">
        <Icon size={21} />
      </span>
      <div className="file-name">
        <h1 title={name}>{name}</h1>
        <span role="status">{fileStatus(reading)}</span>
      </div>
      <div className="file-actions">
        {reading.busy ? (
          <button type="button" className="tool-button cancel" onClick={reading.cancel}>
            Cancel
          </button>
        ) : (
          <Tip label="Run again">
            <button
              type="button"
              className="icon-button"
              onClick={reading.restart}
              aria-label="Run again"
            >
              <RefreshCw size={17} />
            </button>
          </Tip>
        )}
        <Export name={name} reading={reading} />
        <Tip label="Close document">
          <button type="button" className="icon-button" onClick={close} aria-label="Close document">
            <X size={18} />
          </button>
        </Tip>
      </div>
    </header>
  )
}
