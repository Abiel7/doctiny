import { Dialog } from "@base-ui/react/dialog"
import { Link } from "@tanstack/react-router"
import { ArrowDown, ArrowUpRight, CloudOff, FileUp, Menu, X } from "lucide-react"
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react"
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react"
import { project } from "../project"
import { animated, Brand } from "../ui/common"
import { useFiles } from "../ui/files"

const sections = [
  ["examples", "Examples"],
  ["process", "How it works"],
  ["faq", "FAQ"],
]

export function scrollToSection(id: string) {
  const section = document.getElementById(id)
  if (!section) return
  section.focus({ preventScroll: true })
  section.scrollIntoView({ behavior: animated() ? "smooth" : "instant" })
}

function Navigation({ close }: { close?: () => void }) {
  return (
    <nav aria-label="Main">
      {sections.map(([id, label]) => (
        <a
          href={`#/#${id}`}
          key={id}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            event.preventDefault()
            close?.()
            scrollToSection(id)
          }}
        >
          {label}
        </a>
      ))}
      <Link to="/compare" search={{}} onClick={close}>
        Compare
      </Link>
    </nav>
  )
}

function Header() {
  const [open, setOpen] = useState(false)
  return (
    <header className="masthead landing-width">
      <Brand />
      <Navigation />
      <div className="header-actions">
        <a className="source-link" href={project.repository} target="_blank" rel="noreferrer">
          GitHub <ArrowUpRight size={16} />
        </a>
        <Link className="pill dark" to="/app" search={{}}>
          Open app <ArrowUpRight size={18} />
        </Link>
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger className="menu-trigger icon-button" aria-label="Open menu">
            <Menu />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Backdrop className="backdrop" />
            <Dialog.Popup className="nav-sheet" finalFocus={false}>
              <Dialog.Title className="sr-only">Site menu</Dialog.Title>
              <Dialog.Close className="icon-button" aria-label="Close menu">
                <X />
              </Dialog.Close>
              <Navigation close={() => setOpen(false)} />
              <a href={project.repository} target="_blank" rel="noreferrer">
                GitHub <ArrowUpRight size={22} />
              </a>
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </header>
  )
}

function Hint() {
  // A handwritten annotation, positioned relative to the physical button.
  return (
    <svg
      viewBox="0 0 169 146"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.65"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M118 73C157 47 121 22 103 36S130 64 140 47C155 21 106 -1 12 7M28 18L10 7l21-5" />
      <g transform="translate(46 101) rotate(-10)" strokeWidth="3">
        <path d="M0 8Q13 4 34 5M18 7Q14 21 14 33M23 22Q25 18 25 16L24 32Q30 16 36 18M40 17C34 34 42 38 51 17C50 27 45 51 35 50Q24 46 50 32L57 27" />
        <path d="M68 19L66 33Q69 20 75 18Q79 16 76 30Q86 10 86 21Q81 40 95 27C117 9 92 14 94 28Q95 41 111 25M118 6L114 24M113 31L112 33" />
      </g>
    </svg>
  )
}

const spring = { duration: 0.5, bounce: 0.2 }

function useScan(onStart: () => void) {
  const video = useRef<HTMLVideoElement>(null)
  const [scanning, setScanning] = useState(false)
  const [playing, setPlaying] = useState(false)
  const motionOff = useReducedMotion()
  const timer = useRef<number | undefined>(undefined)
  const active = useRef(false)
  const stop = useCallback((showResults: boolean) => {
    if (!active.current) return
    active.current = false
    clearTimeout(timer.current)
    video.current?.pause()
    setPlaying(false)
    setScanning(false)
    if (showResults) scrollToSection("examples")
  }, [])
  useEffect(() => {
    if (!scanning) return
    const y = window.scrollY
    const scroll = () => {
      if (Math.abs(window.scrollY - y) > 48) stop(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop(false)
    }
    window.addEventListener("scroll", scroll, { passive: true })
    window.addEventListener("keydown", key)
    return () => {
      window.removeEventListener("scroll", scroll)
      window.removeEventListener("keydown", key)
      clearTimeout(timer.current)
    }
  }, [scanning, stop])
  useEffect(() => {
    if (motionOff) stop(true)
  }, [motionOff, stop])
  function warm() {
    const player = video.current
    if (animated() && player && !player.getAttribute("src")) player.src = "./studio/feed.webm"
  }
  function scan() {
    if (active.current) return stop(true)
    onStart()
    const player = video.current
    if (!animated() || !player?.canPlayType('video/webm; codecs="vp9"'))
      return scrollToSection("examples")
    setScanning(true)
    active.current = true
    warm()
    player.currentTime = 0
    timer.current = window.setTimeout(() => stop(true), 900)
    void player.play().catch(() => stop(true))
  }

  function ready() {
    if (!active.current || !video.current) return
    // Some decoders handle VP9 but discard the alpha channel. Keep the
    // transparent poster on those browsers rather than show a black matte.
    const canvas = document.createElement("canvas")
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext("2d")
    ctx?.drawImage(video.current, 0, 0, 1, 1, 0, 0, 1, 1)
    if (ctx?.getImageData(0, 0, 1, 1).data[3] === 255) return stop(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => stop(true), 3000)
    setPlaying(true)
  }
  return {
    scan,
    scanning,
    playing,
    warm,
    videoProps: {
      ref: video,
      onPlaying: ready,
      onEnded: () => stop(true),
      onError: () => stop(true),
    },
  }
}

export function Hero({ onStart }: { onStart: () => void }) {
  const { choose } = useFiles()
  const { scan, warm, scanning, playing, videoProps } = useScan(onStart)
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const followX = useSpring(x, spring)
  const followY = useSpring(y, spring)
  function follow(event: PointerEvent<HTMLButtonElement>) {
    if (!animated() || !matchMedia("(hover: hover) and (pointer: fine)").matches) return
    const rect = event.currentTarget.getBoundingClientRect()
    x.set((event.clientX - rect.x - rect.width / 2) * 0.085)
    y.set((event.clientY - rect.y - rect.height / 2) * 0.085)
  }
  return (
    <div className="hero">
      <Header />
      <div className="hero-main landing-width">
        <div className="hero-message">
          <h1>
            <span className="line-mask">
              <span>Paper in.</span>
            </span>{" "}
            <span className="line-mask">
              <span>
                Data out<span className="dot">.</span>
              </span>
            </span>
          </h1>
          <div className="hero-support">
            <p>
              Turn PDFs and images into Markdown, JSON, or plain text. Right in your browser,
              powered by{" "}
              <a href={project.model} target="_blank" rel="noreferrer">
                Indra Tiny
              </a>
              .
            </p>
            <div className="hero-actions">
              <button type="button" className="pill orange" onClick={choose}>
                <FileUp size={21} />
                Open a file
              </button>
              <button
                type="button"
                className="pill demo-button"
                onPointerEnter={warm}
                onClick={scan}
              >
                <span className="demo-label">
                  <span aria-hidden="true">Try a sample</span>
                  <span>{scanning ? "See results" : "Try a sample"}</span>
                </span>{" "}
                <ArrowDown size={19} />
              </button>
            </div>
            <span className="local-note">
              <CloudOff size={17} />
              Your files never leave your device.
            </span>
          </div>
        </div>
        <div className="machine" data-playing={playing} data-scanning={scanning}>
          <div className="machine-art">
            <img
              className="machine-still"
              src="./studio/scanner.webp"
              alt="DocTiny scanner turning an illustrated Alpine Lake Survey into Markdown."
              width="1800"
              height="1800"
              fetchPriority="high"
              draggable={false}
            />
            <video
              className="machine-feed"
              poster="./studio/scanner.webp"
              muted
              playsInline
              tabIndex={-1}
              aria-hidden="true"
              disablePictureInPicture
              {...videoProps}
            />
          </div>
          <button
            className="scan-key"
            onPointerEnter={warm}
            onPointerMove={follow}
            onPointerLeave={() => {
              x.set(0)
              y.set(0)
            }}
            type="button"
            aria-label={scanning ? "Show results now" : "Scan the alpine report"}
            onClick={scan}
          >
            <motion.span className="scan-tip" style={{ x: followX, y: followY }}>
              <Hint />
            </motion.span>
          </button>
        </div>
      </div>
    </div>
  )
}
