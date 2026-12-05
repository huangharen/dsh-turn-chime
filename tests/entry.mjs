/**
 * Load this plugin into a real Cordis context, the way the profile loader does,
 * and prove the Host half actually comes up: no schema trap on the module, the
 * Connection channel registered, the RPC answers, and a finished Turn chimes.
 *
 * This is the check that would have caught a plain-object `Config` export (which
 * Cordis validates as a standard schema) and a missing `inject` (which leaves
 * `ctx.connection` undefined).
 *
 *   node tests/entry.mjs
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveInDsh } from './dsh-path.mjs'

const sandbox = await mkdtemp(join(tmpdir(), 'turn-chime-entry-'))
process.env.DSH_TURN_CHIME_PREFERENCE = join(sandbox, 'preference.json')
process.env.DSH_TURN_CHIME_DRY_RUN = '1'

const cordisUrl = resolveInDsh('node_modules/@deepseek-ai/cordis/lib/index.js')
if (cordisUrl === null) {
  console.log('skip - entry: no DeepSeek Harness installation found (set DSH_INSTALL_DIR)')
  process.exit(0)
}
const cordis = await import(cordisUrl)
const plugin = await import('../index.js')

/* Cordis treats a module's `Config` export as a standard schema and validates
 * the entry config through it, so a plain object there kills the entry. */
assert.equal('Config' in plugin, false, 'the module must not export a Config schema')
/* `connection.rpc.handle()` reaches for `owner.webServer`, which only the
 * connection service's own fiber may inject: a plugin that calls it dies with
 * `cannot get property "webServer" without inject`. Exact fetch routes take the
 * `owner.effect(...)` path, so `connection` alone is enough — and that is what
 * this test pins down. */
assert.deepEqual(plugin.inject, ['connection'], 'declares the services it reaches')

const routes = new Map()
const root = new cordis.Context()
root.provide('connection', {
  fetch: {
    register(route) {
      routes.set(route.path, route)
      return () => {}
    },
  },
})

const fiber = root.plugin(plugin, { enabled: true, voice: 'bell', volume: 0.4 })
const settle = (ms) => new Promise(resolve => setTimeout(resolve, ms))
await settle(120)

assert.equal(fiber.state, 2, `the entry ran (fiber state ${fiber.state}, ${fiber.error?.message ?? 'no error'})`)
assert.equal(routes.size, 4, 'one exact route per endpoint')

const post = async (endpoint, payload) => {
  const route = routes.get(`/api/turn-chime/${endpoint}`)
  assert.ok(route !== undefined, `${endpoint} route registered`)
  assert.deepEqual(route.methods, ['POST'], `${endpoint} is POST-only`)
  const answer = await route.fetch({ text: async () => JSON.stringify(payload ?? {}) })
  return answer.json()
}

const state = await post('state')
assert.equal(state.ok, true, `state answered: ${JSON.stringify(state)}`)
assert.equal(state.value.preference.voice, 'bell')
assert.equal(state.value.preference.volume, 0.4)
assert.equal(state.value.voices.length, plugin.VOICES.length)

const saved = await post('save', { voice: 'woodblock', volume: 0.2, enabled: true })
assert.deepEqual(saved.value.preference, { enabled: true, voice: 'woodblock', volume: 0.2 })

plugin.plays.length = 0
root.emit('agent/turn-stopping', { agent: {}, turn: 3, signal: new AbortController().signal })
await settle(120)
assert.equal(plugin.plays.length, 1, `one chime per finished Turn (saw ${plugin.plays.length})`)

await fiber.dispose?.()
await rm(sandbox, { recursive: true, force: true })
console.log(`ok - entry: 4 fetch routes registered, state/save answered, ${plugin.plays.length} chime from the Turn event`)
