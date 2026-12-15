import { Link } from "@tanstack/react-router"
import { Check, Copy, RefreshCw } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { type Reading, stages } from "../documents/use-document"

export function Mark() {
  return (
    <svg aria-hidden="true" className="mark" viewBox="0 0 34 34" fill="currentColor">
      <path d="M1 26V1h17l3 3H4v25zm5 4V6h17l3 3H9v24zm5 3V11h16l6 6v16z" />
    </svg>
  )
}

export function Brand() {
  return (
    <Link to="/" className="brand" aria-label="DocTiny home">
      <Mark />
      DocTiny
    </Link>
  )
}

export function animated() {
  return (
    document.documentElement.dataset.input !== "keys" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

export function CopyButton({
  text,
  label = "Copy page",
  showLabel = false,
}: {
  text: string
  label?: string
  showLabel?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  function confirm() {
    clearTimeout(timer.current)
    setCopied(true)
    timer.current = window.setTimeout(() => setCopied(false), 1800)
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      confirm()
    } catch {
      // Browsers on plain HTTP may not expose navigator.clipboard.
      const buffer = document.createElement("textarea")
      const active = document.activeElement
      buffer.value = text
      buffer.className = "sr-only"
      document.body.append(buffer)
      try {
        buffer.select()
        if (!document.execCommand("copy")) throw new Error()
        confirm()
      } catch {
        toast.error("Copy is unavailable here. Select the text or download it.")
      } finally {
        buffer.remove()
        if (active instanceof HTMLElement) active.focus({ preventScroll: true })
      }
    }
  }
  return (
    <button
      type="button"
      className="icon-button copy-button"
      data-copied={copied}
      disabled={!text}
      title={copied ? "Copied" : label}
      aria-label={label}
      onClick={copy}
    >
      <span className="copy-glyph">
        <Copy size={16} />
        <Check size={17} />
      </span>
      {showLabel && <span>{copied ? "Copied" : "Copy"}</span>}
      <span className="sr-only" role="status">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </button>
  )
}

export function PageStatus({
  reading,
  canCancel = true,
}: {
  reading: Reading
  canCancel?: boolean
}) {
  const { progress, error, cancelled } = reading
  const title = error
    ? "Unable to read this file"
    : cancelled
      ? "Processing cancelled"
      : stages[progress.stage]
  return (
    <div className="page-status">
      <span role="status">
        {reading.busy && <span className="spinner" />}
        <strong>{title}</strong>
        {error ? (
          <span>{error.message}</span>
        ) : (
          reading.busy &&
          progress.total > 0 && (
            <span>
              Page {progress.current} of {progress.total}
            </span>
          )
        )}
      </span>
      {error || cancelled ? (
        <button className="subtle-button" type="button" onClick={reading.restart}>
          <RefreshCw size={15} />
          Try again
        </button>
      ) : (
        reading.busy &&
        canCancel && (
          <button className="subtle-button" type="button" onClick={reading.cancel}>
            Cancel
          </button>
        )
      )}
    </div>
  )
}

export function useBlobUrl(blob: Blob | undefined) {
  const [current, setCurrent] = useState<{ url: string; blob: Blob }>()
  useEffect(() => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    setCurrent({ url, blob })
    return () => URL.revokeObjectURL(url)
  }, [blob])
  return current?.blob === blob ? current?.url : undefined
}
