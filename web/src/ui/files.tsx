import { useNavigate, useRouter } from "@tanstack/react-router"
import { FileUp } from "lucide-react"
import {
  createContext,
  type PropsWithChildren,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { toast } from "sonner"
import type { Source } from "../documents/samples"
import { accept } from "../ocr/read"

type LocalFile = Extract<Source, { kind: "file" }>
interface FileActions {
  choose: () => void
  current: LocalFile | null
  clear: () => void
}

const Files = createContext<FileActions | null>(null)

export function useFiles() {
  const value = use(Files)
  if (!value) throw new Error("File controls require the document provider.")
  return value
}

export function FileProvider({ children }: PropsWithChildren) {
  const navigate = useNavigate()
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const sequence = useRef(0)
  const [current, setCurrent] = useState<LocalFile | null>(null)
  const [dropping, setDropping] = useState(false)
  const choose = useCallback(() => input.current?.click(), [])
  const clear = useCallback(() => setCurrent(null), [])
  const value = useMemo(() => ({ choose, current, clear }), [choose, current, clear])
  const open = useCallback(
    (files: FileList | null) => {
      if (!files?.length) return
      if (files.length > 1) {
        toast.error("Open one PDF or image at a time.")
        return
      }
      setCurrent({ kind: "file", file: files[0], id: ++sequence.current })
      if (router.state.location.pathname === "/compare")
        void navigate({
          to: "/compare",
          search: { local: true },
          replace: true,
          resetScroll: false,
        })
      else void navigate({ to: "/app", search: {} })
    },
    [navigate, router],
  )

  useEffect(() => {
    function key(event: KeyboardEvent) {
      document.documentElement.dataset.input = "keys"
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "o" &&
        !event.altKey &&
        !event.shiftKey
      ) {
        event.preventDefault()
        choose()
      }
      if (event.key === "Escape") setDropping(false)
    }
    function pointer() {
      document.documentElement.dataset.input = "pointer"
    }
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files")
    function over(event: DragEvent) {
      if (!hasFiles(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"
      setDropping(true)
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) setDropping(false)
    }
    function drop(event: DragEvent) {
      setDropping(false)
      if (!hasFiles(event)) return
      event.preventDefault()
      open(event.dataTransfer?.files ?? null)
    }
    window.addEventListener("keydown", key, true)
    window.addEventListener("pointerdown", pointer, true)
    window.addEventListener("dragover", over)
    window.addEventListener("dragleave", leave)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("pointerdown", pointer, true)
      window.removeEventListener("dragover", over)
      window.removeEventListener("dragleave", leave)
      window.removeEventListener("drop", drop)
    }
  }, [open, choose])

  return (
    <Files value={value}>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        aria-label="Open document"
        onChange={(event) => {
          open(event.currentTarget.files)
          event.currentTarget.value = ""
        }}
      />
      {children}
      {dropping && (
        <div className="drop-veil" role="status">
          <FileUp size={40} />
          Drop to open on this device
        </div>
      )}
    </Files>
  )
}
