import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url"
import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm"
import det from "../../../src/doctiny/weights/det.onnx?url"
import order from "../../../src/doctiny/weights/order.onnx?url"
import orient from "../../../src/doctiny/weights/orient.onnx?url"
import rec from "../../../src/doctiny/weights/rec.onnx?url"
import rel from "../../../src/doctiny/weights/tsr_rel.onnx?url"
import split from "../../../src/doctiny/weights/tsr_split.onnx?url"

env.wasm.wasmPaths = { wasm: new URL(wasm, import.meta.url).href }
env.wasm.numThreads = 1
env.wasm.proxy = false
env.logLevel = "error"

const models = { det, rec, orient, order, split, rel }
type Model = keyof typeof models
const sessions = new Map<Model, Promise<InferenceSession>>()

// The document worker owns the sessions. Terminating it releases the whole WASM heap.
export function load(model: Model) {
  const cached = sessions.get(model)
  if (cached) return cached
  const session = InferenceSession.create(models[model], { executionProviders: ["wasm"] })
  sessions.set(model, session)
  return session
}

export function float(data: Float32Array, ...shape: number[]) {
  return new Tensor("float32", data, shape)
}

export function integers(data: number[], ...shape: number[]) {
  return new Tensor("int64", BigInt64Array.from(data, BigInt), shape)
}

export function floats(tensor: Tensor) {
  const data = tensor.data
  if (!(data instanceof Float32Array)) throw new Error("Unexpected model output.")
  return data
}
