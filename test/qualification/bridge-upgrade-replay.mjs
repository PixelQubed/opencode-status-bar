// The argument is an archived v1.1.1 source checkout. All files used below are synthetic.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createClaudeBridge } from '../../src/cli-host.ts'
import { BRIDGE_FILE, BRIDGE_SCRIPT, claudeBridgeScript, parseBridge } from '../../src/core/cli.ts'

const release = process.argv[2]
if (!release) throw new Error('Supply an archived v1.1.1 source checkout')
const { claudeBridgeScript: legacyWriter } = await import(pathToFileURL(join(resolve(release), 'src/core/cli.ts')).href)
const sha = value => createHash('sha256').update(value).digest('hex')
const root = await mkdtemp(join(tmpdir(), 'status-bar-bridge-upgrade-'))

try {
  const state = join(root, 'opencode-status-bar')
  const file = join(state, BRIDGE_SCRIPT)
  const fixtureSettings = join(root, 'fake-settings.json')
  const settings = Buffer.from(JSON.stringify({ statusLine: { command: `node "${file.replace(/\\/g, '/')}"` } }))
  const original = legacyWriter()
  assert.equal(sha(original), '75653286718bf85f7850dd8f2f9b9b69fa28f9cd959ece31c58cedeb6a41fccd')
  await mkdir(state)
  await writeFile(file, original)
  await writeFile(fixtureSettings, settings)
  const sample = JSON.stringify({ v: 1, at: Date.now(), rate_limits: { five_hour: { used_percentage: 12 } } })
  await writeFile(join(state, BRIDGE_FILE), sample)
  const bridge = createClaudeBridge(() => state)
  assert.equal((await bridge.inspect()).diagnostics.writer, 'legacy')
  assert.equal(await readFile(file, 'utf8'), original)
  assert.equal(await bridge.prepare(), JSON.parse(settings.toString()).statusLine.command)
  assert.equal((await bridge.inspect()).diagnostics.writer, 'current')
  assert.equal(await readFile(file, 'utf8'), claudeBridgeScript())
  assert.deepEqual(await readFile(fixtureSettings), settings)
  assert.equal(await bridge.read(), sample)
  assert.equal(parseBridge(sample).format, 'legacy')
  const before = (await stat(file)).mtimeMs
  await bridge.prepare()
  assert.equal((await stat(file)).mtimeMs, before)
  console.log(JSON.stringify({ approvedLegacySha256: sha(original), readOnlyInspection: true, explicitUpgrade: true, fixtureSettingsUnchanged: true, previousSampleUnchanged: true, idempotent: true }))
} finally {
  await rm(root, { recursive: true, force: true })
}
