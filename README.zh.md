# dsh-gemini-image

[English](README.md) | **中文**

把模型接口返回的图片直接显示在 DeepSeek Harness 聊天里——图片落成工作区文件，并在当轮 assistant 消息中内联渲染。

## 为什么需要它

DSH 的 Gemini 适配器（`@earendil-works/pi-ai`）只映射 `part.text` 与 `part.functionCall`。图片以 `candidates[].content.parts[].inlineData` 到达，**在解析阶段就被丢弃**；DSH 的 `StreamChunk` 词汇表里也没有图片块。能出图的 Gemini 模型往往在图片旁边只给很少或零文本，于是这一轮 assistant 消息看起来是空的。这条流还可能在没有 `finishReason` 的情况下结束，pi-ai 报 `Google stream ended without a finish reason`，DSH 当成 TRANSPORT 错误并重试。

本插件工作在适配器之下、`fetch` 层：原始字节照常送到模型提供方，图片在旁路被救下来。

## 工作原理

1. `apply` 时包装一次 `globalThis.fetch`，卸载时还原。
2. 每个请求 URL 与规则表（内置 + 用户规则）匹配。不命中就原样透传，连响应体都不读。
3. 命中的 `2xx` 响应：SSE 逐帧原样转发并同时解析；JSON 会先完整读入，只要提取到图片或文本就会重新序列化——字节排版会变（空白被压掉），JSON 语义不变；既无图片也无文本、或为空/超限/非 JSON 的响应体则原样返回。
4. base64 内联图片被解码后写入会话工作区；只接受 `image/jpeg`、`image/jpg`、`image/png`、`image/webp`。
5. `llm/stream` 这一轮结束时，追加 `![生成图像](file)` 文本块，前端 `resolveWorkspacePath(cwd, path)` 才能把它渲染出来。模型自己的正文末 8192 字符里已经引用过同名文件时，不再重复追加。
6. 命中的 Gemini 流结束时仍没有 `finishReason`，就追加一个合成的 `finishReason: "STOP"` 帧，让 pi-ai 正常收尾，而不是让 DSH 重试。一次性 JSON 响应只在最后一帧带 `candidates[0]` 时才补；其它形状不补合成帧，但若提取到图片或文本仍会按第 3 条重新序列化。
7. 第 2–6 步任何环节失败（URL 解析不了、响应体读不出、目录写不了）都静默降级为透传，不影响推理本身。

边界：命中的请求必须有可解析的 URL；非 `2xx` 响应原样返回；超过 64 MB 的响应体不解析、不改写（JSON 分支此时已把响应体完整读入，SSE 分支读到上限即停止读取与转发）；本机代理前缀 `http://127.0.0.1:<port>/bili/<原始 URL>`（或 `/__bili/`）会先剥掉再匹配。

## 安装

要求：DSH `>=0.2.0-rc.1 <0.3.0-0 || >=0.2.2-0 <0.3.0-0`，Node `^22.19.0 || >=24.0.0`。

```bash
# 从 npm 安装
dsh plugin --profile web add dsh-gemini-image

# 从 GitHub 仓库安装
dsh plugin --profile web add github:<user>/<repo>

# 从 npm pack 产出的本地 tarball 安装
dsh plugin --profile web add ./dsh-gemini-image-0.2.0.tgz
```

`--profile` 换成你实际运行的 profile（示例用 `web`）。**安装或更新后必须重启 DSH**：宿主侧是启动时静态装载的，运行中的进程会一直用旧代码，直到重启。

## 配置

打开 设置 → **图片直显**（英文界面 Inline Images），区块 id 为 `gemini-image`，仅 Web 平台。

- **概览格**：生效规则数、自定义规则数、仍启用的内置规则、已删除的内置规则。
- **规则列表**：自定义在前、内置在后；行的位置就是匹配优先级；已删除的内置规则单独分组，可恢复。
- **编辑卡**：`id`、`when.host`、`when.hostSuffix`、`when.path`（`/pattern/flags` 字面量或裸正则源码）、`protocol`（`gemini` | `openai` | `anthropic` | `custom`）。选 `custom` 还需至少一条 `images[]`，含 `dataPath`（必填）、`mimePath`（可选）、`encoding`（`base64` | `dataUrl`，可选）。
- **试算区**：粘贴一个 URL，本地按与宿主相同的规则语义（`host` / `hostSuffix` / `path` / `protocol`）算出会命中哪条规则，并逐条给出 ✓/✗ 原因。试算不模拟宿主的本机代理前缀剥离，也不模拟 fetch 层的其它判断。
- **保存栏**：未保存改动计数、放弃、保存。写入前会校验：`id` 必填且不重复；`host` / `hostSuffix` / `path` 至少一项；`path` 必须能编译；`custom` 规则必须有 `dataPath`。

内置规则（按匹配顺序）：

| id | 匹配 | 协议 |
| --- | --- | --- |
| `gemini` | host `generativelanguage.googleapis.com`，path `/(?:stream)?generateContent$/i` | `gemini` |
| `vertex` | host 后缀 `-aiplatform.googleapis.com`，同一 path | `gemini` |
| `openai-chat` | path `/chat/completions$/i` | `openai` |
| `anthropic` | path `/v1/messages$/i` | `anthropic` |

内置 `path` 均带 `/i` 标志，匹配大小写不敏感。

自定义规则排在内置之前；命中第一条即生效，每个请求只用一条规则。

规则经 profile 的 configEditor（cordis 配置层）持久化，不写进插件目录。保存后设置页会提示需要重启插件。

## 已知限制

- **必须重启**：安装、更新、改规则都要重启 DSH（宿主侧是静态装载）。
- **合成帧只对 Gemini**：合成的 `finishReason` 只加给 Gemini 协议的流。
- **实际生效的协议**：真正会在对话流里返回图片的是 Gemini 与 Vertex AI。`openai` 与 `anthropic` 两条提取路径面向响应里确实带图片字段的兼容网关。这两条内置规则只有 `path`、没有 `host`，所以官方 OpenAI / Anthropic 端点上的同路径请求同样会命中——只是这些响应里没有可提取的图片，因此不会落盘。
- **图片类型**：只写 JPEG、PNG、WebP，其它 MIME 一律跳过。
- **存档位置**：会话工作区目录（DSH 为该会话显示的那个文件夹），不是插件自有的目录。模型声明的文件名只有在严格像图片名时才采用，否则插件生成 `gemini-<时间戳>-<序号>.<ext>`。已有文件绝不覆盖：只依次尝试两个候选名，两个都被占用就跳过这张图。
- **拿不到会话工作区**：不写文件。插件刻意拒绝退回到进程 cwd，避免污染。
- **不重复引用**：只比对已落盘的文件名，且只回看模型正文末尾 8192 字符；那里已经写出该文件名时，不再追加引用。
- **纯路径内置规则**：`openai-chat` 与 `anthropic` 会匹配任何主机上的该路径（包括上一条提到的官方端点）。若觉得太宽，可在设置里删除该内置规则，再加一条带 host 的自定义规则。
- **诊断**：设 `DSH_GEMINI_IMAGE_DEBUG=1`（或在 `index.js` 同级放一个 `.debug` 文件）后日志写入 `~/.dsh/logs/dsh-gemini-image.log`；2 MB 轮转且只保留上一份 `.1`（轮转失败静默跳过），URL 里的 `key` / `token` / `api_key` 参数会脱敏。

## 文档

- [docs/FIX-PLAN.md](docs/FIX-PLAN.md) — 实现与修复记录，含评审发现（中文）。
- [docs/LICENSE-DECISION.md](docs/LICENSE-DECISION.md) — 为什么选 MIT（中文）。

`docs/` 不在 npm tarball 里（在 `files` 白名单之外），请在仓库中阅读。

## 许可证

MIT。见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
