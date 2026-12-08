import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

let model: Promise<InferenceSession> | undefined

// Share only the model. Each uninterrupted stretch of audio has its own LSTM state.
export async function loadSilero() {
  env.wasm.numThreads = 1
  env.wasm.wasmPaths = { wasm: new URL(wasm, location.href).href }
  model ??= InferenceSession.create(import.meta.env.BASE_URL + 'vad/silero_vad.onnx', {
    executionProviders: ['wasm'],
  }).catch(error => { model = undefined; throw error })
  const session = await model
  return () => {
    let state: Tensor = new Tensor('float32', new Float32Array(256), [2, 1, 128])
    const rate = new Tensor('int64', BigInt64Array.of(16000n), [])
    const samples = new Float32Array(576)
    return async (frame: Float32Array) => {
      samples.set(frame, 64)
      const input = new Tensor('float32', samples, [1, 576])
      const result = await session.run({ input, state, sr: rate })
      samples.copyWithin(0, 512)
      state = result.stateN
      return Number(result.output.data[0])
    }
  }
}
