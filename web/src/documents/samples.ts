export const samples = [
  {
    id: "report",
    filename: "alpine-lakes.pdf",
    title: "Alpine Lake Survey",
    label: "Field report",
    type: "PDF",
    pages: 3,
    description: "Headings, a photograph, and a table from a three-page PDF.",
  },
  {
    id: "invoice",
    filename: "studio-invoice.png",
    title: "Birch Studio",
    label: "Invoice",
    type: "PNG",
    pages: 1,
    description: "A scanned invoice with quantities and line items.",
  },
  {
    id: "letter",
    filename: "rotated-letter.jpg",
    title: "Summit Press",
    label: "Letter",
    type: "JPG",
    pages: 1,
    description: "A sideways photograph of a printed letter.",
  },
] as const

export type Sample = (typeof samples)[number]
export type SampleId = Sample["id"]
export type Source = { kind: "sample"; sample: Sample } | { kind: "file"; file: File; id: number }

export function sampleById(id: SampleId) {
  return samples.find((sample) => sample.id === id) ?? samples[0]
}

export function sourceName(source: Source) {
  return source.kind === "sample" ? source.sample.filename : source.file.name
}

export async function getFile(source: Source, signal: AbortSignal) {
  if (source.kind === "file") return source.file
  const { filename } = source.sample
  const response = await fetch(`./samples/${filename}`, { signal })
  if (!response.ok)
    throw new Error("The example couldn’t be loaded. Try again or open your own file.")
  const blob = await response.blob()
  return new File([blob], filename, { type: blob.type })
}
