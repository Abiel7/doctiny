import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import type { RenderedPage, Settings, Stage } from "../ocr/document"
import { type Progress, readDocument } from "../ocr/read"
import { filtered } from "./output"
import { getFile, type Source } from "./samples"

export const stages: Record<Stage, string> = {
  opening: "Opening document",
  rendering: "Rendering page",
  loading: "Loading Indra Tiny",
  detecting: "Finding text",
  reading: "Reading lines",
  layout: "Mapping layout",
  tables: "Rebuilding tables",
}

interface Snapshot {
  pages: RenderedPage[]
  progress: Progress
  elapsed: number
  bytes: number
}

const start: Snapshot = {
  pages: [],
  progress: { stage: "opening", current: 1, total: 0 },
  elapsed: 0,
  bytes: 0,
}

export function sourceKey(source: Source) {
  return source.kind === "file" ? source.id : source.sample.id
}

export function useDocument(source: Source, settings: Settings, enabled = true) {
  const client = useQueryClient()
  const [cancelled, setCancelled] = useState(false)
  const key = [sourceKey(source), settings.autoRotate, settings.forceOcr]
  const queryKey = ["document", ...key]
  const streamKey = ["progress", ...key]
  // Progress and partial results are ephemeral. Completed examples may be
  // reused between routes, while the user's documents have no retention time.
  const stream = useQuery<Snapshot>({ queryKey: streamKey, queryFn: skipToken, gcTime: 0 })
  const query = useQuery({
    queryKey,
    enabled: enabled && !cancelled,
    gcTime: source.kind === "file" ? 0 : 180000,
    structuralSharing: false,
    queryFn: async ({ signal }) => {
      const t = performance.now()
      let snapshot = start
      function update(patch: Partial<Snapshot>) {
        signal.throwIfAborted()
        snapshot = { ...snapshot, ...patch, elapsed: Math.round(performance.now() - t) }
        client.setQueryData(streamKey, snapshot)
      }
      update({})
      const file = await getFile(source, signal)
      update({ bytes: file.size })
      await readDocument({
        file,
        settings,
        signal,
        onProgress: (progress) => update({ progress }),
        onPage: (page) => update({ pages: [...snapshot.pages, page] }),
      })
      return { ...snapshot, elapsed: Math.round(performance.now() - t) }
    },
  })
  const snapshot = query.isFetching ? (stream.data ?? start) : (query.data ?? stream.data ?? start)
  const pages = useMemo(
    () => snapshot.pages.map(({ page }) => filtered(page, settings)),
    [snapshot.pages, settings],
  )
  return {
    pages,
    sources: snapshot.pages,
    progress: snapshot.progress,
    elapsed: snapshot.elapsed,
    bytes: snapshot.bytes,
    cancelled,
    error: query.error,
    busy: query.isFetching,
    complete: query.isSuccess && !query.isFetching && !cancelled,
    cancel() {
      setCancelled(true)
      void client.cancelQueries({ queryKey, exact: true })
    },
    restart() {
      setCancelled(false)
      void query.refetch()
    },
  }
}
export type Reading = ReturnType<typeof useDocument>
