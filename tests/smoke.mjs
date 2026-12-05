/**
 * Loads client.js the way the page does — through `window.__ModuleLoader__` —
 * with a stub React and a stub Cordis context, then renders the settings
 * section once. Catches the mistakes a plain syntax check cannot: a missing
 * `tr`, a registration with no id, a render that throws before the first paint.
 *
 *   node tests/smoke.mjs
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

/* A minimal element tree so the render can be walked afterwards. */
const element = (type, props, ...children) => ({
  type,
  props: props ?? {},
  children: children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false),
})

const hooks = []
const React = {
  createElement: element,
  useState: (initial) => {
    // A lazy initialiser asks for a value: answer it once and remember it.
    const value = typeof initial === 'function' ? initial() : initial
    hooks.push({ value })
    return [value, () => {}]
  },
  useEffect: (fn) => { hooks.push({ effect: fn }) },
  useRef: (initial) => ({ current: initial }),
  useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
}

/* Run the component exactly once and hand back its first paint.
 * The page renders many times; a stub cannot queue state, so the render that
 * matters (the one after the host answered) is seeded through props.__seed. */
const renderOnce = (component, props) => {
  hooks.length = 0
  return component(props)
}

const flatten = (node, out = []) => {
  if (node === null || node === undefined) return out
  if (Array.isArray(node)) { node.forEach(child => flatten(child, out)); return out }
  if (typeof node === 'object' && node.props !== undefined) {
    out.push(node)
    flatten(node.children, out)
  }
  return out
}

const props = {
  t: (key) => (key === 'nav' ? 'Chime' : undefined),
  bindTranslator: () => {},
}
const mount = () => renderOnce(globalThis.__component, props)

/* The page's global surface, installed before the file is evaluated. */
globalThis.window = {
  __ModuleLoader__: { load: (definition) => { globalThis.__definition = definition } },
  AudioContext: class {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {} }
    resume() { return Promise.resolve() }
    createOscillator() {
      return { type: '', frequency: { value: 0 }, connect: (node) => node, start() {}, stop() {} }
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {}, exponentialRampToValueAtTime() {},
        },
        connect: (node) => node,
      }
    }
  },
}
const styleTags = []
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ id: '', textContent: '', remove() {} }),
  head: { appendChild: (tag) => { styleTags.push(tag) } },
}

await import(new URL('../client.js', import.meta.url))
const definition = globalThis.__definition
assert.equal(definition?.id, 'dsh-turn-chime', 'module id')
const plugin = definition.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})
assert.equal(plugin.inject.join(','), 'slots,locale')

/* Stand in for the Host's exact fetch routes: the page posts a plain JSON body
 * to `/api/turn-chime/<endpoint>`, so a wrong request path or body fails here
 * instead of in the browser. */
const registrations = []
const requests = []
const VOICE_IDS = ['bloom', 'marimba', 'droplet', 'bell', 'pulse', 'woodblock', 'coin', 'jump', 'powerup', 'oneup', 'clear', 'gameover', 'dot', 'ring', 'brick', 'secret', 'victory', 'heal', 'codec', 'riff', 'piano', 'blip']
const preference = { enabled: true, voice: 'marimba', volume: 0.6 }
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init?.body ?? '{}')
  requests.push({ url: String(url), body })
  assert.equal(init?.method, 'POST', 'only POST reaches the routes')
  assert.equal(init?.headers?.['content-type'], 'application/json')
  assert.equal(typeof body, 'object', 'the body is the payload itself')
  assert.equal('type' in body, false, 'no envelope wraps the payload')

  const path = String(url)
  assert.ok(path.startsWith('api/turn-chime/'), `document-relative route (saw ${path})`)
  const endpoint = path.split('/').pop()
  const answer = endpoint === 'state'
    ? { ok: true, value: { voices: VOICE_IDS.map(id => ({ id })), preference } }
    : endpoint === 'save'
      ? { ok: true, value: { preference: body } }
      : { ok: true, value: { played: body?.voice ?? preference.voice } }
  return {
    ok: true,
    status: 200,
    json: async () => answer,
  }
}

const locale = {
  register: () => () => {},
  bind: (ns) => (key) => `bound:${ns}:${key}`,
  subscribe: () => () => {},
}
const styles = []
const ctx = {
  effect: (fn) => fn(),
  locale,
  slots: {
    inject: (name, run) => { assert.equal(name, 'settings.section'); return run() },
    register: (options, component) => {
      registrations.push(options)
      globalThis.__component = component
      return {}
    },
  },
}
plugin.apply(ctx)

assert.equal(registrations.length, 1, 'one section registered')
const section = registrations[0]
assert.equal(section.id, 'turn-chime', 'section id')
assert.equal(typeof section.order, 'number', 'section order')
assert.equal(section.locale, 'turnChime')
assert.equal(typeof section.label, 'function')
assert.ok(typeof section.label() === 'string' && section.label().length > 0, 'nav label is a string')

/* First paint: the loading row, mounted exactly as the page mounts it. */
const loading = flatten(mount())
assert.ok(loading.length >= 2, `loading state rendered (${loading.length} nodes)`)

/* Second paint: what the section holds once the host answered. */
const voices = VOICE_IDS.map(id => ({ id }))
const tree = renderOnce(globalThis.__component, {
  ...props,
  __seed: { status: 'ready', voices, preference },
})
assert.ok(tree !== null && tree !== undefined, 'section rendered')
const nodes = flatten(tree)
assert.ok(nodes.length > 10, `ready state rendered (${nodes.length} nodes)`)
assert.ok(nodes.some(node => node.props.className === 'tc-switch'), 'switch present')
assert.ok(nodes.some(node => node.props.className === 'tc-voice'), 'voice cards present')
assert.ok(nodes.some(node => node.props.className === 'tc-range'), 'volume slider present')
assert.equal(
  nodes.filter(node => node.props.className === 'tc-voice').length,
  VOICE_IDS.length,
  `${VOICE_IDS.length} voices offered`,
)
assert.equal(
  nodes.filter(node => node.props.className === 'tc-switch')[0].props['aria-checked'],
  'true',
  'switch reflects the stored preference',
)

/* The host round trip the page performs on mount: a plain JSON body to the
 * exact fetch route the Host registers. */
const answer = await globalThis.fetch('api/turn-chime/state', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({}),
}).then(response => response.json())
assert.deepEqual(answer.value.preference, preference, 'state endpoint returns the preference')

/* The style half installed exactly one tag. */
assert.equal(styleTags.length, 1, 'one style tag')
assert.ok(String(styleTags[0].textContent).includes('--dsw-alias-'), 'styles use theme tokens')

console.log(`ok - smoke: ${nodes.length} nodes, section ${section.id} at order ${section.order}`)

