# 第二轮复核（t5）— 交付判定

**结论：可以交付（PASS）。** R1 / R8 / R2 三项修正与代码行为一致并有实跑证据；`node selftest.mjs` 32 PASS / 0 FAIL（exit 0），全程 mock fetch、只写系统临时目录；t2 的两处代码修复回归通过；未发现新的说明—行为矛盾。遗留 1 条低风险提示（N1，JSON 往返的数值边界）与若干环境边界，均不阻塞交付。

- 复核对象：t4 对 R1（README 序列化表述）、R8（内置规则 `/i`）、R2（注释行号）的修正，以及 R3（selftest 用例并入）。
- 复核方式：静态逐条对码 + 独立实跑（3 个临时脚本，12 + 2 + 22 项断言）+ 回归 t2 的两个修复脚本。
- 本轮只新增本文件，未修改任何源码或既有文档；验证脚本位于系统临时目录，不入仓库。
- 环境（沿用 t3 已取证事实）：DSH 0.2.2-rc.5、@earendil-works/pi-ai 1.3.0、cordis 4.1.0、Node v22.23.2；插件目录 `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`。

---

## 1 R1：README 关于 JSON 重写的表述

### 1.1 修正后的文本（行号以当前工作区为准）

- 英文第 3 条（`README.md:17`）："A JSON body is read in full and re-serialized whenever extraction finds an image or text: the byte formatting changes (whitespace is dropped) while the JSON semantics stay the same. A JSON response with neither images nor text is returned untouched, as are empty, oversized and non-JSON bodies."
- 英文第 6 条（`README.md:20`）："…For a single JSON response the synthetic frame is only appended when the last frame carries `candidates[0]`; other shapes get no synthetic frame, though they may still be re-serialized when extraction finds images or text (step 3)."
- 中文第 3 条（`README.zh.md:17`）："JSON 会先完整读入，只要提取到图片或文本就会重新序列化——字节排版会变（空白被压掉），JSON 语义不变；既无图片也无文本、或为空/超限/非 JSON 的响应体则原样返回。"
- 中文第 6 条（`README.zh.md:20`）："一次性 JSON 响应只在最后一帧带 `candidates[0]` 时才补；其它形状不补合成帧，但若提取到图片或文本仍会按第 3 条重新序列化。"

### 1.2 代码分支（`index.js`，逐条对位）

| 表述 | 代码 | 判定 |
| --- | --- | --- |
| 完整读入 | `:536` `const text = await response.clone().text()` | 一致 |
| 空 / 超限原样 | `:537` `text.length === 0 \|\| Buffer.byteLength(text, 'utf8') > MAX_BYTES` → return；`MAX_BYTES = 64 * 1024 * 1024`（`:44`） | 一致 |
| 非 JSON 原样 | `:540-542` `JSON.parse` 失败 → `return response` | 一致 |
| 无图无文本原样 | `:543-545` `frames` + `extractImages`，`collected.images.length === 0 && collected.texts.length === 0` → return | 一致 |
| 只要提取到图片或文本就重建 | `:547-551` 先 `land` 落盘，然后 `:565-569` 无条件 `new Response(JSON.stringify(payload), { status, statusText, headers: cleanHeaders(response) })` | 一致 |
| 补合成帧条件 | `:554-563` 仅 `provider.protocol === 'gemini'`；`last = frames[frames.length - 1]`；`last?.candidates?.[0]` 存在且 `finishReason === undefined` → 写 `'STOP'` | 一致 |
| 其它形状不补帧、但可能重建 | 条件不满足则不写 `finishReason`；`collected` 非空时仍走 `:565` 重建 | 一致 |

`extractImages` 的 `texts` 覆盖三种协议：`lib/protocols.js:125`（gemini part.text）、`:139-141`（openai message.content / content[].text）、`:155`（anthropic text block），因此第 3 条把"文本"写成触发重建的条件与实现吻合。

### 1.3 实跑证据（`C:\Users\Administrator\AppData\Local\Temp\t5-r1-check.mjs`）

脚本加载真实 `index.js`、mock `globalThis.fetch`，用带可识别空白的原始 JSON 观察返回体，结果 **12 PASS / 0 FAIL，exit 0**：

| 用例 | 断言 |
| --- | --- |
| A 带 `finishReason:"STOP"` + inlineData + 文本 | 重建（**257 B → 222 B**）、`JSON.parse` 深相等、图片 base64 保留、`finishReason` 仍为 `STOP`（不重复补帧） |
| B 只有 `promptFeedback`（无图无文本） | 原样返回（字节相同） |
| C 非 JSON（`<html>…`） | 原样返回 |
| D 空 body | 原样返回 |
| E 仅文本、无 `finishReason` | 重建 + 补 `'STOP'` + 文本保留 |
| F 数组多帧、最后一帧无 `finishReason` | 只给最后一帧补 `'STOP'`，首帧不动 |

结论：t4 修正后的第 3/6 条与实现一致；t3 报告的 R1 已闭合。

### 1.4 边界说明

- "oversized"分支未实跑 64 MB（成本考虑）：按 `:537` 代码核对，且 `README.md:23` / `README.zh.md:23` 已说明"JSON 分支此时已完整读入、SSE 分支读到上限即停止"，与实现一致。
- **N1（低）**：`JSON.parse` → `JSON.stringify` 对 `> 2^53` 的整数与 `-0` 不是严格无损（会丢精度/归一化），所以"语义不变"在极端数值形状下并非数学意义上的恒等。Gemini 响应中的 `tokenCount` 等为小整数、图片数据是 base64 字符串，实际不受影响；仅作为文档措辞的边界提示。

---

## 2 R8：内置规则 path 的 `/i`

### 2.1 文档

- 英文表 `README.md:56`（gemini）、`:57`（vertex，写 "same path" 指向 `:56`）、`:58`（openai-chat）、`:59`（anthropic）均带 `/i`；说明行 `README.md:61`："All built-in `path` patterns carry the `/i` flag, so matching is case-insensitive."
- 中文同步：`README.zh.md:56-59` 表同形（vertex 写"同一 path"），说明行 `README.zh.md:61`："内置 `path` 均带 `/i` 标志，匹配大小写不敏感。"

### 2.2 源码

`lib/protocols.js` 的 `DEFAULT_PROVIDERS` 四条规则：

- `:14` gemini：`path: '/(?:stream)?generateContent$/i'`
- `:19` vertex：`path: '/(?:stream)?generateContent$/i'`
- `:24` openai-chat：`path: '/chat/completions$/i'`
- `:29` anthropic：`path: '/v1/messages$/i'`

解析与匹配：`toRegExp`（`:76-94`）对 `/pattern/flags` 字面量取 flags、对裸源码默认 `'i'`；`matches`（`:57-67`）用 `parsed.pathname` 做 `test`。四行文档与源码逐字一致。

### 2.3 实跑证据（`C:\Users\Administrator\AppData\Local\Temp\t5-r8-check.mjs`）

**2 PASS / 0 FAIL，exit 0**：

- `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-x:GenerateContent`（大写 `G`/`C`）→ 命中 gemini 规则并落盘 1 张 PNG；
- `POST https://api.openai.com/V1/Chat/Completions`（大写 `C`/`C`）→ 命中 openai-chat 规则并落盘 1 张 PNG。

说明：该脚本首跑出现 1 个 FAIL，原因是脚本自身的 mock `url.includes('chat/completions')` 区分大小写、没有返回 openai 形状响应；把 mock 改成小写比较后 2/2 通过。这是验证脚本的缺陷，不是插件缺陷，已修正并记录在此以免误读。

---

## 3 R2：注释行号引用

- 全仓源码/文档范围搜索 `(index|protocols|client|selftest)\.js:\d+`，命中 **仅 1 处**：`lib/protocols.js:200` 的注释 "设置页保存的是驼峰 `dataUrl`（`index.js:726`）…"。
- `index.js:726` 实际内容：`encoding: rule.encoding === 'base64' || rule.encoding === 'dataUrl' ? rule.encoding : undefined,` —— 与注释所指的设置页保存逻辑一致。
- `lib/protocols.js:201` 的修复代码 `String(encoding).toLowerCase() === 'dataurl'` 保持不变，t4 未触碰。
- `docs/` 下 t1/t2/t3 报告里的行号是各自时点的快照（且描述的是审计时的源码状态），不属于"源码注释引用"范围，本轮未改。

结论：R2 已闭合。

---

## 4 R3：selftest 并入与安全边界

- `cd C:/Users/Administrator/.dsh/plugins/dsh-gemini-image && node selftest.mjs` → **exit 0，PASS 32 / FAIL 0**，末行"全部通过；临时目录 C:\Users\ADMINI~1\AppData\Local\Temp\genimg-WUACCb"（原 22 项 + 新增 10 项）。
- 新增断言（`selftest.mjs`）：
  - dataUrl 系列 5 项：`encoding=dataUrl` 落盘（`:288`）、字节一致（`:289`）、`encoding=DATAURL` 落盘（`:300`）、字节一致（`:301`）、`encoding=base64` 不接受 data URL（`:311`）；
  - request-headers 系列 5 项：Gemini baseURL 注入（`:319-323`）、Vertex baseURL 注入（`:324-328`）、geminiapi 路由名兜底（`:329`）、非 Gemini baseURL 不注入（`:330-333`）、无 sessionId 不写头（`:334`）。
- 不联网：`:100` `globalThis.fetch = originalFetch`（全量 mock），mock 的 URL 分支在 `:36-84`；任何未匹配的 URL 会返回 `undefined` 并在插件内抛错，不会退回真实网络。运行耗时正常（无 DNS/TLS 等待）。
- 不碰真实目录/DSH：`selftest.mjs:8-10` 只 import `node:fs/promises`、`node:os`、`node:path`，`:148` 只 import 本地 `./index.js`；工作目录 `:12` `mkdtemp(join(tmpdir(), 'genimg-'))`；假 `sessions.get` 返回 `cwd = work`；落盘断言用 `join(work, name)`（`:289`、`:301`）。文件头 `:2` 也写明"不联网、不碰 DSH"。

---

## 5 回归：t2 的两处代码修复未被 t4 破坏

| 验证 | 命令 | 结果 |
| --- | --- | --- |
| dataUrl 大小写 | `node C:/Users/Administrator/AppData/Local/Temp/t3-dataurl-verify.mjs` | exit 0；`dataUrl` / `dataurl` / `DATAURL` / `base64` 各落盘 1 张 PNG，字节一致 |
| request-headers 判定 | `node C:/Users/Administrator/AppData/Local/Temp/t3-headers-verify.mjs` | exit 0；7/7（profile 真实 baseURL 注入、geminiapi+Gemini、Vertex、DeepSeek 不注入、无 baseURL 非 gemini 不注入、双空兜底注入、无 sessionId 不注入） |

补充：`git diff --stat` 中 `index.js` 仅 12 行（t2 的 request-headers 改动），文件 mtime 21:48 早于 t4 的 22:49-22:54；`lib/protocols.js` 的 dataUrl 修复在 `:201` 原样保留。t4 未再触碰这两个文件。

---

## 6 中英同步与"新矛盾"排查

- 第 3 / 6 条：`README.md:17,20` 与 `README.zh.md:17,20` 语义一致（完整读入、提取到图片或文本即重建、语义不变、无图无文本/空/超限/非 JSON 原样；JSON 补帧的条件与例外）。
- 内置规则表：`README.md:56-59` 与 `README.zh.md:56-59` 同形；说明行 `:61` 中英同步。
- Boundaries / 边界：`README.md:23` 与 `README.zh.md:23` 同义（含 64 MB 行为与代理前缀剥离）。
- Gemini-only 合成帧：`README.md:70` "Gemini-only synthetic frame" 与中文 `README.zh.md:70` 对应。
- 逐条比对 t4 的实际变更（`git diff`）：只改第 3 条、第 6 条、表 4 行的 `/i`、说明行、以及 `lib/protocols.js:200` 注释与 `selftest.mjs`；未发现与代码相悖的新表述，也未发现中英不一致。

---

## 7 遗留风险（按严重度）

- **N1（低，本轮新增）**：JSON 往返对 `> 2^53` 整数、`-0` 不严格无损（见 §1.4）；Gemini 实际响应形状不受影响。
- **R4（低，继承 t3）**：本轮仍未发真实 Gemini 请求；在线出图链路只有 12-11 日志佐证（`dsh-gemini-image.log` 中 `hit gemini … 200`），测试覆盖为 mock。
- **R5（低，继承 t3）**：插件加载证据来自运行期路由探测（`GET /plugins/dsh-gemini-image/providers` → 200 + 4 条内置规则）与 profile 配置，不是 DSH 内部加载时序快照。
- **R6（低，继承 t3）**：12-13 17:19 有一次 bundle `disable` 审计记录但无对应 `enable`；当前配置与运行期均显示已启用。
- **R7（低，继承 t3）**：试算区"不模拟宿主代理前缀剥离"属设计声明，与 `client.js` 实现一致。
- 交付流程：改动仍未 `commit` / `push`（t2、t4 均如此），提交时建议把源码（`index.js`、`lib/protocols.js`、`selftest.mjs`）与文档（`README*`、`docs/*`）分开成两个提交，并把本轮两个临时脚本的断言并入 `selftest.mjs` 后再提交。

---

## 8 可交付判定

**可以交付（PASS）。** 判定依据：

1. R1 已闭合：README 第 3/6 条与 `rewriteJson` 的真实分支逐条一致，实跑 12 断言证明"带 finishReason + 图片 + 文本"的 JSON 确实被重建（257→222 B）且语义深相等，而空/超限/非 JSON/无图无文本原样返回；
2. R8 已闭合：内置规则表 4 条 path 与 `protocols.js:14/19/24/29` 完全一致，大小写路径实测 2/2 命中；
3. R2 已闭合：全仓唯一行号引用 `index.js:726` 与代码一致；
4. R3 并入后 `selftest` 32 PASS / 0 FAIL（exit 0），无联网、无真实目录副作用；
5. 回归确认 t2 的 dataUrl 与 request-headers 两处修复未被 t4 破坏（两套独立脚本 exit 0）；
6. 未发现新的说明—行为矛盾或阻塞缺陷；唯一新增风险 N1 为低，且不影响当前支持的响应形状。

不阻塞的后续建议：把 `t5-r1-check.mjs` 与 `t5-r8-check.mjs` 的断言并入 `selftest.mjs`（让 R1/R8 的回归成为仓库自测的一部分）；`README.md:17` 的 "semantics stay the same" 可加一句"数值精度按 JSON 数据模型"（可选）。

---

## 9 证据清单（命令 / 退出码）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `node selftest.mjs` | 0 | PASS 32 / FAIL 0；末行"全部通过；临时目录 …genimg-WUACCb" |
| 2 | `node …/t5-r1-check.mjs` | 0 | 12 PASS / 0 FAIL；A 257→222 B 重建、语义深相等；B/C/D 原样；E 补 STOP；F 多帧只补最后一帧 |
| 3 | `node …/t5-r8-check.mjs` | 0 | 2 PASS / 0 FAIL；大写 `:GenerateContent` 与 `/V1/Chat/Completions` 均命中并落盘 |
| 4 | `node …/t3-dataurl-verify.mjs` | 0 | dataUrl / dataurl / DATAURL / base64 4/4 落盘 |
| 5 | `node …/t3-headers-verify.mjs` | 0 | 7/7 注入判定符合预期 |
| 6 | `git diff --stat` / `git status --short` | 0 | README.md 31、README.zh.md 31、index.js 12、lib/protocols.js 6、selftest.mjs 83；`index.js` mtime 21:48 未再改 |
| 7 | `grep -rn "(index\|protocols\|client\|selftest)\.js:\d+"` | 0 | 仅 `lib/protocols.js:200` → `index.js:726` |
| 8 | `sed -n` 读取 `index.js:536-569`、`lib/protocols.js:14/19/24/29/200-207`、`README*:17/20/23/56-59/61` | 0 | 见 §1-§3 的引文 |

## 10 附：本轮临时脚本（不入仓库）

| 脚本 | 作用 |
| --- | --- |
| `C:\Users\Administrator\AppData\Local\Temp\t5-r1-check.mjs` | R1：JSON 重建/原样分支 + 补帧条件 + 语义深相等（12 断言） |
| `C:\Users\Administrator\AppData\Local\Temp\t5-r8-check.mjs` | R8：大写路径命中内置规则（2 断言） |

（`t3-dataurl-verify.mjs`、`t3-headers-verify.mjs`、`t3-reserialize-check.mjs` 为 t3 已交付脚本，本轮复用前两个做回归。）
