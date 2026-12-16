import init, { LiteParse, OcriaNano } from "@llamaindex/liteparse-wasm"
import wasm from "@llamaindex/liteparse-wasm/liteparse_wasm_bg.wasm?url"
import { binary } from "../ocr/binary"

export type NanoMessage =
  | { type: "ready" }
  | { type: "page"; number: number }
  | { type: "result"; pages: string[] }
  | { type: "error"; message: string }

function send(response: NanoMessage) {
  self.postMessage(response)
}

async function prepare() {
  await init({ module_or_path: await binary(wasm) })
  // LiteParse 2.24.0 pins SHA-256 and size for every file of this revision.
  // This phase knows the model location but has no access to the input file.
  const weights = await OcriaNano.fromUrl({
    baseUrl: "https://huggingface.co/llamaindex/OCRia-nano/resolve/v1.5.1",
    verify: true,
    layout: true,
  })
  // Inference is a separate phase. Nothing else may be fetched by this
  // worker after the parent transfers the document.
  self.fetch = () => Promise.reject(new Error("Network disabled during document evaluation."))
  const parser = LiteParse.withOcriaNano(
    {
      ocrEnabled: true,
      outputFormat: "markdown",
      imageMode: "off",
      extractLinks: false,
      keepHeadersFooters: false,
      onOcrPage: (page) => send({ type: "page", number: page.pageNum }),
    },
    weights,
  )
  self.onmessage = async (event: MessageEvent<ArrayBuffer>) => {
    try {
      const result = await parser.parse(new Uint8Array(event.data))
      if (result.pageErrors.length || result.pages.length !== result.totalPages)
        throw new Error("OCRia-nano could not read every page.")
      send({ type: "result", pages: result.pages.map((p) => p.markdown) })
    } catch (e) {
      send({
        type: "error",
        message: e instanceof Error ? e.message : "OCRia-nano could not read this document.",
      })
    } finally {
      parser.free()
      weights.free()
    }
  }
  send({ type: "ready" })
}

void prepare().catch(() =>
  send({
    type: "error",
    message: "Couldn’t load the OCRia-nano models. Check access to Hugging Face, then try again.",
  }),
)
