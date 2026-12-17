# dsh-gemini-image · 右侧栏「AI 生图」UI 规格 v0.3.1

> 目标对象：`client.js` 里右侧栏「AI 生图」小会话的样式与结构（`.dgi-side-*`，现 `client.js:648-732`）与相关 JSX 的视觉对齐。
> 不改数据 API、不改请求/状态机、不改业务功能（见 §6）。本文只描述「应该长什么样、用什么 token、差在哪、怎么验」。
> 调研日期：2026-12-16。调研基线：本机 DSH 安装包（app.asar 内的 `@deepseek-ai/dsh-client-ui-conversation`、`dsh-client-ui-theme` 等前端产物）与插件 `v0.3.0` WIP 的 `client.js`（3330 行，145585 B，2026-12-16 取样）。
> 标记约定：**[原生]** = 从 DSH 自身 CSS 精确读到的值；**[实测]** = DSH 主题 `--dsw-*` token 的实测浅/深值；**[建议]** = 右侧栏窄容器下没有一一对应的原生组件，按原生 token/比例选定的值（其它均为至少有同形组件的直接对齐）。

参考截图（**过程材料，不是交付物**）：
- WIP 侧栏样张：`C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\.tmp\preview3.png`（880×940，左流右空态）、`.tmp\composer.png`（420×260）。
- 原生 DSH GUI 实拍：`C:\Users\Administrator\AppData\Local\Temp\windows-computer-use-73864e42904e4c45ac8f49240145b274.png`（1400×900 浅色；中间是原生对话区与 composer，右侧是原生右栏「团队协作」）。
- 本规格样张的实测截图（浅色 / 深色，860×940）：`.research/spec-light2.png`、`.research/spec-dark.png`（会话工作区临时目录；样张源见附录 B）。

---

## 1. 必改摘要（先看这十条）

1. **颜色 token 名有错**：`--dsw-alias-bg-l1 / bg-l2 / bg-l3` 在 DSH 主题里**不存在**（层名是 `--dsw-alias-bg-base` / `--dsw-alias-bg-layer-1/2/3`）。所以 WIP 一直落回 `#f6f7f9` 灰底。把 `.dgi-side` 的变量整体换成 §2 映射（侧栏背景 = `bg-base`：L `#ffffff` / D `rgb(21,21,23)`）。`--dsw-alias-border-l1` 虽存在但极淡（L `rgba(0,0,0,.04)` / D `rgba(255,255,255,.06)`），细描边改用 `--dsw-alias-border-l2-darkmode-thin`（L `.1` / D `.06`）。
2. **`--dsw-alias-brand-primary` 是黑白 ink，不是蓝色**。不要拿它当按钮/链接蓝；蓝色是 `--dsw-alias-button-info-fill`（L `rgb(65,118,230)` / D `rgb(122,170,255)`），hover `--dsw-alias-button-info-hover`，浅蓝底 `--dsw-alias-state-business-tertiary`（L `rgb(228,237,253)` / D `rgb(52,65,91)`）。
3. **字号整体上调**：`.dgi-side` 由 `13px / 1.5` 改 `14px / 24px`；对话文本与用户气泡 `14px`，行高 `calc(22px + var(--dsh-content-font-delta, 0px))`；meta、等待、提示 `12px/18px`（meta 为 `12px/24px`）；下拉与文字按钮 `13px/20px`、`font-weight: 500`。
4. **用户气泡**：改为 `background: var(--dgi-bubble)`（= `--dsw-specific-bubble`：L `rgb(237,243,254)` / D `rgb(44,44,46)`）、**四角 `20px`**（`--dsw-radius-xl`，去掉 `14/14/4/14` 尾角）、`padding: 10px 16px`、`max-width: 82%`、`line-height: calc(22px + delta)`。**[原生]**
5. **Composer 卡片**：`border: 0`、`border-radius: var(--dsw-radius-panel)`（28px）、`background: var(--dgi-card)`（= `--dsw-specific-input-major`）、`box-shadow` 用原生 elevation-soft 公式（0.5px 描边 + 两圈 3% 黑影，见 §4.9）；`padding: 8px 8px 6px`。textarea `min-height: 36px`、`14px/24px`、`padding: 4px 8px 0 8px`、占位色 `label-caption`，并把 JSX 的 `rows={2}` 改为 `rows={1}`。
6. **工具行**：`gap: 8px`（原生全宽输入条是 12px；右侧栏窄，取 8px 适配）、`min-height: 34px`、`padding: 2px 2px 0`。`+` 按钮从「30px 无底」改为原生 **28px 圆 + `--dsw-specific-selector` 底**；发送 **34px 圆**、底 `button-info-fill`、前景 `label-on-color`、hover `button-info-hover`、disabled `opacity: .4`；**取消键不再是红色**，改对比色方案 `button-contrast-fill` + `label-primary-inverted`（原生附件移除钮即此配色）；模型/强度下拉 `13px/20px 500`，宽 `104px` / `54px`。
7. **图片**：结果图 `border-radius: 20px`（`--dsw-radius-xl`）、`border: 0.5px solid`（`--dsw-alias-border-l2-darkmode-thin`）、底 `bg-layer-2`；`picked` 与会话附件里的缩略图改 **24×24 方图 + 8px 圆角**（原生附件缩略图 64×64 / 20px 圆角是同一圆角比例）。
8. **meta 行**：`12px/24px`（现在 11px 且继承 1.5）、`gap: 8px`；链接统一 `12px/18px`、`padding: 2px 4px`、`border-radius: 8px`。「删除」默认 `label-tertiary`，hover 只把文字换 `state-error-primary`（不铺底）；图下「用作输入」默认 `label-secondary`，hover 文字变 `label-primary` 并铺 `interactive-bg-hover` 底。
9. **空态**：去掉 48px 灰圆底图标；改 56px 方块、无背景、图标色 `--dsw-specific-guide-hero`（L `rgb(229,229,229)` / D `rgb(60,60,61)`）的 40px `✦`；`gap: 14px`、`padding: 0 24px`；标题 `14px/22px 500 label-secondary`、提示 `12px/18px label-tertiary`。**[原生 GuideBody 比例]**
10. **其它 token 修正**：等待圆点用 `label-tertiary`（不是品牌墨色）；错误框 `12px/18px`、圆角 8、`padding: 6px 10px`；附件面板圆角 16、底 `--dsw-specific-selector`、其中条目底 `bg-layer-2`、选中用 accent 蓝；`picked` chip 底 `--dsw-specific-selector`；停靠 pill 细边 0.5px、圆点用 `button-info-fill`。小字号只保留 `500 / 600` 两个重字重（600 仅 `✓` 这类 11px 记号）。

---

## 2. Token 对照表（实测浅 / 深）与 `.dgi-side` 变量重映射

### 2.1 DSH 主题里实际存在的值（**[实测]**）

| 语义 | 真实 token | 浅色 L | 深色 D |
|---|---|---|---|
| 主文字 | `--dsw-alias-label-primary` | `#0f1115` | `#f9fafb` |
| 次文字 | `--dsw-alias-label-secondary` | `#61666b` | `#cfd3d6` |
| 三级文字 | `--dsw-alias-label-tertiary` | `#81858c` | `#adb2b8` |
| 说明/占位 | `--dsw-alias-label-caption` | `#adb2b8` | `#81858c` |
| 彩色底上的字 | `--dsw-alias-label-on-color` | `#ffffff` | `#ffffff` |
| 反色字（配对比底） | `--dsw-alias-label-primary-inverted` | `#ffffff` | `rgb(53,54,56)` |
| 页面底 | `--dsw-alias-bg-base` | `#ffffff` | `rgb(21,21,23)` |
| 层 2 | `--dsw-alias-bg-layer-2` | `#ffffff` | `rgb(44,44,46)` |
| 层 3 | `--dsw-alias-bg-layer-3` | `#ffffff` | `rgb(53,54,56)` |
| 用户气泡 | `--dsw-specific-bubble` | `rgb(237,243,254)` | `rgb(44,44,46)` |
| 输入卡 | `--dsw-specific-input-major` | `#ffffff` | `rgb(44,44,46)` |
| 选择器/浅块 | `--dsw-specific-selector` | `rgb(245,246,247)` | `rgb(53,54,56)` |
| 引导 hero | `--dsw-specific-guide-hero` | `rgb(229,229,229)` | `rgb(60,60,61)` |
| 细描边 | `--dsw-alias-border-l2-darkmode-thin` | `rgba(0,0,0,.1)` | `rgba(255,255,255,.06)` |
| 描边 2 | `--dsw-alias-border-l2` | `rgba(0,0,0,.1)` | `rgba(255,255,255,.12)` |
| 描边 3 | `--dsw-alias-border-l3` | `rgba(0,0,0,.12)` | `rgba(255,255,255,.16)` |
| 墨色品牌 | `--dsw-alias-brand-primary` | `#0f1115` | `#f9fafb` |
| 强调蓝（填充） | `--dsw-alias-button-info-fill` | `rgb(65,118,230)` | `rgb(122,170,255)` |
| 强调蓝 hover | `--dsw-alias-button-info-hover` | `rgb(122,170,255)` | `rgb(65,118,230)` |
| 蓝色浅底 | `--dsw-alias-state-business-tertiary` | `rgb(228,237,253)` | `rgb(52,65,91)` |
| 对比按钮底 | `--dsw-alias-button-contrast-fill` | `rgb(97,102,107)` | `rgb(249,250,251)` |
| 错误 | `--dsw-alias-state-error-primary` | `rgb(236,19,19)` | `rgb(242,90,90)` |
| hover 底 | `--dsw-alias-interactive-bg-hover` | `rgba(38,49,72,.06)` | `rgba(255,255,255,.08)` |

圆角：`--dsw-radius-xs 4px`、`sm 8px`、`md 12px`、`lg 16px`、`xl 20px`、`panel 28px`。
字号变量：`--dsh-content-font-size` 默认 `14px`；`--dsh-content-font-delta` 默认 `0px`；`--dsh-content-font-size-secondary` 默认 `13px`。
字体：`--dsw-font-family` → `-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif`。
动效：`--ds-transition` = `0.2s cubic-bezier(.4, 0, .2, 1)`；本侧栏只做 hover 背景淡变，不要位移/缩放。
阴影：`--dsw-elevation-soft` 在原生输入卡上重绑 `--dsw-elevation-stroke-color: var(--dsw-alias-border-l2)`，即
`0 0 0 0.5px var(--dsw-alias-border-l2), 0 4px 16px 0 rgba(0,0,0,.03), 0 0 24px 0 rgba(0,0,0,.03)`。

**不存在的名字（WIP 踩的坑）**：`--dsw-alias-bg-l1`、`--dsw-alias-bg-l2`、`--dsw-alias-bg-l3`（应为 `bg-base` / `bg-layer-1/2/3`）。WIP fallback 的 `#f6f7f9`、`#eef0f4`、`#e3e6eb`、`#2563eb` 等也不是实测值，别保留。WIP 的 `--dsw-alias-border-l1` 存在但极淡且有 fallback，不再是必要条件。

### 2.2 `.dgi-side` 变量重映射（替换 `client.js:648-674` 的变量区）

```css
.dgi-side {
  color-scheme: light dark;
  --dgi-fg: var(--dsw-alias-label-primary, light-dark(#0f1115, #f9fafb));
  --dgi-fg-2: var(--dsw-alias-label-secondary, light-dark(#61666b, #cfd3d6));
  --dgi-fg-3: var(--dsw-alias-label-tertiary, light-dark(#81858c, #adb2b8));
  --dgi-fg-caption: var(--dsw-alias-label-caption, light-dark(#adb2b8, #81858c));
  --dgi-bg: var(--dsw-alias-bg-base, light-dark(#ffffff, rgb(21,21,23)));
  --dgi-bg-2: var(--dsw-alias-bg-layer-2, light-dark(#ffffff, rgb(44,44,46)));
  --dgi-bg-3: var(--dsw-alias-bg-layer-3, light-dark(#ffffff, rgb(53,54,56)));
  --dgi-card: var(--dsw-specific-input-major, light-dark(#ffffff, rgb(44,44,46)));
  --dgi-bubble: var(--dsw-specific-bubble, light-dark(rgb(237,243,254), rgb(44,44,46)));
  --dgi-selector: var(--dsw-specific-selector, light-dark(rgb(245,246,247), rgb(53,54,56)));
  --dgi-hero: var(--dsw-specific-guide-hero, light-dark(rgb(229,229,229), rgb(60,60,61)));
  --dgi-line: var(--dsw-alias-border-l2-darkmode-thin, light-dark(rgba(0,0,0,.1), rgba(255,255,255,.06)));
  --dgi-line-2: var(--dsw-alias-border-l2, light-dark(rgba(0,0,0,.1), rgba(255,255,255,.12)));
  --dgi-line-3: var(--dsw-alias-border-l3, light-dark(rgba(0,0,0,.12), rgba(255,255,255,.16)));
  --dgi-brand: var(--dsw-alias-brand-primary, light-dark(#0f1115, #f9fafb));
  --dgi-accent: var(--dsw-alias-button-info-fill, light-dark(rgb(65,118,230), rgb(122,170,255)));
  --dgi-accent-hover: var(--dsw-alias-button-info-hover, light-dark(rgb(122,170,255), rgb(65,118,230)));
  --dgi-accent-soft: var(--dsw-alias-state-business-tertiary, light-dark(rgb(228,237,253), rgb(52,65,91)));
  --dgi-contrast: var(--dsw-alias-button-contrast-fill, light-dark(rgb(97,102,107), rgb(249,250,251)));
  --dgi-on-contrast: var(--dsw-alias-label-primary-inverted, light-dark(#ffffff, rgb(53,54,56)));
  --dgi-on-accent: var(--dsw-alias-label-on-color, #ffffff);
  --dgi-danger: var(--dsw-alias-state-error-primary, light-dark(rgb(236,19,19), rgb(242,90,90)));
  --dgi-hover: var(--dsw-alias-interactive-bg-hover, light-dark(rgba(38,49,72,.06), rgba(255,255,255,.08)));
  --dgi-r-panel: var(--dsw-radius-panel, 28px);
  --dgi-r-xl: var(--dsw-radius-xl, 20px);
  --dgi-r-lg: var(--dsw-radius-lg, 16px);
  --dgi-r-md: var(--dsw-radius-md, 12px);
  --dgi-r-sm: var(--dsw-radius-sm, 8px);
  --dgi-r-xs: var(--dsw-radius-xs, 4px);
  --dgi-elev-soft: 0 0 0 0.5px var(--dgi-line-2), 0 4px 16px 0 rgba(0,0,0,.03), 0 0 24px 0 rgba(0,0,0,.03);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  color: var(--dgi-fg);
  background: var(--dgi-bg);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif);
  font-size: 14px;
  line-height: 24px;
}
.dgi-side *, .dgi-side *::before, .dgi-side *::after { box-sizing: border-box; }
```

说明：
- **只改 `.dgi-side` 作用域**。不要在 `.dgi-root` 的变量块（`client.js` 约 479 行起）动旧面板用的 `--dgi-*`，那会连带主面板。侧栏旧规则里对 `--dgi-r`（8px）的引用无需重命名；`--dgi-r-sm` 在侧栏内的新映射取 `--dsw-radius-sm` = 8px（旧值 6px，属本次圆角统一的一部分），旧 `.dgi-root` 的 `--dgi-r-sm: 6px` 不动。
- `client.js:676` 是与 648 块重复的 `.dgi-side` 布局声明（`display/height/background/color`）；实现时合并成一条，把 `font-size/line-height/font-family` 放到 648 块。
- `--dgi-line-2` 现在同时做 composer 的 0.5px 描边色（`--dgi-elev-soft`）与滚动条 thumb；`--dgi-line` 是细边（border-l2-darkmode-thin）。
- 旧类其它引用：`--dgi-brand`、`--dgi-danger`、`--dgi-hover`、`--dgi-line-2`、`--dgi-bg-2`、`--dgi-card` 仍在侧栏的若干规则里被用（grep 确认）；保持这些变量名存在、值改对即可，不要为了重命名破坏引用。
- 颜色 fallback 都写成 `light-dark(实测值 L, 实测值 D)`，这样脱离 DSH 主题（如样张、单测）也正确；在真实 DSH 中 `--dsw-*` 存在，fallback 不生效。

---

## 3. 基础度量（间距 / 圆角 / 字重 / 状态）

- **字体**：`var(--dsw-font-family, <原样字体栈>)`；正文 `14px / 24px`；气泡/结果文本 `14px / calc(22px + --dsh-content-font-delta)`（默认 22px）；下拉、文字按钮 `13px / 20px`；meta `12px / 24px`；hint / warn / err / wait / 空态 hint / chip 文本 `12px / 18px`；`✓` `11px`。
- **字重**：普通 `400`；`500` 用于下拉、工具按钮、空态标题、attach 头；`600` 仅 `✓`。
- **间距阶梯**：4 / 6 / 8 / 12 / 14 / 16 / 24。
  - 流：`padding: 16px 16px 8px`，`gap: 16px`；turn `gap: 8px`；result `gap: 8px`；images `gap: 8px`；imagebox `gap: 4px`；meta `gap: 8px`。
  - composer：外边距 `8px 12px 14px`；内边距 `8px 8px 6px`；子项 `gap: 8px`；tools `gap: 8px`，`min-height: 34px`，`padding: 2px 2px 0`。
  - picked `gap: 6px`、`padding: 0 2px`；chip 内 `gap: 6px`；attach `padding: 8px`、`gap: 6px`，list `gap: 6px`，attach-item `gap: 5px`。
- **圆角**：composer 28（panel）；用户气泡、结果图、统计卡 20（xl）；attach 面板 16（lg）；err、chip 内缩略图、链接 focus 8（sm）；chip / 文字按钮 / pill 999；圆按钮 50%。
- **阴影**：只有 composer 用 `--dgi-elev-soft`；其它一律无阴影（图片、chip、attach 都不加）。
- **状态**：`hover` 只改底或字色；`is-on`（会话图片按钮、attach item）用 accent 边 + accent-soft 底；`disabled` 发送 `opacity: .4` 且禁止 hover 变色；`focus-visible` 统一 `outline: 2px solid var(--dgi-accent); outline-offset: 2px`（label 内隐藏 file input 用 `:focus-within`）；`sending` 时发送位换取消键（对比色）。

---

## 4. 组件规格（逐条可实施）

> 完整可直接复制的 CSS 见**附录 B 样张 HTML 的 `<style>`** 中 `/* ── 以下为 v0.3.1 右侧栏推荐样式` 起到 `@keyframes dgi-pulse` 的一段（与本节完全一致）。本节给结构、度量与状态，便于逐条 review。

### 4.1 侧栏容器 `.dgi-side`
- 结构不变，样式按 §2.2。
- 背景 `--dgi-bg`（L 白 / D `rgb(21,21,23)`），字 `--dgi-fg`，`font-size: 14px; line-height: 24px`，`color-scheme: light dark`。
- `client.js:630` 的 `.dgi-side { min-width: 0; }` 与 `@media (min-width:860px)` 的 `position: sticky; top: 8px` 保留。

### 4.2 消息流 `.dgi-side-flow`
- `flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 16px; padding: 16px 16px 8px; scrollbar-width: thin;`
- 滚动条：6px 宽，thumb `var(--dgi-line-2)`、`border-radius: 999px`，track 透明（`::-webkit-scrollbar` 同现有写法）。
- 现有 `loading` hint、`loadFailed` 提示、空态、records、`sending` 等待行都在流里，不改顺序。

### 4.3 用户气泡 `.dgi-side-user > .dgi-side-bubble`
- `.dgi-side-user { display: flex; justify-content: flex-end; }`
- `.dgi-side-bubble`：`max-width: 82%`；`padding: 10px 16px`；`border-radius: var(--dgi-r-xl)`（20px，四角相同）；`background: var(--dgi-bubble)`；`color: var(--dgi-fg)`；`font-size: var(--dsh-content-font-size, 14px)`；`line-height: calc(22px + var(--dsh-content-font-delta, 0px))`；`white-space: pre-wrap; overflow-wrap: anywhere;`。无阴影、无边框。
- 依据：原生 `_bubble_1sgyj_1` 规则（`max-width:100%` 是因为原生外层消息列已限宽 `min(748px × .702, 82%)`；本侧栏直接用 `max-width: 82%` 才能得到同类观感）。**[原生]**
- 不要用尾角（`14px 14px 4px 14px`）或 `bg-2` 灰底。

### 4.4 结果文本与错误 `.dgi-side-result / .dgi-side-text / .dgi-side-err`
- `.dgi-side-result { display: flex; flex-direction: column; gap: 8px; min-width: 0; }`
- `.dgi-side-text`：`white-space: pre-wrap; overflow-wrap: anywhere; font-size: var(--dsh-content-font-size, 14px); line-height: calc(22px + var(--dsh-content-font-delta, 0px)); color: var(--dgi-fg);`
- `.dgi-side-err`：`color: var(--dgi-danger); font-size: 12px; line-height: 18px; white-space: pre-wrap; overflow-wrap: anywhere; background: color-mix(in srgb, var(--dgi-danger) 8%, transparent); border: 1px solid color-mix(in srgb, var(--dgi-danger) 25%, transparent); border-radius: var(--dgi-r-sm); padding: 6px 10px;`
- 层级结构沿用：`article.dgi-side-turn > .dgi-side-user? > .dgi-side-result > (text | images | err | meta)`。

### 4.5 结果图与图下操作 `.dgi-side-images / .dgi-side-imagebox / .dgi-side-img / .dgi-side-image-actions`
- `.dgi-side-images { display: flex; flex-direction: column; gap: 8px; min-width: 0; }`；`.dgi-side-imagebox { display: flex; flex-direction: column; gap: 4px; min-width: 0; }`
- `.dgi-side-img`：`display: block; width: 100%; max-width: 100%; height: auto; border: 0.5px solid var(--dgi-line); border-radius: var(--dgi-r-xl); background: var(--dgi-bg-2);`
  - 依据：原生附件缩略图 `64×64, border-radius: xl, border: .5px solid var(--dsw-alias-border-l2-darkmode-thin), background: interactive-bg-hover`；这里按比例放大到通栏图、底换 `bg-layer-2`。**[原生比例 + 建议]**
- `.dgi-side-image-actions { display: flex; align-items: center; gap: 8px; }`
- 文字操作「用作输入」用 `.dgi-side-link`：默认 `color: var(--dgi-fg-2)`；`font-size: 12px; line-height: 18px; padding: 2px 4px; border-radius: var(--dgi-r-sm);`；hover `color: var(--dgi-fg); background: var(--dgi-hover)`；无边框。点击行为、`onUseImage` 不变。

### 4.6 meta 信息行 `.dgi-side-meta` 与「删除」链接
- `display: flex; align-items: center; flex-wrap: wrap; gap: 8px; color: var(--dgi-fg-3); font-size: 12px; line-height: 24px;`
- 第一个 `span`（`provider · model`）：`flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`
- 时间文本：同 12px、继承 24px 行高（原生 `timeEnd` 12px/24）。**[原生 MessageIconActions]**
- `.dgi-side-link` 基础（见 4.5）；`.dgi-side-meta .dgi-side-link { color: var(--dgi-fg-3); }`，hover `color: var(--dgi-danger); background: transparent;`（不铺底）。
- 「删除」按钮保留 `onDelete`、`title`、`type=button`；`aria-label` 若已有则保留。

### 4.7 等待行 `.dgi-side-wait`
- `display: flex; align-items: center; gap: 8px; padding: 2px; color: var(--dgi-fg-3); font-size: 12px; line-height: 18px;`
- `.dgi-side-wait-dot`：`width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--dgi-fg-3); animation: dgi-pulse 1.1s ease-in-out infinite;`
- `@keyframes dgi-pulse { 0%,100% { opacity: .3; } 50% { opacity: 1; } }` 保持（`client.js:505`）。
- `prefers-reduced-motion: reduce` 的禁用动画规则保留（现有 `.dgi-root *`；若侧栏不在 `.dgi-root` 下，补一条 `.dgi-side *`）。

### 4.8 空态（无记录 / 无会话）`.dgi-side-empty`
- 容器：`margin: auto; padding: 0 24px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center;`（在 flow 的 flex 列里通过 `margin: auto` 垂直居中）。
- icon：`.dgi-side-empty-icon` 改 `width: 56px; height: 56px; display: flex; align-items: center; justify-content: center; color: var(--dgi-hero); font-size: 40px; line-height: 1; background: none; border-radius: 0;`（**去掉** 48px 灰圆）。
- 标题：`font-size: 14px; line-height: 22px; font-weight: 500; color: var(--dgi-fg-2);`
- 提示：`font-size: 12px; line-height: 18px; color: var(--dgi-fg-3);`
- 两种空态（records.length===0 的 `sideEmpty/sideEmptyHint`；无 session 的 `sideNoSession`）共用上述样式，仍用现有 locale key，不改文案。
- 依据：原生 GuideBody `.hero { width/height 56px; color: var(--dsw-specific-guide-hero) }`、`.guide { gap: 14px; padding: 0 24px; align center; }`、`.entryTitle { font-size: 14px }`、`.entryDescription { font-size: 11px; color: tertiary }`；本侧栏 hint 取 12px 对齐正文阶梯。**[原生 + 建议]**

### 4.9 Composer 卡片 `.dgi-side-composer`
- `flex: 0 0 auto; margin: 8px 12px 14px; padding: 8px 8px 6px; display: flex; flex-direction: column; gap: 8px; border: 0; border-radius: var(--dgi-r-panel); background: var(--dgi-card); box-shadow: var(--dgi-elev-soft);`
- 即 `box-shadow: 0 0 0 0.5px var(--dgi-line-2), 0 4px 16px 0 rgba(0,0,0,.03), 0 0 24px 0 rgba(0,0,0,.03)`；不再写 `0 6px 24px rgba(0,0,0,.06)`，不再用 1px 实边 + 16px 圆角。
- 不改变 `:focus-within`（原生 InputBar 没有 focus 加边的规则；textarea 也不要 outline）。
- 依据：原生 InputBar `.card`：`border-radius: var(--dsw-radius-panel); background: var(--dsw-specific-input-major); box-shadow: var(--dsw-elevation-soft)`（stroke 重绑 border-l2）、`font-size: 14px; line-height: 24px`；本侧栏去掉 max-width、保留外边距。**[原生]**

### 4.10 textarea `.dgi-side-input`
- `display: block; width: 100%; min-height: 36px; max-height: 200px; resize: none; border: 0; outline: none; background: transparent; color: var(--dgi-fg); font: inherit; font-size: var(--dsh-content-font-size, 14px); line-height: calc(24px + var(--dsh-content-font-delta, 0px)); padding: 4px 8px 0 8px;`
- `::placeholder { color: var(--dgi-fg-caption); }`
- **JSX 调整**：`rows={2}` → `rows={1}`（否则初始高度会是两行；原生未聚焦输入框约一行 + 36px min-height）。其它属性（placeholder、onKeyDown、onPaste、value/onChange、aria-label）保持。
- 原生：`min-height: 36px`（hero 52px）、padding `4px 8px 0 14px`、字体 `--dsh-content-font-size`/24px、placeholder `--dsw-alias-label-caption`。本卡已有 8px 内边距，textarea 左 8px → 文本起点 16px（与原生 14px 视觉近似）。**[原生 + 建议]**

### 4.11 工具行与控件 `.dgi-side-tools / icon-btn / btn / sel / send / cancel`

**行**：`display: flex; align-items: center; flex-wrap: nowrap; gap: 8px; min-height: 34px; padding: 2px 2px 0; min-width: 0;`（删掉 WIP 的 `overflow: hidden`，否则 focus-visible 外环被裁；窄栏溢出由会话按钮省略号承担。）

**`+` 图标按钮（label.dgi-side-icon-btn 包隐藏 file input）**
`display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: none; padding: 0; border: 0; border-radius: 50%; background: var(--dgi-selector); color: var(--dgi-fg-2); font: inherit; font-size: 18px; line-height: 1; cursor: pointer;`
hover：`background: var(--dgi-hover); color: var(--dgi-fg);`
focus：`.dgi-side-icon-btn:focus-within { outline: 2px solid var(--dgi-accent); outline-offset: 2px; }`
原生 InputBar `add`：28px 圆、`--dsw-specific-selector` 底。**[原生]**

**会话图片按钮 `button.dgi-side-btn`**
`display: inline-block; flex: 0 1 auto; min-width: 0; height: 28px; padding: 0 10px; border: 0.5px solid var(--dgi-line); border-radius: 999px; background: transparent; color: var(--dgi-fg-2); font: inherit; font-size: 13px; line-height: 27px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;`
hover：`background: var(--dgi-hover); color: var(--dgi-fg);`
`.is-on`：`border-color: var(--dgi-accent); background: var(--dgi-accent-soft); color: var(--dgi-accent);`
- 用 `inline-block`（而非 inline-flex）才能让文本节点在窄栏可靠出现 `…`；纯文本内容，无图标依赖。
- 窄栏空间账（380px 侧栏样例）：卡内容宽 ≈ 340px；固定项 `+ 28 + 发送 34 + 模型 104 + 强度 54 + spacer≥4 + 5×8 gap = 264`，按钮得 ≈ 76px，显示为「当前会…」属预期。**宽 ≥ 440px 的侧栏可完整显示。** 必须给按钮补 `title`（完整文案+计数，如 `当前会话中的图片 · 2`）保证信息可达；如需完整文字可在 JSX 中改短文案（如「会话图片 · 2」）并同步 zh/en locale——**可选，不强制**。
- **不要**设 `flex: none`（会把下拉挤成 `o…`）。

**`.dgi-side-spacer`**：`flex: 1 1 auto; min-width: 4px;`

**模型 `select.dgi-side-sel`**
`height: 28px; width: 104px; flex: 0 0 auto; border: 0; background: transparent; color: var(--dgi-fg-2); font: inherit; font-size: 13px; line-height: 20px; font-weight: 500; padding: 0 2px; cursor: pointer; outline: none; text-overflow: ellipsis;`
hover：`color: var(--dgi-fg);`；focus-visible：`outline: 2px solid var(--dgi-accent); outline-offset: 2px;`
强度 `select.dgi-side-sel.dgi-side-effort`：`width: 54px;`
- 原生 select `13px/20px 500 label-secondary`；本侧栏 104/54 宽，窄栏里模型名显示前缀 + 省略（点开下拉看全），不隐藏任何 option。选项文本（含 `sideImageCapable` / `sideImageNoKey` / `sideNotImageCapable` 能力后缀）与 `sideModelUnavailable` 占位逻辑保持不动。

**发送 `button.dgi-side-send`**
`display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: none; border: 0; border-radius: 50%; background: var(--dgi-accent); color: var(--dgi-on-accent); font: inherit; font-size: 18px; line-height: 1; font-weight: 500; cursor: pointer;`
hover：`background: var(--dgi-accent-hover);`
`:disabled { opacity: .4; cursor: default; }`，`:disabled:hover { background: var(--dgi-accent); }`
- 字符 `↑` 保留即可（font-size 18）；原生是 34px 圆按钮、`button-info-fill`/`label-on-color`/`button-info-hover`。**[原生]**

**取消 `button.dgi-side-send.dgi-side-cancel`**（sending 时同一个按钮换类，保留 `.dgi-side-cancel` 类名兼容）
`background: var(--dgi-contrast); color: var(--dgi-on-contrast);` hover：`background: var(--dgi-contrast); opacity: .85;` 尺寸同 34px 圆、字符 `■`。
- 即浅色灰底白字（`rgb(97,102,107)` / `#fff`）、深色近白底深字（`rgb(249,250,251)` / `rgb(53,54,56)`），与原生附件移除钮同套对比色 token；**不要红色**（WIP 用 `--dgi-danger`）。
- 保留现有 `aria-label`/`title` 与取消逻辑（调 abort）。

**焦点**：`.dgi-side :is(button, select):focus-visible { outline: 2px solid var(--dgi-accent); outline-offset: 2px; }`，另加 `.dgi-side-icon-btn:focus-within`（见上）。

### 4.12 已选图片 chips `.dgi-side-picked / .dgi-side-chip / .dgi-side-thumb / .dgi-side-chip-x`
- `.dgi-side-picked { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 2px; }`
- `.dgi-side-chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; height: 28px; padding: 2px 4px 2px 2px; border: 0.5px solid var(--dgi-line); border-radius: 999px; background: var(--dgi-selector); color: var(--dgi-fg); font-size: 12px; line-height: 18px; }`
- `.dgi-side-thumb { display: block; width: 24px; height: 24px; flex: none; object-fit: cover; border-radius: var(--dgi-r-sm); background: var(--dgi-bg-3); }` —— 方形 8px 圆角（原 50% 圆形）；无缩略图时仍有 nb 底。
- `.dgi-side-chip-name { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 18px; color: var(--dgi-fg); }`
- `.dgi-side-chip-x { display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; flex: none; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--dgi-fg-3); font: inherit; font-size: 14px; line-height: 1; cursor: pointer; }`；hover `color: var(--dgi-danger); background: var(--dgi-hover);`
- 点击 chip / × 的现有事件（从 picked 移除等）不动；× 的 `type=button`、aria-label 保留。

### 4.13 会话图片面板 `.dgi-side-attach`
- 容器：`display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 0.5px solid var(--dgi-line); border-radius: var(--dgi-r-lg); background: var(--dgi-selector);`
- 头部 `.dgi-side-attach-head`：`padding: 0 2px; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dgi-fg-2);`
- 列表 `.dgi-side-attach-list`：`display: flex; flex-wrap: wrap; gap: 6px; max-height: 120px; overflow: auto;`（可加 `scrollbar-width: thin`）
- 条目 `button.dgi-side-attach-item`：`display: inline-flex; align-items: center; gap: 5px; max-width: 100%; height: 28px; padding: 2px 8px 2px 2px; border: 0.5px solid var(--dgi-line); border-radius: 999px; background: var(--dgi-bg-2); color: var(--dgi-fg); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer;`
  hover：`background: var(--dgi-hover);`
  `.is-on`：`border-color: var(--dgi-accent); background: var(--dgi-accent-soft);`（文字保持 `--dgi-fg`，不要像 WIP 用 accent 当文字/边框）
- `.dgi-side-check { color: var(--dgi-accent); font-size: 11px; line-height: 1; font-weight: 600; }`
- 面板内项使用 `.dgi-side-thumb` 同款 24×24 方图（8px 圆角）；空列表提示用 `.dgi-side-hint`。
- 依据：原生附件条目 `64 方图 + radius xl + .5px l2-thin` 的缩小版；面板与 composer 卡之间的层次用 `specific-selector`（中性浅块）区分（WIP 用的是 bg-2 面板、卡片色条目，深色下层次相反）。**[原生比例 + 建议]**

### 4.14 行内提示（loading / loadFailed / notice / sendError）
- `.dgi-side-hint { color: var(--dgi-fg-3); font-size: 12px; line-height: 18px; }`
- `.dgi-side-warn { color: var(--dgi-danger); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }`
- `.dgi-side-warn .dgi-side-link { color: var(--dgi-accent); font-size: 12px; line-height: 18px; }`，hover：`color: var(--dgi-accent-hover); background: transparent;`（重试链接用强调蓝，避免红上加红）。
- 「重试」链接保留现有 `onClick: loadRecords` 与 `type=button`。`notice`、`sendError` 继续用现有 `div.dgi-side-hint.dgi-side-warn` / `div.dgi-side-warn` 结构，不改渲染位置条件。

### 4.15 右栏停靠 pill `.dgi-side-pill`（`SideDockPill`，不一定在 `.dgi-side` 内）
直接使用 `--dsw-*` + light-dark fallback，不要依赖 `.dgi-side` 局部变量：
```css
.dgi-side-pill { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l2-darkmode-thin, light-dark(rgba(0,0,0,.1), rgba(255,255,255,.06)));
  border-radius: 999px; background: transparent;
  color: var(--dsw-alias-label-secondary, light-dark(#61666b, #cfd3d6));
  font: inherit; font-size: 12px; line-height: 18px; font-weight: 500; cursor: pointer; }
.dgi-side-pill:hover { background: var(--dsw-alias-interactive-bg-hover, light-dark(rgba(38,49,72,.06), rgba(255,255,255,.08)));
  color: var(--dsw-alias-label-primary, light-dark(#0f1115, #f9fafb)); }
.dgi-side-pill-dot { color: var(--dsw-alias-button-info-fill, light-dark(rgb(65,118,230), rgb(122,170,255))); font-size: 11px; }
```
修正 WIP 的 1px 边、`#2563eb` / `#57606a` 错 fallback。

---

## 5. WIP → 目标 差异总表（可直接逐条核对）

| 项 | WIP（`client.js` 行） | 原生依据 | 目标 |
|---|---|---|---|
| 主题 token | 648-660：`bg-l1/l2`（不存在）、`#f6f7f9` 灰底、`brand-primary` 当蓝 | §2 实测 | §2.2 映射；背景 = bg-base |
| 侧栏字体 | 671-673：`inherit / 13px / 1.5` | 正文 14/24、`--dsw-font-family` | 14px/24px、字体栈 |
| 文本/气泡字 | 686、688：`13px / 1.65` | 气泡/正文 14px、lh `22px + delta` | `14px / calc(22px + delta)` |
| 用户气泡 | 686：bg-2 灰、`14px 14px 4px 14px`、padding 9/12、max-w 88% | specific-bubble、xl、10/16 | `--dgi-bubble`、四角 20、10/16、82% |
| 结果图 | 691：`radius 12`、`border 1px var(--dgi-line)` | 附件：xl、`.5px l2-thin` | 20px、0.5px `--dgi-line`、bg-2 |
| 图下操作 | 692、695：gap 12、11px link、无 padding、hover 变 brand | 原生 action 28 高 28 按钮/文字版 | link 12/18、p2/4、`--dgi-r-sm`、hover fg + hover 底、gap 8 |
| meta | 693-694：11px、gap 10 | timeEnd 12/24、actions gap 8 | 12/24、gap 8、首段 ellipsis 保留 |
| 删除链接 | 695-696：11px、hover brand | — | 12/18、默认 fg-3、hover danger 无底 |
| 错误框 | 697：radius 10、无 lh、padding 8/10 | token 系 | 12/18、radius 8、padding 6/10 |
| 等待 | 698-699：dot `--dgi-brand` | 中性 | dot `--dgi-fg-3`；动画保持 |
| 空态 | 680-683：48px 灰圆 + 22px icon + gap 8 + padding 28/12 | GuideBody 56 hero、gap 14 | 56 方块无底、40px `--dgi-hero`、gap 14、title 14/22 500、hint 12/18 |
| 输入卡 | 700：1px 边、radius 16、`0 6px 24px .06`、padding 10/12/8、gap 6 | panel 28 + specific-input-major + elevation-soft | 0 边、28px、`--dgi-elev-soft`、padding 8/8/6、gap 8 |
| textarea | 701：min-h 58、`14/1.55`、padding 2/2/0、rows=2 | min-h 36、14/24、padding 4/8/0/14 | min-h 36、14/24、padding 4/8/0/8、rows=1、placeholder caption |
| tools 行 | 703：gap 4、`overflow: hidden` | 原生 gap 12、窄栏适配 | gap 8、min-h 34、padding 2/2/0、不裁 focus |
| `+` | 704：30px 透明底 | add 28 圆 selector | 28px 圆、selector 底、hover |
| 会话图片按钮 | 706-708：inline-flex 30px、12px、flex none、1px 边、is-on brand | —（原生 pill 系） | inline-block 可省略、28px、13/20 500、`.5px var(--dgi-line)`、is-on accent + accent-soft |
| 下拉 | 710-712：118/64、12px、flex none | 13/20 500 label-secondary | 104/54、13/20 500、h 28 |
| 发送 | 713-714：34 圆 bg brand（墨色）、font 17、disabled .35 | 34 圆 info-fill / on-color / .4 | accent / on-accent / font 18 / .4、hover accent-hover |
| 取消 | 715：bg danger 红 | 原生 contrast 方案 | contrast 底 + on-contrast 字、hover .85 |
| picked chips | 716-721：gap 4、1px 边、bg-2、圆头像、12px 无名 lh | 缩略图方图 + 细边 | gap 6、`.5px`、selector 底、24×24 方图 radius 8、12/18 |
| attach 面板 | 722-727：1px、radius 12、bg-2 面板、card 条目、选中 brand 墨 | — | `.5px`、radius 16、selector 面板、bg-2 条目、选中 accent/accent-soft、check accent |
| attach head | 723：12px 无字重 | — | 12/18 500 fg-2 |
| hint/warn | 728-729：12px 无显式 lh | — | 12/18；warn link accent |
| pill | 730-732：1px、`#2563eb` / `#57606a` fallback、淡蓝 hover fallback | 细边 + 500 | `.5px l2-thin`、12/18 500、dot info-fill、精确 fallback |
| focus | 无 | 按钮可键盘 | `focus-visible` accent 2px/offset 2；`icon-btn:focus-within` |
| 动效 | 505 keyframes、644 reduced-motion | — | 保持（并确认覆盖侧栏） |

---

## 6. 必须保留的业务功能（视觉重做时禁止改行为）

| 功能 | 入口（现有 DOM/类名） | 必须保持 |
|---|---|---|
| 发送 | `button.dgi-side-send`、Ctrl/Cmd+Enter（textarea `onKeyDown`） | `onClick: send`；`disabled` 条件 = 输入 trim 为空 **或** 未选模型；`type=button`；不提交表单 |
| 取消（生成中） | `button.dgi-side-send.dgi-side-cancel`（sending 时） | 点击调现有取消/abort 逻辑；仍显示 `■` 或等价图标；`aria-label` 保留 |
| 等待行 | `div.dgi-side-wait > dot + span`（sending 时） | 现有 `sideSending` 文案条件、`dgi-pulse` 动画 |
| 模型下拉 | `select.dgi-side-sel` | 选项构造：只含 imageCapable 且有 key 的模型，能力后缀（`sideImageCapable` / `sideImageNoKey` / `sideNotImageCapable`）、空列表时 `sideModelUnavailable`；选中值绑定现有 state |
| 强度下拉 | `select.dgi-side-sel.dgi-side-effort` | 仅 `effortOptions.length > 0` 时渲染；选中值绑定现有 state |
| 用作输入 | 结果图下 `button.dgi-side-link`，`onUseImage(image)` | 生成结果的 `file` 加入 picked（`kind:'result'`、preview 等按现有代码）；按钮文案/位置保留 |
| 删除结果 | meta 行 `button.dgi-side-link`（`onDelete`） | `DELETE` 现有生成记录接口（带 sessionId）；成功从 records 移除；失败处理维持现有 |
| 会话图片按钮 | `button.dgi-side-btn`（is-on 当开启） | toggle 会话附件面板；显示数量；aria/title 可选择补充完整文案，不改文案 key |
| 会话图片面板 | `div.dgi-side-attach` > head / hint 或 list > `button.dgi-side-attach-item` | `collectSessionImages` 取当前会话图片；点击 toggle 选中（is-on + ✓）；空提示 `sideAttachmentEmpty`；可滚动 max-height 120 |
| 本地图片 | `label.dgi-side-icon-btn` 内 `<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden>` | 多选加入 picked；label 必须包住 input；`title` 保留；支持已有图片预览/去重逻辑 |
| 粘贴 / 拖拽 | textarea `onPaste`、composer/相关区域 `onDrop/onDragOver` | 现有把粘贴/拖入图片加入 picked 的逻辑不变 |
| picked 管理 | `div.dgi-side-picked > .dgi-side-chip`（缩略图或名字 + chip 名称 + `button.dgi-side-chip-x`） | 点击 × 从 picked 移除；文本省略不丢数据；列表换行 |
| 状态提示 | `.dgi-side-hint`（loading）、`.dgi-side-warn` + link（loadFailed 重试 → `loadRecords`；“重试”文案 `sideRetry`）、`notice`、`sendError` | 显示条件、重试回调、文案 key、位置全部不变 |
| 空态 | `.dgi-side-empty`（无记录：`sideEmpty` + `sideEmptyHint`；无 session：`sideNoSession`） | 文案 key、条件、切换语言即时更新 |
| 图片可访问性 | `img.dgi-side-img`（alt、onError 降级/title 详情等现有属性）、缩略图 alt | 保留 `alt`、`title`、加载失败处理与懒加载（若有） |
| 会话/数据 | logs/records 加载、sessionId、locale `tr()`、hooks | 不改 API 路径、请求体、状态机、locale 文件、manifest、依赖 |

约束：不重命名上述类名与事件绑定；JSX 只做 §4.10 的 `rows` 与可选 `title`/aria 补充。

---

## 7. 实现注意、验证清单与可复现命令

### 7.1 改动落点
- **样式**：`client.js` 的 `648-674`（`.dgi-side` 变量/基础，合并 676 重复块）与 `675-732`（全部 `.dgi-side-*` 规则）；`505` 的 `@keyframes dgi-pulse` 保留。
- **JSX**：仅 `textarea` 的 `rows`、可选按钮 `title`/完整 aria；不动事件与状态代码。
- **不要动**：`client.js:479` 起的 `.dgi-root` 变量与旧主面板规则；`--dgi-ok` 等旧变量；`locale/*`、`docs/PLAN-0.3.0.md`（历史计划，不改写）。
- 改 `client.js` 前再执行一次 `wgov edit declare "…"`（团队规则）。
- 改完：`node --check client.js` + 现有 selftest（`selftest.mjs` 当前没有 `dgi-side` 断言，但不要破坏其它测试）。不发布、不 push、不安装。
- 业务与其它文件全不动。实施者可对照**附录 B** 复制 CSS。

### 7.2 验收清单（逐项打勾）
- [ ] `.dgi-side` 背景在浅色为纯白、深色为 `rgb(21,21,23)`；没有任何 `--dsw-alias-bg-l*` 残留。
- [ ] 侧栏所有组件字号符合 §3（容器 14/24；气泡/文本 14/22；meta 12/24；buttons/selects 13/20 500；hint/err/chip 12/18）。
- [ ] 用户气泡浅色蓝 `rgb(237,243,254)`、深色 `rgb(44,44,46)`，四角 20、padding 10/16、max 82%。
- [ ] 结果图 20px 圆角、0.5px 细边；图下「用作输入」与 meta「删除」hover 行为符合 §4.5/4.6。
- [ ] Composer：28px 圆角、白/`rgb(44,44,46)`、柔和阴影双圈 + 0.5px 描边；textarea 单行初始 36px 高；placeholder 为 caption 色。
- [ ] `+` 28 圆有 `rgb(245,246,247)` / `rgb(53,54,56)` 底；发送 34 圆为 `button-info-fill` 蓝；sending 时取消键为对比色而非红；disabling 条件生效。
- [ ] 窄侧栏（约 380px）工具行不换行、不溢出：会话按钮显示省略号且 `title` 完整；模型/强度可选；宽侧栏按钮完整。
- [ ] `picked` chip：28px 高、12/18、24 方图 8px 圆角、× 在 hover 变红；attach 面板 divider 层级正确（selector 底 + bg-2 条目 + 选中 accent-soft/accent 边/✓）。
- [ ] 空态：56px hero 色 `✦`、无灰圆；title 14/22 500 secondary；hint 12/18 tertiary。
- [ ] 浅色与深色各截一张（真实 DSH 或附录 B 样张）人工对照；无颜色写死（除 rgba 阴影/字符）。
- [ ] 业务功能清单 §6 逐项手测（发送、取消、模型/强度、用作输入、删除、会话图片面板、上传、粘贴/拖拽、重试、空态、空列表提示）。
- [ ] `node --check client.js` 通过；selftest 通过。

### 7.3 可复现截图命令（附录 B 样张）
1. 将附录 B 完整 HTML 存为 `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\.tmp\spec-preview.html`（临时目录，不入交付）。
2. 用本机 Chrome headless 截图（本机 Chrome 145；**每个截图用不同 `--user-data-dir`**，Chrome 启动异步，截图文件几秒后落盘）：

```bash
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
"$CH" --headless=new --disable-gpu --no-sandbox --no-first-run \
  --user-data-dir='C:\Users\Administrator\AppData\Local\Temp\spec-chrome-light' \
  --window-size=860,940 \
  --screenshot='C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\.tmp\spec-light.png' \
  'file:///C:/Users/Administrator/.dsh/plugins/dsh-gemini-image/.tmp/spec-preview.html'
"$CH" --headless=new --disable-gpu --no-sandbox --no-first-run \
  --user-data-dir='C:\Users\Administrator\AppData\Local\Temp\spec-chrome-dark' \
  --window-size=860,940 \
  --screenshot='C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\.tmp\spec-dark.png' \
  'file:///C:/Users/Administrator/.dsh/plugins/dsh-gemini-image/.tmp/spec-preview.html?theme=dark'
```
样张用 `?theme=dark` + `body[data-ds-dark-theme]` 模拟深色；**真实 DSH 里主题切换由 `--dsw-*` token 自动完成，实现代码不要写这个属性或深色覆盖块**。样张的 `:root`/`body[data-ds-dark-theme]` 两块仅是离线预览用。

3. 本次调研实拍结果（860×940）：
   - 浅色：`D:\DSH\DSH111\.dsh\sessions\20261211-160646-session\.research\spec-light2.png`
   - 深色：`D:\DSH\DSH111\.dsh\sessions\20261211-160646-session\.research\spec-dark.png`
   （会话临时目录，非交付物；内容与附录 B 样张对应：左空态、右会话流 + 全状态 composer。）

### 7.4 真实 DSH 里的验证建议
- 改完 `client.js` 后在 DSH 刷新/重载插件（按团队验证流程），打开右侧栏「AI 生图」tab；在 DSH 外观设置切浅色/深色各看一遍。生成一条记录（用户气泡 + 结果图 + meta）、选 1–2 张会话图片与本地图（chip + attach）、触发一次生成中（等待行/取消键）、制造一次失败（错误框/重试）。
- 快速核对 token 是否被正确解析（真实 DSH 页面 DevTools Console）：

```js
const names = ['label-primary','label-secondary','label-tertiary','label-caption','label-on-color','label-primary-inverted','bg-base','bg-layer-2','bg-layer-3','border-l2-darkmode-thin','border-l2','brand-primary','button-info-fill','button-info-hover','state-business-tertiary','button-contrast-fill','state-error-primary','interactive-bg-hover'];
const cs = getComputedStyle(document.body);
console.table(Object.fromEntries(names.map(n => [n, cs.getPropertyValue('--dsw-alias-' + n).trim() || cs.getPropertyValue('--dsw-specific-' + n).trim()])));
```
（`bg-base/layer/border/brand/button/state/interactive/label` 是 `--dsw-alias-*`，`bubble/input-major/selector/guide-hero` 是 `--dsw-specific-*`；值为空说明名字拼错。）
- 检查残留错名：`grep -n "bg-l[123]" client.js` 和 `grep -n "brand-primary.*2563eb" client.js` 应为空。

---

## 8. 调研来源（可复核）

- 本机 DSH 安装包（`app.asar`）解包后的 `@deepseek-ai/dsh-client-ui-conversation` 与主题产物：`MessageItem.module.css`（含 `_bubble_1sgyj_1`）、`InputBar.module.css`、`HeroShell.module.css`、`ChatView.module.css`、`MessageIconActions.module.css`、`ComposerAttachments.module.css`、`GuideBody.module.css`、`SidebarRight.module.css`、`design-platform.css`、`base.css`（`--dsw-*` token 实测值、圆角/字体/阴影变量）。
- 工具备忘：`asar-scan.js --list <asar>` / `--grep <pattern> <pathRegex>`（pattern 在前）/ `--slice <file> ...` / `--extract`；`tokens.mjs` 把 `light-dark()` 展开成浅/深两列。script 在 `C:\Users\Administrator\AppData\Local\Temp\`。
- 原生关键值速查：
  - 输入卡：`border-radius: var(--dsw-radius-panel)`；`background: var(--dsw-specific-input-major)`；`box-shadow: var(--dsw-elevation-soft)`；`font-size: var(--dsh-content-font-size, 14px); line-height: 24px;`；textarea `min-height: 36px`（hero 52px）、`padding: 4px 8px 0 14px`；占位 `--dsw-alias-label-caption`；工具行 `gap: 12px; padding: 2px 8px 6px;`；add 28 圆 `--dsw-specific-selector`；select `13px/20px 500`、`--dsw-alias-label-secondary`；send 34 圆 `button-info-fill` / `label-on-color`，hover `button-info-hover`，disabled `opacity: .4`。
  - 用户气泡：`max-width: 100%`（在外层列宽内）、`background: var(--dsw-specific-bubble)`、`border-radius: var(--dsw-radius-xl)`、`padding: 10px 16px`、`font-size: 14px`、`line-height: calc(22px + delta)`、`color: var(--dsw-alias-label-primary)`、`white-space: pre-wrap; word-break: break-word`。
  - 消息操作/时间：`.actions { gap: 8px; height: calc(28px + delta) }`；`timeStart { padding-right: 12px; font-size: 13px; line-height: 24px; color: label-tertiary }`；`timeEnd { font-size: 12px; line-height: 24px }`；`.action` 28×28、svg 15px、radius sm、hover `interactive-bg-hover` + `label-secondary`。
  - 引导空态：hero 56px、色 `--dsw-specific-guide-hero`；`.guide { gap: 14px; padding: 0 24px; align-items: center; justify-content: center }`；标题 14px；描述 11px tertiary。
  - 附件缩略图：64×64、radius xl、`.5px solid border-l2-darkmode-thin`；移除按钮 18 圆 `button-contrast-fill` + `label-primary-inverted`。
  - 原生桌面截图（对照气泡/输入区留白/字体）见文首路径。

---

## 附录 B：样张完整 HTML（可直接保存并截图；也是推荐 CSS 的完整来源）

> 复制下方 `html` 代码块的全部内容另存为 `.tmp/spec-preview.html`。第 1–3 段（`:root`、`body[data-ds-dark-theme]`、外壳 `.spec-*`）仅用于离线样张模拟，**不要复制进 `client.js`**；从 `/* ── 以下为 v0.3.1 右侧栏推荐样式` 起到 `@keyframes dgi-pulse` 结束的 CSS 才是推荐实现。

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>dsh-gemini-image 右侧栏 UI 规格样张 v0.3.1</title>
<style>
/* ── 样张外壳 ─────────────────────────────────────────────── */
html, body { margin: 0; }
body {
  background: #eef1f5;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 13px; line-height: 1.5;
}
.spec-bar { padding: 10px 16px 0; color: #3b4148; font-size: 12px; }
.spec-stage { display: flex; gap: 16px; padding: 12px 16px 16px; align-items: stretch; flex-wrap: wrap; }
.spec-pane { width: 380px; height: 820px; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,.12); display: flex; background: #fff; }
.spec-pane > .dgi-side { flex: 1 1 auto; }
.spec-caption { padding: 6px 16px 0; color: #6b7280; font-size: 12px; }

/* ── 样张模拟 DSH 主题 token（浅色 = 实测值；深色见 body[data-ds-dark-theme]）──
   真实 DSH 里这些 --dsw-* 由主题自动切换；实现代码不要写这里的深色覆盖。 */
:root {
  color-scheme: light;
  --dsw-alias-label-primary: #0f1115;
  --dsw-alias-label-secondary: #61666b;
  --dsw-alias-label-tertiary: #81858c;
  --dsw-alias-label-caption: #adb2b8;
  --dsw-alias-label-on-color: #ffffff;
  --dsw-alias-label-primary-inverted: #ffffff;
  --dsw-alias-bg-base: #ffffff;
  --dsw-alias-bg-layer-2: #ffffff;
  --dsw-alias-bg-layer-3: #ffffff;
  --dsw-specific-input-major: #ffffff;
  --dsw-specific-bubble: rgb(237, 243, 254);
  --dsw-specific-selector: rgb(245, 246, 247);
  --dsw-specific-guide-hero: rgb(229, 229, 229);
  --dsw-alias-border-l2-darkmode-thin: rgba(0, 0, 0, .1);
  --dsw-alias-border-l2: rgba(0, 0, 0, .1);
  --dsw-alias-border-l3: rgba(0, 0, 0, .12);
  --dsw-alias-brand-primary: #0f1115;
  --dsw-alias-button-info-fill: rgb(65, 118, 230);
  --dsw-alias-button-info-hover: rgb(122, 170, 255);
  --dsw-alias-state-business-tertiary: rgb(228, 237, 253);
  --dsw-alias-button-contrast-fill: rgb(97, 102, 107);
  --dsw-alias-state-error-primary: rgb(236, 19, 19);
  --dsw-alias-interactive-bg-hover: rgba(38, 49, 72, .06);
  --dsw-radius-xs: 4px; --dsw-radius-sm: 8px; --dsw-radius-md: 12px;
  --dsw-radius-lg: 16px; --dsw-radius-xl: 20px; --dsw-radius-panel: 28px;
  --dsw-font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif;
  --dsh-content-font-size: 14px;
  --dsh-content-font-delta: 0px;
}
body[data-ds-dark-theme] {
  color-scheme: dark;
  --dsw-alias-label-primary: #f9fafb;
  --dsw-alias-label-secondary: #cfd3d6;
  --dsw-alias-label-tertiary: #adb2b8;
  --dsw-alias-label-caption: #81858c;
  --dsw-alias-label-on-color: #ffffff;
  --dsw-alias-label-primary-inverted: rgb(53, 54, 56);
  --dsw-alias-bg-base: rgb(21, 21, 23);
  --dsw-alias-bg-layer-2: rgb(44, 44, 46);
  --dsw-alias-bg-layer-3: rgb(53, 54, 56);
  --dsw-specific-input-major: rgb(44, 44, 46);
  --dsw-specific-bubble: rgb(44, 44, 46);
  --dsw-specific-selector: rgb(53, 54, 56);
  --dsw-specific-guide-hero: rgb(60, 60, 61);
  --dsw-alias-border-l2-darkmode-thin: rgba(255, 255, 255, .06);
  --dsw-alias-border-l2: rgba(255, 255, 255, .12);
  --dsw-alias-border-l3: rgba(255, 255, 255, .16);
  --dsw-alias-brand-primary: #f9fafb;
  --dsw-alias-button-info-fill: rgb(122, 170, 255);
  --dsw-alias-button-info-hover: rgb(65, 118, 230);
  --dsw-alias-state-business-tertiary: rgb(52, 65, 91);
  --dsw-alias-button-contrast-fill: rgb(249, 250, 251);
  --dsw-alias-state-error-primary: rgb(242, 90, 90);
  --dsw-alias-interactive-bg-hover: rgba(255, 255, 255, .08);
  --dsw-alias-bg-l1: initial; /* 故意保留：证明旧错名取不到值 */
}
body[data-ds-dark-theme] .spec-bar { color: #adb2b8; }
body[data-ds-dark-theme] .spec-caption { color: #81858c; }
body[data-ds-dark-theme] .spec-pane { background: rgb(21, 21, 23); box-shadow: 0 10px 40px rgba(0,0,0,.5); }

/* ── 以下为 v0.3.1 右侧栏推荐样式（与规格正文第 4 节一致）────────── */
.dgi-side {
  color-scheme: light dark;
  --dgi-fg: var(--dsw-alias-label-primary, light-dark(#0f1115, #f9fafb));
  --dgi-fg-2: var(--dsw-alias-label-secondary, light-dark(#61666b, #cfd3d6));
  --dgi-fg-3: var(--dsw-alias-label-tertiary, light-dark(#81858c, #adb2b8));
  --dgi-fg-caption: var(--dsw-alias-label-caption, light-dark(#adb2b8, #81858c));
  --dgi-bg: var(--dsw-alias-bg-base, light-dark(#ffffff, rgb(21, 21, 23)));
  --dgi-bg-2: var(--dsw-alias-bg-layer-2, light-dark(#ffffff, rgb(44, 44, 46)));
  --dgi-bg-3: var(--dsw-alias-bg-layer-3, light-dark(#ffffff, rgb(53, 54, 56)));
  --dgi-card: var(--dsw-specific-input-major, light-dark(#ffffff, rgb(44, 44, 46)));
  --dgi-bubble: var(--dsw-specific-bubble, light-dark(rgb(237, 243, 254), rgb(44, 44, 46)));
  --dgi-selector: var(--dsw-specific-selector, light-dark(rgb(245, 246, 247), rgb(53, 54, 56)));
  --dgi-hero: var(--dsw-specific-guide-hero, light-dark(rgb(229, 229, 229), rgb(60, 60, 61)));
  --dgi-line: var(--dsw-alias-border-l2-darkmode-thin, light-dark(rgba(0, 0, 0, .1), rgba(255, 255, 255, .06)));
  --dgi-line-2: var(--dsw-alias-border-l2, light-dark(rgba(0, 0, 0, .1), rgba(255, 255, 255, .12)));
  --dgi-line-3: var(--dsw-alias-border-l3, light-dark(rgba(0, 0, 0, .12), rgba(255, 255, 255, .16)));
  --dgi-brand: var(--dsw-alias-brand-primary, light-dark(#0f1115, #f9fafb));
  --dgi-accent: var(--dsw-alias-button-info-fill, light-dark(rgb(65, 118, 230), rgb(122, 170, 255)));
  --dgi-accent-hover: var(--dsw-alias-button-info-hover, light-dark(rgb(122, 170, 255), rgb(65, 118, 230)));
  --dgi-accent-soft: var(--dsw-alias-state-business-tertiary, light-dark(rgb(228, 237, 253), rgb(52, 65, 91)));
  --dgi-contrast: var(--dsw-alias-button-contrast-fill, light-dark(rgb(97, 102, 107), rgb(249, 250, 251)));
  --dgi-on-contrast: var(--dsw-alias-label-primary-inverted, light-dark(#ffffff, rgb(53, 54, 56)));
  --dgi-on-accent: var(--dsw-alias-label-on-color, #ffffff);
  --dgi-danger: var(--dsw-alias-state-error-primary, light-dark(rgb(236, 19, 19), rgb(242, 90, 90)));
  --dgi-hover: var(--dsw-alias-interactive-bg-hover, light-dark(rgba(38, 49, 72, .06), rgba(255, 255, 255, .08)));
  --dgi-r-panel: var(--dsw-radius-panel, 28px);
  --dgi-r-xl: var(--dsw-radius-xl, 20px);
  --dgi-r-lg: var(--dsw-radius-lg, 16px);
  --dgi-r-md: var(--dsw-radius-md, 12px);
  --dgi-r-sm: var(--dsw-radius-sm, 8px);
  --dgi-r-xs: var(--dsw-radius-xs, 4px);
  --dgi-elev-soft: 0 0 0 0.5px var(--dgi-line-2), 0 4px 16px 0 rgba(0, 0, 0, .03), 0 0 24px 0 rgba(0, 0, 0, .03);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  min-width: 0;
  color: var(--dgi-fg);
  background: var(--dgi-bg);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif);
  font-size: 14px;
  line-height: 24px;
}
.dgi-side *, .dgi-side *::before, .dgi-side *::after { box-sizing: border-box; }

/* 滚动容器 */
.dgi-side-flow {
  flex: 1 1 auto; min-height: 0; overflow: auto;
  padding: 16px 16px 8px;
  display: flex; flex-direction: column; gap: 16px;
  scrollbar-width: thin;
}
.dgi-side-flow::-webkit-scrollbar { width: 6px; }
.dgi-side-flow::-webkit-scrollbar-thumb { background: var(--dgi-line-2); border-radius: 999px; }
.dgi-side-flow::-webkit-scrollbar-track { background: transparent; }

/* 空态 */
.dgi-side-empty {
  margin: auto; padding: 0 24px;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 14px; text-align: center;
}
.dgi-side-empty-icon {
  width: 56px; height: 56px; flex: none;
  display: flex; align-items: center; justify-content: center;
  color: var(--dgi-hero); font-size: 40px; line-height: 1;
}
.dgi-side-empty-title { font-size: 14px; line-height: 22px; font-weight: 500; color: var(--dgi-fg-2); }
.dgi-side-empty-hint { font-size: 12px; line-height: 18px; color: var(--dgi-fg-3); }

/* 记录 */
.dgi-side-turn { display: flex; flex-direction: column; gap: 8px; }
.dgi-side-user { display: flex; justify-content: flex-end; }
.dgi-side-bubble {
  max-width: 82%;
  padding: 10px 16px;
  border-radius: var(--dgi-r-xl);
  background: var(--dgi-bubble);
  color: var(--dgi-fg);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(22px + var(--dsh-content-font-delta, 0px));
  white-space: pre-wrap;
  word-break: break-word;
}
.dgi-side-result { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dgi-side-text {
  white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(22px + var(--dsh-content-font-delta, 0px));
  color: var(--dgi-fg);
}
.dgi-side-images { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dgi-side-imagebox { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dgi-side-img {
  display: block; width: 100%; max-width: 100%; height: auto;
  border: 0.5px solid var(--dgi-line);
  border-radius: var(--dgi-r-xl);
  background: var(--dgi-bg-2);
}
.dgi-side-image-actions { display: flex; align-items: center; gap: 8px; }
.dgi-side-meta {
  display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
  color: var(--dgi-fg-3);
  font-size: 12px; line-height: 24px;
}
.dgi-side-meta > span:first-child {
  flex: 0 1 auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dgi-side-link {
  border: 0; background: transparent;
  color: var(--dgi-fg-2);
  font: inherit; font-size: 12px; line-height: 18px; font-weight: 400;
  padding: 2px 4px; border-radius: var(--dgi-r-sm);
  cursor: pointer; white-space: nowrap;
}
.dgi-side-link:hover { color: var(--dgi-fg); background: var(--dgi-hover); }
.dgi-side-meta .dgi-side-link { color: var(--dgi-fg-3); }
.dgi-side-meta .dgi-side-link:hover { color: var(--dgi-danger); background: transparent; }

/* 错误 / 等待 / 提示 */
.dgi-side-err {
  color: var(--dgi-danger);
  font-size: 12px; line-height: 18px;
  white-space: pre-wrap; overflow-wrap: anywhere;
  background: color-mix(in srgb, var(--dgi-danger) 8%, transparent);
  border: 1px solid color-mix(in srgb, var(--dgi-danger) 25%, transparent);
  border-radius: var(--dgi-r-sm);
  padding: 6px 10px;
}
.dgi-side-wait { display: flex; align-items: center; gap: 8px; padding: 2px; color: var(--dgi-fg-3); font-size: 12px; line-height: 18px; }
.dgi-side-wait-dot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: var(--dgi-fg-3); animation: dgi-pulse 1.1s ease-in-out infinite; }
.dgi-side-hint { color: var(--dgi-fg-3); font-size: 12px; line-height: 18px; }
.dgi-side-warn { color: var(--dgi-danger); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.dgi-side-warn .dgi-side-link { color: var(--dgi-accent); }
.dgi-side-warn .dgi-side-link:hover { color: var(--dgi-accent-hover); background: transparent; }

/* 输入卡 */
.dgi-side-composer {
  flex: 0 0 auto;
  margin: 8px 12px 14px;
  padding: 8px 8px 6px;
  display: flex; flex-direction: column; gap: 8px;
  border: 0;
  border-radius: var(--dgi-r-panel);
  background: var(--dgi-card);
  box-shadow: var(--dgi-elev-soft);
}
.dgi-side-input {
  display: block; width: 100%;
  min-height: 36px; max-height: 200px;
  resize: none;
  border: 0; outline: none; background: transparent;
  color: var(--dgi-fg);
  font: inherit;
  font-size: var(--dsh-content-font-size, 14px);
  line-height: calc(24px + var(--dsh-content-font-delta, 0px));
  padding: 4px 8px 0 10px;
}
.dgi-side-input::placeholder { color: var(--dgi-fg-caption); }
.dgi-side-tools {
  display: flex; align-items: center; flex-wrap: nowrap; gap: 8px;
  min-height: 34px; padding: 2px 2px 0;
  min-width: 0;
}
.dgi-side-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; flex: none;
  padding: 0; border: 0; border-radius: 50%;
  background: var(--dgi-selector);
  color: var(--dgi-fg-2);
  font: inherit; font-size: 18px; line-height: 1;
  cursor: pointer;
}
.dgi-side-icon-btn:hover { background: var(--dgi-hover); color: var(--dgi-fg); }
.dgi-side-btn {
  display: inline-block;
  flex: 0 1 auto;
  min-width: 0;
  height: 28px; padding: 0 10px;
  border: 0.5px solid var(--dgi-line);
  border-radius: 999px;
  background: transparent;
  color: var(--dgi-fg-2);
  font: inherit; font-size: 13px; line-height: 27px; font-weight: 500;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  cursor: pointer;
}
.dgi-side-btn:hover { background: var(--dgi-hover); color: var(--dgi-fg); }
.dgi-side-btn.is-on { border-color: var(--dgi-accent); background: var(--dgi-accent-soft); color: var(--dgi-accent); }
.dgi-side-spacer { flex: 1 1 auto; min-width: 4px; }
.dgi-side-sel {
  height: 28px; width: 104px; flex: 0 0 auto;
  border: 0; background: transparent;
  color: var(--dgi-fg-2);
  font: inherit; font-size: 13px; line-height: 20px; font-weight: 500;
  padding: 0 2px; cursor: pointer; outline: none;
  text-overflow: ellipsis;
}
.dgi-side-sel:hover { color: var(--dgi-fg); }
.dgi-side-sel.dgi-side-effort { width: 54px; }
.dgi-side-send {
  display: inline-flex; align-items: center; justify-content: center;
  width: 34px; height: 34px; flex: none;
  border: 0; border-radius: 50%;
  background: var(--dgi-accent);
  color: var(--dgi-on-accent);
  font: inherit; font-size: 18px; line-height: 1; font-weight: 500;
  cursor: pointer;
}
.dgi-side-send:hover { background: var(--dgi-accent-hover); }
.dgi-side-send:disabled { opacity: .4; cursor: default; }
.dgi-side-send:disabled:hover { background: var(--dgi-accent); }
.dgi-side-send.dgi-side-cancel { background: var(--dgi-contrast); color: var(--dgi-on-contrast); }
.dgi-side-send.dgi-side-cancel:hover { background: var(--dgi-contrast); opacity: .85; }
.dgi-side :is(button, select):focus-visible { outline: 2px solid var(--dgi-accent); outline-offset: 2px; }
.dgi-side-icon-btn:focus-within { outline: 2px solid var(--dgi-accent); outline-offset: 2px; }

/* 已选图片 chip */
.dgi-side-picked { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 2px; }
.dgi-side-chip {
  display: inline-flex; align-items: center; gap: 6px;
  max-width: 100%; height: 28px; padding: 2px 4px 2px 2px;
  border: 0.5px solid var(--dgi-line);
  border-radius: 999px;
  background: var(--dgi-selector);
  color: var(--dgi-fg);
  font-size: 12px; line-height: 18px;
}
.dgi-side-thumb {
  display: block; width: 24px; height: 24px; flex: none;
  object-fit: cover; border-radius: var(--dgi-r-sm);
  background: var(--dgi-bg-3);
}
.dgi-side-chip-name { max-width: 150px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; line-height: 18px; color: var(--dgi-fg); }
.dgi-side-chip-x {
  display: inline-flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; flex: none; padding: 0;
  border: 0; border-radius: 50%; background: transparent;
  color: var(--dgi-fg-3);
  font: inherit; font-size: 14px; line-height: 1;
  cursor: pointer;
}
.dgi-side-chip-x:hover { color: var(--dgi-danger); background: var(--dgi-hover); }

/* 会话图片面板 */
.dgi-side-attach {
  display: flex; flex-direction: column; gap: 6px;
  padding: 8px;
  border: 0.5px solid var(--dgi-line);
  border-radius: var(--dgi-r-lg);
  background: var(--dgi-selector);
}
.dgi-side-attach-head { padding: 0 2px; font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dgi-fg-2); }
.dgi-side-attach-list { display: flex; flex-wrap: wrap; gap: 6px; max-height: 120px; overflow: auto; }
.dgi-side-attach-item {
  display: inline-flex; align-items: center; gap: 5px;
  max-width: 100%; height: 28px; padding: 2px 8px 2px 2px;
  border: 0.5px solid var(--dgi-line);
  border-radius: 999px;
  background: var(--dgi-bg-2);
  color: var(--dgi-fg);
  font: inherit; font-size: 12px; line-height: 18px;
  cursor: pointer;
}
.dgi-side-attach-item:hover { background: var(--dgi-hover); }
.dgi-side-attach-item.is-on { border-color: var(--dgi-accent); background: var(--dgi-accent-soft); }
.dgi-side-check { color: var(--dgi-accent); font-size: 11px; line-height: 1; font-weight: 600; }

/* 右栏停靠 pill（SideDockPill） */
.dgi-side-pill {
  display: inline-flex; align-items: center; gap: 4px;
  height: 26px; padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l2-darkmode-thin, light-dark(rgba(0, 0, 0, .1), rgba(255, 255, 255, .06)));
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, light-dark(#61666b, #cfd3d6));
  font: inherit; font-size: 12px; line-height: 18px; font-weight: 500;
  cursor: pointer;
}
.dgi-side-pill:hover {
  background: var(--dsw-alias-interactive-bg-hover, light-dark(rgba(38, 49, 72, .06), rgba(255, 255, 255, .08)));
  color: var(--dsw-alias-label-primary, light-dark(#0f1115, #f9fafb));
}
.dgi-side-pill-dot { color: var(--dsw-alias-button-info-fill, light-dark(rgb(65, 118, 230), rgb(122, 170, 255))); font-size: 11px; }

@keyframes dgi-pulse { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }
</style>
</head>
<body>
<div class="spec-bar">dsh-gemini-image · 右侧栏「AI 生图」UI 规格样张 v0.3.1 <span id="theme-label">浅色</span>（样张外壳非交付样式）</div>
<div class="spec-stage">
  <section class="spec-pane" aria-label="空态示例">
    <div class="dgi-side">
      <div class="dgi-side-flow">
        <div class="dgi-side-empty">
          <span class="dgi-side-empty-icon" aria-hidden="true">✦</span>
          <div class="dgi-side-empty-title">还没有生成图片</div>
          <div class="dgi-side-empty-hint">在下方描述你想生成的图片，生成结果会显示在这里。</div>
        </div>
      </div>
      <div class="dgi-side-composer">
        <textarea class="dgi-side-input" rows="1" placeholder="描述你想生成的图片…" aria-label="生图描述"></textarea>
        <div class="dgi-side-tools">
          <label class="dgi-side-icon-btn" title="添加图片">+<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label>
          <button class="dgi-side-btn" type="button">当前会话中的图片</button>
          <span class="dgi-side-spacer"></span>
          <select class="dgi-side-sel" aria-label="模型"><option>openai · gpt-image-1</option></select>
          <select class="dgi-side-sel dgi-side-effort" aria-label="强度"><option>high</option></select>
          <button class="dgi-side-send" type="button" aria-label="发送" disabled>↑</button>
        </div>
      </div>
    </div>
  </section>

  <section class="spec-pane" aria-label="会话流示例">
    <div class="dgi-side">
      <div class="dgi-side-flow">
        <article class="dgi-side-turn">
          <div class="dgi-side-user">
            <div class="dgi-side-bubble">把这只猫重画成水彩画，保留原来的构图和窗边光线。</div>
          </div>
          <div class="dgi-side-result">
            <div class="dgi-side-text">已按你的描述生成图片。</div>
            <div class="dgi-side-images">
              <div class="dgi-side-imagebox">
                <img class="dgi-side-img" alt="生成结果" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='360'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%23cfe0ff'/%3E%3Cstop offset='.55' stop-color='%23f3e3d3'/%3E%3Cstop offset='1' stop-color='%23b7c9b0'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='640' height='360' fill='url(%23g)'/%3E%3Ccircle cx='500' cy='120' r='70' fill='%23ffffff' opacity='.55'/%3E%3Cpath d='M0 300 Q160 220 320 290 T640 280 V360 H0Z' fill='%23798fae' opacity='.35'/%3E%3C/svg%3E">
                <div class="dgi-side-image-actions">
                  <button class="dgi-side-link" type="button">用作输入</button>
                </div>
              </div>
            </div>
            <div class="dgi-side-meta">
              <span>openai · gpt-image-1</span>
              <span>14:32</span>
              <button class="dgi-side-link" type="button">删除</button>
            </div>
          </div>
        </article>
        <div class="dgi-side-wait"><span class="dgi-side-wait-dot"></span><span>正在生成…</span></div>
        <div class="dgi-side-err">生成失败：服务端返回 500，请稍后再试。</div>
      </div>
      <div class="dgi-side-composer">
        <div class="dgi-side-picked">
          <span class="dgi-side-chip">
            <img class="dgi-side-thumb" alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Crect width='48' height='48' fill='%23cfe0ff'/%3E%3Ccircle cx='30' cy='18' r='10' fill='%23ffffff' opacity='.6'/%3E%3C/svg%3E">
            <span class="dgi-side-chip-name">result-1.png</span>
            <button class="dgi-side-chip-x" type="button" aria-label="移除">×</button>
          </span>
          <span class="dgi-side-chip">
            <span class="dgi-side-chip-name">当前会话中的图片</span>
            <button class="dgi-side-chip-x" type="button" aria-label="移除">×</button>
          </span>
        </div>
        <div class="dgi-side-attach">
          <div class="dgi-side-attach-head">当前会话中的图片</div>
          <div class="dgi-side-attach-list">
            <button class="dgi-side-attach-item is-on" type="button">
              <img class="dgi-side-thumb" alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Crect width='48' height='48' fill='%23e3d7c6'/%3E%3Cpath d='M8 36 L24 12 L40 36Z' fill='%238a6f55'/%3E%3C/svg%3E">
              <span>screenshot-1.png</span>
              <span class="dgi-side-check">✓</span>
            </button>
            <button class="dgi-side-attach-item" type="button">
              <img class="dgi-side-thumb" alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48'%3E%3Crect width='48' height='48' fill='%23d7e6d5'/%3E%3Crect x='10' y='10' width='28' height='28' fill='%235e7a5c' opacity='.7'/%3E%3C/svg%3E">
              <span>screenshot-2.png</span>
            </button>
          </div>
        </div>
        <textarea class="dgi-side-input" rows="1" placeholder="继续描述，或直接发送已选图片…" aria-label="生图描述"></textarea>
        <div class="dgi-side-tools">
          <label class="dgi-side-icon-btn" title="添加图片">+<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label>
          <button class="dgi-side-btn is-on" type="button">当前会话中的图片 · 2</button>
          <span class="dgi-side-spacer"></span>
          <select class="dgi-side-sel" aria-label="模型"><option>openai · gpt-image-1</option></select>
          <select class="dgi-side-sel dgi-side-effort" aria-label="强度"><option>high</option></select>
          <button class="dgi-side-send" type="button" aria-label="发送">↑</button>
        </div>
      </div>
    </div>
  </section>
</div>
<div class="spec-caption">左：空态（无生成记录）；右：会话流（用户气泡、结果文本、结果图、元信息、等待点、错误条）与带已选 chip/会话图片面板的 composer。深色：在 URL 后加 ?theme=dark。</div>
<script>
  (function () {
    var dark = new URLSearchParams(location.search).get('theme') === 'dark';
    if (dark) {
      document.body.setAttribute('data-ds-dark-theme', '');
      document.getElementById('theme-label').textContent = '深色';
    }
  })();
</script>
</body>
</html>
```
