import { Switch } from "@base-ui/react/switch"
import { ArrowUpRight, Check, FileUp } from "lucide-react"
import { useId } from "react"
import { type Sample, type Source, samples } from "../documents/samples"
import type { Settings } from "../ocr/document"
import { project } from "../project"
import { useFiles } from "../ui/files"

interface SidebarProps {
  settings: Settings
  update: (name: keyof Settings, value: boolean) => void
  source: Source | null
  onPick: (sample: Sample) => void
  onOpen?: () => void
}

const options = [
  ["autoRotate", "Auto-rotate", "Straighten scanned pages"],
  ["forceOcr", "Force OCR", "Ignore selectable PDF text"],
  ["keepMargins", "Headers and footers", "Keep page labels and numbers"],
  ["includeFigures", "Extract figures", "Include embedded PDF images"],
] as const

export function Sidebar({ settings, update, source, onPick, onOpen }: SidebarProps) {
  const group = useId()
  const { choose } = useFiles()
  return (
    <div className="sidebar">
      <button
        type="button"
        className="drop-target"
        onClick={() => {
          onOpen?.()
          choose()
        }}
      >
        <FileUp size={24} />
        <strong>Open a file</strong>
        <span>or drop a PDF or image here</span>
      </button>
      <section>
        <h2>Examples</h2>
        <div className="file-list">
          {samples.map((item) => {
            const active = source?.kind === "sample" && item.id === source.sample.id
            return (
              <button
                type="button"
                key={item.id}
                className="sample-row"
                aria-pressed={active}
                onClick={() => onPick(item)}
              >
                <img src={`./samples/${item.id}.webp`} width={31} height={40} alt="" />
                <span>
                  <strong>{item.label}</strong>
                  <small>
                    {item.type} · {item.pages} {item.pages === 1 ? "page" : "pages"}
                  </small>
                </span>
                {active && <Check size={16} />}
              </button>
            )
          })}
        </div>
      </section>
      <section className="settings">
        <h2>Settings</h2>
        {options.map(([name, label, description]) => (
          <label className="setting" key={name} htmlFor={group + name} title={description}>
            <span>{label}</span>
            <Switch.Root
              className="switch"
              id={group + name}
              aria-label={label}
              checked={settings[name]}
              onCheckedChange={(value) => update(name, value)}
            >
              <Switch.Thumb className="switch-thumb" />
            </Switch.Root>
          </label>
        ))}
      </section>
      <div className="model-link">
        <a href={project.model} target="_blank" rel="noreferrer">
          <svg aria-hidden="true" viewBox="0 0 26 26" width="24" height="24" fill="currentColor">
            <rect x="1" y="2" width="6" height="22" rx="2" />
            <rect x="10" y="2" width="6" height="10" rx="2" />
            <rect x="10" y="15" width="6" height="9" rx="2" />
            <rect x="19" y="2" width="6" height="22" rx="2" />
          </svg>
          <span>
            <strong>Indra Tiny</strong>
            <small>Datalab · 975 KB</small>
          </span>
          <ArrowUpRight size={16} />
        </a>
      </div>
    </div>
  )
}
