import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Files,
  FileUp,
  RotateCcw,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { z } from "zod"
import { baseName, saveFile } from "../documents/export"
import { getFile, type Source, sampleById, sourceName } from "../documents/samples"
import { project } from "../project"
import { Brand, useBlobUrl } from "../ui/common"
import { useFiles } from "../ui/files"
import { Method, RunDialog, Zoom } from "./Dialogs"
import { Results } from "./Results"
import { type Comparison, compare, type Evaluated, engines, maxPages } from "./run"
import { cases, type SuiteId, suiteIds, thumbnail } from "./suites"
import "@fontsource-variable/ibm-plex-sans"
import "./compare.css"

async function snapshot(id: SuiteId, signal: AbortSignal) {
  const response = await fetch(`./evaluations/${id}.json`, { signal })
  if (!response.ok) throw new Error("Saved run unavailable.")
  const output = z.array(z.string()).length(cases[id].length)
  return z
    .object({
      engines: z.object({ indra: z.literal(engines.indra), nano: z.literal(engines.nano) }),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      indra: output,
      nano: output,
    })
    .parse(await response.json())
}

function useEvaluation(source: Source) {
  const active = useRef<AbortController | null>(null)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [run, setRun] = useState<Evaluated>()
  useEffect(() => () => active.current?.abort(), [])
  async function start() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setError("")
    setMessage("Preparing document")
    try {
      const file = await getFile(source, controller.signal)
      const data = await compare(file, controller.signal, setMessage)
      if (!controller.signal.aborted) setRun(data)
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "Couldn’t evaluate this file.")
    } finally {
      if (active.current === controller) {
        active.current = null
        setMessage("")
      }
    }
  }
  function cancel() {
    active.current?.abort()
    active.current = null
    setMessage("")
    setError("Evaluation stopped.")
  }
  return { run, message, error, start, cancel, reset: () => setRun(undefined) }
}

function saveResults(name: string, result: Comparison) {
  const data = `${JSON.stringify(result, null, 2)}\n`
  saveFile(new File([data], `${baseName(name)}-comparison.json`, { type: "application/json" }))
}

function ComparisonBody({ id, source }: { id: SuiteId; source: Source }) {
  const { choose, clear } = useFiles()
  const navigate = useNavigate({ from: "/compare" })
  const own = source.kind === "file"
  const { run, message, error, start, cancel, reset } = useEvaluation(source)
  const saved = useQuery({
    queryKey: ["evaluation", id],
    queryFn: ({ signal }) => snapshot(id, signal),
    enabled: !own,
  })
  const { page = 1 } = useSearch({ from: "/compare" })
  const result = run?.result ?? (own ? undefined : saved.data)
  const pageCount = own ? (result?.indra.length ?? 0) : cases[id].length
  const index = Math.min(page, pageCount || 1) - 1
  function setIndex(next: number) {
    void navigate({
      search: (prev) => ({ ...prev, page: next + 1 }),
      replace: true,
      resetScroll: false,
    })
  }
  const title = sourceName(source)
  const blob = useBlobUrl(run?.previews[index])
  const challenge = own ? undefined : cases[id][index]
  const image = own ? blob : thumbnail(id, index + 1)
  function pick(next: SuiteId) {
    if (own) clear()
    void navigate({ to: "/compare", search: { sample: next }, resetScroll: false, replace: true })
  }
  return (
    <>
      <div className="compare-intro">
        <div>
          <h1>
            Compare readers<span>.</span>
          </h1>
          <p>See how Indra Tiny and OCRia-nano-1.5 read the same pages.</p>
        </div>
        <div className="eval-actions">
          <button className="subtle-button" type="button" onClick={choose}>
            <FileUp size={17} />
            Test a file
          </button>
          {message ? (
            <button className="pill dark" type="button" onClick={cancel}>
              <X size={17} />
              Stop
            </button>
          ) : (
            <RunDialog start={start} label={run ? "Run again" : "Run both"} />
          )}
        </div>
      </div>
      <nav className="eval-sets" aria-label="Evaluation documents">
        {suiteIds.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={!own && id === key}
            onClick={() => pick(key)}
          >
            <img width="24" height="30" src={thumbnail(key, 1)} alt="" />
            <span>{sampleById(key).label}</span>
            <small>{cases[key].length} pages</small>
          </button>
        ))}
        {own && (
          <button type="button" aria-pressed="true" onClick={() => pick(id)}>
            <span>Close my file</span>
            <X size={15} />
          </button>
        )}
      </nav>
      {message && (
        <div className="eval-message" role="status">
          <span className="spinner" />
          {message}
        </div>
      )}
      {error && (
        <div className="eval-message" role="status">
          {error} {result && !run ? "Showing the saved run." : ""}
        </div>
      )}
      {own && !run ? (
        <div className="own-compare">
          <Files size={42} />
          <h2>{title}</h2>
          <p>
            Run both readers to compare Markdown side by side. Use a PDF with up to {maxPages} pages
            or one PNG, JPEG, or WebP. Your file stays here.
          </p>
          <button type="button" className="subtle-button" onClick={() => pick(id)}>
            Close file
          </button>
        </div>
      ) : (
        <div className="eval-split">
          <section className="eval-source" aria-label="Source document">
            <div className="eval-source-head">
              <div>
                <h2>{challenge?.title ?? title}</h2>
                <p>{challenge?.origin ?? "Local file"}</p>
              </div>
              <div className="eval-pages">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Previous page"
                  disabled={!index}
                  onClick={() => setIndex(index - 1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <span aria-live="polite">
                  <span className="sr-only">Page </span>
                  {index + 1} / {pageCount}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Next page"
                  disabled={index + 1 >= pageCount}
                  onClick={() => setIndex(index + 1)}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>
            <div className="eval-sheet">
              {image && <Zoom title={challenge?.title ?? title} url={image} />}
            </div>
            <div className="eval-source-links">
              {own ? (
                <span>Local document</span>
              ) : (
                <a className="eval-text-link" href={`./samples/${title}`} download>
                  <Download size={15} />
                  {title}
                </a>
              )}
              <Link
                className="eval-text-link"
                to="/app"
                search={{ sample: own ? undefined : id, page: index + 1 }}
              >
                Open in reader <ArrowUpRight size={16} />
              </Link>
            </div>
          </section>
          {result ? (
            <Results
              result={result}
              pages={own ? undefined : cases[id]}
              index={index}
              select={setIndex}
              live={!!run}
            />
          ) : (
            <div className="eval-placeholder" role="status">
              {saved.isError ? (
                <>
                  <span>Saved comparison unavailable.</span>
                  <button
                    className="subtle-button"
                    type="button"
                    onClick={() => void saved.refetch()}
                  >
                    Retry
                  </button>
                </>
              ) : (
                <>
                  <span className="spinner" />
                  Loading saved results
                </>
              )}
            </div>
          )}
        </div>
      )}
      {result && (
        <div className="eval-under">
          <p>
            {own
              ? "Compare the extracted text with the original. Custom files have no answer key."
              : run
                ? "This run was computed on your device."
                : "Saved Chromium run. These checks apply only to the selected documents."}
          </p>
          {run && !own && (
            <button type="button" className="eval-text-link" onClick={reset}>
              <RotateCcw size={15} />
              Saved run
            </button>
          )}
          <button
            className="eval-text-link"
            type="button"
            onClick={() => saveResults(title, result)}
          >
            <Download size={15} />
            Results JSON
          </button>
        </div>
      )}
    </>
  )
}

export function Compare() {
  const { sample, local } = useSearch({ from: "/compare" })
  const { current } = useFiles()
  const id = sample ?? "norway"
  const localFile = local && current
  const source: Source = localFile || { kind: "sample", sample: sampleById(id) }
  return (
    <div className="compare">
      <header className="compare-header compare-width">
        <Brand />
        <nav>
          <Method />
          <Link to="/app" search={{}} className="subtle-button">
            Open app <ArrowUpRight size={16} />
          </Link>
        </nav>
      </header>
      <main className="compare-width">
        <ComparisonBody id={id} source={source} key={source.kind === "file" ? source.id : id} />
      </main>
      <footer className="compare-width eval-footer">
        <span>
          Powered by{" "}
          <a href={project.model} target="_blank" rel="noreferrer">
            Datalab Indra Tiny
          </a>{" "}
          and{" "}
          <a href={project.nano} target="_blank" rel="noreferrer">
            LlamaIndex OCRia-nano
          </a>
          .
        </span>
        <a href="./notices/OCRia-nano.txt" target="_blank" rel="noreferrer">
          Model license
        </a>
        <a
          href={`${project.repository}/blob/main/docs/sources.md`}
          target="_blank"
          rel="noreferrer"
        >
          Document sources
        </a>
      </footer>
    </div>
  )
}
