# dsh-turn-chime

给 DeepSeek Harness 用的提示音插件：**每个任务做完响一声**，设置里自带一个独立页面挑声音。

22 个音色，全部在宿主进程里按音符表实时合成 —— 不带任何音频文件，不联网下载，也不采样任何游戏的原声。

<img src="icon.svg" width="72" alt="一个带声波的喇叭">

**语言**：[中文](README.md) · [English](README.en.md)

## 它做什么

- 一轮对话（Turn）结束时播放一次提示音，窗口里**所有会话**都生效，包括后台跑完的任务。
- 在设置里新增一页 **「提示音选择」**：开关、22 个音色卡片、音量滑块；选择写进 `~/.dsh/turn-chime.json`，重启后保留。
- 试听**只播两遍**，而且不会改动已保存的选择。

| 6 个纯铃声 | 6 个 8-bit 音效 | 10 个不同游戏的经典听感 |
|---|---|---|
| `bloom` `marimba` `droplet` `bell` `pulse` `woodblock` | `coin` `jump` `powerup` `oneup` `clear` `gameover` | `dot` `ring` `brick` `secret` `victory` `heal` `codec` `riff` `piano` `blip` |

那 10 个游戏听感各自对应一种被记住的声音形状：街机吃豆、金环高音、方块落下、发现秘密的上扫琶音、胜利号角、回复音、电台呼叫、重型 riff、轻钢琴、8-bit 啁啾。**全部是按音符表写的原创短动机**，不是转录、不是采样、不含任何游戏的音频资产。

## 安装

先把仓库克隆到**任何 profile 的 `node_modules` 之外**。这一点很重要：如果包放在 profile 自己的 `node_modules` 里、又用 `link:` 指回自身，`pnpm install` 会把 profile 的 bundle 列表剪掉。

```powershell
git clone https://github.com/huangharen/dsh-turn-chime.git ~/.dsh/plugins/dsh-turn-chime
```

然后改你的 profile（`~/.dsh/profiles/<名字>/package.json`，默认是 `desktop`）：

```json
{
  "dependencies": {
    "dsh-turn-chime": "link:<克隆目录的绝对路径>"
  },
  "dsh": {
    "profile": {
      "bundles": ["……原有的条目全部保留……", "dsh-turn-chime"]
    }
  }
}
```

```powershell
cd ~/.dsh/profiles/desktop
pnpm install
```

重启一次 DSH，设置里就会出现「提示音选择」。宿主那一行 `dsh-turn-chime` 由 `cordis.patch.yml` 插入。

整个插件是纯 ESM，**没有构建步骤、没有运行时依赖** —— 把目录放到位、manifest 加两条，就装完了。

## 怎么选声音

1. 打开 **设置 → 提示音选择**。
2. 顶部开关决定要不要响；关掉之后任务结束完全不发声。
3. 点任意一个音色卡片：立即保存，并试听两遍。
4. 拖音量滑块，松手时用当前音量试听两遍。

首次在页面里试听时，浏览器需要一次用户手势才能解锁 Web Audio —— 点一下卡片就解锁了，之后都正常。

## 实现

| 半边 | 文件 | 职责 |
|---|---|---|
| Host | `index.js` | 把每个音色渲染成 16-bit PCM WAV 写进临时目录，用系统自带播放器播放（Windows `SoundPlayer`、macOS `afplay`、Linux `paplay`），监听 `agent/turn-stopping`，并在 `/api/turn-chime` 下注册四条精确的 fetch 路由。 |
| Client | `client.js` | 只注册一行设置项 `turn-chime`（order 30），画开关、音色网格、音量滑块，试听走页面内的 Web Audio。 |

偏好数据形状：`{ enabled: boolean, voice: 'bloom' | … | 'blip', volume: 0..1 }`。

插件加载时会写一份 `%TEMP%\dsh-turn-chime\boot.json`（`bootedAt`、`voices`、`previewRepeats`）。**已经 import 过的 ES 模块无法在不重启进程的情况下被替换**，所以想确认「运行中的进程到底拿着哪份音色表」，看这个文件，不要靠猜。

### 这个插件必须遵守的三条 Cordis 规则

1. **不要导出普通的 `Config` 对象。** Cordis 会把模块的 `Config` 导出当成 standard schema 来校验 entry 配置，普通对象会让 entry 直接挂掉：`TypeError: Cannot read properties of undefined (reading 'validate')`。默认值放在 `DEFAULT_CONFIG` 里。
2. **只要碰 connection 服务就必须 `inject = ['connection']`。**
3. **`connection.rpc.handle()` 不能从插件里调用。** 它的 `rpc` 和 `fetch` getter 都会把 `owner` 解析成**读取它的那个 ctx**，然后 `rpc.handle` 去访问 `owner.webServer` —— 这个属性只有 connection 服务自己的 fiber 才允许注入。结果是 entry 报 `cannot get property "webServer" without inject` 死掉、通道从未注册，请求全部落到 SPA 静态资源兜底上，而那个 handler 对任何非 `GET`/`HEAD` 一律回 **405**。精确的 `connection.fetch.register({ path, methods })` 路由走的是 `owner.effect(...)` 分支，不需要额外注入。

## 测试

```powershell
node tests/check.mjs          # 13 项宿主检查，试运行模式：不会出声
node tests/entry.mjs          # 用真的 Cordis 加载 entry 并驱动它
node tests/smoke.mjs          # 用桩模块加载器加载 client.js 并渲染
node tests/profile-load.mjs   # 只读：打印 profile 的 bundle 解析结果
```

`check.mjs` 覆盖：每个音色的 WAV 容器、音量的下限与上限、偏好归一化、`state`、`save` 及其重启与部分合并、`preview`/`play` 与精确的路由集合、非 JSON 请求体、关闭状态、一次预览两遍、以及每个结束的 Turn 只响一次。

`entry.mjs` 与 `profile-load.mjs` 需要本机装了 DSH；它们先读 `DSH_INSTALL_DIR`，再探常见安装目录，找不到就打印 skip 正常退出。

`smoke.mjs` 不需要 DSH：用桩 `window.__ModuleLoader__` + 桩 React + 桩 Cordis ctx 把 `client.js` 加载起来，渲染两次（加载态、宿主应答后的就绪态），断言设置项 id 与 order、22 张音色卡片、开关状态、音量滑块、单个用主题 token 写的 `<style>`，以及页面发出的那个请求体。

## 关掉或卸载

在 **设置 → 插件** 里把 `dsh-turn-chime` 设为关闭，或者从 `dsh.profile.bundles` 里删掉。除了 `~/.dsh/turn-chime.json` 和临时 WAV，插件不碰 profile 目录以外的任何东西。

## 许可

MIT，见 [LICENSE](LICENSE)。
