# 文档—行为一致性审计（DOC-AUDIT）

- 审计对象：`C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`
- 审计范围：`README.md`、`README.zh.md`、`package.json`、`locale/*.json`、`client.js` 设置页文案
- 证据源：`index.js`、`client.js`、`lib/protocols.js`，以及运行环境官方源码
- 运行环境：DSH `0.2.2-rc.5` + `@earendil-works/pi-ai 1.3.0`（源码位于 `D:\DSH\DSHharness\resources\app.asar`，路径写作 `app.asar:/dsh/node_modules/...`）
- 审计方式：只读。每条对外声明当待证命题，逐条找代码证据。未修改任何被审计文件。
- 判定口径：**成立** = 声明与实现一致；**不成立** = 实现与声明矛盾；**无法判定** = 现有源码不足以证明或证伪。

> 结论速览：11 条高风险声明中，**2 条不成立**（#3 64 MB 边界、#7 openai/anthropic 不会在官方端点触发），**2 条只部分成立**（#6 去重范围、#11 试算台匹配器），其余成立但多数需要补边界措辞。另有 **1 条功能性缺陷**（自定义规则 `encoding: dataUrl` 永不生效）会让 README 的「支持 base64 | dataUrl」在真实使用中失效。

---

## 一、高风险声明逐条判定

| 声明 | 出处 文件:行 | 判定 | 证据 文件:行 | 建议改法 |
| --- | --- | --- | --- | --- |
| DSH 的 Gemini 适配器只映射 `part.text` 与 `part.functionCall`，`inlineData` 在解析阶段就被丢弃 | `README.md:9`、`README.zh.md:9` | **成立** | `app.asar:/dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js:62`（`part.text`）、`:117`（`part.functionCall`）；全文无 `inlineData`/`inline_data` 分支（grep 命中 0）；`app.asar:/dsh/node_modules/@deepseek-ai/dsh-llm/src/assistant-stream.ts:276` 的 `StreamChunk` 只接受 `'text' \| 'reasoning' \| 'tool-call'`，无图片块类型 | 无需改。可在注释里补一句「因此插件必须在 fetch 层取图，适配器层无补救点」 |
| 无 `finishReason` 时报 `Google stream ended without a finish reason`，DSH 当作 TRANSPORT 重试 | `README.md:9`、`README.zh.md:9` | **成立** | `app.asar:/dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js:210` 抛出该错误；`app.asar:/dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js:1483` 用 `/stream ended (?:before\|without)\b/i` 归类为 `TRANSPORT` | 无需改；「重试」策略在上层，建议措辞改为「被归类为 TRANSPORT（是否重试由上层策略决定）」 |
| 只接受 `image/jpeg`、`image/jpg`、`image/png`、`image/webp` | `README.md:18`、`README.zh.md:18` | **成立** | `index.js:49` `IMAGE_EXT` 恰为四键；`index.js:203-214` `writableOf()` 用 `mimeType.toLowerCase()` 查表，不在表内即丢弃；`lib/protocols.js:188-192` 的 MIME 取自 data URL，最终仍由 `writableOf` 过滤 | 可补「MIME 大小写不敏感」；如需 SVG/AVIF 可另列支持计划，但当前声明准确 |
| 超过 64 MB 的响应体「不碰」（bodies over 64 MB are left alone） | `README.md:23`、`README.zh.md:23` | **不成立** | `index.js:532` `const text = await response.clone().text()` 先**全量读入**再判断；`index.js:533` 超限后才返回原 response（内存已付出）；`index.js:475` SSE 分支 `seenBytes >= MAX_BYTES` 才 `reader.cancel()`，此前已读入并转发至上限 | 改成「不解析、不改写；SSE 读到 64 MB 即停止并关闭，JSON 会先完整读入再放弃改写」。若真要「不碰」，需在解析前检查 `content-length` 或改用受限读取 |
| 日志 2 MB 轮转 | `README.md:75`、`README.zh.md:75` | **成立** | `index.js:51` `MAX_LOG_BYTES = 2 * 1024 * 1024`；`index.js:79-85` `rotateLog()`：`statSync(LOG_FILE).size >= MAX_LOG_BYTES` 时 `renameSync(LOG_FILE, LOG_FILE + '.1')`；`index.js:99-109` `trace()` 先 `rotateLog()` 再 `appendFileSync` | 补一句「只保留上一份 `.1`，更早的历史不保留；rename 失败（文件被占用等）时静默跳过轮转」 |
| 已有文件绝不覆盖——冲突时换唯一名 | `README.md:71`、`README.zh.md:71` | **成立**（附边界） | `index.js:388` `writeFile(join(dir, name), buffer, { flag: 'wx' })`（`wx` 本身拒绝覆盖）；`index.js:385-398` 两个候选名：`base` 与 `gemini-<ts>-<index>-<random>.<ext>`，`EEXIST` 时试下一个，非 `EEXIST` 错误则放弃该图 | 建议补「极端情况下（两个候选名都被占用）该图被跳过，绝不会改写已有文件」。严格说不是「无限重试直到唯一」，声明可微调为「never overwrites; falls back to a random-suffixed name」 |
| 模型正文已引用同名文件时不再追加 | `README.md:19`、`README.md:73`、`README.zh.md:19/73` | **成立**（范围有限，见下条拆分） | `index.js:573-606` `onLlmStream`：`index.js:585-586` 只保留模型正文**末尾 8192 字符**；`index.js:596` `take(sessionId).filter((file) => !produced.includes(file))` 做字面子串判断 | 补「只比对已落盘文件名，且只回看正文末尾 8192 字符」；生成名（`gemini-<ts>-<i>.<ext>`）模型无法预知，实际仅对模型声明的文件名生效 |
| openai 与 anthropic 两条提取路径「只对兼容网关有意义，官方端点不会触发」 | `README.md:69`、`README.zh.md:69` | **不成立** | `lib/protocols.js:11-32` 中 `openai-chat` 规则只有 `path: '/chat/completions$/i'`、`anthropic` 只有 `path: '/v1/messages$/i'`，**都没有 host 约束**；`lib/protocols.js:57-67` `matches()` 只对已定义字段做检查，仅凭 path 即可命中 `api.openai.com/v1/chat/completions`、`api.anthropic.com/v1/messages`；`README.md:74` 自己写明「path-only 规则匹配任意 host」→ 与 `:69` 自相矛盾 | 改为「规则会在官方端点命中（path-only），但这些端点响应里没有可提取的 image 字段，因此不会落盘」。要真正排除官方端点，需给这两条内置规则加 `host` |
| 不命中就连响应体都不读 | `README.md:16`、`README.zh.md:16` | **成立** | `index.js:615-669` `patchedFetch`：`resolveTarget` 返回 `undefined` 时直接 `return response`，未触碰 `response.body`；`Response` 只在命中分支才被 `clone()`/`text()` | 无需改 |
| 非 2xx 原样返回 | `README.md:23`、`README.zh.md:23` | **成立** | `index.js:615-669`：`if (!response.ok) { trace(...); return response }`，在 `wrapSse`/`rewriteJson` 之前 | 无需改 |
| 失败静默降级为透传 | `README.md:21`、`README.zh.md:21` | **成立** | `index.js:615-669` 的 `try { ... } catch (error) { trace(...); return response }`；`wrapSse`/`rewriteJson` 内部各自的解析失败也回退（如 `index.js:536` JSON.parse 失败返回原 `response`） | 无需改；可补「失败只在 debug 日志里留痕，模型侧表现为无图」 |
| 2xx 响应「边解析边把原始字节原样转发给 SDK」 | `README.md:17`、`README.zh.md:17` | **不成立**（仅 SSE 成立） | SSE：`index.js:440-523` `wrapSse` 逐行 `enqueue` 原字节，成立。JSON：`index.js:531-565` `rewriteJson` 走 `clone().text()` → `JSON.parse` → `extractImages` → 需要时改 `finishReason`（`index.js:551-556`）→ `new Response(JSON.stringify(payload), cleanHeaders)` **重新序列化返回**，字节不再原样 | 拆分描述：「SSE 逐帧原样转发；JSON 会先解析、可能补 `finishReason` 后重新序列化」 |
| 本机代理前缀 `http://127.0.0.1:<port>/bili/` 或 `/__bili/` 先剥掉再匹配 | `README.md:23`、`README.zh.md:23` | **成立** | `index.js:116` `PROXY_RE = /^https?:\/\/(?:127\.0\.0\.1\|localhost\|\[::1\]):\d+\/(?:bili\|__bili)\//i`；`index.js:123-133` `unwrapProxy()` 取前缀后剩余部分并 `decodeURIComponent`（结果是 `http(s)` URL 才采用）；`index.js:141` `resolveTarget()` 先 `unwrapProxy` 再匹配 | 补限定「仅 http/https、仅 127.0.0.1 / localhost / [::1]、必须带端口」。README 已举例，够用 |
| `package.json` 的 `engines.dsh` 范围对 0.2.2-rc.5 正确可接受 | `package.json:43-46`（README.md:27 同步） | **成立** | 当前 `engines.dsh = ">=0.2.0-rc.1 <0.3.0-0 \|\| >=0.2.2-0 <0.3.0-0"`，`0.2.2-rc.5` 落在第二段；DSH 确实读取 `engines`（`app.asar:/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/lib/index.js:522` 注释 "its dsh requirements (`engines` and peerDependencies)"；`:1506-1513` `VERSION_FIELDS` 含 `engines`；`:328-350` 不兼容版本判定） | 第二段 range 是冗余的（`0.2.2-0` 已被第一段覆盖）。可简化为 `>=0.2.0-rc.1 <0.3.0-0`；保留也无害，但与 README 27 的文本同步维护成本高 |
| `peerDependencies` 范围正确 | `package.json:47-49` | **成立** | 与 `engines.dsh` 同范围；`app.asar:/dsh/node_modules/@deepseek-ai/dsh-plugin-manager/lib/index.js:522` 表明 DSH 同时考虑 peerDependencies | 与上条一起简化 |
| `files` 白名单与「docs/ 不随 npm tarball 发布」一致 | `package.json:24-32`（`README.md:82` 声明） | **成立** | `files = ["index.js","client.js","lib/*.js","locale/*.json","cordis.patch.yml","LICENSE","NOTICE"]`：未列 `docs/`、`selftest.mjs`、`*.bak-*`；npm 会强制附带 `README.md`/`LICENSE`，但 `docs/` 确实不会发布 | 无需改。可选：把 `selftest.mjs` 也纳入或加入 `.npmignore` 说明，避免仓库与发布物混淆 |
| `dsh.bundle.patch` 指向与 `cordis.patch.yml` 格式正确 | `package.json:57`（`bundle.patch`）、`cordis.patch.yml` 全 3 行 | **成立** | `cordis.patch.yml` 是三行 YAML：`- insert:` / `  - id: dsh-gemini-image` / `    name: dsh-gemini-image`；与官方 bundle 写法一致（对照 `app.asar:/dsh/node_modules/@deepseek-ai/dsh-experimental-badge-skill-bundle/cordis.patch.yml` 的 `- insert: - id / name`） | 无需改 |
| `dsh.client` 字段合法 | `package.json:58-63` | **成立** | `app.asar:/dsh/node_modules/@deepseek-ai/dsh-client-modules/lib/index.js:86-100` 校验：`platform` 必须 string、`inject`/`external` 必须 string[]、`immediately` 必须 boolean；客户端入口固定 `<package>/client.js`（`:263` `?? ${id}/client.js`），本插件 `client.js` 存在 | 无需改 |
| 设置页展示的四条内置规则与 `lib/protocols.js` 内置表一致 | `README.md:52-59`、`README.zh.md:52-59`、`client.js:100-106` | **成立** | `client.js:100-106` `STATIC_BUILTIN` 与 `lib/protocols.js:11-32` `DEFAULT_PROVIDERS` 四条逐字段一致（含 `/i` 标志）；`client.js:693-712` 的 `toRegExp` 与 `lib/protocols.js:76-94` 语义一致 | 无需改 |
| 设置页试算区「uses the same matcher the host uses」 | `README.md:44-50`（Test area 段）、`README.zh.md` 同段 | **不成立** | 规则层一致（上条），但运行时匹配前会先剥本机代理前缀（`index.js:141` → `index.js:123-133`），客户端试算没有该步骤（`client.js` 全文 grep `bili\|127.0.0.1` 0 命中；`client.js:714-722` 只做 `new URL`）；且客户端不模拟 fetch 层的其他步骤（非 2xx、64 MB、debug） | 改成「规则语义与宿主一致（host/hostSuffix/path/protocol），但不模拟本机代理前缀剥离与 fetch 层其他判断」；或在 `client.js` 试算里同样剥前缀 |

---

## 二、补充声明逐条判定（README / 设置页 / locale）

| 声明 | 出处 文件:行 | 判定 | 证据 文件:行 | 建议改法 |
| --- | --- | --- | --- | --- |
| 图片在助手回合内联显示（前端 `resolveWorkspacePath(cwd, path)` 渲染） | `README.md:5`、`README.zh.md:5` | **成立** | `index.js:600-604` `llm/stream` 末尾注入 `![生成图像](<file>)`；`app.asar:/dsh/node_modules/@deepseek-ai/dsh-util-workspace-path/lib/index.js:106` `resolveWorkspacePath(cwd, path)` 存在 | 无需改 |
| 插件工作在适配器之下、fetch 层；只包装 `globalThis.fetch` 一次 | `README.md:11`、`README.md:15` | **成立** | `index.js:615-669` 包装 fetch；`index.js:671-679` `dispose` 只在 `globalThis.fetch === patched` 时还原；`index.js:240-241` 重复包装前先调用 `previous.dispose()` | 无需改 |
| Gemini 未给 `finishReason` 时补一帧合成 `STOP` | `README.md:20`、`README.zh.md:20` | **成立**（附条件） | SSE：`index.js:497` 合成 `{ candidates: [{ content: { parts: [] }, finishReason: 'STOP' }] }`；JSON：`index.js:551-556` 仅当 `protocol === 'gemini'`、`payload` 最后一帧 `candidates[0]` 存在且 `finishReason` 未定义时补 | 补一句边界「JSON 路径要求最后一帧带 `candidates[0]`；结构异常时不做补帧，只降级透传」 |
| 只写 JPEG/PNG/WebP，其他 MIME 跳过 | `README.md:70`、`README.zh.md:70` | **成立** | `index.js:49`、`index.js:203-214`；`index.js:350-356` 无可用图片直接 `return []` | 无需改 |
| 写到 DSH 为该会话展示的工作目录（不是插件目录），拿不到就不写、不退回 cwd | `README.md:71-72`、`README.zh.md:71-72` | **成立** | `index.js:267-288` 优先 `sessions.get(id)` → `header.cwd`（`app.asar:/dsh/node_modules/@deepseek-ai/dsh-session/lib/index.js:1091-1093` 校验必须是绝对路径），依次兼容 `byId`/`list.find`/`getSnapshot`，最后 `sessions.cwd?.(id)`；非绝对路径返回 `undefined`（`index.js:286-287`）；`index.js:354-356` 无目录直接返回 `[]` | 无需改 |
| 模型声明的文件名严格是图片名才采用，否则回退 `gemini-<timestamp>-<index>.<ext>` | `README.md:71`、`README.zh.md:71` | **成立** | `index.js:152-158` `referencedName` 只取 `![](name)`；`index.js:165-171` `safeName`；`index.js:381-383` `STRICT_IMAGE_NAME.test(candidate)` 才采用，否则 `gemini-<Date.now()>-<index>.<ext>` | 无需改 |
| 自定义提取器 `encoding` 支持 `base64` 与 `dataUrl` | `README.md:48`、`README.zh.md:48`、`client.js:97`（`ENCODINGS = ['default','base64','dataUrl']`） | **不成立（功能性缺陷）** | 保存侧 `index.js:722` 保留 `'dataUrl'`；协议侧 `lib/protocols.js:175` 传给 `normalizeData`；`lib/protocols.js:200` 判断写成 `if (encoding === 'dataurl')`（**全小写**），`'dataUrl'` 永不命中 → 走 `lib/protocols.js:204` 的 base64 正则（`/^[A-Za-z0-9+/=\s]+$/`，不接受 `data:` 的冒号与逗号）→ 返回 `undefined`，图片被丢弃 | 修 `lib/protocols.js:200` 为 `String(encoding).toLowerCase() === 'dataurl'`；或 UI 与服务端统一为小写 `'dataurl'`。README 声明本身可保留，但必须先修代码 |
| 日志只记 URL 与状态，`key/token/api_key` 参数脱敏 | `README.md:75`、`README.zh.md:75` | **成立**（范围有限） | `index.js:74-76` `redact()` 只替换 `?key=`/`&key=`/`token`/`api_key`/`access_token` 形式；`index.js:99-109` 日志内容来自 `trace()` 的 URL 与状态，不打印请求头 | 若要覆盖 `x-api-key` 等头部，需另加脱敏；当前声明与实现一致 |
| 规则通过 profile 的 config editor 持久化，保存后需重启 | `README.md:63`、`README.zh.md:63` | **成立**（写入路径正确；「需重启」未经源码证伪） | `index.js:736-759` `saveProviders()`：`ctx.get('configEditor')` + `editor.edit()` 写入 `providers` 与 `disabled`；`index.js:766-814` `controlPanel` 的 POST 走同一路径 | 保留「重启后生效」的保守说法；如 DSH 之后支持热重载需同步更新 |
| 内置规则可单独停用（disabled），停用后在设置页归入 removed 分组、可恢复 | `README.md:48-50`、`locale/zh.json:19`（`ovOrder`）、`locale/zh.json:28`（`neverMatchHint`） | **成立** | `index.js:237` `buildProviders()`；`lib/protocols.js:236-241` 按 `disabled` 过滤；`client.js:775-809` `buildRuntime()` 内置 `off` 时不进候选；`client.js:811-842` `collectErrors` 的 `needMatch` 只在候选为空时报错 | 无需改 |
| 校验规则：id 存在且唯一、host/hostSuffix/path 至少一项、path 可编译、custom 必须有 dataPath | `README.md:48-50`、`locale/zh.json:68-69`、`locale/en.json` 同键 | **成立** | `index.js:695-729` `normalizeProvider()`（`id` 正则 `/^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/`、`when` 三项至少一项、`protocol` 枚举、custom 每项 `dataPath` 必填）；`client.js:811-842` 同集合校验（`idRequired/idFormat/idDuplicate/needMatch/pathInvalid/dataPathRequired`） | 无需改；服务端错误码文案与 locale 已对齐 |
| `locale/*.json` 是插件文案的事实来源、与设置页一致 | 目录结构（`README.md` 未显式声明，`package.json:24-32` 含 `locale/*.json`） | **无法判定**（DSH 侧未证实） | 可确证部分：`locale/zh.json` 与 `locale/en.json` 各 106 键，键集完全一致且与 `client.js:111` 起的内嵌 `DICT` **值 0 差异**（脚本逐键比对）；但 `client.js` 运行时不读 `locale/*.json`，而是 `client.js:1802-1810` `locale.register(NS, { zh: DICT.zh, en: DICT.en })`（内嵌）；`app.asar:/dsh/node_modules/@deepseek-ai/dsh-client-locale/lib/index.js` 只管设置偏好（`LOCALE_IDS ['zh','en']`），未见扫描插件 `locale/*.json` 的逻辑；官方插件 `locale/*.json` 的约定形状是 `{"meta":{"title","description"}}`（见 `app.asar:/dsh/node_modules/@deepseek-ai/dsh-action-cards/locale/en.json`），本插件文件是扁平键值、无 `meta` | 若希望插件详情页/市场页显示多语言标题与描述，补 `meta.title`/`meta.description` 并按官方形状对齐；否则在 README 注明「`locale/*.json` 是 `client.js` 内嵌字典的同步副本，运行时以内嵌字典为准」 |

---

## 三、未发现问题的声明（抽样确认，供交叉核对）

- `README.md:27` 的版本要求文本与 `package.json:43-46` 一致（`>=0.2.0-rc.1 <0.3.0-0 || >=0.2.2-0 <0.3.0-0`，Node `^22.19.0 || >=24.0.0`）。
- `README.md:61`「自定义在前、首条命中、每请求只用一条」与 `lib/protocols.js:39-50`、`lib/protocols.js:236-241` 一致。
- `README.md:82`「docs/ 不随 npm tarball 发布」与 `package.json:24-32` 的 `files` 一致。
- `README.md:86` MIT 与 `package.json` `license: "MIT"`、仓库内 `LICENSE`（1081 B）一致。
- `README.md:75` 的 `.debug` 文件位置（插件目录旁）与 `index.js:64-71` 一致。
- `README.md:19` 与 `README.md:73` 的「不重复追加」在实现上共用同一段逻辑（`index.js:596`），两处措辞不冲突。

---

## 四、结论与修复优先级

**必须修（声明与实现矛盾，会误导使用者）**

1. `README.md:69` / `README.zh.md:69`：删掉「官方端点不会触发」，改为「path-only 规则会在官方端点命中，但提取不到图片，因此不会落盘」；或给 `openai-chat`/`anthropic` 内置规则加 host。这是唯一一处**自相矛盾**（与 `README.md:74`）。
2. `lib/protocols.js:200`：`encoding === 'dataurl'` 与 UI 的 `'dataUrl'` 不一致，导致自定义规则声明支持 `dataUrl` 但实际永远拿不到图。修代码前，README 48 的声明不成立。
3. `README.md:23` / `README.zh.md:23`：把「超过 64 MB 不碰」改成准确描述（不解析/不改写，但会读入或读至上限）。若要兑现「不碰」，需在解析前用 `content-length` 预判。

**建议修（措辞边界）**

4. `README.md:17`：区分 SSE（逐帧原样转发）与 JSON（解析后可能补 `finishReason` 并重新序列化）。
5. `README.md:19` / `:73`：补「只比对落盘文件名，且只回看正文末尾 8192 字符」。
6. `README.md:71`：补「两个候选名都冲突时该图被跳过，绝不覆盖」。
7. `README.md:75`：补「只保留一份 `.1`，轮转失败静默」。
8. `README.md:44-50`：把「same matcher the host uses」限定为「规则语义一致，但不模拟代理前缀剥离与 fetch 层判断」。

**可选（结构性）**

9. `package.json:43-46` / `:47-49`：`engines.dsh` 第二段 range 冗余，可删除并把 README 27 同步成单段。
10. `locale/*.json`：与 `client.js` 内嵌 `DICT` 完全同步，但运行时不读取；若要保持「单一事实来源」，建议让 `client.js` 从 JSON 导入，或在 README 注明用途。若要在插件详情页显示多语言标题/描述，按官方形状补 `meta`。

---

## 五、证据复现方式

`app.asar` 内的证据（pi-ai、dsh-llm、dsh-client-modules、dsh-plugin-manager、dsh-session、dsh-util-workspace-path、dsh-action-cards、dsh-experimental-badge-skill-bundle）用只读 asar 提取脚本读取：

```bash
node /c/Users/Administrator/AppData/Local/Temp/dsh-audit/asar.cjs cat \
  'D:\DSH\DSHharness\resources\app.asar' /dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js
node /c/Users/Administrator/AppData/Local/Temp/dsh-audit/asar.cjs grep \
  'D:\DSH\DSHharness\resources\app.asar' /dsh/node_modules/@earendil-works/pi-ai inlineData
```

插件自身证据用常规 grep：

```bash
grep -n "IMAGE_EXT\|MAX_BYTES\|PROXY_RE\|unwrapProxy\|writeFile(join" \
  /c/Users/Administrator/.dsh/plugins/dsh-gemini-image/index.js
grep -n "DEFAULT_PROVIDERS\|dataurl\|matches\|normalizeData" \
  /c/Users/Administrator/.dsh/plugins/dsh-gemini-image/lib/protocols.js
```

`locale` 与内嵌 `DICT` 的一致性比对（106 键、0 差异）用 Node 脚本执行，产物未入库；需要复跑时可用 `node` 读取 `locale/zh.json`、`locale/en.json` 并逐键对比 `client.js:111` 开始的 `DICT` 字面量。

---

_审计人：doc-auditor（团队 dsh-gemini-image-audit） · 审计时点：2026-12-13 · 只读审计，未修改任何被审计文件_
