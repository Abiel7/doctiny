import { Tabs } from "@base-ui/react/tabs"
import { memo, type ReactNode, useMemo } from "react"
import { type Format, formatNames, formats, pageText, segments } from "../documents/output"
import type { Page } from "../ocr/document"
import { CopyButton } from "./common"
import "./output.css"

export interface Selection {
  active: number | null
  activate: (index: number | null) => void
  select: (index: number) => void
}

function colorJson(value: string) {
  // Limit syntax highlighting for densely typed pages. This is plain text,
  // even when the document happens to contain HTML or JavaScript.
  if (value.length > 22000) return value
  const lines = value.split("\n")
  let offset = 0
  return lines.map((line, i) => {
    const colon = line.indexOf('": ')
    offset += line.length + 1
    const head = colon === -1 ? "" : line.slice(0, colon + 1)
    const tail = line.slice(head.length)
    return (
      <span key={offset}>
        {head && <span className="token-key">{head}</span>}
        {tail}
        {i < lines.length - 1 ? "\n" : ""}
      </span>
    )
  })
}

const CodeBlock = memo(function CodeBlock({ text, json }: { text: string; json: boolean }) {
  return <code>{json ? colorJson(text) : text}</code>
})

export function CodeView({
  page,
  format,
  selection,
}: {
  page: Page
  format: Format
  selection?: Selection
}) {
  const parts = useMemo(() => segments(page, format), [page, format])
  const json = format === "json"
  if (!page.blocks.length && !json)
    return <p className="no-content">No readable text on this page.</p>
  return (
    <div className="code-view" data-format={format}>
      {parts.map(({ text, index }) => {
        const kind = page.blocks[index]?.kind
        const content = <CodeBlock json={json} text={text} />
        if (!selection || !kind)
          return (
            <div className="code-block" data-kind={kind} key={index}>
              {content}
            </div>
          )
        return (
          <button
            type="button"
            key={index}
            className="code-block"
            data-kind={kind}
            data-block={index}
            aria-description={`Show ${kind} ${index + 1} on the page`}
            data-active={index === selection.active}
            onFocus={() => selection.activate(index)}
            onBlur={() => selection.activate(null)}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") selection.activate(index)
            }}
            onPointerLeave={() => selection.activate(null)}
            onClick={() => {
              if (window.getSelection()?.isCollapsed !== false) selection.select(index)
            }}
          >
            {content}
          </button>
        )
      })}
    </div>
  )
}

export function Output({
  page,
  format,
  setFormat,
  selection,
  aside,
  className = "",
  children,
}: {
  page?: Page
  format: Format
  setFormat: (format: Format) => void
  selection?: Selection
  aside?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const text = useMemo(() => (page ? pageText(page, format) : ""), [page, format])
  return (
    <Tabs.Root
      className={`output ${className}`}
      value={format}
      onValueChange={(value) => {
        if (value === "markdown" || value === "json" || value === "text") setFormat(value)
      }}
    >
      <div className="output-bar">
        <Tabs.List className="formats" aria-label="Output format">
          {formats.map((id) => (
            <Tabs.Tab key={id} value={id}>
              {formatNames[id]}
            </Tabs.Tab>
          ))}
          <Tabs.Indicator className="formats-marker" />
        </Tabs.List>
        <div className="output-actions">
          {aside}
          <CopyButton text={text} label={`Copy page as ${formatNames[format]}`} />
        </div>
      </div>
      {formats.map((id) => (
        <Tabs.Panel className="code-scroll" key={id} value={id}>
          {id === format &&
            (children ?? (page && <CodeView page={page} format={format} selection={selection} />))}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  )
}
