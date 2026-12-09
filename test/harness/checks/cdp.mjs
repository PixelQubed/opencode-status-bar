// A minimal Chrome DevTools Protocol driver: one page of a Chromium started with --remote-debugging-port. No
// dependency beyond Node 22 or later (fetch and WebSocket are built in).
import { writeFileSync } from "node:fs"

/** Connects to the first page of the Chromium listening on `port`, opening one if there is none. */
export async function connect(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  let target = list.find(t => t.type === "page")
  if (!target) target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json()
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)))
  let id = 0
  const pending = new Map()
  const listeners = []
  ws.onmessage = event => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    } else if (msg.method) for (const listen of listeners) listen(msg)
  }
  const send = (method, params = {}, ms = 30000) =>
    new Promise((resolve, reject) => {
      const n = ++id
      const timer = setTimeout(() => (pending.delete(n), reject(new Error(`CDP timeout: ${method}`))), ms)
      pending.set(n, { resolve: v => (clearTimeout(timer), resolve(v)), reject: e => (clearTimeout(timer), reject(e)) })
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  // A dialog never blocks a check.
  listeners.push(msg => {
    if (msg.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {})
  })
  const page = {
    send,
    async eval(expr) {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    },
    /** Emulated viewport; a scale of 0 keeps the browser's own device scale factor (a real one, from the launch flag). */
    async viewport(width, height = 900, scale = 1) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false })
    },
    async shot(path, clip) {
      const r = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })
      writeFileSync(path, Buffer.from(r.data, "base64"))
      return path
    },
    async goto(url) {
      await send("Page.navigate", { url })
      await page.waitFor("document.readyState === 'complete'", 30000)
    },
    async waitFor(expr, ms = 10000) {
      const end = Date.now() + ms
      while (Date.now() < end) {
        try {
          if (await page.eval(expr)) return true
        } catch {}
        await new Promise(r => setTimeout(r, 150))
      }
      throw new Error(`timeout waiting for ${expr}`)
    },
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    close: () => ws.close(),
  }
  await send("Page.enable")
  await send("Runtime.enable")
  await send("Network.setCacheDisabled", { cacheDisabled: true }).catch(() => {})
  // Timers and rendering keep running although nothing is on screen.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {})
  return page
}
