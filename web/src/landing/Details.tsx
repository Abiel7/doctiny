import { Accordion } from "@base-ui/react/accordion"
import { Link } from "@tanstack/react-router"
import {
  ArrowDownToLine,
  ArrowUp,
  ArrowUpRight,
  Download,
  FileScan,
  Layers3,
  Plus,
} from "lucide-react"
import { useState } from "react"
import { project } from "../project"
import { Mark } from "../ui/common"
import { scrollToSection } from "./Hero"
import "./details.css"

const steps = [
  {
    id: "input",
    title: "Read the page",
    icon: FileScan,
    content:
      "DocTiny checks a PDF for selectable text first. For scanned pages and photos, it finds text in the image and rotates sideways pages upright.",
  },
  {
    id: "chip",
    title: "Find the structure",
    icon: Layers3,
    content:
      "Indra Tiny uses six models to read text, put it in order, and rebuild tables. The weights total just 975 KB. The whole process runs on your device.",
  },
  {
    id: "output",
    title: "Export the result",
    icon: Download,
    content:
      "Select a block to see where it came from. Copy one page or export the whole file as Markdown, plain text, or JSON with coordinates.",
  },
]

const questions = [
  {
    question: "Where do my files go?",
    answer: (
      <>
        They stay in this tab. DocTiny has no upload endpoint, accounts, or analytics. If you choose
        to run both readers, the browser downloads OCRia-nano from Hugging Face before giving its
        worker your file. Close the tab to clear the document.
      </>
    ),
  },
  {
    question: "Which files can I open?",
    answer: (
      <>
        Open one PDF, PNG, JPEG, or WebP file at a time. The reader accepts up to 50 MiB, 40 PDF
        pages, and 48 megapixels per image. Comparisons accept up to six pages. For longer PDFs, use
        the Python command line.
      </>
    ),
  },
  {
    question: "What does Indra Tiny recognize?",
    answer: (
      <>
        The{" "}
        <a href={project.model} target="_blank" rel="noreferrer">
          Datalab model
        </a>{" "}
        works best with clear, printed Latin text. DocTiny can also read a PDF’s existing text
        layer. Check names, numbers, and complex tables against the original. Handwriting and
        equations can be unreliable.
      </>
    ),
  },
  {
    question: "Is there a command-line version?",
    answer: (
      <>
        Yes. Download and unzip the{" "}
        <a href={project.sourceZip} download>
          source code
        </a>
        , install{" "}
        <a href="https://docs.astral.sh/uv/" target="_blank" rel="noreferrer">
          uv
        </a>
        , then run <code>uv run doctiny report.pdf -o report.md</code> from the project directory.
        The Python reader uses the same bundled Indra Tiny weights.
      </>
    ),
  },
  {
    question: "Can I build my own version?",
    answer: (
      <>
        Yes. The template includes the React and TanStack frontend, the document worker, the Python
        package, and sample files. DocTiny and the Indra Tiny weights use the Apache 2.0 license.
        The optional OCRia-nano comparison uses a{" "}
        <a href="./notices/OCRia-nano.txt" target="_blank" rel="noreferrer">
          separate model license
        </a>
        .
      </>
    ),
  },
]

function Toggle() {
  return (
    <span className="fold-toggle" aria-hidden="true">
      <Plus size={23} />
    </span>
  )
}

function Process() {
  const [current, setCurrent] = useState("chip")
  return (
    <section
      className="process landing-width"
      id="process"
      tabIndex={-1}
      aria-labelledby="process-title"
    >
      <div className="process-copy">
        <h2 id="process-title">
          Under the hood<span className="dot">.</span>
        </h2>
        <Accordion.Root
          value={current ? [current] : []}
          onValueChange={(value) => setCurrent(value[0] ?? "")}
          className="steps"
        >
          {steps.map(({ id, title, icon: Icon, content }) => (
            <Accordion.Item value={id} key={id}>
              <Accordion.Header>
                <Accordion.Trigger className="fold-trigger">
                  <Icon size={26} />
                  {title}
                  <Toggle />
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Panel className="fold-content">
                <p>{content}</p>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion.Root>
      </div>
      <div className="process-art" aria-hidden="true">
        {steps.map(({ id }) => (
          <img
            key={id}
            data-shown={id === (current || "chip")}
            alt=""
            loading="lazy"
            width={1280}
            height={1280}
            src={`./studio/${id}.webp`}
          />
        ))}
      </div>
    </section>
  )
}

function FAQ() {
  return (
    <section className="questions" id="faq" tabIndex={-1} aria-labelledby="faq-title">
      <div className="landing-width faq-layout">
        <h2 id="faq-title">
          FAQ<span className="dot">.</span>
        </h2>
        <Accordion.Root className="faq-list" multiple>
          {questions.map(({ question, answer }) => (
            <Accordion.Item key={question}>
              <Accordion.Header>
                <Accordion.Trigger className="fold-trigger">
                  {question}
                  <Toggle />
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Panel className="fold-content">
                <p>{answer}</p>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion.Root>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="end">
      <div className="landing-width">
        <div className="end-actions">
          <Link to="/app" search={{}} className="pill dark">
            Open app <ArrowUpRight size={20} />
          </Link>
          <a className="end-link" href={project.sourceZip} download>
            Source code <ArrowDownToLine size={17} />
          </a>
          <button className="end-link" type="button" onClick={() => scrollToSection("top")}>
            Back to top <ArrowUp size={18} />
          </button>
        </div>
        <div className="end-brand" aria-hidden="true">
          <Mark />
          DocTiny
        </div>
        <div className="end-credits">
          <span>
            By{" "}
            <a href={project.profile} target="_blank" rel="noreferrer">
              {project.author}
            </a>
          </span>
          <a href={project.model} target="_blank" rel="noreferrer">
            Indra Tiny by Datalab <ArrowUpRight size={15} />
          </a>
          <a href="./LICENSE.txt">Apache 2.0</a>
        </div>
      </div>
    </footer>
  )
}

export function Details() {
  return (
    <>
      <Process />
      <FAQ />
      <Footer />
    </>
  )
}
