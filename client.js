/**
 * Client half of dsh-turn-chime.
 *
 * One settings section ("Chime") and no other surface. Every read and write goes
 * through this bundle's own Connection RPC channel, so the Web carrier (HTTP) and
 * the Desktop carrier (`dsh-app://` + IPC) behave identically.
 *
 * The page also owns the fallback sound: the Host plays through the operating
 * system, but when that player is missing the page's Web Audio path is what the
 * user actually hears, and it is the only way to hear a voice before saving.
 */

window.__ModuleLoader__.load({
  id: 'dsh-turn-chime',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useSyncExternalStore } = React

    const NS = 'turnChime'
    const SECTION_ID = 'turn-chime'
    // The exact Connection fetch routes the Host half registers, with the
    // leading slash the request path is built from.
    const CHANNEL = '/api/turn-chime'
    const STYLE_ID = 'dsh-turn-chime-style'

    const EN = {
      'nav': 'Chime',
      'title': 'Turn chime',
      'lead': 'A short sound the moment a task finishes, so you can look away while it runs.',
      'enabled': 'Play a sound when a task finishes',
      'enabledHint': 'Covers every Session in this window, including work sent to the background.',
      'voice': 'Sound',
      'voiceHint': 'Pick one and press it to hear it before saving.',
      'volume': 'Volume',
      'preview': 'Preview',
      'playing': 'Playing…',
      'saved': 'Saved',
      'saving': 'Saving…',
      'failed': 'The Host did not accept that change: {message}',
      'offline': 'The chime plugin is not answering on this page. Reload DSH and open this page again.',
      'stale': 'The Host half of the chime plugin is not loaded. Restart DSH once; until then the sound is off.',
      'unsupported': 'This browser cannot play audio.',
      'blocked': 'Press Preview once to let DSH play sound.',
      'voice.bloom': 'Bloom',
      'voice.marimba': 'Marimba',
      'voice.droplet': 'Droplet',
      'voice.bell': 'Bell',
      'voice.pulse': 'Pulse',
      'voice.woodblock': 'Woodblock',
      'voice.coin': 'Coin',
      'voice.jump': 'Jump',
      'voice.powerup': 'Power-up',
      'voice.oneup': '1-Up',
      'voice.clear': 'Level clear',
      'voice.gameover': 'Game over',
    'voice.dot': 'Dot munch',
    'voice.ring': 'Gold ring',
    'voice.brick': 'Block drop',
    'voice.secret': 'Secret found',
    'voice.victory': 'Victory fanfare',
    'voice.heal': 'Heal jingle',
    'voice.codec': 'Radio call',
    'voice.riff': 'Heavy riff',
    'voice.piano': 'Soft piano',
    'voice.blip': 'Eight-bit blip',
    }

    const ZH = {
      'nav': '提示音选择',
      'title': '任务完成提示音',
      'lead': '任务跑完时响一声，你先去忙，回来再看结果。',
      'enabled': '任务完成时播放提示音',
      'enabledHint': '对本窗口内所有会话生效，包括转到后台跑的活。',
      'voice': '音色',
      'voiceHint': '点一下就能试听，确定后再保存。',
      'volume': '音量',
      'preview': '试听',
      'playing': '正在播放…',
      'saved': '已保存',
      'saving': '保存中…',
      'failed': '宿主没有接受这次修改：{message}',
      'offline': '提示音插件在这个页面没有响应。刷新 DSH 后重新打开本页。',
      'stale': '提示音插件的宿主半边没有加载。重启一次 DSH 即可；在重启之前不会响。',
      'unsupported': '当前浏览器不能播放音频。',
      'blocked': '先点一次「试听」，让 DSH 获得播放声音的许可。',
      'voice.bloom': '清亮',
      'voice.marimba': '木琴',
      'voice.droplet': '水滴',
      'voice.bell': '铜铃',
      'voice.pulse': '短促',
      'voice.woodblock': '木鱼',
      'voice.coin': '金币',
      'voice.jump': '跳跃',
      'voice.powerup': '变身',
      'voice.oneup': '加命',
      'voice.clear': '通关',
      'voice.gameover': '掉命',
    'voice.dot': '吃豆',
    'voice.ring': '金环',
    'voice.brick': '方块落下',
    'voice.secret': '发现秘密',
    'voice.victory': '胜利号角',
    'voice.heal': '回复音',
    'voice.codec': '电台呼叫',
    'voice.riff': '重型连击',
    'voice.piano': '轻钢琴',
    'voice.blip': '电子啁啾',
    }

    const CSS = `
.tc-section{display:flex;flex-direction:column;width:100%;max-width:760px}
.tc-lead{margin:0 0 20px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.tc-row{display:flex;align-items:center;gap:16px;padding:16px 0;border-bottom:.5px solid var(--dsw-alias-border-l2)}
.tc-row:last-child{border-bottom:none}
.tc-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding-right:24px}
.tc-title{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary)}
.tc-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.tc-switch{appearance:none;border:none;cursor:pointer;width:40px;height:22px;border-radius:999px;flex:none;
  background:var(--dsw-alias-fill-tertiary,var(--dsw-alias-bg-module-platform));position:relative;transition:background .16s}
.tc-switch::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;
  background:var(--dsw-alias-label-white,var(--dsw-alias-label-primary));transition:transform .16s}
.tc-switch[data-on]{background:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary))}
.tc-switch[data-on]::after{transform:translateX(18px)}
.tc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;width:100%}
.tc-voice{display:flex;align-items:center;gap:8px;height:38px;padding:0 12px;cursor:pointer;
  border:.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md);
  background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-size:14px}
.tc-voice[data-active]{border-color:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary));box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary))}
.tc-dot{width:8px;height:8px;border-radius:50%;flex:none;background:var(--dsw-alias-label-tertiary);opacity:.5}
.tc-voice[data-active] .tc-dot{opacity:1;background:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary))}
.tc-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-play{flex:none;border:none;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px}
.tc-play:hover{color:var(--dsw-alias-label-primary)}
.tc-slider{display:flex;align-items:center;gap:12px;flex:none}
.tc-range{width:180px;accent-color:var(--dsw-alias-brand-primary,var(--dsw-alias-label-primary))}
.tc-pct{font-variant-numeric:tabular-nums;font-size:13px;width:40px;text-align:right;color:var(--dsw-alias-label-secondary)}
.tc-foot{display:flex;align-items:center;gap:12px;padding-top:16px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.tc-warn{color:var(--dsw-alias-label-warning,var(--dsw-alias-label-secondary))}
`

    /** Interpolate {name} placeholders inside one dictionary string. */
    function fill(template, params) {
      if (params === undefined) return template
      return String(template).replace(/\{(\w+)\}/g, (_all, key) => {
        const value = params[key]
        return value === undefined ? '' : String(value)
      })
    }

    /** The live translator, refreshed on every locale change and nav render. */
    let translate

    /**
     * Pick the dictionary for the page's current language.
     * @returns the built-in dictionary, never a thunk or a service proxy.
     */
    function dictionary() {
      const language = typeof navigator !== 'undefined' ? String(navigator.language).toLowerCase() : 'en'
      return language.startsWith('zh') ? ZH : EN
    }

    /**
     * Translate one key. A slot translator gets first say; the built-in
     * dictionaries keep the section readable before registration lands.
     * @param key - dictionary key.
     * @param params - optional interpolation values.
     * @returns display text.
     */
    function text(key, params) {
      let raw
      const t = translate
      try {
        const translated = t === undefined ? undefined : t(key, params)
        if (typeof translated === 'string' && translated !== key) raw = translated
      } catch {
        raw = undefined
      }
      if (raw === undefined) {
        const dict = dictionary()
        raw = dict[key] ?? EN[key] ?? key
      }
      return fill(raw, params)
    }

    /**
     * One AudioContext for the whole page, minted on first use because browsers
     * refuse to start audio before a user gesture.
     * @returns the shared context, or undefined when the browser has none.
     */
    let audioContext
    function audio() {
      if (typeof (window.AudioContext ?? window.webkitAudioContext) !== 'function') return undefined
      if (audioContext === undefined) audioContext = new (window.AudioContext ?? window.webkitAudioContext)()
      if (audioContext.state === 'suspended') void audioContext.resume()
      return audioContext
    }

    /**
     * Render one voice through Web Audio.
     * Mirrors the Host renderer so a preview sounds like the real chime.
     * @param voice - catalogue row `{ notes, wave, gain, decay }`.
     * @param volume - 0–1 multiplier.
     * @param repeats - how many passes to schedule (default 1).
     */
    function playInPage(voice, volume, repeats = 1) {
      const context = audio()
      if (context === undefined) return
      const now = context.currentTime + 0.01
      const gap = 0.18
      const span = Math.max(...voice.notes.map(([, at]) => at)) + voice.decay / 6
      const passes = Math.max(1, Math.min(4, Math.floor(Number(repeats)) || 1))
      for (let pass = 0; pass < passes; pass += 1) {
        const offset = pass * (span + gap)
        voice.notes.forEach(([freq, at]) => {
          const osc = context.createOscillator()
          const amp = context.createGain()
          osc.type = voice.wave
          osc.frequency.value = freq
          const start = now + offset + at
          const peak = voice.gain * Math.max(0.02, Math.min(1, volume))
          amp.gain.setValueAtTime(0.0001, start)
          amp.gain.exponentialRampToValueAtTime(peak, start + 0.006)
          amp.gain.exponentialRampToValueAtTime(0.0001, start + Math.min(2.4, voice.decay / 2.2))
          osc.connect(amp).connect(context.destination)
          osc.start(start)
          osc.stop(start + Math.min(2.5, voice.decay / 2 + 0.2))
        })
      }
    }

    /** Two passes per preview: enough to judge a jingle, never a loop. */
    const PREVIEW_REPEATS = 2

    /** Fallback voices, used only when the Host catalogue cannot be read. */
    const FALLBACK_VOICES = [
      { id: 'bloom', notes: [[880, 0], [1320, 0.11]], wave: 'sine', gain: 0.5, decay: 3.2 },
      { id: 'marimba', notes: [[784, 0], [1047, 0.1], [1568, 0.2]], wave: 'triangle', gain: 0.45, decay: 3.6 },
      { id: 'droplet', notes: [[1760, 0], [1320, 0.09], [990, 0.18]], wave: 'sine', gain: 0.5, decay: 4.2 },
      { id: 'bell', notes: [[1046.5, 0], [2093, 0]], wave: 'sine', gain: 0.34, decay: 2.6 },
      { id: 'pulse', notes: [[1318, 0], [1318, 0.12], [1760, 0.24]], wave: 'square', gain: 0.16, decay: 2.2 },
      { id: 'woodblock', notes: [[520, 0], [520, 0.07]], wave: 'triangle', gain: 0.55, decay: 5 },
      { id: 'coin', notes: [[987.77, 0], [1318.51, 0.075]], wave: 'square', gain: 0.22, decay: 7 },
      { id: 'jump', notes: [[392, 0], [523.25, 0.06], [659.25, 0.12], [784, 0.18]], wave: 'square', gain: 0.16, decay: 6 },
      { id: 'powerup', notes: [[523.25, 0], [659.25, 0.055], [783.99, 0.11], [1046.5, 0.165], [1318.51, 0.22], [1567.98, 0.275]], wave: 'triangle', gain: 0.3, decay: 4 },
      { id: 'oneup', notes: [[1318.51, 0], [1567.98, 0.09], [2637.02, 0.18], [2093, 0.26], [2349.32, 0.34], [3135.96, 0.42]], wave: 'square', gain: 0.14, decay: 5.5 },
      { id: 'clear', notes: [[392, 0], [523.25, 0.11], [659.25, 0.22], [783.99, 0.33], [1046.5, 0.44], [1318.51, 0.62]], wave: 'triangle', gain: 0.32, decay: 4 },
      { id: 'gameover', notes: [[659.25, 0], [622.25, 0.12], [587.33, 0.24], [554.37, 0.36], [523.25, 0.5], [392, 0.66]], wave: 'square', gain: 0.18, decay: 4 },
      { id: 'dot', notes: [[987.77, 0], [740, 0.07], [987.77, 0.14], [740, 0.21]], wave: 'square', gain: 0.2, decay: 6 },
      { id: 'ring', notes: [[1567.98, 0], [2093, 0.05]], wave: 'triangle', gain: 0.35, decay: 6 },
      { id: 'brick', notes: [[659.25, 0], [493.88, 0.09], [523.25, 0.18], [587.33, 0.27]], wave: 'square', gain: 0.18, decay: 5 },
      { id: 'secret', notes: [[783.99, 0], [880, 0.08], [987.77, 0.16], [1174.66, 0.24], [1318.51, 0.32]], wave: 'triangle', gain: 0.34, decay: 4 },
      { id: 'victory', notes: [[523.25, 0], [659.25, 0.09], [783.99, 0.18], [1046.5, 0.27]], wave: 'square', gain: 0.2, decay: 4 },
      { id: 'heal', notes: [[659.25, 0], [783.99, 0.08], [1046.5, 0.16], [1318.51, 0.24]], wave: 'sine', gain: 0.42, decay: 3.4 },
      { id: 'codec', notes: [[1318.51, 0], [1046.5, 0.16]], wave: 'pulse', gain: 0.2, decay: 8 },
      { id: 'riff', notes: [[110, 0], [110, 0.1], [146.83, 0.2], [110, 0.3]], wave: 'square', gain: 0.3, decay: 3 },
      { id: 'piano', notes: [[523.25, 0], [659.25, 0.12], [783.99, 0.24]], wave: 'sine', gain: 0.42, decay: 2.4 },
      { id: 'blip', notes: [[880, 0], [1174.66, 0.07], [880, 0.14], [1318.51, 0.21]], wave: 'square', gain: 0.18, decay: 6 },
    ]

    /**
     * One call to this bundle's Host half: a plain JSON POST to an exact
     * Connection fetch route under `/api`, answered with the Host's
     * `{ ok, value }` (or `{ ok: false, error }`) result.
     *
     * The path is document-relative on purpose: it resolves against
     * document.baseURI, so the Web origin and `dsh-app://` both work.
     *
     * @param endpoint - `state` | `save` | `preview` | `play`.
     * @param payload - endpoint-specific body.
     * @returns the Host's `{ ok, value }` (or `{ ok: false, error }`) result.
     */
    async function call(endpoint, payload) {
      const response = await fetch(`${CHANNEL}/${endpoint}`.slice(1), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      })
      if (response.status === 404 || response.status === 405) {
        return { ok: false, error: { code: 'channel-unavailable', message: `HTTP ${response.status}` } }
      }
      if (!response.ok && response.status !== 400) throw new Error(`HTTP ${response.status}`)
      const answer = await response.json()
      if (typeof answer?.ok !== 'boolean') throw new Error(`unexpected answer for ${endpoint}`)
      return answer
    }

    /** The settings page. */
    function ChimeSection(props) {
      // The slot hands its translator over as props.t (PropsLocale); the bound
      // translator injected at registration covers the nav label beside it.
      const slotText = typeof props.t === 'function' ? props.t : undefined
      const localText = typeof globalThis === 'object' ? globalThis.__dshTurnChimeText : undefined
      const tr = (key, params) => {
        if (slotText !== undefined) {
          try {
            const value = slotText(key, params)
            if (typeof value === 'string' && value !== key) return value
          } catch {
            // fall through to the built-in dictionary
          }
        }
        if (typeof localText === 'function') {
          const value = localText(key, params)
          if (typeof value === 'string' && value !== key) return value
        }
        return text(key, params)
      }
      const [state, setState] = useState(() => (props.__seed === undefined ? { status: 'loading' } : props.__seed))
      useEffect(() => {
        if (typeof props.bindTranslator === 'function') props.bindTranslator()
      }, [])
      const [playing, setPlaying] = useState(undefined)
      const [note, setNote] = useState(undefined)
      const mounted = useRef(true)

      useEffect(() => {
        mounted.current = true
        void (async () => {
          try {
            const answer = await call('state')
            if (!mounted.current) return
            if (answer?.ok === true) setState({ status: 'ready', ...answer.value })
            else if (answer?.error?.code === 'channel-unavailable') setState({ status: 'stale', message: answer.error.message })
            else setState({ status: 'failed', message: answer?.error?.message ?? 'unknown' })
          } catch (error) {
            if (mounted.current) setState({ status: 'failed', message: String(error?.message ?? error) })
          }
        })()
        return () => { mounted.current = false }
      }, [])

      if (state.status === 'loading') return h('div', { className: 'tc-section' }, h('p', { className: 'tc-lead' }, '…'))
      if (state.status === 'stale') {
        // The page predates this bundle: its Host half was not loaded with it.
        return h('div', { className: 'tc-section' },
          h('p', { className: 'tc-warn' }, tr('stale')),
          h('p', { className: 'tc-lead' }, state.message))
      }
      if (state.status === 'failed') {
        return h('div', { className: 'tc-section' },
          h('p', { className: 'tc-warn' }, tr('offline')),
          h('p', { className: 'tc-lead' }, state.message))
      }

      const voices = Array.isArray(state.voices) && state.voices.length > 0 ? state.voices : FALLBACK_VOICES
      const preference = state.preference

      const save = async (patch) => {
        const next = { ...preference, ...patch }
        setState({ ...state, preference: next })
        setNote(tr('saving'))
        try {
          const answer = await call('save', next)
          if (answer?.ok === true) {
            setState({ ...state, preference: answer.value.preference })
            setNote(tr('saved'))
          } else {
            setNote(tr('failed', { message: answer?.error?.message ?? 'unknown' }))
          }
        } catch (error) {
          setNote(tr('failed', { message: String(error?.message ?? error) }))
        }
      }

      const preview = async (voice) => {
        setPlaying(voice.id)
        const row = voices.find(candidate => candidate.id === voice.id) ?? voice
        // In-page only: the Host player would double every preview. Two passes,
        // then silence — the same cap the Host preview endpoint enforces.
        playInPage({ ...FALLBACK_VOICES.find(candidate => candidate.id === row.id), ...row }, preference.volume, PREVIEW_REPEATS)
        setTimeout(() => setPlaying(undefined), 1600)
      }

      return h('div', { className: 'tc-section' },
        h('p', { className: 'tc-lead' }, tr('lead')),

        h('div', { className: 'tc-row' },
          h('div', { className: 'tc-text' },
            h('span', { className: 'tc-title' }, tr('enabled')),
            h('span', { className: 'tc-desc' }, tr('enabledHint'))),
          h('button', {
            type: 'button',
            className: 'tc-switch',
            role: 'switch',
            'aria-checked': preference.enabled ? 'true' : 'false',
            'data-on': preference.enabled ? '' : undefined,
            onClick: () => { void save({ enabled: !preference.enabled }) },
          })),

        h('div', { className: 'tc-row' },
          h('div', { className: 'tc-text' },
            h('span', { className: 'tc-title' }, tr('voice')),
            h('span', { className: 'tc-desc' }, tr('voiceHint'))),
          h('div', { className: 'tc-grid' },
            voices.map(voice => h('div', {
              key: voice.id,
              className: 'tc-voice',
              role: 'button',
              tabIndex: 0,
              'data-active': voice.id === preference.voice ? '' : undefined,
              onClick: () => { void save({ voice: voice.id }); void preview(voice) },
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  void save({ voice: voice.id })
                  void preview(voice)
                }
              },
            },
            h('span', { className: 'tc-dot' }),
            h('span', { className: 'tc-name' }, text(`voice.${voice.id}`)),
            h('span', { className: 'tc-play' }, playing === voice.id ? tr('playing') : tr('preview')))))),

        h('div', { className: 'tc-row' },
          h('div', { className: 'tc-text' },
            h('span', { className: 'tc-title' }, tr('volume'))),
          h('div', { className: 'tc-slider' },
            h('input', {
              type: 'range',
              className: 'tc-range',
              min: 0,
              max: 100,
              step: 5,
              value: Math.round(preference.volume * 100),
              onChange: (event) => { void save({ volume: Number(event.target.value) / 100 }) },
              onMouseUp: () => { void preview(voices.find(candidate => candidate.id === preference.voice) ?? voices[0]) },
            }),
            h('span', { className: 'tc-pct' }, `${Math.round(preference.volume * 100)}%`))),

        h('div', { className: 'tc-foot' },
          h('button', {
            type: 'button',
            className: 'tc-play',
            onClick: () => { void preview(voices.find(candidate => candidate.id === preference.voice) ?? voices[0]) },
          }, tr('preview')),
          note === undefined ? null : h('span', null, note)),
      )
    }

    return {
      inject: ['slots', 'locale'],

      apply(ctx) {
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          if (document.getElementById(STYLE_ID) !== null) return () => {}
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'turn-chime: styles')

        try {
          ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'turn-chime: dictionaries')
        } catch {
          // The built-in dictionary keeps the section readable without registration.
        }

        // Keep one bound translator in reach: the nav label is rendered outside
        // the component, so it cannot borrow the slot props.
        globalThis.__dshTurnChimeText = text
        const bindTranslator = () => {
          try {
            translate = ctx.locale.bind(NS)
          } catch {
            translate = undefined
          }
        }
        bindTranslator()
        try {
          ctx.effect(() => ctx.locale.subscribe(bindTranslator), 'turn-chime: translator')
        } catch {
          // Without the subscription the nav falls back to the built-in dictionary.
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: SECTION_ID,
          order: 30,
          label: () => (dictionary().nav),
          locale: NS,
          inject: () => ({ bindTranslator }),
        }, ChimeSection))
      },
    }
  },
})
