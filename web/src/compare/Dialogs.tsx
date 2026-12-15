import { Dialog } from "@base-ui/react/dialog"
import { ArrowUpRight, Maximize2, Play, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { project } from "../project"

function Popup({
  children,
  title,
  wide = false,
}: {
  children: ReactNode
  title: string
  wide?: boolean
}) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className="backdrop" />
      <Dialog.Popup className="eval-dialog" data-wide={wide}>
        <header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close aria-label="Close dialog" className="icon-button">
            <X size={19} />
          </Dialog.Close>
        </header>
        {children}
      </Dialog.Popup>
    </Dialog.Portal>
  )
}

function Terms() {
  return (
    <p className="terms">
      Evaluation uses unmodified{" "}
      <a href={project.nano} target="_blank" rel="noreferrer">
        OCRia-nano-1.5 by LlamaIndex
      </a>{" "}
      under its{" "}
      <a href="./notices/OCRia-nano.txt" target="_blank" rel="noreferrer">
        separate model license
      </a>
      . Commercial and competing uses have restrictions.
    </p>
  )
}

export function Method() {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="eval-method">How we test</Dialog.Trigger>
      <Popup title="How we test">
        <Dialog.Description>
          Both readers receive the same document, including any embedded PDF text. Each runs locally
          in a separate browser worker.
        </Dialog.Description>
        <section>
          <h3>Two browser pipelines</h3>
          <p>
            DocTiny runs Datalab’s Indra Tiny v1. LiteParse 2.24.0 runs OCRia-nano-1.5 with
            LayoutNet and all four recognizers. Both omit running headers and image exports by
            default.
          </p>
          <h3>Eight checks per example page</h3>
          <p>
            We look for phrases, reading order, separate tables, and values in distinct cells of a
            row. We also check specific merged headers. Matching ignores case, repeated spaces and
            common markup.
          </p>
          <p>
            A miss means the output didn’t match that check. The scores describe these ten pages
            only. Review the Markdown for context. Files you provide have no reference answers.
          </p>
          <h3>Saved and live results</h3>
          <p>
            Saved results come from a Chromium run. Rerun any set on your device or download the raw
            results with the PDF’s SHA-256 checksum.
          </p>
          <Terms />
        </section>
        <a
          className="eval-text-link"
          href={`${project.repository}/blob/main/docs/evaluation.md`}
          target="_blank"
          rel="noreferrer"
        >
          Read the method and sources <ArrowUpRight size={16} />
        </a>
      </Popup>
    </Dialog.Root>
  )
}

export function RunDialog({ start, label = "Run both" }: { start: () => void; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="pill dark">
        <Play size={15} fill="currentColor" />
        {label}
      </Dialog.Trigger>
      <Popup title="Run both readers here">
        <Dialog.Description>
          Compare the same file using your CPU. The first run downloads about 55 MB of OCRia-nano
          weights from Hugging Face, plus the browser runtimes.
        </Dialog.Description>
        <section>
          <p>
            Your file stays on this device. The model loader checks every download before it
            receives the document. No account is needed.
          </p>
          <p>Allow up to a few minutes for complex pages. You can stop the run at any time.</p>
          <Terms />
        </section>
        <div className="dialog-actions">
          <Dialog.Close className="subtle-button">Cancel</Dialog.Close>
          <button
            type="button"
            className="pill orange"
            onClick={() => {
              setOpen(false)
              start()
            }}
          >
            Start evaluation
          </button>
        </div>
      </Popup>
    </Dialog.Root>
  )
}

export function Zoom({ url, title }: { url: string; title: string }) {
  return (
    <Dialog.Root>
      <Dialog.Trigger className="eval-zoom" aria-label="Enlarge original">
        <img src={url} alt={title} />
        <span>
          <Maximize2 size={17} />
        </span>
      </Dialog.Trigger>
      <Popup title={title} wide>
        <div className="zoom-paper">
          <img src={url} alt={title} />
        </div>
      </Popup>
    </Dialog.Root>
  )
}
