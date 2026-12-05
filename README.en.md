# dsh-turn-chime

A DeepSeek Harness bundle that plays a short sound when a task finishes, with its own picker page in Settings.

Twenty-two voices, all synthesised from note tables on the Host — no audio files ship with the bundle, nothing is downloaded, nothing is sampled from a game.

<img src="icon.svg" width="72" alt="a speaker with sound waves">

**Language**: [中文](README.md) · [English](README.en.md)

## What it does

- Plays one chime when a Turn ends, in every Session of the window — including work that went to the background.
- Adds a **Turn chime** page to Settings with the switch, a 22-voice grid and a volume slider; the pick survives a restart in `~/.dsh/turn-chime.json`.
- Previewing a voice plays it **exactly twice** and never touches the saved preference.

| Six plain chimes | Six 8-bit cues | Ten cues from other games' sound |
|---|---|---|
| `bloom` `marimba` `droplet` `bell` `pulse` `woodblock` | `coin` `jump` `powerup` `oneup` `clear` `gameover` | `dot` `ring` `brick` `secret` `victory` `heal` `codec` `riff` `piano` `blip` |

Each of the classic-game cues is an **original short motif** written in the shape of that genre's remembered sound — the arcade munch, the ring chime, the block drop, the secret arpeggio, the victory fanfare, the codec call. They are not transcriptions, samples or assets from any game.

## Install

Pick a directory outside any profile's `node_modules` — a package that lives inside a profile and links back to itself makes `pnpm install` prune the profile's bundle list:

```powershell
git clone https://github.com/huangharen/dsh-turn-chime.git ~/.dsh/plugins/dsh-turn-chime
```

Then edit your profile (`~/.dsh/profiles/<name>/package.json`, `desktop` by default):

```json
{
  "dependencies": {
    "dsh-turn-chime": "link:<absolute path to the clone>"
  },
  "dsh": {
    "profile": {
      "bundles": ["...keep the existing entries...", "dsh-turn-chime"]
    }
  }
}
```

```powershell
cd ~/.dsh/profiles/desktop
pnpm install
```

Restart DSH once. **Settings → Turn chime** appears; the Host row `dsh-turn-chime` is inserted by `cordis.patch.yml`.

The bundle is plain ESM with no build step and no runtime dependencies — copying the directory into a reachable place and adding the two manifest entries is the whole install.

## 中文速装

1. 把本仓库克隆到 **profile 之外**，例如 `~/.dsh/plugins/dsh-turn-chime`。
2. 在 `~/.dsh/profiles/desktop/package.json` 里：`dependencies` 加 `"dsh-turn-chime": "link:<克隆路径>"`，`dsh.profile.bundles` 末尾追加 `"dsh-turn-chime"`。
3. 在该 profile 目录跑一次 `pnpm install`（让 `link:` 建立链接）。
4. 重启一次 DSH，设置里就多出「提示音选择」：开关、22 个音色、音量；点音色会保存并试听两遍。

## How it is built

| Half | File | Role |
|---|---|---|
| Host | `index.js` | Renders each voice to 16-bit PCM WAV in the temp directory, plays it with the platform's own player (`SoundPlayer`, `afplay`, `paplay`), listens to `agent/turn-stopping`, and registers four exact fetch routes under `/api/turn-chime`. |
| Client | `client.js` | Registers the single `settings.section` row `turn-chime` (order 30), draws the switch, the voice grid and the volume slider, and previews through Web Audio. |

Preference shape: `{ enabled: boolean, voice: 'bloom' | … | 'blip', volume: 0..1 }`.

On load the Host writes `%TEMP%\dsh-turn-chime\boot.json` (`bootedAt`, `voices`, `previewRepeats`). An ES module that has already been imported cannot be replaced without a process restart, so that file is how you check which catalogue the running process actually holds instead of guessing.

### Three Cordis rules this bundle has to respect

1. **Do not export a plain `Config` object.** Cordis treats a module's `Config` export as a standard schema and validates the entry config through it; a plain object kills the entry with `TypeError: Cannot read properties of undefined (reading 'validate')`. Defaults live in `DEFAULT_CONFIG` instead.
2. **`inject = ['connection']` is required** for anything that touches the connection service.
3. **`connection.rpc.handle()` is not usable from a plugin.** Both of its getters resolve `owner` to the *reading* context, and `rpc.handle` then reaches for `owner.webServer` — which only the connection service's own fiber may inject. The entry dies with `cannot get property "webServer" without inject`, the channel is never registered, and every request falls through to the SPA resource handler, which answers `405` to anything that is not `GET`/`HEAD`. Exact `connection.fetch.register({ path, methods })` routes take the `owner.effect(...)` path and need nothing extra.

## Tests

```powershell
node tests/check.mjs          # 13 Host checks, dry-run: no speaker output
node tests/entry.mjs          # loads the real Cordis and drives the entry
node tests/smoke.mjs          # loads client.js through a stub module loader and renders
node tests/profile-load.mjs   # prints profile bundle resolution (read-only)
```

`check.mjs` covers: the WAV container for every voice, the volume floor and ceiling, preference normalisation, `state`, `save` plus its restart and partial-merge cases, `preview`/`play` and the exact route set, a body that is not JSON, the disabled path, two passes per preview, and one chime per finished Turn.

`entry.mjs` and `profile-load.mjs` need a local DSH installation; they find it through `DSH_INSTALL_DIR`, then the usual install roots, and skip with a note when there is none.

`smoke.mjs` runs without DSH: it loads `client.js` through a stub `window.__ModuleLoader__` with a stub React and a stub Cordis context, then renders both paints of the section and asserts the section id and order, the 22 voice cards, the switch state, the volume slider, the single style tag built from theme tokens, and the exact request the page posts.

## Disable or remove

Set `dsh-turn-chime` to `false` in Settings → Plugins, or drop it from `dsh.profile.bundles`. Nothing outside the profile directory is touched apart from `~/.dsh/turn-chime.json` and the temp WAVs.

## License

MIT — see [LICENSE](LICENSE).
