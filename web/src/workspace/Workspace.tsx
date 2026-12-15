import { Drawer } from "@base-ui/react/drawer"
import { Tooltip } from "@base-ui/react/tooltip"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { ArrowUpRight, FileUp, PanelLeft, Plus, X } from "lucide-react"
import { useState } from "react"
import { suiteIds } from "../compare/suites"
import type { Format } from "../documents/output"
import { type Sample, type Source, sampleById, samples, sourceName } from "../documents/samples"
import { sourceKey, useDocument } from "../documents/use-document"
import { defaults, type Settings } from "../ocr/document"
import { project } from "../project"
import { Brand, PageStatus } from "../ui/common"
import { useFiles } from "../ui/files"
import { Inspector } from "./Inspector"
import { Sidebar } from "./Sidebar"
import { Toolbar } from "./Toolbar"
import "@fontsource-variable/ibm-plex-sans"
import "./workspace.css"
import "./inspector.css"

function Reader({
  source,
  settings,
  close,
  format,
  setFormat,
}: {
  source: Source
  settings: Settings
  close: () => void
  format: Format
  setFormat: (format: Format) => void
}) {
  const reading = useDocument(source, settings)
  const { choose } = useFiles()
  return (
    <>
      <Toolbar name={sourceName(source)} reading={reading} close={close} />
      {reading.error || reading.cancelled || !reading.pages.length ? (
        <div className="reading-state">
          <PageStatus reading={reading} canCancel={false} />
          {(reading.error || reading.cancelled) && (
            <button type="button" className="tool-button dark" onClick={choose}>
              <FileUp size={16} />
              Open another file
            </button>
          )}
        </div>
      ) : (
        <Inspector reading={reading} format={format} setFormat={setFormat} />
      )}
    </>
  )
}

function Empty({ example }: { example: () => void }) {
  const { choose } = useFiles()
  return (
    <div className="empty-reader">
      <FileUp size={38} />
      <h1>Open a document</h1>
      <p>Drop a PDF, PNG, JPEG, or WebP here.</p>
      <div>
        <button type="button" className="tool-button dark" onClick={choose}>
          Choose a file
        </button>
        <button type="button" className="tool-button" onClick={example}>
          Try an example
        </button>
      </div>
      <p>Up to 50 MB and 40 pages</p>
    </div>
  )
}

export function Workspace() {
  const { choose, clear, current } = useFiles()
  const { sample, format: searchFormat, page } = useSearch({ from: "/app" })
  const navigate = useNavigate({ from: "/app" })
  const [drawer, setDrawer] = useState(false)
  const [empty, setEmpty] = useState(false)
  const [settings, setSettings] = useState<Settings>(defaults)
  const format = searchFormat ?? "markdown"
  const source: Source | null = sample
    ? { kind: "sample", sample: sampleById(sample) }
    : (current ?? (empty ? null : { kind: "sample", sample: samples[0] }))
  const suite =
    source?.kind === "sample" ? suiteIds.find((id) => id === source.sample.id) : undefined

  function pick(item: Sample) {
    setDrawer(false)
    setEmpty(false)
    clear()
    void navigate({
      to: "/app",
      search: { sample: item.id, format: searchFormat },
      replace: true,
      resetScroll: false,
    })
  }
  function close() {
    clear()
    setEmpty(true)
    void navigate({ to: "/app", search: {}, replace: true, resetScroll: false })
  }
  function setFormat(value: Format) {
    void navigate({
      to: "/app",
      search: { sample, format: value, page },
      replace: true,
      resetScroll: false,
    })
  }
  function update(name: keyof Settings, value: boolean) {
    setSettings((previous) => ({ ...previous, [name]: value }))
  }
  const options = { settings, update, source, onPick: pick }
  return (
    <Tooltip.Provider delay={420} closeDelay={70}>
      <div className="workspace">
        <header className="work-head">
          <Drawer.Root open={drawer} onOpenChange={setDrawer} swipeDirection="left">
            <Drawer.Trigger className="icon-button sidebar-trigger" aria-label="Files and settings">
              <PanelLeft size={20} />
            </Drawer.Trigger>
            <Drawer.Portal>
              <Drawer.Backdrop className="backdrop" />
              <Drawer.Viewport className="drawer-viewport">
                <Drawer.Popup className="drawer">
                  <div className="drawer-top">
                    <Drawer.Title>Files and settings</Drawer.Title>
                    <Drawer.Close className="icon-button" aria-label="Close sidebar">
                      <X size={19} />
                    </Drawer.Close>
                  </div>
                  <Drawer.Content className="drawer-scroll">
                    <Sidebar {...options} onOpen={() => setDrawer(false)} />
                  </Drawer.Content>
                </Drawer.Popup>
              </Drawer.Viewport>
            </Drawer.Portal>
          </Drawer.Root>
          <Brand />
          <div className="work-links">
            <span className="on-device">On device</span>
            <Link
              to="/compare"
              search={
                source?.kind === "file"
                  ? { local: true, page }
                  : { sample: suite, page: suite ? page : undefined }
              }
            >
              Compare
            </Link>
            <Link to="/" hash="process">
              How it works
            </Link>
            <a href={project.repository} target="_blank" rel="noreferrer">
              GitHub <ArrowUpRight size={14} />
            </a>
            <button type="button" className="tool-button compact-open" onClick={choose}>
              <Plus size={16} />
              Open file
            </button>
          </div>
        </header>
        <aside className="side-rail" aria-label="Files and settings">
          <Sidebar {...options} />
        </aside>
        <main className="work-sheet">
          {source ? (
            <Reader
              source={source}
              key={`${sourceKey(source)}-${settings.autoRotate}-${settings.forceOcr}`}
              settings={settings}
              close={close}
              format={format}
              setFormat={setFormat}
            />
          ) : (
            <Empty example={() => pick(samples[0])} />
          )}
        </main>
      </div>
    </Tooltip.Provider>
  )
}
