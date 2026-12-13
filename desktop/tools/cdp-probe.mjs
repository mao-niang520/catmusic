const port = process.argv[2] ?? '9223'
const expression = process.argv[3] ?? 'document.body.innerText.slice(0,400)'

const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
const page = list.find((item) => item.type === 'page')
if (!page) throw new Error('no page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let id = 0
const pending = new Map()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message)
    pending.delete(message.id)
  }
})
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve)
  ws.addEventListener('error', reject)
})
function send(method, params = {}) {
  const messageId = ++id
  ws.send(JSON.stringify({ id: messageId, method, params }))
  return new Promise((resolve) => pending.set(messageId, resolve))
}
const result = await send('Runtime.evaluate', {
  expression,
  returnByValue: true,
  awaitPromise: true
})
console.log(JSON.stringify(result.result?.result?.value ?? result, null, 2))
ws.close()
