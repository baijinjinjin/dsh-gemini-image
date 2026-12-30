# dsh-gemini-image 0.3.1 发布核对清单（发布前门禁 + 实际发布记录）

> **历史记录范围**：本文记录已发布的 0.3.1（`d2e9747` / tag `v0.3.1` / npm `0.3.1`）。2026-12-27 起工作树新增的未发布行为（模型标注仅提示、客户端不再按 `imageCapable` / `hasKey` 拦截发送、已保存选择优先恢复等）见 [HANDOVER.md](HANDOVER.md)；本文的已发布版本、commit、tag、tarball 哈希与门禁记录保持 0.3.1 历史事实。

- 版本：**0.3.1**（DSH 0.3.0 版本线兼容性发布；兼容声明 `^0.3.0-0`）
- 清单更新：2026-12-24（初版 2026-12-21；2026-12-22 补隔离宿主实测、规则保存修复、干净 tarball 记录与 `^0.3.0-0` 范围放宽后的 DSH 0.3.0-alpha.1 加载/API 冒烟；**2026-12-24 最终验收更新：用户重启后的正式 `desktop` 宿主已完成真实侧栏生图验收，captain 已签收；2026-12-24 已发布：npm `dsh-gemini-image@0.3.1` 于北京时间 01:47:28 +0800 发布、`dist-tags.latest = 0.3.1`（最终状态），GitHub `main` 发布提交 `d2e9747`、tag `v0.3.1` 已推送，GitHub Release 已创建；发布后文档状态回填为后续独立提交**）
- 用途：发布前逐项核对的原始门禁；任何阻塞项未通过时不得 commit/tag/push/npm publish。**0.3.1 已发布**，实际时间、产物、哈希与核验见 §1、§3.3、§4–§6。
- 相关文档：[RELEASE-0.3.1.md](RELEASE-0.3.1.md)、[HANDOVER.md](HANDOVER.md)、[UPGRADE-0.3.0.md](UPGRADE-0.3.0.md)、[../README.zh.md](../README.zh.md)

## 1. 当前状态（2026-12-24 已发布）

| 项 | 状态 |
| --- | --- |
| 工作树版本 | `package.json` 的 `version` 与 `dsh.version` 均为 **0.3.1**；`engines.dsh` 与 peer `@deepseek-ai/dsh` 均为 **`^0.3.0-0`**（2026-12-22 放宽，覆盖整个 0.3.0 版本线：alpha.1、rc.1–rc.4、0.3.x 正式版） |
| Git | `main` 发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（短 `d2e9747`，提交时间 2026-12-24T01:36:26+08:00，subject `release: v0.3.1 for DSH 0.3.0 line`）已推送 `origin main`；注释 tag `v0.3.1` 已创建并推送，指向该提交（不回写、不改指向）；[GitHub Release v0.3.1](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建，非草稿、非预发布。**发布后文档状态回填为后续独立提交**，不在发布提交内，也不改 tag 指向 |
| npm | **`dsh-gemini-image@0.3.1` 已发布**：`dist-tags.latest = 0.3.1`（最终状态）；registry `time["0.3.1"] = "2026-12-23T17:47:28.008Z"`，即北京时间 **2026-12-24 01:47:28 +0800**；发布账号 `baijinjinjin`（`npm whoami`）。tarball <https://registry.npmjs.org/dsh-gemini-image/-/dsh-gemini-image-0.3.1.tgz> 下载 83987 B、13 个文件、unpackedSize 297654；shasum `97fe9d12985487430141bfcd86be50a821f9c41e`；integrity `sha512-E5gt2PismySXriTfAtAvXw4H7YMFrpFWY5bNULaoHP8n/2OoXQaAHLx4KTfJrjhwIv8mMW+sPELxQfm2VHTewQ==`。清单核对：`engines.dsh`/peer `^0.3.0-0`，`engines.node` `^22.19.0 || >=24.0.0`，无 `dependencies`/`scripts` 字段。详见 §5 |
| 离线检查 | **2026-12-24 实跑通过**：11 条离线门禁全部 exit 0（含 6 个 `node --check` exit 0）；`node selftest.mjs` **116 PASS / 0 FAIL**、exit 0；`npm pack --dry-run --json` **13 个文件 / 83,987 B**；`git diff --check` exit 0。本轮证据目录 `E=.tmp/final-acceptance-20261224/`：`E/offline-gates.json`、`E/selftest.log`、`E/pack-dryrun.json`（§2） |
| 隔离宿主实测（2026-12-22；2026-12-24 补证） | **隔离阶段通过，仅作补充证据（非正式签收）**：V-R4、V-R5、V-R7 在隔离 `.dsh-t7`（DSH 0.3.0-rc.4，58213）实测通过；重打后的 0.3.1 tarball 在全新临时 home `…dsh-release-031-20261222-clean2`（58214）安装、启动、API mount 与规则保存（API + UI）验证通过；范围放宽为 `^0.3.0-0` 后在隔离 DSH 0.3.0-alpha.1（58215）完成安装、加载、API mount、客户端资源与接口冒烟（§3.4.5）。**2026-12-24 受控 STOP 补证**：插件层 mock 上游缺 `finishReason` 且无 `[DONE]` 时只追加 1 个合成 STOP 帧、仅落盘 1 张 70 B PNG，上游自带 STOP 时不重复追加（`E/stop-mock/result.json`、`E/stop-mock/control.json`）；安装的 `pi-ai@1.9.0`/`@google/genai@3.6.1` 适配器受控验证见 `E/adapter-stop/cases.json`（§3.2 V-R8） |
| 正式桌面宿主验收 | **通过 / 已签收（2026-12-24，captain）**：用户重启后正式 `desktop` 新宿主 pid 2728（启动 2026-12-23 23:54:37 +0800，监听 `127.0.0.1:62375` GUI 与 `8326`；旧 49797 已关闭），`plugin_manager` 显示 `include:dsh-gemini-image enabled=true`、`fiberPhase=active`；desktop symlink 指向工作树（0.3.1 / `^0.3.0-0`）；无凭证 `GET /plugins/dsh-gemini-image/providers` → 401（`E/formal-runtime.json`）。正式已登录窗口真实侧栏生成成功，记录 `gen-my0dgrcd-bd213c`（`gen-1798044832677-0.jpg`，JPEG 240,290 B）；V-R1–V-R8 判定见 §3.2 |
| 提交 / 打 tag / 推送 / 发布 | **已执行完成（2026-12-24）**：发布提交 `d2e9747`、注释 tag `v0.3.1` 与 GitHub Release 已推送/创建；npm `0.3.1` 于北京时间 01:47:28 +0800 发布，`latest = 0.3.1`；记录见 §4、§5 |

> 本清单的「当前状态」已按 2026-12-24 实际发布结果更新；发布产物与核验见 §4–§6。**隔离宿主实测不能替代正式桌面验收与签收。**

## 2. 离线门禁（每次修改代码或文档后重跑）

```powershell
Set-Location 'C:\Users\Administrator\.dsh\plugins\dsh-gemini-image'
node --version
node --check index.js
node --check client.js
node --check selftest.mjs
node --check lib/generate.js
node --check lib/protocols.js
node --check lib/records.js
node selftest.mjs
npm pack --dry-run --json
git diff --check
git status --short
```

预期与判据：

- [x] 上述语法检查全部 exit 0。2026-12-21 实测环境：Node v22.23.2、npm 10.9.8、Windows。**2026-12-22 修复规则保存 bug 后重跑**：Node v22.23.2、npm 10.9.8；`index.js`、`client.js`、`selftest.mjs`、`lib/generate.js`、`lib/protocols.js`、`lib/records.js` 六个 `node --check` 全部 exit 0。**2026-12-24 实跑复核**：11 条离线门禁全部 exit 0，6 个 `node --check` 全部 exit 0（Node v22.23.2、npm 10.9.8；`E/offline-gates.json`）。
- [x] `node selftest.mjs`：**2026-12-22 重跑实测输出 116 行 PASS / 0 FAIL、exit 0（“全部通过”）**，日志见 `.tmp/release-check/selftest-20261222.log`；**2026-12-24 实跑重跑同为 116 PASS / 0 FAIL、exit 0**（`E/selftest.log`）。相对 0.3.0 的 93 项：改写 3 项旧鉴权断言，新增/改写共 24 项，净增 21 项，2026-12-21 记录为 **114 项**；2026-12-22 修复规则保存 bug 时 `selftest.mjs` 新增 2 条 H-7 回归断言（保存的配置无 `undefined` 字段、`when` 空数组不会伪造有效匹配条件 → 400），故修复后总数为 **116 条**。离线自测，不联网。
- [x] `npm pack --dry-run --json`：**13 个文件**，白名单不变：`LICENSE`、`NOTICE`、`README.md`、`README.zh.md`、`client.js`、`cordis.patch.yml`、`index.js`、`lib/generate.js`、`lib/protocols.js`、`lib/records.js`、`locale/en.json`、`locale/zh.json`、`package.json`。`docs/`、`selftest.mjs`、`.tmp/` 不在包内。2026-12-22 重跑 exit 0（记录 `.tmp/release-check/pack-dryrun-20261222.json`）；**2026-12-24 实跑**：13 个文件 / **83,987 B**、exit 0（`E/pack-dryrun.json`）；修复后实际重打的新 tarball 清单见 §3.4.4（以 `.tmp/release-check/npm-pack-clean2.json` 为准，**不要引用修复前的旧 `.tmp/release-check/npm-pack.json`**）。
- [x] `git diff --check` exit 0（2026-12-24 复跑同样干净）；`git status --short` 无意外文件。`.tmp/` 是未跟踪草稿与验收证据（约 793MB，含敏感名文件，未被 `.gitignore` 忽略），**不要加入提交、不要 `git add -A`**；发布轮只显式暂存明确文件。
- [x] 文档一致性复核（2026-12-21 初版已核对，发布前需重做一次；2026-12-22 改稿后仍需整体重做；初版 50 条 Markdown 链接均指向本地已存在的文件，GitHub `blob/main` 链接按本地路径映射，代码块围栏成对）：
  - 当前文档中的版本：0.3.1、`^0.3.0-0`、Node 要求（DSH 宿主 `^24.22.3 || >=26.13.1`；插件 `engines.node` `^22.19.0 || >=24.0.0`）与 `package.json` 一致。
  - `README.md` / `README.zh.md` 的安装示例为 `dsh-gemini-image@0.3.1`、`github:baijinjinjin/dsh-gemini-image`、`./dsh-gemini-image-0.3.1.tgz`；文档链接指向实际存在的 `docs/*.md`。
  - 当前文档不能残留占位符 `<user>/<repo>`、旧 tarball 名 `dsh-gemini-image-0.3.0.tgz` 或把 0.3.0 写成当前最新版（历史发布说明中的旧范围除外）。
  - `docs/` 不在 npm 包内：README 中链接用 GitHub `blob/main` 绝对 URL 的，`main` 已推送后应逐个打开确认可访问；发布后回填文档本身的改动需等后续独立文档提交推送后才在远端可见。
  - 2026-12-22 晚已同步版本范围与当前测试数：`README.md` / `README.zh.md`、`docs/HANDOVER.md`、`docs/RELEASE-0.3.1.md`、本清单写明 `^0.3.0-0`、规则保存修复、selftest 116 项与隔离/alpha.1 实测边界；`docs/UPGRADE-0.3.0.md` 保留 0.3.0-rc.4 适配前只读审计原文（历史依据），`docs/RELEASE-0.3.0.md` 保留 0.3.0 的历史范围。发布前全文一致性复核已完成；发布后状态回填由后续独立文档提交完成。
- [x] 真实桌面端验收不包含在本节；不得用 `selftest.mjs` 通过代替 §3。**隔离宿主（`.dsh-t7` / `clean2`）的实测也不能代替正式桌面签收。**

## 3. 真实宿主验收与最终签收（2026-12-24 完成）

**最终结论：通过，captain 已签收。** 用户重启后的正式 `desktop` 宿主（pid 2728，监听 127.0.0.1:62375 GUI / 8326；旧 49797 已关闭）已实际加载工作树 `dsh-gemini-image@0.3.1`（`plugin_manager`：`include:dsh-gemini-image enabled=true / fiberPhase=active`），并完成真实侧栏生图与再次选用。下方 §3.4 是 2026-12-22 起的隔离验证历史，仅作补充证据，不再是当前验收状态。

### 3.1 最终环境与证据

- 宿主：Windows 正式桌面 `D:\DSH\DSHharness\DeepSeek Harness.exe`，新宿主 pid 2728（2026-12-23 23:54:37 +0800 启动）。插件入口 `C:\Users\Administrator\.dsh\profiles\desktop\node_modules\dsh-gemini-image` 为符号链接，realpath 指向工作树；`package.json` 的 `version` 与 `dsh.version` 均为 0.3.1，兼容声明 `^0.3.0-0`。
- 无凭证 HTTP：`GET 127.0.0.1:62375/plugins/dsh-gemini-image/providers` → 401（宿主路由层拒绝，非旧 `auth_unavailable`）。
- 正式已登录 UI：右侧「生图」面板正常渲染；模型下拉显示 `google · Nano Banana 2 Lite · 可生图`；点击生成后出现结果图 `gen-1798044832677-0.jpg`、模型行 `google · gemini-3.1-flash-lite-image`、「用作输入」「删除」；点击「用作输入」后输入区出现对应 chip 的移除按钮 `×`。
- 正式记录：`C:/Users/Administrator/.dsh/plugin-data/dsh-gemini-image/generations/fe19f285….json` 新增 `gen-my0dgrcd-bd213c`：`status=ok`、`provider=google`、`model=gemini-3.1-flash-lite-image`、`images=[{file:"gen-1798044832677-0.jpg",mimeType:"image/jpeg",bytes:240290}]`、`durationMs:5591`、无 error。
- 落盘：`D:/DSH/DSH111/gen-1798044832677-0.jpg`，JPEG，240,290 B，SHA-256 `271be9cf8217745a098603b91ebe508aba2f5a2c1bfe5141502334838d84b259`。
- 本轮证据在未跟踪的 `.tmp/final-acceptance-20261224/`（离线、正式运行态、受控 mock/adapter）与 `.tmp/team-gemini21/`（隔离生图）；临时截图在 `D:/DSH/DSH111/.tmp/formal-shots/`。不要把这些证据或正式测试生成的图片提交进包。

### 3.2 最终验收矩阵（2026-12-24）

| 项目 | 判定 | 依据 |
| --- | --- | --- |
| V-R1 加载与兼容 | 通过 | 正式新宿主 pid2728；`plugin_manager` active；desktop symlink 指向工作树0.3.1/`^0.3.0-0`。 |
| V-R2 路由鉴权 | 通过 | 无凭证访问插件路由401；正式已登录界面成功读取模型目录并完成真实生图写入。 |
| V-R3 同源围栏 | 通过（低风险保留） | 实现审计+离线断言覆盖，正式同源真实写请求成功；正式已登录会话的跨源请求本轮未单独重放，不宣称已实测403。 |
| V-R4 设置页（React 19） | 通过 | 隔离宿主实测设置卡渲染、规则 CRUD、刷新持久化、中英文切换正常；正式加载同一工作树代码。 |
| V-R5 右侧栏 UI | 通过 | 正式 desktop 已实际打开「生图」标签并完成生图；隔离环境切换/刷新/窗口复核通过。 |
| V-R6 侧栏生图主线 | 通过 | 正式 desktop 真实生图 `gen-my0dgrcd-bd213c`：Nano Banana 2 Lite（`gemini-3.1-flash-lite-image`），JPEG 240290B，侧栏显示/落盘/再次选用通过；隔离 Nano Banana 2（`gemini-3.1-flash-image`）`gen-mxzuxwlf-360c77` 189964B/1408×768、接口哈希/悬停预览通过。 |
| V-R7 会话附件与历史 | 通过 | 此前隔离 `.dsh-t7` 的附件读取、失败降级、全历史去重/无日志降级通过；正式面板显示「会话图片 2」。 |
| V-R8 被动直显回归 | 通过 | 隔离真实普通聊天 inlineData 落盘并在聊天显示。2026-12-24 补证：插件受控 mock 上游缺 `finishReason` 时只追加一个合成 `STOP`、原帧保留、仅落盘1图；对照自带 STOP 不重复追加。真实安装的 pi-ai@1.9.0/@google/genai@3.6.1：有合成 STOP 时 `rawStopReason=STOP` 正常 done；完全无 STOP 报 `Google stream ended without a finish reason`。真实 Gemini 流尾帧为原生 JSON、无 `[DONE]`。若自定义上游发 OpenAI 式 `[DONE]`，该 SDK 自身报 `Unexpected token 'D'` 且不消费后续帧——记为已知非阻塞兼容边界，本轮不改源码。 |

### 3.3 验收签收

- 执行者：captain（正式验收判定与 Windows UIA 操作）；子智能体验收执行员（仅离线/mock/适配器/只读证据）。正式桌面测试时间：2026-12-24 00:53 Asia/Shanghai（记录 createdAt 2026-12-23T16:53:47.094Z）。
- 结论：**V-R1–V-R8 验收通过并签收，可进入发布流程。** V-R3 保留“正式跨源请求未单独重放”的如实限定；`[DONE]`/非 Gemini 原生格式边界非本次阻塞。
- 发布结果（2026-12-24 回填）：commit、tag、push、npm publish 均已执行——发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（`d2e9747`）、注释 tag `v0.3.1`、`origin main` 已推送、GitHub Release 已创建；npm `0.3.1` 于北京时间 2026-12-24 01:47:28 +0800 发布，`latest = 0.3.1`。实际产物、哈希与核验见 §4、§5、§6。

### 3.4 历史记录：2026-12-22 起隔离宿主实测与修复（最终判定见 §3.2）

> **范围声明**：以下实测均在隔离环境（`.dsh-t7` 58213 与全新临时 home clean2 58214）完成，使用与桌面端同源的 DSH 0.3.0-rc.4 引擎与 headless Chrome（临时 profile）。**不是正式 `desktop` profile 的人工点验，不能作为 V-R1–V-R8 全通过或发布签收。** 全程未修改真实 `~/.dsh/sessions`，未使用真实凭据，未 commit/tag/push/npm publish。原始证据保留在未跟踪的 `.tmp/`，不加入 Git；本清单已对 token/cookie 脱敏。

#### 3.4.1 V-R4 设置页与 V-R5 右侧栏 UI（隔离 `.dsh-t7`，58213）

**V-R4（设置页，通过）**

- 环境：DSH 0.3.0-rc.4 隔离 `.dsh-t7` 宿主 `127.0.0.1:58213`（pid 19644），加载工作树插件；headless Chrome（`.tmp/cdp-helpers.mjs`，独立临时 profile），每次脚本结束关闭浏览器。
- 实测内容（依据现存测试脚本/截图与团队 captain 汇报）：
  - 打开 设置 → 「图片直显」，「图片直显」设置卡正常渲染（React 19；`.dgi-root` 出现），无白屏/React 19 报错。
  - 新建自定义规则 → 保存 → 刷新页面后仍在（`rule-test-step3.mjs`，截图 `rule-after-save-step3.png`、`rule-after-reload-step3.png`）；编辑规则、停用内置 `gemini`（`rule-after-edit.png`、`rule-builtin-disabled.png`），恢复内置 `gemini` 并删除自定义 `verify-rule`，保存后刷新确认持久化（`rule-crud-test.mjs`、`rule-crud-test2.mjs`，截图 `rule-after-delete.png`）。
  - 语言切换（`locale-test.mjs` 初测、`locale-test2.mjs` 修正版）：中文设置 → 通用设置切 English → 侧栏显示 “Inline Images” → 插件设置卡与规则文案切为英文（`locale-en-plugin.png`）→ 切回中文并恢复设置卡（`locale-zh-restored.png`）；`locale-general.png` 为同阶段语言切换探测的通用设置界面截图。
- 证据（均位于 `.tmp/`）：脚本 `rule-test-step3.mjs`、`rule-crud-test.mjs`、`rule-crud-test2.mjs`、`locale-test.mjs`、`locale-test2.mjs`；截图见上。测试脚本的实时 console 输出未另存独立日志文件，现存证据为脚本、截图与团队汇报结论。
- 备注：17:07 的旧截图 `rule-after-save.png` / `rule-after-reload.png` 属修复前阶段，**不作为最终通过证据**；引用 20:44 之后修复后的截图。
- 其余限制：正式桌面端外观/交互人工复核未做。

**V-R5（右侧栏 UI，通过）**

- 环境：同 V-R4（隔离 `.dsh-t7`，58213，DSH 0.3.0-rc.4；临时 headless Chrome）。
- 实测内容（依据现存脚本/截图、`.tmp/v-r7-report.md` 与团队 captain 汇报）：
  - 右侧栏「生图」标签及底部 pill 正常出现并可打开；面板显示模型目录、规则与语言信息正常；样式与原生观感一致（`sidebar-test.mjs`、`sidebar-switch4.mjs`）。
  - 在隔离真实会话中：创建第二个真实会话并发送消息 → 打开侧栏 → 切换回旧会话 → 切回新会话 → 刷新页面；切换/刷新无渲染错误，重开后样式与内容保持（截图 `sidebar-v5-real.png`、`sidebar-v5-back.png`、`sidebar-v5-new-session.png`、`sidebar-v5-switch-other.png`、`sidebar-v5-switch-back.png`、`sidebar-v5-reload.png`、`sidebar-after-reload.png`）。
  - V-R7 阶段 3/5 独立观察（`.tmp/v-r7-report.md` §2.3、§3、`v7-stage3*.json`）：刷新回读记录与附件；无图会话空态正常；切会话后宿主卸载 `.dgi-side` tab，重开恢复记录；新建空草稿无 pill（宿主行为，非插件缺陷）。
- 非阻断观察：切会话后生图 tab 被 DSH 卸载，需重新点底部「生图」pill；新建空草稿没有 pill（宿主 tab 生命周期）。正式桌面端人工外观比对未做；V-R5 通过范围限于隔离 `.dsh-t7`。

#### 3.4.2 V-R7 会话附件与历史（隔离 `.dsh-t7`，58213）— 通过（附边界）

- 报告：`.tmp/v-r7-report.md`（verifier，t1；2026-12-22 22:02–23:00）；原始数据 `.tmp/v-r7-evidence/`。环境：隔离 `.dsh-t7` 58213（pid 19644，DSH 0.3.0-rc.4）+ headless Chrome；测试数据全部位于隔离 `.dsh-t7\sessions` / `.dsh-t7\attachments`（普通文件，非 junction）；未写真实 `~/.dsh`。
- **通过要点**（对应判据三项）：
  1. **附件读取 → 生图输入 → 成功生成**：会话 `b27b…` 中 1 张会话附件（120×80 蓝橙 PNG，248 B，sha256 `ad98d010…6e9980`），在侧栏「会话图片 1」选中后输入并提交；唯一 `POST /plugins/dsh-gemini-image/generations` 的 `images[0]` base64 解码为 **248 B**、PNG 魔数 `89504e470d0a1a0a` 正确、sha256 `ad98d010687815d9b4aeaabb2e14f04ed9f47c32f5180bfb35cafe065d6e9980` 与附件/夹具字节完全一致；生成 **HTTP 200，记录 `gen-mxysupwl-036df0` status `ok`**（`gemini-3.1-flash-lite-image`，41,644 ms，输出 1264×843 JPEG **492,321 B**，侧栏历史卡显示）；`GET /generations` 回读 1 条 ok；控制台无错误。证据：`v7-stage2.json`、`flow2.out.log`。
  2. **附件接口不可用/失败时明确错误且不崩溃**：三类输入实测——(A) 本地 `.txt` 不能作为图片 → 红字“只支持 JPEG / PNG / WebP 图片”，无 chip、生成按钮禁用、无 POST、不崩溃；(B) 0 B PNG → 仍发出 POST（`dataLen 0`），服务端 **400 `bad_request`** `“图片 data 必须是 base64 字符串”`，UI 红字“生成失败：请求参数不合法”，保留输入文本与 chip、状态可再次发送，历史仍 1 条 ok，无新增异常记录；(C) 仅将隔离 home 的附件对象字节临时移走以触发真实 `readAttachment` 失败 → UI 红字“生成失败：附件读取失败，请重新添加图片”，**0 个新 POST、无新增错误记录、不崩溃**，选中态/缩略图/输入保留；恢复对象后 sha256 一致，重新添加合法本地 PNG（64×48）可用。全程 `LOGS=[]`。证据：`v7-stage4.json`、`flow4.out.log`、截图 `v-r7-15-local-bad-type.png`、`v-r7-16-empty-png-bad-request.png`、`v-r7-17-attachment-selected.png`、`v-r7-18-attachment-read-failed.png`、`v-r7-19-recovered-add-second-image.png`。
  3. **会话图片全历史与无日志降级**：隔离会话 `e80…` 经真实主编辑器发送两条带图消息（轮 1 为 64×48 紫黄 PNG 269 B，轮 2 为 120×80 蓝橙 PNG 248 B，跨 2 个 `turn/end`；日志 `session.v4.jsonl.zstd` 28,381 B，sha256 `84da041d…63d3e66`）。`GET /session-images` → 200 `{ok:true, images:[B,A]}`（顺序与日志一致），`GET /generations` → 200 `records:[]`；侧栏空态“还没有生成记录”，按钮“会话图片 · 2”，面板显示 2 个 `blob:` 缩略图（64×48、120×80）；关闭生图 tab 再点 pill 重开后仍正好 **2 项**（history 2 + window 2 合并去重）。仅将隔离会话日志改名（无 `session.v4.jsonl.zstd`）后：`GET /session-images` → 200 `{ok:true, images:[]}`，`GET /generations` → 200 `records:[]`，关闭/重开生图 tab（同页重挂载，聊天窗口快照仍在）仍正常显示 2 图、无报错（降级为窗口快照）；恢复日志后 28,381 B、sha256 与改名前一致、备份无残留，API 恢复 2 张、重开仍 2 项。证据：`v7-stage5.json`、`flow5b.out.log`、截图 `v-r7-20-all-history-two-images.png`、`v-r7-21-reopened-two-history-images.png`、`v-r7-22-no-log-window-fallback.png`、`v-r7-23-restored-log-two-images.png`（20 与 22 截图字节相同是历史正常与降级后 UI 状态一致，不是放错）。
- **覆盖边界（未测分支，如实标注）**：
  - 未构造“早期图片超出聊天加载窗口”的超长会话样本（本次 2 条带图消息都在聊天窗口内；已证历史 API 从完整 zstd 日志解析出全部 2 个 image block、跨 2 个 `turn/end`、顺序正确，面板全列、合并去重 2 项，并按源码核对全日志/去重路径）。
  - 无日志降级是在“同页重挂载侧栏、聊天窗口快照仍含图片”路径实测；若整页刷新/新浏览器且日志仍缺失，窗口快照也为空，列表应为空，**该刷新路径未实测**。
  - 未做断网或 HTTP 500 故障注入；附件不可用通过移除隔离附件对象字节触发真实 `readAttachment` 失败。
- **非阻断观察**（不阻塞 V-R7 结论，建议后续版本优化）：
  1. 旧错误提示残留：附件读取失败的红字在恢复对象并新增合法本地图后仍显示，清空全部 chip/文本后仍保留，直至下一次发送或重挂载侧栏才重置；不影响功能与数据。
  2. 0 B PNG 的客户端校验较弱：仍进入待发送状态（破图占位），由服务端 400 兜底并给出可读错误；安全、不阻断。
  3. 宿主 tab 生命周期（非插件缺陷）：切换会话后 DSH 卸载生图侧栏，需重新点底部「生图」pill；新建空草稿没有 pill。重开后记录/图片正常恢复。
  4. 无日志降级受聊天窗口快照上限约束（见边界）。
- 首次阶段 5 脚本 `v7-flow5.mjs` 因测试脚本附件对象路径判据写错在两条消息发送成功后中断（`v7-stage5-attempt1.json` 保留，非产品缺陷）；正式结果由 `v7-flow5b.mjs` 复用同一隔离会话完成，写入 `v7-stage5.json`（`error:null`）。
- 结束时隔离宿主 58213（pid 19644）仍监听；隔离日志恢复且 sha256 与改名前一致；无改名前备份残留。

#### 3.4.3 历史：规则保存 400 修复；当时 V-R6 / V-R8 尚待专门验收的说明

- **规则保存 bug（2026-12-22 隔离验收过程中发现并修复）**：
  - 现象：在隔离宿主设置页保存自定义规则时返回 HTTP 400，规则无法写入；真实 `~/.dsh` 与会话数据未受影响。
  - 根因/修复：`index.js` 的 `normalizeProvider` 原先返回含值为 `undefined` 的可选键（如 `when.host`、`when.hostSuffix`、`when.path`）；`ConfigEditor` 把配置序列化进 YAML 再与提交值深比较，YAML 丢弃 `undefined` 键导致比较失败报 `overridden`。修复为**只写入有值的字段**（空数组/未设置的字段不携带该键）；`saveProviders` 继续经 `configEditor.edit(entry, …)` 写入。`index.js`、`selftest.mjs` 于 2026-12-22 20:38:33 更新。
  - 离线回归：`selftest.mjs` 新增 2 条 H-7 断言并重跑，**116 PASS / 0 FAIL、exit 0**（2026-12-22 23:10，`Node v22.23.2`，日志 `.tmp/release-check/selftest-20261222.log`）。关键 PASS 行包括：`H-7：POST /providers 经 configEditor.edit 写入当前 entry`、`H-7：保存的配置无 undefined 字段，JSON/YAML 往返后深比较相等`、`H-7：when 的空数组字段不会伪造有效匹配条件 → 400 且不调用 edit`、`H-7：缺少 fiber.entry 时保存 → 400 且不调用 edit`。修复前的 2026-12-21 记录为 114 项。
  - 宿主复验：`.dsh-t7` 规则 CRUD 与中英文 UI 通过（§3.4.1）；重打新包后在全新 clean2 home 的 API 与 UI 保存/恢复均返回 200（§3.4.4）。
- **V-R6 / V-R8（未验收，不得标通过）**：
  - 此前受 Google 地区限制影响，未能按 V-R6/V-R8 完整判据完成专门验收；2026-12-22 晚间 V-R7 阶段 2 已有一次真实生图成功（`gen-mxysupwl-036df0`），说明当前网络具备成功调用条件，但仍需按 V-R6/V-R8 各自完整判据专门复测；两项继续保持未验收/待复测。
  - V-R7 阶段 2 的 1 条成功生图记录 `gen-mxysupwl-036df0`（`gemini-3.1-flash-lite-image`，1264×843 JPEG 492,321 B）**仅**证明 V-R7 的“会话附件 → 生图输入”链路可用，并作为 V-R7 证据保留；它不能代替 V-R6 的“文本 prompt → 模型目录支持的 Gemini 生图 provider → 侧栏显示/落盘/再次选用/悬停预览/凭据复用”验收，也不能代替 V-R8 的“普通聊天被动直显/inlineData 落盘/缺 finishReason 补 STOP/历史图片合并工作区图片”验收。
- **尚未验收/未点验的项**：正式 `desktop` profile 的人工点验（V-R1–V-R8 签收）、V-R1 的正式 `plugin_manager`/兼容检查、V-R2 的正式桌面已登录账号页面读写、V-R3 的跨源 `Origin` 403 验证、V-R6、V-R8。这些均保留为发布阻塞项，不能由本轮隔离通过项替代。

#### 3.4.4 干净 tarball 与全新 home 验证（clean2，58214）— 通过

- **重打 0.3.1 tarball（修复后）**：在插件仓库根运行 `D:\node\node.exe D:\node\node_modules\npm\bin\npm-cli.js pack --json --pack-destination <repo>\.tmp\release-check`，exit 0。新包 `.tmp/release-check/dsh-gemini-image-0.3.1.tgz`：size **83833**、unpackedSize **297244**、shasum **62946a06ded71f782f8fc075e7b54eea3de1c407**、integrity `sha512-kqP+rFpMvxeLVriJahGOKD9E+BQ/PfroYF9+uO0QAVe/tnGyDoPnmk702/fZ7g+zSY381sv7LhjAaHxvzdJUSA==`、tgz SHA-256 `4111ACFA92D82C9017D5B369DC5F4F490209B5C27AAF2FA3DCE20A7143686D8F`。
  - 清单 **13 个成员**：`LICENSE`、`NOTICE`、`README.md`、`README.zh.md`、`client.js`、`cordis.patch.yml`、`index.js`、`lib/generate.js`、`lib/protocols.js`、`lib/records.js`、`locale/en.json`、`locale/zh.json`、`package.json`；`docs/`、`.tmp/`、`selftest` 均无匹配。解包到 `.tmp/release-check/unpacked-clean2/` 与工作区逐文件 SHA-256 **13/13 一致，0 不匹配**；`index.js` = `363C52E8340C39154CD46BBA19E32980FBD0317C1C71E2214936688A5C7DC41D`（旧包内的 `index.js` 摘要 `10B2BE7D…` 为修复前版本，不同）；`client.js` 新旧相同。
  - **清单引用注意**：本次新清单为 `.tmp/release-check/npm-pack-clean2.json`（原始输出 `npm-pack-clean2.raw.txt`）。旧包已备份 `dsh-gemini-image-0.3.1.before-rulefix.tgz`（size 83666，shasum `051eea58…`）与 `npm-pack.before-rulefix.json`；既有 `npm-pack.json` **未覆盖，仍是修复前的旧清单**，不要引用。
- **全新 clean2 home 安装**：`C:\Users\Administrator\AppData\Local\Temp\dsh-release-031-20261222-clean2`（执行前不存在）。用桌面版 DSH 0.3.0-rc.4 的 `DeepSeek Harness.exe <asar>\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js plugin --profile web add <绝对路径 tgz>`，清理继承的 `DSH_*` 后设 `DSH_HOME=clean2`、`ELECTRON_RUN_AS_NODE=1`；通过 Node wrapper 等待（初试 pwsh 前台直接调用 GUI 子系统 exe 不等待且无输出）。结果 **exit 0**、`elapsedMs=1573`、pnpm `Done in 999ms using pnpm v11.22.0`。`clean2\profiles\web\package.json` dependencies 指向该 tgz、`dsh.profile.bundles` 含 `dsh-gemini-image`；`pnpm-lock.yaml` integrity 与新包一致；`node_modules\dsh-gemini-image` 解包 13 个文件，`index.js` SHA-256 与修复后工作区一致。
  - **非阻断警告**：安装日志有 `[WARN] Issues with peer dependencies found`；在该 profile 运行 `pnpm peers check` exit 1，仅一条 `✕ missing peer @deepseek-ai/dsh Wanted: ^0.3.0-rc.4: dsh-gemini-image@0.3.1`。原因是 profile 的 `pnpm-workspace.yaml` 设 `autoInstallPeers: false`，`@deepseek-ai/dsh` 由桌面宿主内置提供（0.3.0-rc.4），不作 profile 依赖安装；不影响安装与加载，如实记录。
- **全新宿主启动与 API mount**：`run-clean2-host.mjs 58214` 启动隔离宿主，参数 `--profile web --no-open --port 58214`，`DSH_HOME` 指向 clean2；run1 pid **36640**，停止后重启 run2 pid **11888**，均监听 `127.0.0.1:58214`。out 日志（`.tmp/release-check/web-clean2-58214-run1.out.log`、`web-clean2-58214-run2.out.log`；后者与当前 `web-clean2-58214.out.log` 相同）只含加载/热重载/启动 URL 行，例如：
    - `[dsh-gemini-image] apply start pid=36640 fetch=function url=file:///C:/Users/Administrator/AppData/Local/Temp/dsh-release-031-20261222-clean2/profiles/web/node_modules/dsh-gemini-image/index.js`
    - `[dsh-gemini-image] fetch patched (was=fn)`
    - `[dsh-gemini-image] web api mounted at /plugins/dsh-gemini-image`
    - `dsh web: http://127.0.0.1:58214/?token=<redacted>`
    两轮 err 日志（`web-clean2-58214*.err.log`）均为 **0 字节**；out 无 error/exception/warn。加载路径证明插件来自临时 home 的 `node_modules` 解包路径（不是真实 `~/.dsh/plugins` 源码目录，也不是旧 clean home）。
  - HTTP 探测（`probe-clean2-api.mjs`，日志 `probe-clean2-api.log`）：无 cookie `GET /plugins/dsh-gemini-image/providers` → **401 `unauthorized`**；`GET /?token=<启动 token>` → **303** `Location: ./` + 设 `dsh-auth-…` cookie（只记录名，不记录值）；带 cookie GET providers → **200** JSON `{ok:true, builtinIds:["gemini","vertex","openai-chat","anthropic"], customCount:0, disabled:[]}`；带 cookie GET `/` → 200 HTML（51655 B）。
- **规则保存回归（全新 home 未登录 DeepSeek 账号、无 API Key；仅本地 token 握手进入设置 UI，未伪造登录、未复制真实用户会话/凭据）**：
  - **API 级**（`verify-clean2-save.mjs`）：`POST /plugins/dsh-gemini-image/providers` 保存 `clean2-verify`（`when.hostSuffix=["clean2.invalid"]`、`protocol:"openai"`、`disabled:[]`）→ **HTTP 200** `{"ok":true,"note":"已保存；插件按新配置重启后生效"}`；随后 GET 200 回读 custom 含该规则，`cordis.patch.yml` 写入对应 config，同 pid 热重载无错。停止并完全重启宿主（run2 pid 11888）后，GET 仍返回该规则（`verify-clean2-persist.log`）。再 POST `{"providers":[],"disabled":[]}` → **200**，GET `custom: []`、`disabled: []`，`cordis.patch.yml` 恢复 `providers: []` / `disabled: []`（`verify-clean2-restore.log`）。
  - **UI 级**（`verify-clean2-ui-save.mjs`，日志 `verify-clean2-ui-save.log`）：首页出现登录提示“开始使用：登录 DeepSeek 账号，或添加 API Key，即可开始使用。”；未登录账号仍可经「账号菜单 → 设置 → 图片直显」打开插件设置面板（GET providers 200；`.dgi-root` 渲染 4 条内置规则、无自定义规则）。点“+ 新建规则”填 `clean2-ui-verify`、host `api.clean2-verify.invalid`、path `^/v1/clean2-verify$`、dataPath `result.images[0].data`、mimePath `result.images[0].mimeType`、encoding `dataUrl` → 点击保存：**POST `/providers` HTTP 200**，savebar 显示“所有更改已保存 / 配置已写入；插件重启后按新规则生效”，规则区 5 条生效（`custom` 含新规则）。`Page.reload` 后重进设置，规则仍在（UI 行与 API `customCount: 1` 一致）。在 UI 中删除该规则并保存：**POST 200**，GET `customCount: 0`、`custom: []`。本次流程 `/providers` 共 9 次响应全部 200（2 POST + 7 GET），`BAD_HTTP []`、`LOGS []`（无 console error/warning、无异常）。
  - 结论：**规则保存不再 400**——API 级与设置 UI 级均实测保存返回 200、重启/刷新后持久化、删除/恢复成功。限制：该会话未登录账号、未添加 API Key，未验证登录后的云端能力/模型选择/真实生图；规则保存本身已实测。
- **清理**：run1 pid 36640 已停止；run2 pid 11888 连同 3 个后代（36512、35788、36120）已停止；复查均不存在，`127.0.0.1:58214` 不再监听。其他宿主未动（58212/pid 17900、58213/pid 19644、60880/pid 11172，非本任务启动）。临时 home clean2 保留作证据；最终 `cordis.patch.yml` 中插件 `providers: []`、`disabled: []`，另有打开预览说明/继续时写入的 `ui-settings-general.welcomeNoticeVersion: 2026-09-28.1`（与规则无关）。
- **证据（均位于 `.tmp/release-check/`）**：`report-clean2.md`（完整报告，已脱敏）；`npm-pack-clean2.json`、`npm-pack-clean2.raw.txt`、`unpacked-clean2/`；`run-clean2-install.mjs`、`install-clean2.log`；`run-clean2-host.mjs`、`web-clean2-58214-run1.out.log`/`.err.log`/`.pid`、`web-clean2-58214-run2.out.log`/`.err.log`、`web-clean2-58214.out.log`/`.err.log`/`.pid`；`probe-clean2-api.mjs`、`probe-clean2-api.log`；`verify-clean2-save.mjs`、`verify-clean2-save.log`、`verify-clean2-persist.log`、`verify-clean2-restore.log`；`probe-clean2-ui*.mjs`、`ui-clean2-probe*.log`、`verify-clean2-ui-save.mjs`、`verify-clean2-ui-save.log`；截图 `clean2-home.png`、`clean2-after-continue.png`、`clean2-account-menu.png`、`clean2-settings-probe.png`、`clean2-plugin-settings.png`、`clean2-plugin-after-save.png`、`clean2-plugin-after-reload.png`、`clean2-plugin-after-delete.png`。日志文件保留本地临时 token，不入库；本清单与报告均已脱敏。

#### 3.4.5 DSH 0.3.0-alpha.1 范围冒烟（2026-12-22 晚；非正式验收）

- **目的与限制**：兼容声明从 `^0.3.0-rc.4` 放宽为 `^0.3.0-0` 后，验证版本线最老预发布上的安装、加载、API mount、客户端资源与基本接口；仅加载/接口/资源冒烟，**不代替**设置页 CRUD、真实会话侧栏、附件/生图，也不代表任何 V-R 正式签收。
- **环境**：npm 安装 `@deepseek-ai/dsh@0.3.0-alpha.1` 到未跟踪 `.tmp/version-check/dsh-0.3.0-alpha.1`（666 packages）；全新临时 home `C:\Users\Administrator\AppData\Local\Temp\dsh-range-alpha1-20261222`；用重打的 `.tmp/release-range-check/dsh-gemini-image-0.3.1.tgz`（13 个文件，含 `^0.3.0-0` 声明）经 alpha.1 的 `node_modules/@deepseek-ai/dsh/lib/bin.js plugin --profile web add <tgz>` 安装（pnpm 11.22.0，exit 0；profile `package.json` 依赖 `file:...tgz`，bundles 含 `dsh-gemini-image`）。Electron 运行时（Node v24.22.3）以 `--profile web --no-open --port 58215` 启动隔离宿主，pid **24040**，日志 `.tmp/release-range-check/alpha1-58215.out.log`（377 B；err 0 B）。
- **结果**：宿主日志显示从临时 home `profiles/web/node_modules/dsh-gemini-image/index.js` 加载（`apply start`、`fetch patched`、`web api mounted at /plugins/dsh-gemini-image`）；无 token `GET /plugins/dsh-gemini-image/providers` → **401**；页面带本地 token 打开后 title=`DeepSeek Harness`（alpha.1 预览版引导页），资源列表包含 `dsh-gemini-image/client.js`，DOM 含插件标记；带 cookie `GET providers` → **200**（4 个 builtin、custom 0、`disabled:[]`）、`GET generate-config` → **200**、`GET generations` → **400 `缺少 sessionId`**（未创建会话，预期）。截图 `.tmp/range-alpha1-home.png`（53,396 B）；脚本 `.tmp/release-range-check/probe-alpha1.mjs`、`probe-alpha1-client.mjs`。
- **清理与边界**：验证后停止 pid 24040（58215 不再监听）；临时 home 与 `.tmp/version-check/` 可清理。0.3.0-rc.1–rc.3 未各自独立起宿主，仅做包/源码核对；正式桌面端 V-R1–V-R8 仍未签收。

## 4. 提交、打 tag 与推送（已执行完成）

**已执行记录（2026-12-24 回填）**：
- [x] 发布提交：`d2e97477cb0c30fd810673f33fed8900f7f6930f`（`main` 发布时 HEAD，已推送 `origin main`；提交时间 2026-12-24T01:36:26+08:00；subject `release: v0.3.1 for DSH 0.3.0 line`）。
- [x] 注释标签 `v0.3.1` 已创建并推送，指向该提交；tag 不回写、不改指向。
- [x] [GitHub Release v0.3.1](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建，非草稿、非预发布。
- [ ] 发布后文档状态回填：由发布后的**单独文档提交**完成，不包含在 `d2e9747` 内，不改写 `v0.3.1` tag 指向的提交。

以下为原计划命令模板（已执行完毕，仅留档；实际发布提交的 subject 为 `release: v0.3.1 for DSH 0.3.0 line`）。

原计划约束：仅在 §2 与 §3 全部通过后执行；**不要 `git add -A`**（`.tmp/` 未跟踪草稿不能入库）。

```powershell
Set-Location 'C:\Users\Administrator\.dsh\plugins\dsh-gemini-image'
git status --short
git diff --check
git diff --stat
# 只添加明确文件（以执行时 git status 为准；当前预期如下）：
git add NOTICE README.md README.zh.md client.js index.js package.json selftest.mjs `
  docs/RELEASE-0.3.0.md docs/UPGRADE-0.3.0.md docs/HANDOVER.md `
  docs/RELEASE-0.3.1.md docs/RELEASE-CHECKLIST.md
git diff --cached --stat
git commit -m "feat: release v0.3.1 (DSH 0.3.0-rc.4 compatibility)"
git tag -a v0.3.1 -m "dsh-gemini-image v0.3.1"
git push origin main
git push origin v0.3.1
```

- 当前清单确认文档本身也会被修改；执行时务必按 `git status` 检查是否还有遗漏的当前状态文档。
- 推送后核对远端：`git ls-remote origin refs/heads/main refs/tags/v0.3.1`。
- 推送后逐个打开 README 的 GitHub 文档链接，确认 `docs/RELEASE-0.3.1.md` 等不再 404。npm 包不含 `docs/`，不要把文档加入 `files` 白名单来规避链接检查。
- 已发布的 tag 不改写、不 force push。若发现缺陷，发布新补丁版本（`0.3.2`），不要覆盖 npm 上已有版本。

## 5. npm 发布（已执行完成）

**实际发布记录（2026-12-24 回填）**：
- [x] 发布账号：`npm whoami` = `baijinjinjin`（仅用户名，不含任何凭据）。
- [x] 发布时间：registry `time["0.3.1"] = "2026-12-23T17:47:28.008Z"`，即北京时间 **2026-12-24 01:47:28 +0800**；`dist-tags.latest = 0.3.1`（最终状态）。
- [x] tarball：<https://registry.npmjs.org/dsh-gemini-image/-/dsh-gemini-image-0.3.1.tgz>，实际下载 **83987 B**，**13 个文件**，unpackedSize **297654**；shasum `97fe9d12985487430141bfcd86be50a821f9c41e`；integrity `sha512-E5gt2PismySXriTfAtAvXw4H7YMFrpFWY5bNULaoHP8n/2OoXQaAHLx4KTfJrjhwIv8mMW+sPELxQfm2VHTewQ==`。
- [x] 清单核验：`engines.dsh` 与 peer `@deepseek-ai/dsh` 为 `^0.3.0-0`；`engines.node` 为 `^22.19.0 || >=24.0.0`；无 `dependencies` / `scripts` 字段；13 个文件与 `npm pack --dry-run` 白名单一致（`docs/`、`selftest.mjs`、`.tmp/` 未入包）。
- 注：§3.4.4 的 tarball 数字（83833 B / unpackedSize 297244 / shasum `62946a06…`）是 2026-12-22 隔离验证时重打包的记录，**不是** npm 正式发布的产物；正式发布产物以本节为准，勿混用。

以下为原计划命令（已执行完毕，仅留档）。

```powershell
Set-Location 'C:\Users\Administrator\.dsh\plugins\dsh-gemini-image'
npm whoami
npm pack --dry-run --json
npm publish --access public
```

- 发布前再次确认 `npm pack --dry-run` 仍为 13 个文件且版本号 `0.3.1`；确认没有把 `docs/`、`selftest.mjs`、`.tmp/` 打进包。
- 凭据：优先由发布人在自己的终端执行 `npm login`（或会话级临时环境变量）；**不要把 npm token 写进仓库、本清单、命令历史、聊天记录或截图**。需要一次性 token 时，用完后到 npm 后台撤销。
- 发布后核验：
  - `Invoke-RestMethod https://registry.npmjs.org/dsh-gemini-image`，检查 `dist-tags.latest` 为 `0.3.1`、`versions.'0.3.1'` 存在、`dist.tarball` 最终返回 HTTP 200。
  - 已知延迟：「being processed」通常需 5–10 分钟；期间 metadata 可见但 tarball 暂时 404。若报 `409 Cannot publish over previously staged version`，不要重复抢发，等待后再查。
  - 用干净环境按 README 的 `dsh plugin --profile web add dsh-gemini-image@0.3.1` 验证一次安装（或由发布人手工核对安装说明）；确认 `npm view dsh-gemini-image version engines peerDependencies dist-tags --json` 与 `package.json` 一致。
- 发布后发现文档状态行仍写「待发布」的，按 §6 回填（2026-12-24 由后续独立文档提交完成）；不得重新发布同一版本。

## 6. 发布后

- [ ] **进行中 → 由发布后的单独文档提交完成**：更新文档状态——`RELEASE-0.3.1.md` 顶部与 §6、`HANDOVER.md` 顶部与 §1、本清单顶部与 §1/§4/§5/§7 已改为已发布并补上实际发布日期、commit、tag 与 npm/tarball 核验；README 双语 grep 无「未发布/待发布/即将发布」措辞，功能/安装/兼容内容不动。以上回填修改由发布后的**单独文档提交**推送到 `main`（不包含在发布提交 `d2e9747` 内，不改写 `v0.3.1` tag 指向的提交）。
- [x] 已记录本次实际 commit / tag / npm 发布时间与结果到发布说明、交接记录与本清单 §1/§4/§5；不写入任何凭据。
- [ ] **市场同步（非阻塞，待发生）**：awesome-dsh-plugin 收录 PR 已合并，版本由市场 cron（UTC 02:23 = 北京 10:23）自动从 npm 抓取，无需再提 PR；若需立即刷新，可在 market 仓库 Actions 手动触发 `target_repo=baijinjinjin/dsh-gemini-image`（需 market 写权限）。**可选**：本地条目文案仍是 0.2.x 的旧描述（未含 0.3.0 右侧栏生图）；若要更新描述需另提 awesome PR，不阻塞 npm 发布。npm `0.3.1` 已发布，后续只剩市场抓取/刷新与文案更新。
- [ ] **仅在用户要求回退/撤下时**（条件事项，非当前待办）：npm 不能追回已发布版本；可 `npm deprecate` 指向替代版本并在新版本修复，或由用户决定是否 `npm unpublish`（有 72 小时限制，需用户明确授权）。

## 7. 未关闭事项汇总

- [x] 离线门禁：2026-12-24 重跑 11 条 exit 0，`selftest` 116 PASS / 0 FAIL，tarball 13 文件；`git diff --check` 干净。
- [x] 正式 desktop 验收：V-R1–V-R8 已点验并由 captain 签收（详见 §1、§3.2–§3.3）。V-R3 有如实限定：实现审计+离线断言，正式跨源请求未单独重放。
- [x] V-R6：正式桌面真实生图成功（`gen-my0dgrcd-bd213c`，Nano Banana 2 Lite，JPEG 240290B），侧栏显示与用作输入 chip 已确认；隔离 Nano Banana 2 全量复用/预览通过。
- [x] V-R8：真实普通聊天直显、inlineData 落盘已隔离实测；2026-12-24 插件层受控 mock + 真实 pi-ai 适配器补证合成 STOP 有效；`[DONE]` 边界已记录为非阻塞。
- [x] **§4 commit/tag/push 与 §5 npm publish 已完成（2026-12-24）**：发布提交 `d2e9747`、注释 tag `v0.3.1`、GitHub Release 已创建；npm `0.3.1` 于北京时间 2026-12-24 01:47:28 +0800 发布，`latest = 0.3.1`；tarball 83987 B / 13 文件 / unpackedSize 297654，shasum `97fe9d12985487430141bfcd86be50a821f9c41e`。
- [x] **发布提交卫生（后续提交继续遵守）**：`.tmp/` 未被 `.gitignore` 忽略（约793MB，含敏感名文件）；禁止 `git add -A`，只显式暂存源码与文档白名单；不要提交 `.tmp/`、测试生成的 JPEG、`.dsh-t7`、任何凭据。
- [x] **发布后核验已完成**：按 §6 回填实际日期/commit/tag 与 npm metadata/tarball 核验（见 §4/§5）；GitHub `main` 已推送，回填文档需待后续独立提交推送后远端可见；如发现缺陷发新补丁版本（如 `0.3.2`），不改写已发布 tag。
- 非阻塞已知边界（保留）：跨轮无状态不重放历史；常量/模型能力按 provider 判定；会话全历史依赖可解压日志、缺失时降级窗口快照；生成记录每会话最多50条/文本截断；0B PNG 由服务端400兜底；旧附件错误红字残留至下次发送；宿主切会话卸载生图 tab；未单独覆盖 DSH0.3.0-rc.1–rc.3（alpha.1与rc.4已测）；自定义上游 `[DONE]` 与 SDK 不兼容边界。
- [ ] **待市场刷新（非阻塞）**：等待市场 cron（UTC 02:23 = 北京 10:23）按 npm 抓取新版本，或由有 market 写权限者手动 dispatch `target_repo=baijinjinjin/dsh-gemini-image`；市场条目旧文案（0.2.x）需另提 awesome PR 才更新。
- [ ] **观察项（非阻塞，当前无代码改动）**：V-R3 正式已登录会话跨源请求未单独重放（实现审计 + 离线断言，正式同源写请求成功）；V-R8 自定义上游 `[DONE]` 与真实 Gemini SDK 不兼容（真实 Gemini 路径不受影响）；rc.1–rc.3 未各自独立起宿主（仅包/源码核对）；正式实测 Nano Banana 2 Lite、Nano Banana 2 为隔离实测。
- [ ] **后续独立文档提交（正在回填）**：本轮发布后文档状态修改由发布后的单独提交推送到 `main`，不改写 `v0.3.1` tag 指向的提交。
