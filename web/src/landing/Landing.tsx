import { useEffect, useRef, useState } from "react"
import { type Sample, samples } from "../documents/samples"
import { animated } from "../ui/common"
import { Details } from "./Details"
import { Examples } from "./Examples"
import { Hero } from "./Hero"
import "./landing.css"
import "./examples.css"

export function Landing() {
  const landing = useRef<HTMLElement>(null)
  useEffect(() => {
    const root = landing.current
    if (!root || !animated() || !("IntersectionObserver" in window)) return
    // Content starts visible. Apply the entrance only on the first approach
    // from below, so restored scroll positions and deep links stay steady.
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        if (animated() && entry.boundingClientRect.top > 0) entry.target.classList.add("arrive")
      }
    })
    for (const part of root.querySelectorAll(
      ".section-heading h2, .sample-options, .demo-source, .demo-result, .process h2, .steps, .process-art, .faq-layout h2, .faq-list, .end-actions, .end-brand, .end-credits",
    )) {
      if (part.getBoundingClientRect().top >= window.innerHeight) observer.observe(part)
    }
    return () => observer.disconnect()
  }, [])
  const [example, setExample] = useState<Sample>()
  return (
    <main ref={landing} className="landing" id="top" tabIndex={-1}>
      <Hero onStart={() => setExample(samples[0])} />
      <Examples started={!!example} current={example ?? samples[0]} pick={setExample} />
      <Details />
    </main>
  )
}
