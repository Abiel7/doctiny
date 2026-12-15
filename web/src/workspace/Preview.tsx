import type { Block, Page, Table } from "../ocr/document"

// Keep currency, percentages and grouped digits together while allowing
// descriptions, legal references and footnotes to wrap within their column.
const amount = /^(?:kr\.?\s*|[$€£])?[(+−-]?\d[\d\s.\u2019,]*[)%]?$/iu

function TableView({ table }: { table: Table }) {
  const rows = Array.from({ length: table.rows }, (_, number) => ({
    number,
    cells: [] as Table["cells"],
  }))
  for (const cell of table.cells) rows[cell.row].cells.push(cell)
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard users need to scroll wide tables.
    <div className="table-wrap" tabIndex={0}>
      {table.preface && <p>{table.preface}</p>}
      <table>
        <tbody>
          {rows.map(({ number, cells }) => {
            const Cell = number < table.headerRows ? "th" : "td"
            return (
              <tr key={number}>
                {cells.map((cell) => (
                  <Cell
                    key={cell.column}
                    colSpan={cell.columnSpan}
                    rowSpan={cell.rowSpan}
                    data-amount={amount.test(cell.text) || undefined}
                  >
                    {cell.text}
                  </Cell>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Content({ block, page, url }: { block: Block; page: Page; url?: string }) {
  switch (block.kind) {
    case "heading":
      return block.level === 1 ? <h3>{block.text}</h3> : <h4>{block.text}</h4>
    case "table":
      return <TableView table={block.table} />
    case "caption":
      return (
        <p>
          <em>{block.text}</em>
        </p>
      )
    case "figure": {
      const [l, t, r, b] = block.box
      return (
        <figure style={{ aspectRatio: `${r - l} / ${b - t}` }}>
          {url && (
            <img
              alt={block.text}
              src={url}
              style={{
                left: `${(-l / (r - l)) * 100}%`,
                top: `${(-t / (b - t)) * 100}%`,
                width: `${(page.width / (r - l)) * 100}%`,
                height: `${(page.height / (b - t)) * 100}%`,
              }}
            />
          )}
        </figure>
      )
    }
    default:
      return <p>{block.text}</p>
  }
}

// Render only our document types. Recognized URLs, HTML, and image syntax
// are inert text and cannot trigger network requests.
export function Preview({ page, url }: { page: Page; url?: string }) {
  if (!page.blocks.length) return <p className="no-content">No readable text on this page.</p>
  return (
    <article className="page-preview">
      {page.blocks.map((block, i) => (
        <div key={`${block.kind}-${block.box.join("-")}`} data-block={i}>
          <Content page={page} block={block} url={url} />
        </div>
      ))}
    </article>
  )
}
