import { Tabs } from "@base-ui/react/tabs"
import { Check, ChevronRight, Columns2, ListChecks, Minus, Rows3 } from "lucide-react"
import { useMemo, useState } from "react"
import { CopyButton } from "../ui/common"
import { type Check as Assertion, evaluate, expected } from "./checks"
import type { Comparison, Engine } from "./run"
import type { Challenge } from "./suites"

const labels = { indra: "Indra Tiny", nano: "OCRia-nano-1.5" }
const models = ["indra", "nano"] as const

export function grade(result: Comparison, pages: Challenge[]) {
  return pages.map(({ checks }, i) => ({
    indra: evaluate(result.indra[i], checks),
    nano: evaluate(result.nano[i], checks),
  }))
}
type Scores = ReturnType<typeof grade>
const count = (values: boolean[]) => values.filter(Boolean).length

function Model({ id }: { id: Engine }) {
  return (
    <span className="engine-name" data-engine={id}>
      {labels[id]}
    </span>
  )
}

function Metric({ id, values }: { id: Engine; values: boolean[] }) {
  const n = count(values)
  return (
    <div className="eval-metric" data-engine={id}>
      <div>
        <Model id={id} />
        <span className="metric-value">
          {n}
          <small> / {values.length}</small>
        </span>
      </div>
      <div className="score-track" aria-hidden="true">
        <span style={{ width: `${(100 * n) / values.length}%` }} />
      </div>
    </div>
  )
}

function Verdict({ pass }: { pass: boolean }) {
  return (
    <span className="verdict" data-passed={pass}>
      {pass ? <Check aria-hidden="true" size={16} /> : <Minus aria-hidden="true" size={16} />}
      <span className="sr-only">{pass ? "Passed" : "Missed"}</span>
    </span>
  )
}
function Checks({ items, scores }: { items: Assertion[]; scores: Scores[number] }) {
  return (
    <div className="checks-wrap">
      <table className="checks-grid">
        <thead>
          <tr>
            <th scope="col">Page checks</th>
            {models.map((m) => (
              <th scope="col" key={m}>
                <Metric id={m} values={scores[m]} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => (
            <tr key={item.label}>
              <th scope="row">
                <span>{item.label}</span>
                <small>{expected(item)}</small>
              </th>
              {models.map((m) => (
                <td key={m}>
                  <Verdict pass={scores[m][i]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="eval-legend">
        <Verdict pass /> Passed <Verdict pass={false} /> Missed
      </div>
    </div>
  )
}

function Summary({
  pages,
  scores,
  go,
}: {
  pages: Challenge[]
  scores: Scores
  go: (index: number) => void
}) {
  return (
    <div className="breakdown">
      <div className="score-totals">
        {models.map((m) => (
          <Metric key={m} id={m} values={scores.flatMap((score) => score[m])} />
        ))}
      </div>
      <p>Checks passed across {pages.length} pages. Choose a page to inspect its results.</p>
      <div className="page-grades">
        {pages.map((p, i) => (
          <button key={p.title} type="button" onClick={() => go(i)}>
            <span className="page-index">{i + 1}</span>
            <span>
              {p.title}
              <small>{p.scan ? "Image-only scan" : "PDF text layer"}</small>
            </span>
            <span className="grade-bars">
              {models.map((m) => {
                const value = count(scores[i][m])
                return (
                  <span key={m} data-engine={m}>
                    <span className="sr-only">{labels[m]}</span>
                    <span className="score-track" aria-hidden="true">
                      <span style={{ width: `${(100 * value) / p.checks.length}%` }} />
                    </span>
                    {value}/{p.checks.length}
                  </span>
                )
              })}
            </span>
            <ChevronRight size={17} />
          </button>
        ))}
      </div>
    </div>
  )
}

function Transcripts({ result, index }: { result: Comparison; index: number }) {
  return (
    <div className="transcripts">
      {models.map((m) => (
        <section key={m} aria-label={labels[m]}>
          <header>
            <Model id={m} />
            <CopyButton label={`Copy ${labels[m]} Markdown`} text={result[m][index]} />
          </header>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: each scrollable transcript needs keyboard access. */}
          <pre tabIndex={0}>{result[m][index] || "No text returned."}</pre>
        </section>
      ))}
    </div>
  )
}

export function Results({
  result,
  index,
  pages,
  select,
  live,
}: {
  result: Comparison
  index: number
  pages?: Challenge[]
  select: (index: number) => void
  live: boolean
}) {
  const [view, setView] = useState(pages ? "checks" : "markdown")
  const scores = useMemo(() => (pages ? grade(result, pages) : []), [result, pages])
  return (
    <Tabs.Root className="eval-results" value={view} onValueChange={setView}>
      <div className="eval-view-bar">
        <Tabs.List className="eval-views" aria-label="Comparison view">
          {pages && (
            <Tabs.Tab value="checks">
              <ListChecks size={17} />
              Checks
            </Tabs.Tab>
          )}
          <Tabs.Tab value="markdown">
            <Columns2 size={16} />
            Markdown
          </Tabs.Tab>
          {pages && (
            <Tabs.Tab value="overview">
              <Rows3 size={15} />
              All pages
            </Tabs.Tab>
          )}
        </Tabs.List>
        <small className="run-status" data-live={live}>
          {live ? "Your run" : "Saved run"}
        </small>
      </div>
      {pages && (
        <Tabs.Panel value="checks">
          <Checks items={pages[index].checks} scores={scores[index]} />
        </Tabs.Panel>
      )}
      <Tabs.Panel value="markdown">
        <Transcripts key={index} result={result} index={index} />
      </Tabs.Panel>
      {pages && (
        <Tabs.Panel value="overview">
          <Summary
            pages={pages}
            scores={scores}
            go={(next) => {
              select(next)
              setView("checks")
            }}
          />
        </Tabs.Panel>
      )}
    </Tabs.Root>
  )
}
