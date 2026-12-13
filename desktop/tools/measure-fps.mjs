const endpoint = `http://127.0.0.1:${process.env.CDP_PORT ?? '9333'}/json`
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function findPage() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const pages = await (await fetch(endpoint)).json()
      const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      // Electron is still starting.
    }
    await sleep(250)
  }
  throw new Error('no debuggable page')
}

const page = await findPage()
const socket = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 1
const pending = new Map()

socket.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(message.error.message))
    else resolve(message.result)
  }
})

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true })
  socket.addEventListener('error', reject, { once: true })
})

function call(method, params = {}) {
  const id = nextId++
  socket.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

const expression = `(async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const frames = [];
  let running = true;
  let handle = 0;
  const tick = (t) => {
    frames.push(t);
    if (running) handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);
  const routes = ['#/', '#/songs', '#/albums', '#/online', '#/settings', '#/'];
  for (const route of routes) {
    location.hash = route;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await sleep(620);
  }
  running = false;
  cancelAnimationFrame(handle);
  const deltas = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
  const span = frames[frames.length - 1] - frames[0];
  return {
    frames: frames.length,
    seconds: Number((span / 1000).toFixed(2)),
    avgFps: Number(((frames.length - 1) / (span / 1000)).toFixed(1)),
    medianFrameMs: Number(deltas[Math.floor(deltas.length / 2)].toFixed(2)),
    p95FrameMs: Number(deltas[Math.floor(deltas.length * 0.95)].toFixed(2)),
    slowFrames: deltas.filter((value) => value > 34).length
  };
})()`

const result = await call('Runtime.evaluate', {
  expression,
  awaitPromise: true,
  returnByValue: true
})

console.log(JSON.stringify(result.result?.value ?? result, null, 2))
socket.close()
