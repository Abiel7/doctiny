/** Dev assets and responses decoded by the HTTP server can already be plain bytes. */
export async function binary(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load OCR asset (HTTP ${response.status}).`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
