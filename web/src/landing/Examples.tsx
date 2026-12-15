import { Link } from "@tanstack/react-router"
import { ArrowUpRight, Download } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { useEffect, useRef, useState } from "react"
import type { Format } from "../documents/output"
import { type Sample, sampleById } from "../documents/samples"
import { useDocument } from "../documents/use-document"
import { defaults } from "../ocr/document"
import { animated, PageStatus } from "../ui/common"
import { Output } from "../ui/output"

const examples: Partial<Record<Sample["id"], string>> = {
  report: "Report",
  norway: "Norway",
  papers: "Papers",
}
const samples: Sample[] = [
  sampleById("report"),
  sampleById("norway"),
  sampleById("papers"),
  sampleById("invoice"),
]
function Stack({ current, pick }: { current: Sample; pick: (sample: Sample) => void }) {
  const reduced = useReducedMotion()
  const index = samples.indexOf(current)
  const next = (direction: number) =>
    pick(samples[(index + direction + samples.length) % samples.length])
  return (
    <div className="stack" aria-hidden="true">
      {samples.map((sample, i) => {
        const depth = (i - index + samples.length) % samples.length
        if (depth > 2) return null
        const front = depth === 0
        return (
          <div className="sheet-position" key={sample.id} data-depth={depth}>
            <motion.img
              src={`./samples/${sample.id}.webp`}
              loading="lazy"
              alt=""
              draggable={false}
              width={918}
              height={1188}
              drag={front && !reduced ? "x" : false}
              dragSnapToOrigin
              dragMomentum={false}
              dragTransition={{ bounceDamping: 24, bounceStiffness: 400 }}
              onDragEnd={(event, info) => {
                if (!front || !animated()) return
                const distance =
                  (event.target instanceof HTMLElement ? event.target.clientWidth : 300) * 0.42
                if (Math.abs(info.velocity.x) > 500) next(info.velocity.x < 0 ? 1 : -1)
                else if (Math.abs(info.offset.x) > distance) next(info.offset.x < 0 ? 1 : -1)
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

// Each selected document owns its cancellation and retry state. Format
// lives one level higher so changing samples keeps the selected tab.
function DemoResult({
  current,
  enabled,
  format,
  setFormat,
}: {
  current: Sample
  enabled: boolean
  format: Format
  setFormat: (value: Format) => void
}) {
  const reading = useDocument({ kind: "sample", sample: current }, defaults, enabled)
  const page = reading.pages[0]
  return (
    <div className="demo-result" data-ui>
      <Output className="demo-output" format={format} setFormat={setFormat} page={page}>
        {(!page || reading.error || reading.cancelled) && enabled ? (
          <PageStatus reading={reading} />
        ) : undefined}
      </Output>
      <div className="demo-controls">
        <span aria-live="polite">
          {page ? `Page 1 of ${current.pages} · ${page.blocks.length} blocks` : ""}
        </span>
        <Link className="pill" to="/app" search={{ sample: current.id, format }}>
          Explore in app <ArrowUpRight size={18} />
        </Link>
      </div>
    </div>
  )
}

export function Examples({
  current,
  pick,
  started,
}: {
  current: Sample
  pick: (sample: Sample) => void
  started: boolean
}) {
  const section = useRef<HTMLElement>(null)
  const [near, setNear] = useState(false)
  const [format, setFormat] = useState<Format>("markdown")
  const enabled = started || near
  useEffect(() => {
    const node = section.current
    if (!node || near) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: "0px", threshold: 0.08 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [near])
  return (
    <section
      aria-labelledby="examples-title"
      className="examples"
      id="examples"
      ref={section}
      tabIndex={-1}
    >
      <div className="landing-width">
        <div className="section-heading">
          <h2 id="examples-title">
            Take it for a spin<span className="dot">.</span>
          </h2>
          <fieldset className="sample-options" aria-label="Sample documents">
            {samples.map((sample) => (
              <button
                key={sample.id}
                type="button"
                aria-pressed={current.id === sample.id}
                onClick={() => pick(sample)}
              >
                {examples[sample.id] ?? sample.label}
              </button>
            ))}
          </fieldset>
        </div>
        <div className="demo">
          <div className="demo-source">
            <Stack current={current} pick={pick} />
            <a
              href={`./samples/${current.filename}`}
              download
              className="sample-download"
              aria-label={`Download ${current.filename}`}
            >
              <Download size={16} />
              {current.filename}
            </a>
          </div>
          <DemoResult
            key={current.id}
            current={current}
            enabled={enabled}
            format={format}
            setFormat={setFormat}
          />
        </div>
      </div>
    </section>
  )
}
