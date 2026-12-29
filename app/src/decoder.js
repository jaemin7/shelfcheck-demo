import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url'

let worker
let ready
let serial = 0
const pending = new Map()

function stop(error) {
  worker?.terminate()
  worker = ready = undefined
  for (const task of pending.values()) task.reject(error)
  pending.clear()
}

function send(payload, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++serial
    worker.postMessage({ id, ...payload }, transfer)
    pending.set(id, { resolve, reject })
  })
}

export async function warmup() {
  if (!ready) {
    worker = new Worker(new URL('./decoder.worker.js', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data: { id, result, error } }) => {
      const task = pending.get(id)
      pending.delete(id)
      if (error) task?.reject(new Error(error))
      else task?.resolve(result)
    }
    worker.onerror = worker.onmessageerror = () => stop(new Error('등록번호 인식기를 열 수 없습니다.'))
    ready = send({ wasmUrl: new URL(wasm, import.meta.url).href }).catch(error => {
      stop(error)
      throw error
    })
  }
  return ready
}

// Each call takes ownership of one freshly captured frame. No camera data leaves the device.
export async function decode(frame) {
  await warmup()
  return send({ frame }, [frame.data.buffer])
}
