/**
 * Host half of dsh-turn-chime.
 *
 * Owns three things and nothing else:
 *  - the bundled chime catalogue (synthesised WAV, so the bundle ships no media),
 *  - playback through the operating system's own player,
 *  - the Connection RPC channel the settings page reads and writes its
 *    preference through.
 *
 * The preference is a small JSON file under `~/.dsh`, which survives restarts
 * without depending on any other service: the entry config in
 * `cordis.patch.yml` is only the first-run default.
 */

import { execFile } from 'node:child_process'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'dsh-turn-chime'

/**
 * The Host services this half cannot start without.
 *
 * `connection.rpc.handle()` is not usable from a plugin: both its `rpc` and
 * `fetch` getters resolve `owner` to the READING context, and `rpc.handle`
 * then reaches for `owner.webServer`, which only the connection service's own
 * fiber may inject — a plugin dies with
 * `cannot get property "webServer" without inject`. Exact `fetch` routes take
 * the `owner.effect(...)` path instead, so they need nothing but `connection`.
 */
export const inject = ['connection']

/**
 * The Connection fetch prefix this half serves.
 *
 * Exact Fetch routes live behind the shared `/api` channel (they bypass the
 * Gateway access check, so only an authenticated owner reaches them), and the
 * client posts to `<prefix>/<endpoint>` relative to the page.
 */
const CHANNEL = '/api/turn-chime'

/** Where the saved preference lives; the environment override exists for tests. */
const PREFERENCE_FILE = process.env.DSH_TURN_CHIME_PREFERENCE
  ?? join(homedir(), '.dsh', 'turn-chime.json')

/** Bundled voices: `id` is the stored preference value. */
export const VOICES = [
  { id: 'bloom', label: { en: 'Bloom', zh: '清亮' }, notes: [[880, 0], [1320, 0.11]], wave: 'sine', gain: 0.5, decay: 3.2 },
  { id: 'marimba', label: { en: 'Marimba', zh: '木琴' }, notes: [[784, 0], [1047, 0.10], [1568, 0.20]], wave: 'triangle', gain: 0.45, decay: 3.6 },
  { id: 'droplet', label: { en: 'Droplet', zh: '水滴' }, notes: [[1760, 0], [1320, 0.09], [990, 0.18]], wave: 'sine', gain: 0.5, decay: 4.2 },
  { id: 'bell', label: { en: 'Bell', zh: '铜铃' }, notes: [[1046.5, 0], [2093, 0.0]], wave: 'sine', gain: 0.34, decay: 2.6 },
  { id: 'pulse', label: { en: 'Pulse', zh: '短促' }, notes: [[1318, 0], [1318, 0.12], [1760, 0.24]], wave: 'square', gain: 0.16, decay: 2.2 },
  { id: 'woodblock', label: { en: 'Woodblock', zh: '木鱼' }, notes: [[520, 0], [520, 0.07]], wave: 'triangle', gain: 0.55, decay: 5 },
  // Chiptune cues: square/triangle voices with a fast decay, the way an 8-bit
  // console would have played them.
  { id: 'coin', label: { en: 'Coin', zh: '金币' }, notes: [[987.77, 0], [1318.51, 0.075]], wave: 'square', gain: 0.22, decay: 7 },
  { id: 'jump', label: { en: 'Jump', zh: '跳跃' }, notes: [[392, 0], [523.25, 0.06], [659.25, 0.12], [784, 0.18]], wave: 'square', gain: 0.16, decay: 6 },
  { id: 'powerup', label: { en: 'Power-up', zh: '变身' }, notes: [[523.25, 0], [659.25, 0.055], [783.99, 0.11], [1046.5, 0.165], [1318.51, 0.22], [1567.98, 0.275]], wave: 'triangle', gain: 0.3, decay: 4 },
  { id: 'oneup', label: { en: '1-Up', zh: '加命' }, notes: [[1318.51, 0], [1567.98, 0.09], [2637.02, 0.18], [2093, 0.26], [2349.32, 0.34], [3135.96, 0.42]], wave: 'square', gain: 0.14, decay: 5.5 },
  { id: 'clear', label: { en: 'Level clear', zh: '通关' }, notes: [[392, 0], [523.25, 0.11], [659.25, 0.22], [783.99, 0.33], [1046.5, 0.44], [1318.51, 0.62]], wave: 'triangle', gain: 0.32, decay: 4 },
  { id: 'gameover', label: { en: 'Game over', zh: '掉命' }, notes: [[659.25, 0], [622.25, 0.12], [587.33, 0.24], [554.37, 0.36], [523.25, 0.5], [392, 0.66]], wave: 'square', gain: 0.18, decay: 4 },

  // The arcade and console cues below are original short motifs in the shape of
  // the sounds those genres are remembered for — no sampled or licensed audio.
  { id: 'dot', label: { en: 'Dot munch', zh: '吃豆' }, notes: [[987.77, 0], [740, 0.07], [987.77, 0.14], [740, 0.21]], wave: 'square', gain: 0.2, decay: 6 },
  { id: 'ring', label: { en: 'Gold ring', zh: '金环' }, notes: [[1567.98, 0], [2093, 0.05]], wave: 'triangle', gain: 0.35, decay: 6 },
  { id: 'brick', label: { en: 'Block drop', zh: '方块落下' }, notes: [[659.25, 0], [493.88, 0.09], [523.25, 0.18], [587.33, 0.27]], wave: 'square', gain: 0.18, decay: 5 },
  { id: 'secret', label: { en: 'Secret found', zh: '发现秘密' }, notes: [[783.99, 0], [880, 0.08], [987.77, 0.16], [1174.66, 0.24], [1318.51, 0.32]], wave: 'triangle', gain: 0.34, decay: 4 },
  { id: 'victory', label: { en: 'Victory fanfare', zh: '胜利号角' }, notes: [[523.25, 0], [659.25, 0.09], [783.99, 0.18], [1046.5, 0.27]], wave: 'square', gain: 0.2, decay: 4 },
  { id: 'heal', label: { en: 'Heal jingle', zh: '回复音' }, notes: [[659.25, 0], [783.99, 0.08], [1046.5, 0.16], [1318.51, 0.24]], wave: 'sine', gain: 0.42, decay: 3.4 },
  { id: 'codec', label: { en: 'Radio call', zh: '电台呼叫' }, notes: [[1318.51, 0], [1046.5, 0.16]], wave: 'pulse', gain: 0.2, decay: 8 },
  { id: 'riff', label: { en: 'Heavy riff', zh: '重型连击' }, notes: [[110, 0], [110, 0.1], [146.83, 0.2], [110, 0.3]], wave: 'square', gain: 0.3, decay: 3 },
  { id: 'piano', label: { en: 'Soft piano', zh: '轻钢琴' }, notes: [[523.25, 0], [659.25, 0.12], [783.99, 0.24]], wave: 'sine', gain: 0.42, decay: 2.4 },
  { id: 'blip', label: { en: 'Eight-bit blip', zh: '电子啁啾' }, notes: [[880, 0], [1174.66, 0.07], [880, 0.14], [1318.51, 0.21]], wave: 'square', gain: 0.18, decay: 6 },
]

/**
 * How many times one preview plays the cue. Two passes are enough to judge a
 * short jingle, and a hard cap keeps a click from turning into a loop.
 */
export const PREVIEW_REPEATS = 2

/**
 * The first-run preference. Deliberately NOT named `Config`: Cordis treats a
 * module's `Config` export as a standard schema and validates the entry config
 * through it, so a plain object here would fail the entry at load. The entry
 * config from `cordis.patch.yml` is merged over this by {@link apply}.
 */
export const DEFAULT_CONFIG = {
  /** Master switch for the Turn chime. */
  enabled: true,
  /** One of {@link VOICES}. */
  voice: 'marimba',
  /** 0–1 linear multiplier applied to every voice. */
  volume: 0.6,
}

/** The Client-visible shape of this channel's answers. */
const ok = value => ({ ok: true, value })
const fail = (code, message) => ({ ok: false, error: { code, message } })

/** One exact Host route each, so no channel-wide dispatcher is needed. */
const ENDPOINTS = ['state', 'save', 'preview', 'play']

/**
 * Synthesise one voice as mono 16-bit PCM inside a RIFF/WAVE container.
 * A soft attack keeps the OS player from clicking, and every partial decays
 * independently so the chord rings out instead of cutting off.
 * @param voice - catalogue row to render.
 * @param volume - 0–1 multiplier.
 * @param repeats - how many passes to lay down end to end (default 1).
 * @returns complete WAV bytes.
 */
export function renderWav(voice, volume, repeats = 1) {
  const rate = 44100
  const gap = 0.18
  const span = Math.max(...voice.notes.map(([, at]) => at)) + voice.decay / 6
  const passes = Math.max(1, Math.min(4, Math.floor(Number(repeats)) || 1))
  const frames = Math.ceil(rate * Math.min(passes * span + (passes - 1) * gap, 6))
  const samples = new Float32Array(frames)
  for (let pass = 0; pass < passes; pass += 1) {
    const offset = pass * (span + gap)
    voice.notes.forEach(([freq, at]) => {
      const start = Math.floor((offset + at) * rate)
      for (let i = start; i < frames; i += 1) {
        const t = (i - start) / rate
        const envelope = Math.min(1, t / 0.004) * Math.exp(-voice.decay * t)
        const phase = 2 * Math.PI * freq * t
        let wave
        if (voice.wave === 'square') wave = Math.sign(Math.sin(phase)) * 0.5
        else if (voice.wave === 'triangle') wave = (2 / Math.PI) * Math.asin(Math.sin(phase))
        else wave = Math.sin(phase)
        samples[i] += wave * envelope
      }
    })
  }
  const buffer = Buffer.alloc(44 + frames * 2)
  buffer.write('RIFF', 0, 'ascii')
  buffer.writeUInt32LE(36 + frames * 2, 4)
  buffer.write('WAVEfmt ', 8, 'ascii')
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36, 'ascii')
  buffer.writeUInt32LE(frames * 2, 40)
  const scale = Math.max(0.05, Math.min(1, Number(volume) || 0)) * 26000 * (voice.gain ?? 0.5) * 2
  for (let i = 0; i < frames; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    buffer.writeInt16LE(Math.round(clamped * Math.min(scale, 30000)), 44 + i * 2)
  }
  return buffer
}

/**
 * Every player invocation this process made, newest last: `{ command, args, file }`.
 * Exposed so an offline check can see what would have been played.
 */
export const plays = []

/** Run one player command, folding every failure into a log line. */
function spawnDetached(ctx, command, args) {
  plays.push({ command, args })
  if (process.env.DSH_TURN_CHIME_DRY_RUN === '1') return
  execFile(command, args, { windowsHide: true }, error => {
    if (error !== null) ctx.logger?.warn?.(`dsh-turn-chime: ${command} failed: ${error.message}`)
  })
}

/**
 * Play one voice through the operating system.
 * @param ctx - owning Host context (for logging).
 * @param file - absolute WAV path already written to disk.
 */
function playFile(ctx, file) {
  if (process.platform === 'win32') {
    // SoundPlayer plays synchronously inside the child, so the child owns the
    // whole sound and the Host never blocks on it.
    const script = `(New-Object System.Media.SoundPlayer('${file.replace(/'/g, "''")}')).PlaySync()`
    spawnDetached(ctx, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script])
    return
  }
  if (process.platform === 'darwin') {
    spawnDetached(ctx, 'afplay', [file])
    return
  }
  spawnDetached(ctx, 'paplay', [file])
}

/**
 * Repair anything the settings page or an older file could have left behind.
 * @param raw - candidate preference from disk, the entry config, or a request.
 * @param fallback - value used for fields the candidate does not carry.
 * @returns a preference with every field inside its legal range.
 */
export function normalise(raw, fallback = DEFAULT_CONFIG) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const voice = VOICES.some(candidate => candidate.id === source.voice) ? source.voice : fallback.voice
  const volume = Number(source.volume)
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : fallback.enabled !== false,
    voice: VOICES.some(candidate => candidate.id === voice) ? voice : DEFAULT_CONFIG.voice,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : fallback.volume,
  }
}

/**
 * Read the saved preference, falling back to the entry config on any failure.
 * @param base - entry config, already normalised.
 * @returns the preference currently in force.
 */
async function loadPreference(base) {
  try {
    return normalise(JSON.parse(await readFile(PREFERENCE_FILE, 'utf8')), base)
  } catch {
    return base
  }
}

/**
 * Write the preference where the next start will find it.
 * @param preference - already normalised value.
 */
async function savePreference(preference) {
  await mkdir(dirname(PREFERENCE_FILE), { recursive: true })
  await writeFile(PREFERENCE_FILE, `${JSON.stringify(preference, null, 2)}\n`, 'utf8')
}

/**
 * Install the RPC channel and the Turn-completion listener.
 * @param ctx - Host context; `connection` and the agent event bus are required.
 * @param config - the entry config from `cordis.patch.yml`, merged over
 *   {@link DEFAULT_CONFIG}; absent when the patch carries none.
 */
export function apply(ctx, config) {
  /** The entry config with every field present and legal. */
  const base = normalise({ ...DEFAULT_CONFIG, ...(config ?? {}) })
  /** The preference in force; `undefined` until the first read. */
  let current
  /** tmp file per voice, rendered once per volume bucket. */
  const rendered = new Map()

  const preference = async () => {
    if (current === undefined) current = await loadPreference(base)
    return current
  }

  const fileFor = async (voice, volume, repeats = 1) => {
    const key = `${voice.id}:${Math.round(volume * 20)}:${repeats}`
    const cached = rendered.get(key)
    if (cached !== undefined) return cached
    const dir = join(tmpdir(), 'dsh-turn-chime')
    await mkdir(dir, { recursive: true })
    const file = join(dir, `${key.replaceAll(':', '-')}.wav`)
    await writeFile(file, renderWav(voice, volume, repeats))
    rendered.set(key, file)
    return file
  }

  const play = async (wanted, repeats = 1) => {
    const voice = VOICES.find(candidate => candidate.id === wanted.voice) ?? VOICES[0]
    playFile(ctx, await fileFor(voice, wanted.volume, repeats))
    return voice.id
  }

  /** One answer for one page request; every endpoint funnels through here. */
  const dispatch = async (endpoint, payload) => {
    try {
      if (endpoint === 'state') return ok({ voices: VOICES, preference: await preference() })

      if (endpoint === 'save') {
        // The page sends the whole preference; partial bodies are merged on top
        // of what is in force, so a stale page cannot wipe an unshown field.
        const next = normalise({ ...await preference(), ...(payload ?? {}) }, await preference())
        current = next
        await savePreference(next)
        return ok({ preference: next })
      }

      if (endpoint === 'preview') {
        // A preview is capped at PREVIEW_REPEATS passes: long enough to judge a
        // jingle, short enough that a click never turns into a loop.
        const wanted = normalise({ ...await preference(), ...(payload ?? {}) }, await preference())
        return ok({ played: await play(wanted, PREVIEW_REPEATS), repeats: PREVIEW_REPEATS })
      }

      if (endpoint === 'play') {
        const wanted = await preference()
        if (!wanted.enabled) return ok({ played: null, reason: 'disabled' })
        return ok({ played: await play(wanted) })
      }

      return fail('unknown-endpoint', `no such endpoint: ${String(endpoint)}`)
    } catch (error) {
      return fail('host-failed', String(error?.message ?? error))
    }
  }

  for (const endpoint of ENDPOINTS) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: `${CHANNEL}/${endpoint}`,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let payload = {}
        const body = await request.text()
        if (body.trim() !== '') {
          try {
            payload = JSON.parse(body)
          } catch {
            return Response.json(fail('bad-request', 'the body is not JSON'), { status: 400 })
          }
        }
        const result = await dispatch(endpoint, payload)
        return Response.json(result, { status: result.ok ? 200 : 400 })
      },
    }), `turn-chime: ${endpoint} route`)
  }

  // Every finished Turn — including a Turn that ran in the background — stops here.
  ctx.on('agent/turn-stopping', () => {
    void (async () => {
      const wanted = await preference()
      if (!wanted.enabled) return
      await play(wanted)
    })().catch(error => ctx.logger?.warn?.(`dsh-turn-chime: ${String(error?.message ?? error)}`))
  })

  // A boot digest says which catalogue the running Host actually holds. Only a
  // process restart can replace a cached ES module, so this file is how the
  // difference between "reloaded" and "still the old code" becomes visible.
  void (async () => {
    const dir = join(tmpdir(), 'dsh-turn-chime')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'boot.json'), `${JSON.stringify({
      bootedAt: new Date().toISOString(),
      voices: VOICES.map(voice => voice.id),
      previewRepeats: PREVIEW_REPEATS,
    }, null, 2)}\n`)
  })().catch(error => ctx.logger?.warn?.(`dsh-turn-chime: boot digest ${String(error?.message ?? error)}`))
}
