# 发布与收录核对表 — dsh-gemini-image

生成时间：2026-12-11 23:30 (+08:00)。适用插件版本：`dsh-gemini-image@0.2.0`。
核对依据（均为 2026-12-11 从 `awesome-dsh-plugin/awesome-dsh-plugin` main 分支实际抓取）：

- `contributing.md`（46,691 B，308 行）：收录流程、字段、硬条件、CI 四步、评审 8 条。
- `scripts/lib/entries.mjs`（13,326 B，281 行）：条目字段白名单与校验逻辑（`ENTRY_KEYS`、`slugFor`）。
- `README.md`（5,642,221 B）：23 个分类池与 Vision & Multimodal 现有 257 条（用于查重）。
- 本地：`package.json`、`cordis.patch.yml`、`lib/protocols.js`、`LICENSE`、`NOTICE`、`README.md`、`README.zh.md`。

图例：✅ 已满足 ｜ ⚠️ 部分满足（本地满足 / GitHub 侧未做）｜ ❌ 未满足 ｜ 🔎 不适用

---

## 1. 收录条目

目标路径（awesome 仓库内）：`data/plugins/<owner>__dsh-gemini-image.yml`
本地产物：`docs/awesome-dsh-plugin/data/plugins/OWNER__dsh-gemini-image.yml`（目录结构镜像 awesome 仓库，`cp` 即可用）

```yaml
url: https://github.com/OWNER/dsh-gemini-image
name: OWNER/dsh-gemini-image
category: vision
description:
  en: 'Saves inline images from Gemini, Vertex AI, OpenAI and Anthropic responses as workspace files so they render inline in chat.'
  zh: '把 Gemini、Vertex AI、OpenAI、Anthropic 响应里的 inline 图片落成工作区文件，让聊天里直接显示。'
```

- 文件名规则：`scripts/lib/entries.mjs:59-66` 的 `slugFor()` —— 去掉 `https://github.com/`，取前两段，`/` 换成 `__`，所以 `https://github.com/OWNER/dsh-gemini-image` → `OWNER__dsh-gemini-image.yml`。文件名与 url 不一致会被 CI 直接拒（`entries.mjs:190-193`，原文 `filename must match the url — expected …`）。
- 分类 `vision`：README 的 `### Vision & Multimodal` 现有 257 条，同形态先例 `aa2246740/dsh-image-conatiner`（"Displays generated images in a conversation gallery with a lightbox viewer"）、`algerkong/dsh-image-preview`。本插件做的是「把模型响应里的图片救出来并内联渲染」，属于图像展示/多模态，不选 `ui`（`ui` 是界面增强）。
- 查重：`grep -c "dsh-gemini-image" README.md` → `0`；无同类「从响应里救 inline 图」条目（`qgynisc/dsh-inline-pastes` 是输入框图片 chip，不同）。
- 描述属实性（评审第 1 条会逐句对代码核）：
  - 四个协议 ← `lib/protocols.js:11-32` 的 `DEFAULT_PROVIDERS`：`gemini`(generativelanguage.googleapis.com)、`vertex`(`-aiplatform.googleapis.com` 后缀)、`openai-chat`(`/chat/completions`)、`anthropic`(`/v1/messages`)。
  - "as workspace files" ← 写入会话工作目录，仅 jpeg/png/webp（README.md 第 5 步）。
  - "render inline in chat" ← 回合结束时追加 `![生成图像](file)` 文本块，由前端 `resolveWorkspacePath(cwd, path)` 渲染。
  - 未声称工具数量、命令名或「支持所有模型」，无可被推翻的量化断言。

### 待替换占位符

| 占位符 | 出现位置 | 替换为 |
| --- | --- | --- |
| `OWNER`（2 处：`url`、`name`） | 条目文件内 | 真实 GitHub 账号（大小写与 GitHub 显示一致） |
| 文件名前缀 `OWNER__` | 文件名 | 同上，改完必须重新对齐 `slugFor()` 结果 |

---

## 2. 任务要求字段 vs 上游 schema（重要差异）

任务书要求条目含「名称、仓库地址、英文描述、分类、许可证、安装方式、支持平台」。上游只接受前四项 + 两个可选字段，**多写字段会被 CI 判为 unknown field**（`scripts/lib/entries.mjs:166` `const ENTRY_KEYS = new Set(['url', 'name', 'category', 'description', 'icon', 'tarball', 'file'])`；`:174-180` 对白名单外的键报 `unknown field "x" —`）。`contributing.md:287` 另行明确「手写 `npm:` 键会被校验拒绝」。

| 任务要求字段 | 上游是否接受 | 实际处置 |
| --- | --- | --- |
| 名称 | ✅ `name` | `OWNER/dsh-gemini-image`（评审期望 `owner/repo` 形态，`contributing.md:49`） |
| 仓库地址 | ✅ `url` | `https://github.com/OWNER/dsh-gemini-image` |
| 英文描述 | ✅ `description.en` | 单行、以句号结尾，与 `package.json` 的 `description.en` 逐字一致（避免描述漂移） |
| 分类 | ✅ `category` | `vision` |
| 许可证 | ❌ 无此字段 | 记录于本表与 §2.1；实际体现为仓库内 `LICENSE`（MIT）与 `package.json` 的 `"license": "MIT"` |
| 安装方式 | ❌ 无此字段 | 记录于 §2.1；市场从 npm registry 自动采集包名映射，条目里不需要也不能写 |
| 支持平台 | ❌ 无此字段 | 记录于 §2.1；`package.json` 已有 `dsh.client.platform: "web"`，客户端为浏览器端组件 |
| 图标 / 预构建包 | ✅ `icon` / `tarball`（可选） | 两者都不提供：无 GitHub 托管位图；包是纯 JS、可从源码安装，不需要 tarball |

### 2.1 被 schema 排除的三项的真实取值（供评审与市场页面参考）

| 项 | 取值 | 证据 |
| --- | --- | --- |
| 许可证 | MIT（SPDX: `MIT`） | `LICENSE` 1081 B（MIT 全文，`Copyright (c) 2026 dsh-gemini-image authors`）、`package.json` `"license": "MIT"`、决策记录 `docs/LICENSE-DECISION.md` |
| 安装方式 | `dsh plugin --profile web add dsh-gemini-image`；源码安装 `dsh plugin --profile web add github:<owner>/dsh-gemini-image` | `README.md` 的 Install 段；`dsh.bundle.patch` 已声明，可被 `dsh plugin add` 识别 |
| 支持平台 | 平台无关的 Node 端（Node `^22.19.0 \|\| >=24.0.0`，无原生依赖、无构建脚本）+ Web GUI 客户端（`dsh.client.platform: "web"`） | `package.json` `engines` / `dsh.client`；`npm pack --dry-run` 产物 11 个文件、全部为 JS/JSON/YAML/Markdown |

---

## 3. 硬条件核对表

| # | 条件 | 上游出处 | 状态 | 证据 / 现状 | 补齐动作 |
| --- | --- | --- | --- | --- | --- |
| 1 | 仓库有真实、可用代码（非占位、非纯 README、非空壳） | `contributing.md:116`；评审第 3 条（`:138`） | ⚠️ | 本地：`index.js` 33,507 B、`client.js` 80,677 B、`lib/protocols.js` 9,413 B、`locale/{en,zh}.json`、`client.js` 前端面板；`npm pack --dry-run` 11 文件 / 148,911 B；`selftest.mjs` 11,274 B。**GitHub 上还没有仓库** | 建仓库并 push（§5 步骤 1） |
| 2 | 仓库创建满 1 天 | `contributing.md:117-119`；CI 第 3 步（`:210`） | ❌ | `git rev-parse --is-inside-work-tree` → `fatal: not a git repository` | 建仓库后等满 24 h 再提 PR（§5 步骤 3） |
| 3 | GitHub topic 含 `dsh-plugin` | `contributing.md:121` | ❌ | 仓库不存在，无从设置 | `gh repo edit OWNER/dsh-gemini-image --add-topic dsh-plugin` |
| 4 | `description.en` 存在、非空、单行，且与代码相符 | `contributing.md:25,44,122-123` | ✅ | `package.json` 的 `description.en`；四协议经 `lib/protocols.js:11-32` 核实；无营销词、无量化断言 | 无需动作 |
| 5 | `package.json` 声明 `dsh.bundle`（只声明 `dsh.client` 不可安装） | `contributing.md:88-107`；CI 第 2 步（`:209`） | ✅ | `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`；同目录 `cordis.patch.yml`（66 B）内容为 `- insert: [{ id: dsh-gemini-image, name: dsh-gemini-image }]`，与文档示例同形 | 无需动作 |
| 6 | 一个 PR 最多 3 条 | `contributing.md:194-200`；CI 第 1 步（`:208`） | ✅ | 本 PR 只新增 1 个文件（`data/plugins/OWNER__dsh-gemini-image.yml`） | 无需动作 |
| 7 | 不手改 README（两个生成 README） | `contributing.md:7,55,147` | ✅ | 提交内容仅一个 yml；本地生成的预览可选，但**不提交**。注意区分：本插件仓库自带的 `README.md` / `README.zh.md` 是 npm/仓库文档，与 awesome 仓库由 `data/plugins/*.yml` 生成的两个 README 无关 | 无需动作 |
| 8 | 非纯 README 仓库 | `contributing.md:116` | ⚠️ | 代码齐全（同 #1），但 `README.md` 6,371 B + `README.zh.md` 5,921 B 已在仓库里，需保证 push 时代码一并上去，避免只剩 README | push 时确认代码文件在首个 commit 中 |
| 9 | 活跃维护 | `contributing.md:120` | ⚠️ | 目前只有一次性的本地开发；定期扫描会标记长期停更条目 | 收录后持续提交/发版 |
| 10 | 描述只说功能、不带营销词 | `contributing.md:122` | ✅ | 复用 package.json 英文句，无 "best/powerful" 类词 | 无需动作 |
| 11 | 分类贴合实际功能 | `contributing.md:124`；评审第 2 条（`:137`） | ✅ | `vision`，理由与先例见 §1 | 若维护者改分类，接受即可 |
| 12 | 文件名 = url 推出的 slug | `contributing.md:41`；`entries.mjs:59-66,190-193` | ⚠️ | 现为 `OWNER__dsh-gemini-image.yml`；`slugFor()` 只去掉前缀和尾部斜杠、把 `/` 换成 `__`，**大小写原样参与比较**，所以文件名里的 owner 大小写必须与 `url` 里写的完全一致 | 替换 `OWNER` 后按 `url` 逐字符重命名文件 |
| 13 | `url` 必须是 `https://github.com/owner/repo` 形状 | `contributing.md:42`；`entries.mjs:183-186` | ⚠️ | 形状已对，owner 仍是占位符 | 替换为真实地址 |
| 14 | yml 内不得写注释（注释会成为数据） | `contributing.md:33` | ✅ | 条目文件只有 5 个数据行，无 `#` | 无需动作 |
| 15 | 描述含 `: ` 必须加引号 | `contributing.md:65-75`；`entries.mjs:88-99` | ✅ | `description.en` / `description.zh` 均用单引号包裹 | 无需动作 |
| 16 | `icon` / `tarball` 出现时须 GitHub 托管且类型正确 | `contributing.md:30-31,45`；`entries.mjs:119-148` | 🔎 | 两者都不出现 | 若将来加截图卡片再补 |
| 17 | 官方 `@deepseek-ai/*` 用 `peerDependencies`，且范围显式带预发布分支 | `contributing.md:172-182` | ❌ | 已是 `peerDependencies`，但范围 `>=0.2.0-rc.1 <0.3.0-0` 按 node-semver 默认语义**不匹配**当前宿主 `0.2.2-rc.5`（见 §4 D1） | 需改 `package.json`（不在本任务改动范围，见 §4） |
| 18 | npm 可安装、评审可对着 registry 核对 | `contributing.md:184-190` | ❌ | 包名未占用：`npm view dsh-gemini-image version` → `E404 … is not in this registry`；尚未 `npm publish` | 发布并按 §5 步骤 4 核对 `dist-tags.latest` 与 `dist.tarball` |
| 19 | 不是纯聚合包、依赖指向原作者 | `contributing.md:143-145` | ✅ | 单一包、自带 `apply` 行为（包装 `globalThis.fetch`）；无运行时依赖，`@deepseek-ai/dsh` 走 peer | 无需动作 |

---

## 4. 本轮发现（需要其它环节处理，不在本任务的改动范围）

**D1（中，阻塞「装得上」这条验收）—— peer 范围的预发布语义不匹配当前宿主**
`package.json` 的 `peerDependencies["@deepseek-ai/dsh"]` 与 `engines.dsh` 都是 `>=0.2.0-rc.1 <0.3.0-0`。用本机真实 semver 实测：

```text
$ cd /c/Users/Administrator/.dsh/profiles/desktop && node -e "const s=require('./node_modules/semver');const r='>=0.2.0-rc.1 <0.3.0-0';for(const v of ['0.2.0-rc.1','0.2.0','0.2.2-rc.5','0.2.3','0.3.0'])console.log(v,s.satisfies(v,r))"
0.2.0-rc.1 true
0.2.0 true
0.2.2-rc.5 false      ← 当前宿主
0.2.3 true
0.3.0 false
```

`0.2.2-rc.5` 在 `includePrerelease: true` 下为 `true`，默认语义下为 `false`——正是 `contributing.md:172-182` 描述的坑（范围里没有「同 0.2.2 元组且带预发布标签」的比较符）。建议改成显式分支并两处同步：

```jsonc
"peerDependencies": { "@deepseek-ai/dsh": ">=0.2.0-rc.1 <0.3.0-0 || >=0.2.2-0 <0.3.0-0" }
```

实测该范围：`0.2.2-rc.5` → `true`，`0.3.0-0` → `false`，`0.3.0` → `false`。局限：未来 `0.2.3-rc.N` 仍会被排除，所以每验证一个宿主预发布版本就补一个 `>=x.y.z-0` 分支，或在 README 里写清已验证的宿主版本。**风险**：不修则用户 `dsh plugin add` 可能撞 `ERESOLVE`。

**D2（低，不阻塞收录）—— `package.json` 缺 `repository` / `homepage` / `bugs`**
t2 的判断是不填假 URL，正确。awesome 条目只用 `url` 字段定位仓库，所以收录不受影响；npm 页面会没有源码链接。仓库建好后补 `repository`。

**D3（低，建议 push 前清理）—— 目录里有开发残留**
`client.js.bak-v1`（31,273 B）、`locale/en.json.bak-v1`、`locale/zh.json.bak-v1`、`docs/FIX-PLAN.md`、`selftest.mjs`。它们已被 `files` 白名单排除在发布包外（`npm pack --dry-run` 只列 11 个文件，见 §3 #1），但仍会进入 git 仓库，容易被评审者读成遗留物。建议删掉 `.bak-v1` 并把 `*.bak-v1` 写进 `.gitignore`。

---

## 5. 当前不满足项与手工命令清单

**本机现状（已实测）**：`git rev-parse --is-inside-work-tree` → `fatal: not a git repository`；`gh --version` → `gh: command not found`；`npm -v` → `10.9.8`；`node -v` → `v22.23.2`。

尚未满足：仓库不存在（#1/#2/#3/#8 的 GitHub 侧）、topic 未加（#3）、slug 占位符（#12/#13）、未发布 npm（#18）、peer 范围（#17）。

以下命令**均未执行**（本任务禁止建仓库/push/PR），按序手工执行，`OWNER` 换成真实账号：

```sh
# 0) 一次性准备：安装 GitHub CLI 并登录（当前未安装）
winget install --id GitHub.cli
gh auth login

# 1) 在插件目录建仓库并推上去（先清掉开发残留，见 D3）
cd /c/Users/Administrator/.dsh/plugins/dsh-gemini-image
rm -f client.js.bak-v1 locale/en.json.bak-v1 locale/zh.json.bak-v1
printf 'node_modules/\n*.bak-v1\n*.tgz\n' > .gitignore
git init -b main
git add .
git commit -m "dsh-gemini-image 0.2.0: inline images from model responses"
gh repo create OWNER/dsh-gemini-image --public --source=. --remote=origin --push

# 2) 加 topic（不设置的话 CI 的评审会被卡）
gh repo edit OWNER/dsh-gemini-image --add-topic dsh-plugin

# 3) 等仓库满 24 小时（CI 自动检查创建时间；不满就等，不值得反复重试）
gh repo view OWNER/dsh-gemini-image --json createdAt

# 4) 发布 npm（可选但强烈建议：预构建安装免 allowBuilds 授权）
npm publish --access public
npm view dsh-gemini-image dist-tags.latest dist.tarball   # 必须 latest=0.2.0 且 tarball 可下载
dsh plugin --profile verify add dsh-gemini-image@0.2.0     # 干净 profile 里真的装一遍

# 5) fork 收录仓库、加条目、本地预检、提 PR
gh repo fork awesome-dsh-plugin/awesome-dsh-plugin --clone
cd awesome-dsh-plugin && git switch -c add-dsh-gemini-image
cp /c/Users/Administrator/.dsh/plugins/dsh-gemini-image/docs/awesome-dsh-plugin/data/plugins/OWNER__dsh-gemini-image.yml data/plugins/
npm ci && node scripts/generate-readme.mjs                # 本地跑的就是 CI 那套条目校验，非零退出按提示改
git status --short                                        # 只应有 1 个新增文件
git add data/plugins/OWNER__dsh-gemini-image.yml
git commit -m "Add dsh-gemini-image"
git push -u origin add-dsh-gemini-image
gh pr create --repo awesome-dsh-plugin/awesome-dsh-plugin \
  --title "Add dsh-gemini-image" --body "Adds dsh-gemini-image: saves inline images from Gemini/Vertex/OpenAI/Anthropic responses as workspace files and renders them inline in chat."

# 6) PR 后若 CI 报错，同一分支补提交即可（不用重开 PR）
```

CI 四步（`contributing.md:204-213`）：① 条目数 ≤ 3；② 抓 `package.json` 校验 `dsh.bundle`；③ 仓库年龄 ≥ 1 天；④ `awesome-lint` + 站点构建（双语一致性等）。

---

## 6. 一句话结论

条目内容已就绪、字段全部合法（`url` / `name` / `category` / `description.en|zh`，无多余键），分类选 `vision` 有先例、描述逐句可被代码证实；**真正卡住收录的不是文案，而是仓库还没建、npm 还没发、以及 `peerDependencies` 的预发布范围需要先修（D1）**。
