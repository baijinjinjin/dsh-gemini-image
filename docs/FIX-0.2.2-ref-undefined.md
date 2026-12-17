# 0.2.2 修复说明：设置页点击「新建规则」后卡片变空白

> **修复对象**：`dsh-gemini-image` 设置卡片（浏览器端 `client.js`）
> **受影响版本**：0.2.0、0.2.1
> **修复版本**：0.2.2
> **修复提交**：`347e237 fix: normalize undefined ref to null so the settings card can mount the rule editor`
> **发布**：GitHub `main` + tag `v0.2.2`；npm `dsh-gemini-image@0.2.2`
> **改动规模**：1 个文件、`client.js` 1 行逻辑 + 4 行注释（另 `package.json` 版本号 2 处）

---

## 1. 问题现象

在 DSH 的插件设置页（「图片直显」卡片）里，点击 **「新建规则」**（`+ 新建规则`）按钮后：

- 整张设置卡片**瞬间变成空白**；
- DSH 其他页面区域正常（不是整个应用白屏）；
- 刷新页面后卡片恢复显示，但再点「新建规则」仍会再次空白。

用户原话（2026-12-14）：

> 设置页卡片有bug,我点击创建规则直接就白了

## 2. 复现步骤

1. 打开 DSH 设置页 → 图片直显（`dsh-gemini-image`）卡片；
2. 在「规则」区域点击 **「+ 新建规则」**；
3. 卡片区域立刻空白；
4. 刷新页面卡片恢复；再次点击仍复现。

前置状态无关：无论规则列表是否为空，只要点击该按钮就会触发。

## 3. 根因分析

### 3.1 直接抛出点

浏览器控制台报出的 React 18 错误是：

```
Expected ref to be a function, a string, an object returned by React.createRef(), or null.
```

React 18 对元素的 `ref` 字段做严格校验，只接受四种值：

- `null`
- 函数
- `React.createRef()` 返回的对象
- 字符串

传入 `undefined` 时会直接抛错。

### 3.2 漏洞在自写的元素工厂 `h()`

`client.js` 顶部有一个零依赖的迷你 `h()`（作用等价于 `React.createElement`）：

```js
function h(type, config, ...children) {
  // ... 从 config 取出 key/ref，把其余字段放进 props ...
  return { $$typeof: REACT_ELEMENT, type, key, ref, props, _owner: null }
}
```

`h()` 内部 `let ref = null`，只有 `config` 里出现 `name === 'ref'` 时才去覆盖它。问题出在：**一旦某段代码显式写了 `ref: <某个可能为 undefined 的表达式>`，`ref` 就会从 `null` 变成 `undefined`**，直接传给 React。

而 `TextInput` 恰恰是无条件写的：

```js
function TextInput(props) {
  return h('input', {
    ref: props.inputRef,   // ← 大多数调用方并不传 inputRef
    type: 'text',
    className: props.mono ? 'dgi-input dgi-mono' : 'dgi-input',
    value: props.value,
    placeholder: props.placeholder,
    disabled: props.disabled,
    spellCheck: false,
    autoComplete: 'off',
    'aria-invalid': props.invalid === true ? 'true' : undefined,
    onChange: (event) => props.onChange(event.target.value),
  })
}
```

### 3.3 触发路径

点击「新建规则」后的完整链路：

1. `client.js:1334` 的 `addRow()` 调用 `blankRow()`（`client.js:626`）生成一条新规则草稿，`setRows(...)`、`setEditing(row.key)`、`setNotice(null)`；
2. 状态更新触发重新渲染，`editingRow` 有值，渲染 `RuleEditor`；
3. `RuleEditor` 里只有「规则 ID」输入框传了 `inputRef`（`idRef`），其余 **host / suffix / path / dataPath / mimePath** 五个 `TextInput` 都没有传 `inputRef`；
4. 第一个没传 `inputRef` 的 `TextInput` 执行 `h('input', { ref: undefined, ... })`，元素上的 `ref` 成为 `undefined`；
5. React 渲染该输入框时校验 `ref` 失败，抛出
   `Expected ref to be a function, a string, an object returned by React.createRef(), or null.`；
6. DSH 的 slot 边界捕获这个渲染错误后，**把整张卡片卸载** → 表现为「卡片空白」。

### 3.4 为什么表现为「整张卡片空白」而不是报错红屏

`GeminiImageSection` 是挂在 DSH 设置页 slot 上的一个组件；React 渲染异常被 slot 边界接住后，整个 slot 的子树被替换/卸载，所以卡片区域变空白，而 DSH 其余 UI 不受影响。这也解释了为什么用户看到的是「仅卡片页白」。

### 3.5 为什么 0.2.0 / 0.2.1 没发现

`rows` 为空时卡片只渲染空状态提示，**不会挂载 `RuleEditor`**，因此只有「新建规则」这条路径会把无 `inputRef` 的 `TextInput` 渲染出来；默认安装状态下没有自定义规则，所以之前的自测没有覆盖到这条挂载路径。

## 4. 修复

`client.js:58` 将 `ref` 归一化，把 `undefined` 转成 React 接受的 `null`，并补了 4 行注释说明原因：

```diff
-      return { $$typeof: REACT_ELEMENT, type, key, ref, props, _owner: null }
+      // React 只接受 null / 函数 / createRef 对象作为 ref。调用方显式写了 ref: undefined
+      // （TextInput 未传 inputRef 时就是这样）必须归一成 null，否则渲染时抛
+      // "Expected ref to be a function, a string, an object returned by React.createRef(), or null"，
+      // 整个设置卡片会被卸载成空白。
+      return { $$typeof: REACT_ELEMENT, type, key, ref: ref === undefined ? null : ref, props, _owner: null }
```

选在 `h()` 里统一归一，而不是逐个修调用点，因为：

- 这是 `h()` 自身的契约漏洞（`undefined` 本就不该泄漏给 React）；
- 所有经 `h()` 生成的元素都能覆盖到，避免以后再有人写 `ref: someOptionalVar` 复发。

其余改动只有 `package.json` 版本号：`"version"` 与 `dsh.version` 从 `0.2.1` → `0.2.2`。

## 5. 验证

### 5.1 真实 React 18 渲染探针

在 `Temp\rtprobe` 安装 `react@18.3.1` + `react-dom@18.3.1` + `jsdom@24`，用 jsdom + `createRoot` + `act` 真实渲染 `client.js` 的 Section，`fetch` mock 返回 `{ok:true,builtin:[],custom:[],disabled:[]}`，再点击「新建规则」：

| 指标 | 修复前 | 修复后 |
| --- | --- | --- |
| 点击是否抛错 | 抛 `Expected ref to be a function…` | 不抛 |
| 卡片 HTML 长度 | **0**（完全白） | **22794** |
| 编辑卡是否渲染 | 否 | 是（`dgi-panel-title` 存在） |
| 控制台错误 | React 报错 | 无 |

### 5.2 自测

```
node selftest.mjs
```

全部通过（末行 `PASS 多次 apply 后仍能还原`）。

> 探针是一次性的，位于 `%TEMP%\rtprobe`，不随仓库发布；临时 `_probe.mjs` 已删除。

## 6. 影响范围

| 项 | 说明 |
| --- | --- |
| 受影响版本 | 0.2.0、0.2.1（npm 上的 0.2.1 带此 bug） |
| 修复版本 | 0.2.2 |
| 触发面 | 仅设置页「新建规则」；不影响运行时图片落盘 / 协议提取逻辑 |
| 数据影响 | 无（纯渲染崩溃，不丢配置、不写坏文件） |

## 7. 发布记录

- GitHub：提交 `347e237` 推到 `main`，tag `v0.2.2` 已推送
- npm：`dsh-gemini-image@0.2.2` 已发布（46.8 kB，11 files，shasum `14b07e6d95cd46699cac781242576dfce35922bb`）
- 发布时 CDN 有约 3 分钟延迟：先出现 `version not found` / tarball 404，随后 `dist-tags.latest` 变成 `0.2.2`、tarball 返回 200，属于 npm 正常同步过程
- 插件市场 catalog 中的版本由市场夜间构建（北京时间 10:23 的 `build-site` cron）从 npm 重新抓取，合并/发布后不会立刻显示新版本号，需等该构建跑完；`data/plugins/*.yml` 本身不含版本字段，无需再改

## 8. 相关文件

| 文件 | 位置 |
| --- | --- |
| 修复代码 | `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\client.js`（`h()` 约 40–59 行、`TextInput` 约 880–893 行、`addRow` 约 1334 行） |
| 版本号 | `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\package.json` |
| 本文档 | `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image\docs\FIX-0.2.2-ref-undefined.md` |
