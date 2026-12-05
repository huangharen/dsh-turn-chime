/**
 * Offline checks for dsh-turn-chime: the WAV renderer, the preference
 * normaliser, the four Host RPC answers, persistence, and the Turn listener.
 *
 * Nothing here touches the speaker: `DSH_TURN_CHIME_DRY_RUN` records the player
 * command instead of running it, and the preference file is a temp path.
 *
 *   node tests/check.mjs
 */

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sandbox = await mkdtemp(join(tmpdir(), 'turn-chime-check-'))
process.env.DSH_TURN_CHIME_PREFERENCE = join(sandbox, 'preference.json')
process.env.DSH_TURN_CHIME_DRY_RUN = '1'

const { renderWav, normalise, VOICES, apply, plays, DEFAULT_CONFIG, PREVIEW_REPEATS } = await import('../index.js')

let passed = 0
const check = async (label, fn) => {
  await fn()
  passed += 1
  console.log(`ok ${passed} - ${label}`)
}

await check('every voice renders a valid mono 16-bit WAV', () => {
  for (const voice of VOICES) {
    const wav = renderWav(voice, 0.6)
    assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF', voice.id)
    assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE', voice.id)
    assert.equal(wav.subarray(36, 40).toString('ascii'), 'data', voice.id)
    assert.equal(wav.readUInt16LE(22), 1, `${voice.id} channels`)
    assert.equal(wav.readUInt32LE(24), 44100, `${voice.id} rate`)
    assert.equal(wav.readUInt16LE(34), 16, `${voice.id} bits`)
    assert.equal(wav.length, 44 + wav.readUInt32LE(40), `${voice.id} length`)
    let peak = 0
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)))
    assert.ok(peak > 1000, `${voice.id} is audible (peak ${peak})`)
    assert.ok(peak <= 32767, `${voice.id} does not clip`)
  }
})

await check('volume 0 stays quiet and 1 stays in range', () => {
  const peakOf = (wav) => {
    let peak = 0
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)))
    return peak
  }
  assert.ok(peakOf(renderWav(VOICES[0], 0)) <= 26000 * 0.05 + 1, 'volume 0 is near silent')
  assert.ok(peakOf(renderWav(VOICES[0], 1)) <= 30000, 'volume 1 stays in range')
  assert.ok(peakOf(renderWav(VOICES[0], 1)) > peakOf(renderWav(VOICES[0], 0.2)), 'volume scales')
})

await check('the chiptune cues are part of the catalogue and render clean', () => {
  const ids = VOICES.map(voice => voice.id)
  for (const id of ['coin', 'jump', 'powerup', 'oneup', 'clear', 'gameover', 'dot', 'ring', 'brick', 'secret', 'victory', 'heal', 'codec', 'riff', 'piano', 'blip']) {
    assert.ok(ids.includes(id), `${id} is offered`)
    const voice = VOICES.find(candidate => candidate.id === id)
    const one = renderWav(voice, 0.6)
    let peak = 0
    for (let i = 44; i < one.length; i += 2) peak = Math.max(peak, Math.abs(one.readInt16LE(i)))
    assert.ok(peak > 1000, `${id} is audible (peak ${peak})`)
    assert.ok(peak <= 30000, `${id} does not clip`)
  }
  assert.equal(new Set(ids).size, ids.length, 'every id is unique')
})

await check('a preview lays down exactly two passes', () => {
  assert.equal(PREVIEW_REPEATS, 2)
  const voice = VOICES.find(candidate => candidate.id === 'coin')
  const frames = (wav) => wav.readUInt32LE(40) / 2
  const one = frames(renderWav(voice, 0.6, 1))
  const two = frames(renderWav(voice, 0.6, 2))
  assert.ok(two > one * 1.7, `two passes are laid end to end (${one} → ${two} frames)`)
  // A silly repeat count is clamped, never a loop.
  const many = frames(renderWav(voice, 0.6, 99))
  assert.equal(many, frames(renderWav(voice, 0.6, 4)), 'repeat count is clamped at four')
})

await check('normalise keeps known values and repairs unknown ones', () => {
  assert.deepEqual(normalise({ enabled: false, voice: 'bell', volume: 0.2 }), { enabled: false, voice: 'bell', volume: 0.2 })
  assert.equal(normalise({ voice: 'nope' }).voice, DEFAULT_CONFIG.voice)
  assert.equal(normalise({ volume: 9 }).volume, 1)
  assert.equal(normalise({ volume: -3 }).volume, 0)
  assert.equal(normalise({ volume: 'loud' }).volume, DEFAULT_CONFIG.volume)
  assert.equal(normalise({ enabled: 'yes' }).enabled, true)
  assert.equal(normalise(undefined).voice, DEFAULT_CONFIG.voice)
  // A partial body keeps the fallback for every field it omits.
  assert.deepEqual(normalise({ volume: 0.3 }, { enabled: false, voice: 'bell', volume: 1 }), { enabled: false, voice: 'bell', volume: 0.3 })
})

/** Minimal Host context: one effect, one event bus, one fetch-route table.
 * Each call starts from an empty preference file, so checks do not leak into
 * each other through the disk. Pass `keep: true` to reuse what is on disk. */
async function fakeHost(config, options = {}) {
  if (options.keep !== true) await rm(process.env.DSH_TURN_CHIME_PREFERENCE, { force: true })
  const routes = new Map()
  const listeners = new Map()
  const ctx = {
    logger: { warn: () => {} },
    effect(fn) { return fn() },
    on(event, listener) { listeners.set(event, listener); return () => {} },
    connection: {
      fetch: {
        register(route) { routes.set(route.path, route); return () => {} },
      },
    },
  }
  apply(ctx, config)
  return {
    async call(endpoint, payload) {
      const route = routes.get(`/api/turn-chime/${endpoint}`)
      assert.ok(route !== undefined, `${endpoint} route registered`)
      const answer = await route.fetch({
        text: async () => (payload === undefined ? '' : JSON.stringify(payload)),
      })
      return answer.json()
    },
    fire(event) {
      const listener = listeners.get(event)
      assert.ok(listener !== undefined, `${event} listener registered`)
      return listener({ agent: {}, turn: 1, signal: new AbortController().signal })
    },
    paths: () => [...routes.keys()],
    async raw(path, body) {
      const route = routes.get(path)
      assert.ok(route !== undefined, `${path} route registered`)
      return route.fetch({ text: async () => body })
    },
  }
}

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

await check('state answers the catalogue and the preference in force', async () => {
  const host = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 })
  const state = await host.call('state', {})
  assert.equal(state.ok, true)
  assert.equal(state.value.preference.voice, 'bell')
  assert.equal(state.value.preference.volume, 0.4)
  assert.equal(state.value.voices.length, VOICES.length)
  assert.deepEqual(state.value.voices.map(voice => voice.id), VOICES.map(voice => voice.id))
})

await check('save persists, answers the normalised value, and survives a restart', async () => {
  const host = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 })
  const saved = await host.call('save', { voice: 'droplet', volume: 2, enabled: false })
  assert.equal(saved.ok, true)
  assert.deepEqual(saved.value.preference, { enabled: false, voice: 'droplet', volume: 1 })

  const onDisk = JSON.parse(await readFile(process.env.DSH_TURN_CHIME_PREFERENCE, 'utf8'))
  assert.deepEqual(onDisk, { enabled: false, voice: 'droplet', volume: 1 })

  // A fresh apply() — a restart — reads that file instead of the entry config.
  const restarted = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 }, { keep: true })
  const state = await restarted.call('state', {})
  assert.deepEqual(state.value.preference, { enabled: false, voice: 'droplet', volume: 1 })
})

await check('a partial save keeps the fields the page did not send', async () => {
  const host = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 })
  await host.call('save', { voice: 'bloom', volume: 0.5, enabled: true })
  const partial = await host.call('save', { volume: 0.1 })
  assert.deepEqual(partial.value.preference, { enabled: true, voice: 'bloom', volume: 0.1 })
})

await check('preview and play reach the player, and only four routes exist', async () => {
  const host = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 })
  plays.length = 0
  const preview = await host.call('preview', { voice: 'woodblock' })
  assert.equal(preview.ok, true)
  assert.equal(preview.value.played, 'woodblock')
  assert.equal(plays.length, 1, 'one player run for a preview')

  const play = await host.call('play', {})
  assert.equal(play.ok, true)
  assert.equal(play.value.played, 'bell')
  assert.equal(plays.length, 2)

  assert.deepEqual(host.paths().sort(), [
    '/api/turn-chime/play',
    '/api/turn-chime/preview',
    '/api/turn-chime/save',
    '/api/turn-chime/state',
  ], 'exactly the four endpoints are routed')
})

await check('a body that is not JSON is refused without touching the player', async () => {
  const host = await fakeHost({ enabled: true, voice: 'bell', volume: 0.4 })
  plays.length = 0
  const answer = await host.raw('/api/turn-chime/save', '{not json')
  assert.equal(answer.status, 400)
  const body = await answer.json()
  assert.equal(body.ok, false)
  assert.equal(body.error.code, 'bad-request')
  assert.equal(plays.length, 0)
})

await check('a disabled preference plays nothing', async () => {
  const host = await fakeHost({ enabled: false, voice: 'bell', volume: 0.4 })
  plays.length = 0
  assert.deepEqual(await host.call('play', {}), { ok: true, value: { played: null, reason: 'disabled' } })
  assert.equal(plays.length, 0)
})

await check('a finished Turn plays the saved chime once', async () => {
  const host = await fakeHost({ enabled: true, voice: 'marimba', volume: 0.6 })
  plays.length = 0
  host.fire('agent/turn-stopping')
  await wait(80)
  assert.equal(plays.length, 1, `one chime per Turn (saw ${plays.length})`)
  if (process.platform === 'win32') {
    assert.match(plays[0].command, /powershell/i)
    assert.match(plays[0].args.join(' '), /\.wav/i)
  }
})

await check('a finished Turn stays silent when the chime is off', async () => {
  const host = await fakeHost({ enabled: false, voice: 'marimba', volume: 0.6 })
  plays.length = 0
  host.fire('agent/turn-stopping')
  await wait(80)
  assert.equal(plays.length, 0)
})

await rm(sandbox, { recursive: true, force: true })
console.log(`\n${passed} checks passed`)
