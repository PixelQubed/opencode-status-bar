// Copies what the layout harness needs from the locally installed OpenCode Desktop into .qualification/harness/host:
// the renderer's main stylesheet with the fonts it references, and the app's icon artwork as JSON. Read-only on the
// install; nothing is written outside the git-ignored .qualification folder. The copied files are the app's own and
// stay local (never committed or published).
import { mkdirSync, openSync, readSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const out = join(root, ".qualification", "harness", "host")
// The Windows per-user install by default; OPENCODE_ASAR names another (Linux, macOS, a portable copy).
const asarPath = process.env.OPENCODE_ASAR ?? join(process.env.LOCALAPPDATA ?? "", "Programs", "ai.opencode.desktop", "resources", "app.asar")

const fd = openSync(asarPath, "r")
const head = Buffer.alloc(16)
readSync(fd, head, 0, 16, 0)
const headerSize = head.readUInt32LE(4)
const json = Buffer.alloc(head.readUInt32LE(12))
readSync(fd, json, 0, json.length, 16)
const header = JSON.parse(json.toString("utf8"))
const base = 8 + headerSize
const files = new Map()
const walk = (node, path) => {
  for (const [name, child] of Object.entries(node.files ?? {})) {
    const p = path ? `${path}/${name}` : name
    if (child.files) walk(child, p)
    else files.set(p, child)
  }
}
walk(header, "")
const read = p => {
  const f = files.get(p)
  if (!f) throw new Error(`not in archive: ${p}`)
  const b = Buffer.alloc(f.size)
  readSync(fd, b, 0, f.size, base + Number(f.offset))
  return b
}

mkdirSync(join(out, "assets"), { recursive: true })
const html = read("out/renderer/index.html").toString("utf8")
const cssRel = /href="\.\/(assets\/main-[^"]+\.css)"/.exec(html)?.[1]
if (!cssRel) throw new Error("main stylesheet not found")
const css = read(`out/renderer/${cssRel}`).toString("utf8")
writeFileSync(join(out, "main.css"), css.replaceAll("url(../assets/", "url(./assets/").replaceAll("url(./", "url(./assets/").replaceAll("url(./assets/assets/", "url(./assets/"))
let fonts = 0
for (const m of css.matchAll(/url\((?:\.\.\/assets\/|\.\/)([^)"']+)\)/g)) {
  const p = posix.join("out/renderer/assets", m[1].split(/[?#]/)[0])
  if (!files.has(p)) continue
  writeFileSync(join(out, "assets", posix.basename(p)), read(p))
  fonts++
}

// The app's icon artwork: an object literal of `name:{viewBox:`…`,body:`…`}` in the renderer's main bundle, plus a
// table of aliases (`"bubble-5":`comment``). Read as text; nothing from the bundle is executed.
const jsRel = /src="\.\/(assets\/main-[^"]+\.js)"/.exec(html)?.[1]
const js = jsRel ? read(`out/renderer/${jsRel}`).toString("utf8") : ""
const icons = {}
for (const m of js.matchAll(/(?:"([\w-]+)"|\b([A-Za-z_]\w*)):\{viewBox:`([^`]+)`,body:`([^`]*)`\}/g)) icons[m[1] ?? m[2]] ??= { viewBox: m[3], body: m[4] }
const aliasBlock = /"graduation-cap":`[\w-]+`[^}]*\}/.exec(js)?.[0] ?? ""
const aliases = {}
for (const m of aliasBlock.matchAll(/(?:"([\w-]+)"|\b([A-Za-z_]\w*)):`([\w-]+)`/g)) aliases[m[1] ?? m[2]] = m[3]
writeFileSync(join(out, "icons.json"), JSON.stringify({ icons, aliases }))
console.log(JSON.stringify({ stylesheet: cssRel, fonts, icons: Object.keys(icons).length, aliases: Object.keys(aliases).length, out }))

