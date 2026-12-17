/**
 * dsh-gemini-image —— 设置页「图片直显」控制台（v2）。
 *
 * 契约（不得改动）：
 * - 模块通过 window.__ModuleLoader__.load({ id, factory(require) }) 注册；
 * - GET/POST /plugins/dsh-gemini-image/providers 的形状固定：
 *     GET  -> { ok, builtin:[{id,when:{host?,hostSuffix?,path?},protocol,disabled?}], custom:[rule], disabled:[id] }
 *     POST <- { providers:[rule], disabled:[id] } -> { ok:true, ... }
 *   （插件的配置形状与主机路由都在 host 侧，客户端只做展示、校验与匹配试算。）
 * - 元素由本文件自实现的 mini `h` 生成（React element 形状），不依赖
 *   宿主 React 的元素工厂；hooks 只能来自宿主 React 调度器，因此保留
 *   require('react') 仅取 useState / useEffect / useCallback / useRef，缺失时降级为惰性实现，
 *   模块仍可加载、apply 仍会注册槽位。
 * - 样式用 <style> 注入；颜色一律 var(--dsw-alias-*, light-dark(浅, 深))，不使用 asar 里不存在的那套旧颜色 token。
 * - 语言：ctx.locale.getSnapshot().active 读当前语言，getSnapshot().subscribe 订阅变化；
 *   字典同时以 ctx.locale.register(NS, { zh, en }) 注册，组件内嵌 DICT 兜底。
 *
 * 设计要点见 DESIGN.md：概览 → 规则（列表 | 编辑）→ 试算 → 保存栏。
 */

window.__ModuleLoader__.load({
  id: 'dsh-gemini-image',
  factory(require) {
    'use strict'

    // ─────────────────────────────────────────────────────────────
    // mini h：按 React element 的形状建元素，不借用宿主的元素工厂。
    // ─────────────────────────────────────────────────────────────
    const REACT_ELEMENT = Symbol.for('react.element')

    function h(type, config) {
      const props = {}
      let key = null
      let ref = null
      if (config !== null && config !== undefined) {
        for (const name in config) {
          if (!Object.prototype.hasOwnProperty.call(config, name)) continue
          const value = config[name]
          if (name === 'key') key = value === undefined || value === null ? null : String(value)
          else if (name === 'ref') ref = value
          else props[name] = value
        }
      }
      const extra = arguments.length - 2
      if (extra === 1) {
        props.children = arguments[2]
      } else if (extra > 1) {
        const children = []
        for (let index = 2; index < arguments.length; index += 1) children.push(arguments[index])
        props.children = children
      }
      if (type !== null && type !== undefined && type.defaultProps) {
        const defaults = type.defaultProps
        for (const name in defaults) {
          if (props[name] === undefined) props[name] = defaults[name]
        }
      }
      // React 只接受 null / 函数 / createRef 对象作为 ref。调用方显式写了 ref: undefined
      // （TextInput 未传 inputRef 时就是这样）必须归一成 null，否则渲染时抛
      // "Expected ref to be a function, a string, an object returned by React.createRef(), or null"，
      // 整个设置卡片会被卸载成空白。
      return { $$typeof: REACT_ELEMENT, type, key, ref: ref === undefined ? null : ref, props, _owner: null }
    }

    let reactRuntime = null
    try {
      if (typeof require === 'function') reactRuntime = require('react')
    } catch (error) {
      reactRuntime = null
    }

    const useState =
      reactRuntime && typeof reactRuntime.useState === 'function'
        ? reactRuntime.useState
        : function fallbackState(initial) {
            return [typeof initial === 'function' ? initial() : initial, function noop() {}]
          }
    const useEffect =
      reactRuntime && typeof reactRuntime.useEffect === 'function'
        ? reactRuntime.useEffect
        : function fallbackEffect() {}
    const useCallback =
      reactRuntime && typeof reactRuntime.useCallback === 'function'
        ? reactRuntime.useCallback
        : function fallbackCallback(fn) {
            return fn
          }
    const useRef =
      reactRuntime && typeof reactRuntime.useRef === 'function'
        ? reactRuntime.useRef
        : function fallbackRef(value) {
            return { current: value }
          }

    // ─────────────────────────────────────────────────────────────
    // 常量
    // ─────────────────────────────────────────────────────────────
    const NS = 'settings.geminiImage'
    const API = '/plugins/dsh-gemini-image/providers'
    const PROTOCOLS = ['gemini', 'openai', 'anthropic', 'custom']
    const ENCODINGS = ['default', 'base64', 'dataUrl']
    const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/

    /** GET 没返回 builtin 时的兜底展示（只读，与插件内置 4 条一致）。 */
    const STATIC_BUILTIN = [
      { id: 'gemini', when: { host: ['generativelanguage.googleapis.com'], path: '/(?:stream)?generateContent$/i' }, protocol: 'gemini' },
      { id: 'vertex', when: { hostSuffix: ['-aiplatform.googleapis.com'], path: '/(?:stream)?generateContent$/i' }, protocol: 'gemini' },
      { id: 'openai-chat', when: { path: '/chat/completions$/i' }, protocol: 'openai' },
      { id: 'anthropic', when: { path: '/v1/messages$/i' }, protocol: 'anthropic' },
    ]

    // ─────────────────────────────────────────────────────────────
    // 字典：zh / en 键集必须完全一致（check.mjs 会校验）。
    // ─────────────────────────────────────────────────────────────
    const DICT = {
      zh: {
        nav: '图片直显',
        title: '图片直显',
        intro: '把模型响应里的图片落成工作区文件。这里决定哪些请求会被识别、图片从哪个字段取，以及规则是否生效。',

        stLoading: '读取中',
        stError: '读取失败',
        stClean: '已同步',
        stDirty: '{n} 处未保存',
        stSaving: '保存中',
        stSaved: '已保存',

        ovActive: '生效规则',
        ovActiveHint: '自定义 + 内置启用',
        ovCustom: '自定义',
        ovCustomHint: '全部参与匹配',
        ovBuiltin: '内置启用',
        ovBuiltinHint: '启用 / 总数',
        ovOff: '已停用',
        ovOffHint: '内置规则，可恢复',
        ovOrder: '匹配顺序：自定义在前、内置在后，命中第一条即生效。',

        rulesTitle: '规则',
        rulesCount: '{n} 条生效',
        prioTitle: '运行时顺序',
        tagCustom: '自定义',
        tagBuiltin: '内置',
        tagOff: '已停用',
        tagWarn: '永不命中',
        tagFresh: '未保存',
        neverMatchHint: 'host 必须是纯主机名且为小写（不含协议、路径或大写字母），否则永远匹配不上。',
        edit: '编辑',
        remove: '删除',
        disable: '停用',
        restore: '恢复',
        restoreAll: '全部恢复',
        offHint: '已停用 {n} 条内置规则，它们不参与匹配。',
        emptyCustom: '还没有自定义规则',
        emptyCustomHint: '内置四条没覆盖的接口，加一条自定义规则即可。',
        addRule: '新建规则',
        ruleUnnamed: '未命名规则',

        editorTitle: '编辑规则',
        editorHint: '改动先进入草稿，点保存才写入配置。',
        editorEmpty: '选择一条自定义规则',
        editorEmptyHint: '在左侧点「编辑」，或新建一条规则。',
        fieldId: 'ID',
        fieldProtocol: '协议',
        fieldHost: 'host（精确匹配）',
        fieldHostSuffix: 'hostSuffix（后缀匹配）',
        fieldPath: 'path（正则）',
        fieldDataPath: 'dataPath（图片字段路径）',
        fieldMimePath: 'mimePath（可选）',
        fieldEncoding: 'encoding',
        encDefault: '默认',
        encBase64: 'base64',
        encDataUrl: 'data URL',
        hintId: '字母或数字开头，可含 . _ -，最长 41 字符',
        hintHost: '纯主机名，逗号分隔，如 api.example.com',
        hintSuffix: '后缀匹配，逗号分隔，如 -aiplatform.googleapis.com',
        hintPath: '完整正则 /pattern/flags，或裸源码（默认忽略大小写）；对 pathname 测试',
        hintDataPath: '如 candidates[0].content.parts[0].inlineData.data；[] 表示展开数组',
        hintMimePath: '缺省按 image/png 处理',
        hintCustomOnly: '仅 protocol 为 custom 时使用',
        done: '完成',
        removeThis: '删除此条',
        fixErrors: '有 {n} 条规则需要修正',
        pathInvalid: '正则无法编译',
        idRequired: 'ID 不能为空',
        idFormat: 'ID 只能包含字母、数字、点、下划线、连字符，且以字母或数字开头（最长 41 字符）',
        idDuplicate: 'ID 与前面的规则重复',
        needMatch: 'host、hostSuffix、path 至少要填一项',
        dataPathRequired: 'protocol 为 custom 时必须填写 dataPath',

        trialTitle: '规则试算',
        trialHint: '粘贴请求地址，按与运行时相同的语义在本地判断会命中哪条规则。',
        trialLabel: '请求地址',
        trialPlaceholder: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        trialClear: '清空',
        trialEmpty: '输入地址后立即出结果。',
        trialBadUrl: '地址无法解析',
        trialBadUrlHint: '需要包含协议与主机名，例如 https://api.example.com/v1/chat/completions。',
        trialHit: '命中',
        trialFirst: '命中 {n} 条，按顺序取第一条生效。',
        trialOnly: '只命中这一条。',
        trialNone: '没有规则命中',
        trialNoneHint: '请求会原样透传，图片不会被落盘。',
        trialAll: '全部规则判定',
        trialDraft: '试算使用当前草稿（含未保存的更改）。',
        trialOffNote: '已停用，不参与匹配',
        trialExtract: '提取路径',
        checkHost: 'host',
        checkSuffix: 'hostSuffix',
        checkPath: 'path',
        checkFail: '未通过',
        checkPass: '通过',
        badRegex: '正则无效',
        noWhen: '缺少条件，永不命中',

        save: '保存',
        saving: '保存中…',
        savedNote: '配置已写入；插件重启后按新规则生效。',
        saveFailed: '保存失败',
        saveFailedNet: '保存失败：网络错误',
        undo: '撤销更改',
        dirty: '{n} 处未保存的更改',
        clean: '所有更改已保存',
        loading: '正在读取规则…',
        retry: '重试',
        errNet: '读取失败：网络错误',
        errStatus: '读取失败：服务返回 {status}',
        errShape: '读取失败：响应格式异常',
        errDetail: '详情',
        sideTitle: '生图',
        sidePill: '生图',
        sideModel: '模型',
        sideEffort: '推理等级',
        sideModelUnavailable: '模型目录不可用',
        sidePromptPlaceholder: '描述你想生成的画面…',
        sideSend: '生成',
        sideSending: '生成中…',
        sideAddImage: '添加图片',
        sideAttachments: '会话图片',
        sideAttachmentEmpty: '当前会话还没有图片',
        sideDropHint: '可拖拽或粘贴图片',
        sideRemove: '移除',
        sideDelete: '删除',
        sideRefresh: '刷新',
        sideEmpty: '还没有生成记录',
        sideEmptyHint: '输入描述，生成第一张图。',
        sideNoSession: '没有活动会话',
        sideLoading: '正在读取生成记录…',
        sideLoadFailed: '读取生成记录失败',
        sideRetry: '重试',
        sideImage: '图片',
        sideBadType: '只支持 JPEG / PNG / WebP 图片',
        sideImageReadFailed: '读取图片失败',
        sideNoModel: '请先在模型目录里选择一个可用模型',
        sideSendFailed: '生成失败：{msg}',
        sideSendFailedGeneric: '未知错误',
        sideCancel: '取消',
        sideAttachmentReadFailed: '附件读取失败，请重新添加图片',
        sidePicked: '已选 {n} 张',
        sideImageCapable: '可生图',
        sideImageNoKey: '可生图（缺凭据）',
        sideNotImageCapable: '非生图',
        sideNoImageModel: '当前模型不能生图，请选择带「可生图」标记的模型',
        sideNoCredential: '该模型缺少可用的 API 凭据',
        sideUseAsInput: '用作输入',
        sideErrUnknownProvider: '未知的模型提供方',
        sideErrUnsupportedProvider: '该模型不支持生图（不是 google-generative-ai 协议）',
        sideErrInvalidBaseUrl: '模型提供方的 baseURL 不合法',
        sideErrMissingCredential: '缺少可用的 API 凭据',
        sideErrRedirectBlocked: '上游返回重定向，已拒绝跟随',
        sideErrUpstreamError: '上游服务返回错误',
        sideErrUpstreamTooLarge: '上游响应过大',
        sideErrBadUpstreamJson: '上游返回的内容无法解析',
        sideErrTooLarge: '图片过大',
        sideErrInternal: '服务内部错误',
        sideErrTimeout: '生成超时（180 秒）',
        sideErrInvalidInput: '请求内容不合法',
        sideErrUnknownSession: '会话不存在',
        sideErrBadRequest: '请求参数不合法',
        sideErrBadJson: '请求内容不是合法 JSON',
        sideErrBodyTooLarge: '请求体过大（上限 64MB）',
        sideErrUnsupportedMediaType: '不支持的请求类型',
        sideErrNotFound: '记录不存在',
        sideErrMethodNotAllowed: '不支持的请求方法',
        sideErrAuthUnavailable: '服务端鉴权不可用',
        sideErrForbidden: '请求被拒绝（鉴权或跨源）',
        sideErrCancelled: '生成已取消',
        sideErrIdConflict: '记录 id 冲突，请重试',
      },
      en: {
        nav: 'Inline Images',
        title: 'Inline Images',
        intro: 'Turns images in model responses into workspace files. This page decides which requests are recognised, where the image sits, and whether a rule is live.',
        stLoading: 'Loading',
        stError: 'Load failed',
        stClean: 'In sync',
        stDirty: '{n} unsaved',
        stSaving: 'Saving',
        stSaved: 'Saved',
        ovActive: 'Active rules',
        ovActiveHint: 'custom + enabled builtin',
        ovCustom: 'Custom',
        ovCustomHint: 'all take part',
        ovBuiltin: 'Builtin on',
        ovBuiltinHint: 'enabled / total',
        ovOff: 'Disabled',
        ovOffHint: 'builtin, restorable',
        ovOrder: 'Match order: custom first, then builtin; the first hit wins.',
        rulesTitle: 'Rules',
        rulesCount: '{n} active',
        prioTitle: 'Runtime order',
        tagCustom: 'Custom',
        tagBuiltin: 'Builtin',
        tagOff: 'Disabled',
        tagWarn: 'Never matches',
        tagFresh: 'Unsaved',
        neverMatchHint: 'host must be a bare lowercase hostname (no scheme, path or capitals), otherwise it can never match.',
        edit: 'Edit',
        remove: 'Delete',
        disable: 'Disable',
        restore: 'Restore',
        restoreAll: 'Restore all',
        offHint: '{n} builtin rule(s) disabled; they do not take part in matching.',
        emptyCustom: 'No custom rules yet',
        emptyCustomHint: 'For an endpoint the four builtins do not cover, add a custom rule.',
        addRule: 'New rule',
        ruleUnnamed: 'Untitled rule',
        editorTitle: 'Edit rule',
        editorHint: 'Edits stay in a draft; nothing is written until you save.',
        editorEmpty: 'Pick a custom rule',
        editorEmptyHint: 'Choose "Edit" on the left, or create a new rule.',
        fieldId: 'ID',
        fieldProtocol: 'Protocol',
        fieldHost: 'host (exact)',
        fieldHostSuffix: 'hostSuffix (suffix)',
        fieldPath: 'path (RegExp)',
        fieldDataPath: 'dataPath (image field)',
        fieldMimePath: 'mimePath (optional)',
        fieldEncoding: 'encoding',
        encDefault: 'default',
        encBase64: 'base64',
        encDataUrl: 'data URL',
        hintId: 'Starts with a letter or digit; letters, digits, . _ - only; max 41 chars',
        hintHost: 'Bare hostnames, comma separated, e.g. api.example.com',
        hintSuffix: 'Suffix match, comma separated, e.g. -aiplatform.googleapis.com',
        hintPath: 'Full RegExp /pattern/flags or a bare source (case-insensitive); tested against pathname',
        hintDataPath: 'e.g. candidates[0].content.parts[0].inlineData.data; [] expands arrays',
        hintMimePath: 'Defaults to image/png',
        hintCustomOnly: 'Only used when protocol is custom',
        done: 'Done',
        removeThis: 'Delete this rule',
        fixErrors: '{n} rule(s) need fixing',
        pathInvalid: 'RegExp does not compile',
        idRequired: 'ID is required',
        idFormat: 'ID must start with a letter or digit and use only letters, digits, dots, underscores or hyphens (max 41 characters)',
        idDuplicate: 'ID duplicates an earlier rule',
        needMatch: 'Provide at least one of host, hostSuffix or path',
        dataPathRequired: 'dataPath is required when protocol is custom',
        trialTitle: 'Rule trial',
        trialHint: 'Paste a request URL and see, with the same semantics as runtime, which rule would match.',
        trialLabel: 'Request URL',
        trialPlaceholder: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
        trialClear: 'Clear',
        trialEmpty: 'Type a URL to see the result immediately.',
        trialBadUrl: 'URL cannot be parsed',
        trialBadUrlHint: 'It needs a scheme and a host, e.g. https://api.example.com/v1/chat/completions.',
        trialHit: 'Matched',
        trialFirst: '{n} rules match; the first one in order wins.',
        trialOnly: 'This is the only match.',
        trialNone: 'No rule matches',
        trialNoneHint: 'The request passes through untouched; images are not landed.',
        trialAll: 'All rules evaluated',
        trialDraft: 'The trial uses the current draft, including unsaved edits.',
        trialOffNote: 'Disabled, not taking part',
        trialExtract: 'Extract path',
        checkHost: 'host',
        checkSuffix: 'hostSuffix',
        checkPath: 'path',
        checkFail: 'failed',
        checkPass: 'passed',
        badRegex: 'invalid RegExp',
        noWhen: 'no conditions, can never match',
        save: 'Save',
        saving: 'Saving…',
        savedNote: 'Written to the config; the plugin applies it after restart.',
        saveFailed: 'Save failed',
        saveFailedNet: 'Save failed: network error',
        undo: 'Discard changes',
        dirty: '{n} unsaved change(s)',
        clean: 'All changes saved',
        loading: 'Loading rules…',
        retry: 'Retry',
        errNet: 'Load failed: network error',
        errStatus: 'Load failed: service returned {status}',
        errShape: 'Load failed: malformed response',
        errDetail: 'Details',
        sideTitle: 'Image',
        sidePill: 'Image',
        sideModel: 'Model',
        sideEffort: 'Reasoning',
        sideModelUnavailable: 'Model catalog unavailable',
        sidePromptPlaceholder: 'Describe the image you want…',
        sideSend: 'Generate',
        sideSending: 'Generating…',
        sideAddImage: 'Add image',
        sideAttachments: 'Session images',
        sideAttachmentEmpty: 'No images in this session yet',
        sideDropHint: 'Drop or paste images',
        sideRemove: 'Remove',
        sideDelete: 'Delete',
        sideRefresh: 'Refresh',
        sideEmpty: 'No generations yet',
        sideEmptyHint: 'Write a prompt to generate your first image.',
        sideNoSession: 'No active session',
        sideLoading: 'Loading generations…',
        sideLoadFailed: 'Failed to load generations',
        sideRetry: 'Retry',
        sideImage: 'Image',
        sideBadType: 'Only JPEG / PNG / WebP images are supported',
        sideImageReadFailed: 'Failed to read the image',
        sideNoModel: 'Choose an available model first',
        sideSendFailed: 'Generation failed: {msg}',
        sideSendFailedGeneric: 'unknown error',
        sideCancel: 'Cancel',
        sideAttachmentReadFailed: 'Could not read the attachment; please re-add the image',
        sidePicked: '{n} selected',
        sideImageCapable: 'image-capable',
        sideImageNoKey: 'image-capable (no key)',
        sideNotImageCapable: 'not image-capable',
        sideNoImageModel: 'The selected model cannot generate images; choose an image-capable model',
        sideNoCredential: 'No API credential is available for this model',
        sideUseAsInput: 'Use as input',
        sideErrUnknownProvider: 'Unknown model provider',
        sideErrUnsupportedProvider: 'This provider cannot generate images (not google-generative-ai)',
        sideErrInvalidBaseUrl: 'The provider baseURL is invalid',
        sideErrMissingCredential: 'No API credential is available',
        sideErrRedirectBlocked: 'Upstream redirect was refused',
        sideErrUpstreamError: 'Upstream service error',
        sideErrUpstreamTooLarge: 'Upstream response too large',
        sideErrBadUpstreamJson: 'Upstream returned unreadable JSON',
        sideErrTooLarge: 'Image too large',
        sideErrInternal: 'Internal server error',
        sideErrTimeout: 'Generation timed out (180 s)',
        sideErrInvalidInput: 'Invalid generation input',
        sideErrUnknownSession: 'Unknown session',
        sideErrBadRequest: 'Bad request',
        sideErrBadJson: 'Request body is not valid JSON',
        sideErrBodyTooLarge: 'Request body too large (64 MB limit)',
        sideErrUnsupportedMediaType: 'Unsupported media type',
        sideErrNotFound: 'Record not found',
        sideErrMethodNotAllowed: 'Method not allowed',
        sideErrAuthUnavailable: 'Authentication is unavailable',
        sideErrForbidden: 'Request rejected (auth or cross-origin)',
        sideErrCancelled: 'Generation cancelled',
        sideErrIdConflict: 'Record id conflict; try again',
      },
    }

    // ─────────────────────────────────────────────────────────────
    // 样式：统一卡片节奏（圆角 8 / 6，字号 12–14，间距 8/12/16），
    // 状态色只用于状态（pill、校验、试算判定），其余用中性 token。
    // ─────────────────────────────────────────────────────────────
    const CSS_TEXT = `
.dgi-root {
  color-scheme: light dark;
  --dgi-fg: var(--dsw-alias-label-primary, light-dark(#1b1f24, #e6edf3));
  --dgi-fg-2: var(--dsw-alias-label-secondary, light-dark(#4b5563, #a7b2bf));
  --dgi-fg-3: var(--dsw-alias-label-tertiary, light-dark(#6b7280, #8b96a3));
  --dgi-bg: var(--dsw-alias-bg-l1, light-dark(#f6f7f9, #191c20));
  --dgi-bg-2: var(--dsw-alias-bg-l2, light-dark(#eef0f4, #20242a));
  --dgi-bg-3: var(--dsw-alias-bg-l3, light-dark(#e6e9ee, #272c33));
  --dgi-card: var(--dsw-alias-bg-base, light-dark(#ffffff, #15181c));
  --dgi-line: var(--dsw-alias-border-l1, light-dark(#e3e6eb, #2a2f37));
  --dgi-line-2: var(--dsw-alias-border-l2, light-dark(#cfd4dc, #3a414b));
  --dgi-brand: var(--dsw-alias-brand-primary, light-dark(#2563eb, #6ea8fe));
  --dgi-danger: var(--dsw-alias-state-error-primary, light-dark(#c4322b, #ff9d92));
  --dgi-ok: var(--dsw-alias-state-success-primary, light-dark(#117a4e, #6fd39d));
  --dgi-hover: var(--dsw-alias-interactive-bg-hover, light-dark(#eceff3, #23272e));
  --dgi-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  --dgi-r: 8px;
  --dgi-r-sm: 6px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 900px;
  padding-bottom: 16px;
  color: var(--dgi-fg);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
}
.dgi-root *, .dgi-root *::before, .dgi-root *::after { box-sizing: border-box; }

/* 头部 */
.dgi-head { display: flex; align-items: flex-start; gap: 12px; justify-content: space-between; flex-wrap: wrap; }
.dgi-head-text { min-width: 0; }
.dgi-head h2 { margin: 0; font-size: 18px; line-height: 1.35; font-weight: 600; letter-spacing: .01em; }
.dgi-intro { margin: 6px 0 0; max-width: 68ch; font-size: 13px; color: var(--dgi-fg-2); }
.dgi-pill { display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px; border: 1px solid var(--dgi-line); border-radius: 999px; background: var(--dgi-bg); color: var(--dgi-fg-2); font-size: 12px; white-space: nowrap; }
.dgi-pill[data-kind="dirty"] { color: var(--dgi-brand); border-color: color-mix(in srgb, var(--dgi-brand) 35%, transparent); }
.dgi-pill[data-kind="saved"] { color: var(--dgi-ok); border-color: color-mix(in srgb, var(--dgi-ok) 35%, transparent); }
.dgi-pill[data-kind="error"] { color: var(--dgi-danger); border-color: color-mix(in srgb, var(--dgi-danger) 35%, transparent); }
.dgi-pill[data-kind="loading"], .dgi-pill[data-kind="saving"] { color: var(--dgi-fg-3); }
.dgi-pill[data-kind="loading"] .dgi-dot, .dgi-pill[data-kind="saving"] .dgi-dot { background: var(--dgi-brand); animation: dgi-pulse 1.1s ease-in-out infinite; }
@keyframes dgi-pulse { 0%, 100% { opacity: .3; } 50% { opacity: 1; } }
.dgi-dot { width: 6px; height: 6px; flex: none; border-radius: 50%; background: currentColor; }
.dgi-dot[data-kind="clean"] { background: var(--dgi-fg-3); }

/* 概览 */
.dgi-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(132px, 1fr)); gap: 8px; }
.dgi-stat { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 10px 12px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r); background: var(--dgi-card); }
.dgi-stat-num { font-size: 22px; line-height: 1.2; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
.dgi-stat-label { font-size: 12px; color: var(--dgi-fg-2); }
.dgi-stat-hint { font-size: 11px; color: var(--dgi-fg-3); }
.dgi-order { display: flex; gap: 6px; align-items: baseline; margin: 0; font-size: 12px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }

/* 区块 */
.dgi-sec { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dgi-sechead { display: flex; flex-direction: column; gap: 4px; }
.dgi-sechead-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dgi-h3 { margin: 0; font-size: 14px; font-weight: 600; }
.dgi-count { padding: 1px 7px; border-radius: 999px; background: var(--dgi-bg-2); color: var(--dgi-fg-3); font-size: 11px; font-weight: 500; }
.dgi-sechead-right { margin-left: auto; display: flex; align-items: center; gap: 6px; }
.dgi-sub { margin: 0; font-size: 12px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }

/* 规则列表 */
.dgi-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.dgi-row { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 12px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r); background: var(--dgi-card); }
.dgi-row[data-off="true"] { border-style: dashed; background: transparent; }
.dgi-row[data-off="true"] .dgi-row-id, .dgi-row[data-off="true"] .dgi-chips { opacity: .6; }
.dgi-row[data-editing="true"] { border-color: color-mix(in srgb, var(--dgi-brand) 45%, var(--dgi-line)); box-shadow: inset 2px 0 0 var(--dgi-brand); }
.dgi-row[data-invalid="true"] { border-color: color-mix(in srgb, var(--dgi-danger) 55%, var(--dgi-line)); }
.dgi-row-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.dgi-prio { display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 20px; padding: 0 5px; border-radius: 4px; background: var(--dgi-bg-2); color: var(--dgi-fg-3); font: 500 11px/1 var(--dgi-mono); flex: none; }
.dgi-prio[data-off="true"] { background: transparent; border: 1px dashed var(--dgi-line-2); }
.dgi-row-id { min-width: 0; font: 600 12px/1.4 var(--dgi-mono); overflow-wrap: anywhere; }
.dgi-chips { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
.dgi-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 1px 6px; border-radius: 4px; background: var(--dgi-bg); font-size: 11px; color: var(--dgi-fg-2); }
.dgi-chip-k { color: var(--dgi-fg-3); font-size: 10px; letter-spacing: .04em; text-transform: uppercase; flex: none; }
.dgi-chip-v { font: 11px/1.4 var(--dgi-mono); overflow-wrap: anywhere; }
.dgi-row-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dgi-meta { min-width: 0; font: 11px/1.4 var(--dgi-mono); color: var(--dgi-fg-3); overflow-wrap: anywhere; }
.dgi-actions { margin-left: auto; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.dgi-tags { display: inline-flex; gap: 4px; flex-wrap: wrap; }

/* 标签 */
.dgi-tag { display: inline-flex; align-items: center; gap: 4px; height: 18px; padding: 0 6px; border: 1px solid transparent; border-radius: 4px; background: var(--dgi-bg-2); color: var(--dgi-fg-2); font-size: 11px; font-weight: 500; white-space: nowrap; }
.dgi-tag[data-kind="custom"] { color: var(--dgi-brand); background: color-mix(in srgb, var(--dgi-brand) 12%, transparent); border-color: color-mix(in srgb, var(--dgi-brand) 26%, transparent); }
.dgi-tag[data-kind="off"] { background: transparent; border: 1px dashed var(--dgi-line-2); color: var(--dgi-fg-3); }
.dgi-tag[data-kind="warn"] { background: transparent; border: 1px dotted color-mix(in srgb, var(--dgi-danger) 55%, transparent); color: var(--dgi-danger); }
.dgi-tag[data-kind="fresh"] { background: transparent; border: 1px dashed color-mix(in srgb, var(--dgi-brand) 45%, transparent); color: var(--dgi-brand); }

/* 按钮 */
.dgi-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 28px; padding: 0 10px; border: 1px solid transparent; border-radius: var(--dgi-r-sm); background: transparent; color: var(--dgi-fg); font: 12px/1 inherit; cursor: pointer; }
.dgi-btn:disabled { opacity: .5; cursor: not-allowed; }
.dgi-btn:focus-visible { outline: 2px solid var(--dgi-brand); outline-offset: 1px; }
.dgi-btn[data-variant="primary"] { height: 32px; padding: 0 16px; background: var(--dgi-brand); color: var(--dsw-alias-bg-base, light-dark(#ffffff, #0f1216)); font-size: 13px; font-weight: 600; }
.dgi-btn[data-variant="primary"]:hover:not(:disabled) { filter: brightness(1.06); }
.dgi-btn[data-variant="ghost"] { border-color: var(--dgi-line-2); background: var(--dgi-card); color: var(--dgi-fg-2); }
.dgi-btn[data-variant="ghost"]:hover:not(:disabled) { background: var(--dgi-hover); color: var(--dgi-fg); }
.dgi-btn[data-variant="quiet"] { color: var(--dgi-fg-2); }
.dgi-btn[data-variant="quiet"]:hover:not(:disabled) { background: var(--dgi-hover); color: var(--dgi-fg); }
.dgi-btn[data-variant="danger"] { color: var(--dgi-danger); }
.dgi-btn[data-variant="danger"]:hover:not(:disabled) { background: color-mix(in srgb, var(--dgi-danger) 10%, transparent); }
.dgi-btn[data-block="true"] { width: 100%; height: 34px; border: 1px dashed var(--dgi-line-2); color: var(--dgi-fg-2); }
.dgi-btn[data-block="true"]:hover:not(:disabled) { border-color: var(--dgi-brand); color: var(--dgi-fg); }

/* 面板与表单 */
.dgi-panel { display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 12px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r); background: var(--dgi-card); }
.dgi-panel-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dgi-panel-title { margin: 0; font-size: 13px; font-weight: 600; }
.dgi-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
.dgi-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dgi-label { font-size: 12px; color: var(--dgi-fg-2); }
.dgi-input { width: 100%; height: 30px; padding: 0 8px; border: 1px solid var(--dgi-line-2); border-radius: var(--dgi-r-sm); background: var(--dgi-card); color: var(--dgi-fg); font: 13px/1.4 inherit; }
.dgi-input:focus-visible { outline: 2px solid var(--dgi-brand); outline-offset: 1px; border-color: var(--dgi-brand); }
.dgi-input[aria-invalid="true"] { border-color: var(--dgi-danger); }
.dgi-input:disabled { opacity: .6; cursor: not-allowed; }
.dgi-input.dgi-mono { font-family: var(--dgi-mono); font-size: 12px; }
.dgi-input::placeholder { color: var(--dgi-fg-3); }
.dgi-hint { font-size: 11px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }
.dgi-error { font-size: 11px; color: var(--dgi-danger); overflow-wrap: anywhere; }
.dgi-panel-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* 试算 */
.dgi-trial-input-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dgi-trial-input { flex: 1 1 260px; min-width: 0; height: 34px; font: 12px/1.4 var(--dgi-mono); }
.dgi-trial-hit { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r-sm); background: var(--dgi-bg); min-width: 0; }
.dgi-trial-hit[data-state="none"] { border-style: dashed; background: transparent; }
.dgi-trial-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; }
.dgi-trial-title strong { font-family: var(--dgi-mono); font-size: 12px; overflow-wrap: anywhere; }
.dgi-trial-note { margin: 0; font-size: 12px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }
.dgi-trial-list { display: flex; flex-direction: column; gap: 2px; max-height: 220px; margin: 0; padding: 0; overflow: auto; list-style: none; }
.dgi-trial-row { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 3px 6px; border-radius: 4px; font-size: 12px; }
.dgi-trial-row[data-hit="true"] { background: var(--dgi-bg-2); }
.dgi-trial-id { flex: none; max-width: 170px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 11px/1.4 var(--dgi-mono); color: var(--dgi-fg-2); }
.dgi-trial-why { min-width: 0; font-size: 11px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }
.dgi-chk { flex: none; width: 16px; font-weight: 700; text-align: center; }
.dgi-chk[data-ok="true"] { color: var(--dgi-ok); }
.dgi-chk[data-ok="false"] { color: var(--dgi-danger); }
.dgi-chk[data-ok="off"] { color: var(--dgi-fg-3); }

/* 空态 / 骨架 / 错误 */
.dgi-empty { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px; border: 1px dashed var(--dgi-line-2); border-radius: var(--dgi-r); text-align: center; }
.dgi-empty-title { margin: 0; font-size: 13px; font-weight: 500; }
.dgi-empty-hint { margin: 0; max-width: 46ch; font-size: 12px; color: var(--dgi-fg-3); }
.dgi-skel { height: 54px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r); background: var(--dgi-bg-2); }
.dgi-skel-lg { height: 120px; }
.dgi-empty-inline { flex-direction: row; flex-wrap: wrap; justify-content: flex-start; padding: 8px 0; border: 0; text-align: left; }
.dgi-list-note { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 2px 2px 0; }
.dgi-list-note .dgi-btn { margin-left: auto; }
.dgi-trial-results { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dgi-errorbox { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid color-mix(in srgb, var(--dgi-danger) 40%, var(--dgi-line)); border-radius: var(--dgi-r); background: var(--dgi-card); }
.dgi-errorbox-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--dgi-danger); }
.dgi-errorbox-detail { margin: 0; font-size: 12px; color: var(--dgi-fg-2); overflow-wrap: anywhere; }

/* 保存栏 */
.dgi-savebar { position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px; border: 1px solid var(--dgi-line); border-radius: var(--dgi-r); background: var(--dsw-alias-bg-overlay, var(--dgi-bg)); }
.dgi-save-status { display: flex; align-items: flex-start; gap: 8px; flex: 1 1 220px; min-width: 0; }
.dgi-save-status .dgi-dot { margin-top: 6px; }
.dgi-save-text { min-width: 0; }
.dgi-save-title { margin: 0; font-size: 13px; font-weight: 500; }
.dgi-save-detail { margin: 2px 0 0; font-size: 12px; color: var(--dgi-fg-3); overflow-wrap: anywhere; }
.dgi-save-detail[data-kind="ok"] { color: var(--dgi-ok); }
.dgi-save-detail[data-kind="error"] { color: var(--dgi-danger); }
.dgi-save-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }

/* 布局 */
.dgi-work { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
.dgi-side { min-width: 0; }
.dgi-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

@media (min-width: 860px) {
  .dgi-work { grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); }
  .dgi-side { position: sticky; top: 8px; }
}
@media (max-width: 560px) {
  .dgi-savebar { flex-direction: column; align-items: stretch; }
  .dgi-save-actions { margin-left: 0; }
  .dgi-save-actions .dgi-btn { flex: 1 1 auto; }
  .dgi-actions { margin-left: 0; width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .dgi-root *, .dgi-side * { transition: none !important; animation: none !important; }
}

/* ── 右侧栏生图小会话（v0.3.1） ─────────────────────────────── */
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
  padding: 4px 8px 0 8px;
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
  position: relative;
  display: flex; flex-direction: column; gap: 6px;
  padding: 8px;
  border: 0.5px solid var(--dgi-line);
  border-radius: var(--dgi-r-lg);
  background: var(--dgi-selector);
}
.dgi-side-attach-preview {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 8px);
  display: flex; justify-content: center;
  pointer-events: none; z-index: 6;
}
.dgi-side-attach-preview img {
  display: block; max-width: 100%; max-height: 240px; width: auto; height: auto;
  object-fit: contain;
  border-radius: var(--dgi-r-md);
  border: 0.5px solid var(--dgi-line-2);
  background: var(--dgi-bg-2);
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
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
`

    // 共享样式表：设置页、右侧栏小会话与停靠 pill 共用同一份 CSS_TEXT。
    // 以 <style id> 单例 + 引用计数注入：重复挂载/多 tab 不重复注入，全部释放后移除。
    const SHARED_SHEET_ID = 'dgi-gemini-image-styles'

    function acquireSharedSheet() {
      if (typeof document === 'undefined' || !document.head) return function noop() {}
      let sheet = document.getElementById(SHARED_SHEET_ID)
      if (!sheet) {
        sheet = document.createElement('style')
        sheet.id = SHARED_SHEET_ID
        sheet.setAttribute('data-plugin', 'dsh-gemini-image')
        sheet.textContent = CSS_TEXT
        document.head.appendChild(sheet)
      } else if (sheet.textContent !== CSS_TEXT) {
        sheet.textContent = CSS_TEXT
      }
      sheet.__dgiRefs = (sheet.__dgiRefs || 0) + 1
      let released = false
      return function releaseSharedSheet() {
        if (released) return
        released = true
        const left = (sheet.__dgiRefs || 1) - 1
        sheet.__dgiRefs = left > 0 ? left : 0
        if (left <= 0 && sheet.parentNode) sheet.parentNode.removeChild(sheet)
      }
    }

    function useSharedSheet() {
      useEffect(() => acquireSharedSheet(), [])
    }

    // ─────────────────────────────────────────────────────────────
    // 纯函数：语言、规则形状、匹配语义（与 lib/protocols.js 一一对应）
    // ─────────────────────────────────────────────────────────────

    function readLocaleTag(locale) {
      try {
        const snapshot = locale && typeof locale.getSnapshot === 'function' ? locale.getSnapshot() : undefined
        const value = snapshot && snapshot.active !== null && snapshot.active !== undefined ? snapshot.active : locale && locale.current
        const tag = String(value === null || value === undefined ? '' : value)
        return tag.length > 0 ? tag : 'zh'
      } catch (error) {
        return 'zh'
      }
    }

    function pickDict(tag) {
      return String(tag).toLowerCase().startsWith('zh') ? DICT.zh : DICT.en
    }

    function translate(tag, key, params) {
      const dict = pickDict(tag)
      let text = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : DICT.zh[key]
      if (typeof text !== 'string') text = String(key)
      if (params) {
        for (const name in params) {
          if (!Object.prototype.hasOwnProperty.call(params, name)) continue
          text = text.split('{' + name + '}').join(String(params[name]))
        }
      }
      return text
    }

    /** 当前语言变化时回调；优先用快照自带的 subscribe，其次 locale.subscribe。 */
    function subscribeLocale(locale, onChange) {
      try {
        const snapshot = locale && typeof locale.getSnapshot === 'function' ? locale.getSnapshot() : undefined
        const source = snapshot && typeof snapshot.subscribe === 'function' ? snapshot : locale
        if (source && typeof source.subscribe === 'function') {
          const off = source.subscribe(onChange)
          return typeof off === 'function' ? off : undefined
        }
      } catch (error) {
        /* 订阅失败不影响页面 */
      }
      return undefined
    }

    let keySeq = 0
    function nextKey() {
      keySeq += 1
      return 'dgi-row-' + keySeq
    }

    function splitList(value) {
      return String(value === null || value === undefined ? '' : value)
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    }

    /** 服务端规则 -> 草稿行。 */
    function toDraft(rule) {
      const when = rule && rule.when ? rule.when : {}
      const image = rule && rule.custom && Array.isArray(rule.custom.images) ? rule.custom.images[0] : undefined
      let encoding = 'default'
      if (image && image.encoding === 'dataUrl') encoding = 'dataUrl'
      else if (image && image.encoding === 'base64') encoding = 'base64'
      return {
        key: nextKey(),
        id: rule && rule.id !== null && rule.id !== undefined ? String(rule.id) : '',
        host: Array.isArray(when.host) ? when.host.join(', ') : '',
        hostSuffix: Array.isArray(when.hostSuffix) ? when.hostSuffix.join(', ') : '',
        path: when.path !== null && when.path !== undefined ? String(when.path) : '',
        protocol: PROTOCOLS.indexOf(rule && rule.protocol) >= 0 ? rule.protocol : 'custom',
        dataPath: image && image.dataPath !== null && image.dataPath !== undefined ? String(image.dataPath) : '',
        mimePath: image && image.mimePath !== null && image.mimePath !== undefined ? String(image.mimePath) : '',
        encoding: encoding,
      }
    }

    /** 草稿行 -> 服务端规则。 */
    function fromDraft(row) {
      const when = {}
      const host = splitList(row.host)
      const hostSuffix = splitList(row.hostSuffix)
      const path = String(row.path === null || row.path === undefined ? '' : row.path).trim()
      if (host.length > 0) when.host = host
      if (hostSuffix.length > 0) when.hostSuffix = hostSuffix
      if (path.length > 0) when.path = path
      const rule = { id: String(row.id === null || row.id === undefined ? '' : row.id).trim(), when: when, protocol: row.protocol }
      if (row.protocol === 'custom') {
        const image = { dataPath: String(row.dataPath === null || row.dataPath === undefined ? '' : row.dataPath).trim() }
        const mimePath = String(row.mimePath === null || row.mimePath === undefined ? '' : row.mimePath).trim()
        if (mimePath.length > 0) image.mimePath = mimePath
        if (row.encoding === 'base64' || row.encoding === 'dataUrl') image.encoding = row.encoding
        rule.custom = { images: [image] }
      }
      return rule
    }

    function blankRow() {
      return {
        key: nextKey(),
        id: '',
        host: '',
        hostSuffix: '',
        path: '',
        protocol: 'custom',
        dataPath: '',
        mimePath: '',
        encoding: 'default',
        fresh: true,
      }
    }

    /** 规则 + 停用清单的规范化指纹：草稿与服务端快照比较它来判断 dirty。 */
    function sigOf(rules, disabledIds) {
      const disabled = []
      const seen = {}
      for (const id of disabledIds || []) {
        const key = String(id)
        if (seen[key]) continue
        seen[key] = true
        disabled.push(key)
      }
      disabled.sort()
      return JSON.stringify({ rules: rules, disabled: disabled })
    }

    function draftSig(rows, disabledIds) {
      return sigOf(rows.map(fromDraft), disabledIds)
    }

    /**
     * 未保存改动的条数：改过的规则 + 新增的规则 + 被删掉的规则 + 停用清单的增减。
     * 用于保存栏与状态 pill 上的具体数字（而不是一个笼统的「有改动」）。
     */
    function countChanges(rows, disabledIds, baseline) {
      const current = rows.map(fromDraft)
      const baseById = {}
      for (const rule of baseline.rules) baseById[rule.id] = JSON.stringify(rule)
      const seen = {}
      let count = 0
      for (const rule of current) {
        if (baseById[rule.id] !== JSON.stringify(rule)) count += 1
        seen[rule.id] = true
      }
      for (const rule of baseline.rules) {
        if (seen[rule.id] !== true) count += 1
      }
      const before = {}
      for (const id of baseline.disabled) before[String(id)] = true
      const after = {}
      for (const id of disabledIds) after[String(id)] = true
      for (const id in after) {
        if (before[id] !== true) count += 1
      }
      for (const id in before) {
        if (after[id] !== true) count += 1
      }
      return count
    }

    /**
     * 与 lib/protocols.js 的 toRegExp 同语义：
     * `/body/flags` 字面量风格，或裸源码（默认忽略大小写）。写坏返回 undefined。
     */
    function toRegExp(raw) {
      const text = String(raw === null || raw === undefined ? '' : raw)
      if (text.startsWith('/') && text.lastIndexOf('/') > 0) {
        const end = text.lastIndexOf('/')
        const body = text.slice(1, end)
        const flags = text.slice(end + 1)
        if (/^[a-z]*$/i.test(flags)) {
          try {
            return new RegExp(body, flags)
          } catch (error) {
            return undefined
          }
        }
      }
      try {
        return new RegExp(text, 'i')
      } catch (error) {
        return undefined
      }
    }

    function parseUrl(raw) {
      const text = String(raw === null || raw === undefined ? '' : raw).trim()
      if (text.length === 0) return undefined
      try {
        return new URL(text)
      } catch (error) {
        return undefined
      }
    }

    /**
     * 单条规则对某个 URL 的判定，逐条对应 lib/protocols.js 的 matches()：
     * - when.host 是数组时必须包含 parsed.host（精确）；
     * - when.hostSuffix 是数组时至少一个后缀命中；
     * - when.path 是 string 时按 toRegExp 编译并对 pathname 做 test；
     * - 三项都没定义时永不命中（原实现返回 false）。
     */
    function evaluateRule(rule, parsed) {
      const when = rule && rule.when ? rule.when : {}
      const checks = []
      let defined = 0
      if (Array.isArray(when.host)) {
        defined += 1
        const hit = when.host.some((item) => typeof item === 'string' && item === parsed.host)
        checks.push({ kind: 'host', ok: hit, value: when.host.join(', '), actual: parsed.host })
      }
      if (Array.isArray(when.hostSuffix)) {
        defined += 1
        const hit = when.hostSuffix.some((item) => typeof item === 'string' && parsed.host.endsWith(item))
        checks.push({ kind: 'suffix', ok: hit, value: when.hostSuffix.join(', '), actual: parsed.host })
      }
      if (typeof when.path === 'string') {
        defined += 1
        const pattern = toRegExp(when.path)
        const hit = pattern !== undefined && pattern.test(parsed.pathname)
        checks.push({ kind: 'path', ok: hit, value: when.path, actual: parsed.pathname, invalid: pattern === undefined })
      }
      let ok = checks.length > 0
      for (const check of checks) {
        if (!check.ok) ok = false
      }
      return { ok: defined > 0 && ok, checks: checks, defined: defined }
    }

    /**
     * 静态警告：host 写成大写或带协议/路径时，URL.host 永远对不上（host 会被小写化）。
     * 只提示，不阻止保存（host 侧也允许这么写，只是永不命中）。
     */
    function ruleWarning(rule) {
      const when = rule && rule.when ? rule.when : {}
      const hosts = Array.isArray(when.host) ? when.host : []
      for (const item of hosts) {
        if (typeof item !== 'string') continue
        if (item.indexOf('://') >= 0 || item.indexOf('/') >= 0) return 'shape'
        if (item !== item.toLowerCase()) return 'case'
        if (item.indexOf(':') >= 0 && !/:\d+$/.test(item)) return 'shape'
      }
      return null
    }

    /** 运行时顺序：自定义（按列表顺序）→ 内置（去掉已停用）。 */
    function buildRuntime(rows, builtin, disabledIds) {
      const offLookup = {}
      for (const id of disabledIds) offLookup[String(id)] = true
      const active = []
      rows.forEach((row, index) => {
        active.push({
          key: row.key,
          id: String(row.id || '').trim(),
          source: 'custom',
          priority: index + 1,
          rule: fromDraft(row),
          off: false,
          fresh: row.fresh === true,
        })
      })
      const off = []
      for (const rule of builtin) {
        const id = String(rule && rule.id !== undefined && rule.id !== null ? rule.id : '')
        const entry = {
          key: 'builtin-' + id,
          id: id,
          source: 'builtin',
          priority: 0,
          rule: rule,
          off: offLookup[id] === true,
          fresh: false,
        }
        if (entry.off) off.push(entry)
        else {
          entry.priority = active.length + 1
          active.push(entry)
        }
      }
      return { active: active, off: off }
    }

    /** 校验草稿：返回 { byKey, count, firstKey }。 */
    function collectErrors(rows) {
      const byKey = {}
      const seen = {}
      let count = 0
      let firstKey = null
      for (const row of rows) {
        const list = []
        const id = String(row.id === null || row.id === undefined ? '' : row.id).trim()
        if (id.length === 0) list.push({ field: 'id', code: 'idRequired' })
        else if (!ID_PATTERN.test(id)) list.push({ field: 'id', code: 'idFormat' })
        else if (seen[id] === true) list.push({ field: 'id', code: 'idDuplicate' })
        if (id.length > 0) seen[id] = true
        const host = splitList(row.host)
        const suffix = splitList(row.hostSuffix)
        const path = String(row.path === null || row.path === undefined ? '' : row.path).trim()
        if (host.length === 0 && suffix.length === 0 && path.length === 0) {
          list.push({ field: 'match', code: 'needMatch' })
        } else if (path.length > 0 && toRegExp(path) === undefined) {
          list.push({ field: 'path', code: 'pathInvalid' })
        }
        if (row.protocol === 'custom' && String(row.dataPath === null || row.dataPath === undefined ? '' : row.dataPath).trim().length === 0) {
          list.push({ field: 'dataPath', code: 'dataPathRequired' })
        }
        if (list.length > 0) {
          byKey[row.key] = list
          count += 1
          if (firstKey === null) firstKey = row.key
        }
      }
      return { byKey: byKey, count: count, firstKey: firstKey }
    }

    // ─────────────────────────────────────────────────────────────
    // 组件
    // ─────────────────────────────────────────────────────────────

    function Btn(props) {
      return h(
        'button',
        {
          type: 'button',
          className: 'dgi-btn',
          'data-variant': props.variant || 'ghost',
          'data-block': props.block === true ? 'true' : undefined,
          disabled: props.disabled === true,
          title: props.title,
          'aria-label': props.ariaLabel,
          onClick: props.onClick,
        },
        props.children,
      )
    }

    function Badge(props) {
      return h('span', { className: 'dgi-tag', 'data-kind': props.kind || 'plain', title: props.title }, props.children)
    }

    function Field(props) {
      return h(
        'label',
        { className: 'dgi-field' },
        h('span', { className: 'dgi-label' }, props.label),
        props.children,
        props.hint ? h('span', { className: 'dgi-hint' }, props.hint) : null,
        props.error ? h('span', { className: 'dgi-error', role: 'alert' }, props.error) : null,
      )
    }

    function TextInput(props) {
      return h('input', {
        ref: props.inputRef,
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

    function Select(props) {
      return h(
        'select',
        {
          className: 'dgi-input',
          value: props.value,
          disabled: props.disabled,
          onChange: (event) => props.onChange(event.target.value),
        },
        props.options.map((option) => h('option', { key: option.value, value: option.value }, option.label)),
      )
    }

    function SectionHead(props) {
      return h(
        'div',
        { className: 'dgi-sechead' },
        h(
          'div',
          { className: 'dgi-sechead-row' },
          h('h3', { className: 'dgi-h3' }, props.title),
          props.count ? h('span', { className: 'dgi-count' }, props.count) : null,
          props.right ? h('div', { className: 'dgi-sechead-right' }, props.right) : null,
        ),
        props.sub ? h('p', { className: 'dgi-sub' }, props.sub) : null,
      )
    }

    function StatTile(props) {
      return h(
        'div',
        { className: 'dgi-stat' },
        h('span', { className: 'dgi-stat-num' }, props.value),
        h('span', { className: 'dgi-stat-label' }, props.label),
        props.hint ? h('span', { className: 'dgi-stat-hint' }, props.hint) : null,
      )
    }

    /** when 的三类条件渲染成小 chip（host / suffix / path）。 */
    function MatchChips(props) {
      const when = props.rule && props.rule.when ? props.rule.when : {}
      const chips = []
      if (Array.isArray(when.host)) {
        when.host.forEach((item, index) => {
          chips.push(
            h(
              'span',
              { key: 'h' + index, className: 'dgi-chip' },
              h('span', { className: 'dgi-chip-k' }, 'host'),
              h('code', { className: 'dgi-chip-v' }, String(item)),
            ),
          )
        })
      }
      if (Array.isArray(when.hostSuffix)) {
        when.hostSuffix.forEach((item, index) => {
          chips.push(
            h(
              'span',
              { key: 's' + index, className: 'dgi-chip' },
              h('span', { className: 'dgi-chip-k' }, 'suffix'),
              h('code', { className: 'dgi-chip-v' }, '*' + String(item)),
            ),
          )
        })
      }
      if (typeof when.path === 'string' && when.path.length > 0) {
        chips.push(
          h(
            'span',
            { key: 'p', className: 'dgi-chip' },
            h('span', { className: 'dgi-chip-k' }, 'path'),
            h('code', { className: 'dgi-chip-v' }, when.path),
          ),
        )
      }
      if (chips.length === 0) return h('span', { className: 'dgi-meta' }, '—')
      return chips
    }

    function RuleRow(props) {
      const item = props.item
      const rule = item.rule
      const tr = props.tr
      const warn = ruleWarning(rule)
      const tags = []
      if (item.source === 'custom') tags.push(h(Badge, { key: 'src', kind: 'custom' }, tr('tagCustom')))
      else tags.push(h(Badge, { key: 'src' }, tr('tagBuiltin')))
      if (item.off) tags.push(h(Badge, { key: 'off', kind: 'off' }, tr('tagOff')))
      if (item.fresh) tags.push(h(Badge, { key: 'fresh', kind: 'fresh' }, tr('tagFresh')))
      if (warn !== null && !item.off) tags.push(h(Badge, { key: 'warn', kind: 'warn', title: tr('neverMatchHint') }, tr('tagWarn')))

      const actions = []
      if (item.source === 'custom') {
        actions.push(
          h(Btn, {
            key: 'edit',
            variant: 'quiet',
            disabled: props.saving,
            onClick: () => props.onEdit(item.key),
          }, tr('edit')),
        )
        actions.push(
          h(Btn, {
            key: 'remove',
            variant: 'danger',
            disabled: props.saving,
            onClick: () => props.onRemove(item.key),
            ariaLabel: tr('remove') + ' ' + (item.id || tr('ruleUnnamed')),
          }, tr('remove')),
        )
      } else if (item.off) {
        actions.push(
          h(Btn, {
            key: 'restore',
            variant: 'ghost',
            disabled: props.saving,
            onClick: () => props.onRestore(item.id),
          }, tr('restore')),
        )
      } else {
        actions.push(
          h(Btn, {
            key: 'disable',
            variant: 'danger',
            disabled: props.saving,
            onClick: () => props.onDisable(item.id),
          }, tr('disable')),
        )
      }

      let meta = String(rule.protocol)
      if (item.source === 'custom') {
        const image = rule.custom && Array.isArray(rule.custom.images) ? rule.custom.images[0] : undefined
        if (image && image.dataPath) meta += ' · ' + image.dataPath
      }

      return h(
        'li',
        {
          className: 'dgi-row',
          'data-off': item.off ? 'true' : undefined,
          'data-editing': props.editing ? 'true' : undefined,
          'data-invalid': props.invalid ? 'true' : undefined,
        },
        h(
          'div',
          { className: 'dgi-row-head' },
          h('span', { className: 'dgi-prio', 'data-off': item.off ? 'true' : undefined, title: tr('prioTitle') },
            item.off ? '—' : '#' + item.priority),
          h('span', { className: 'dgi-row-id', title: item.id }, item.id.length > 0 ? item.id : tr('ruleUnnamed')),
          h('span', { className: 'dgi-tags' }, tags),
        ),
        h('div', { className: 'dgi-chips' }, h(MatchChips, { rule: rule })),
        h(
          'div',
          { className: 'dgi-row-foot' },
          h('span', { className: 'dgi-meta', title: meta }, meta),
          h('div', { className: 'dgi-actions' }, actions),
        ),
      )
    }

    function RuleEditor(props) {
      const row = props.row
      const tr = props.tr
      const errors = props.errors || []
      const errFor = (field) => {
        for (const item of errors) {
          if (item.field === field) return tr(item.code)
        }
        return undefined
      }
      const rowLevel = errFor('match')
      const warn = ruleWarning(fromDraft(row))
      return h(
        'div',
        { className: 'dgi-panel' },
        h(
          'div',
          { className: 'dgi-panel-head' },
          h('h3', { className: 'dgi-panel-title' }, tr('editorTitle')),
          row.fresh ? h(Badge, { kind: 'fresh' }, tr('tagFresh')) : null,
        ),
        h('p', { className: 'dgi-sub' }, tr('editorHint')),
        rowLevel ? h('p', { className: 'dgi-error', role: 'alert' }, rowLevel) : null,
        h(
          'div',
          { className: 'dgi-fields' },
          h(
            Field,
            { label: tr('fieldId'), hint: tr('hintId'), error: errFor('id') },
            h(TextInput, {
              inputRef: props.idRef,
              value: row.id,
              mono: true,
              placeholder: 'my-rule',
              disabled: props.saving,
              invalid: errFor('id') !== undefined,
              onChange: (value) => props.onChange(row.key, 'id', value),
            }),
          ),
          h(
            Field,
            { label: tr('fieldProtocol') },
            h(Select, {
              value: row.protocol,
              disabled: props.saving,
              options: PROTOCOLS.map((protocol) => ({ value: protocol, label: protocol })),
              onChange: (value) => props.onChange(row.key, 'protocol', value),
            }),
          ),
          h(
            Field,
            { label: tr('fieldHost'), hint: tr('hintHost'), error: errFor('host') },
            h(TextInput, {
              value: row.host,
              mono: true,
              placeholder: 'api.example.com',
              disabled: props.saving,
              onChange: (value) => props.onChange(row.key, 'host', value),
            }),
          ),
          h(
            Field,
            { label: tr('fieldHostSuffix'), hint: tr('hintSuffix') },
            h(TextInput, {
              value: row.hostSuffix,
              mono: true,
              placeholder: '-aiplatform.googleapis.com',
              disabled: props.saving,
              onChange: (value) => props.onChange(row.key, 'hostSuffix', value),
            }),
          ),
          h(
            Field,
            { label: tr('fieldPath'), hint: tr('hintPath'), error: errFor('path') },
            h(TextInput, {
              value: row.path,
              mono: true,
              placeholder: '/chat/completions$/i',
              disabled: props.saving,
              invalid: errFor('path') !== undefined,
              onChange: (value) => props.onChange(row.key, 'path', value),
            }),
          ),
        ),
        warn !== null ? h('p', { className: 'dgi-error', role: 'status' }, tr('neverMatchHint')) : null,
        row.protocol === 'custom'
          ? h(
            'div',
            { className: 'dgi-fields' },
            h(
              Field,
              { label: tr('fieldDataPath'), hint: tr('hintDataPath'), error: errFor('dataPath') },
              h(TextInput, {
                value: row.dataPath,
                mono: true,
                placeholder: 'candidates[0].content.parts[0].inlineData.data',
                disabled: props.saving,
                invalid: errFor('dataPath') !== undefined,
                onChange: (value) => props.onChange(row.key, 'dataPath', value),
              }),
            ),
            h(
              Field,
              { label: tr('fieldMimePath'), hint: tr('hintMimePath') },
              h(TextInput, {
                value: row.mimePath,
                mono: true,
                placeholder: 'candidates[0].content.parts[0].inlineData.mimeType',
                disabled: props.saving,
                onChange: (value) => props.onChange(row.key, 'mimePath', value),
              }),
            ),
            h(
              Field,
              { label: tr('fieldEncoding'), hint: tr('hintCustomOnly') },
              h(Select, {
                value: row.encoding,
                disabled: props.saving,
                options: [
                  { value: 'default', label: tr('encDefault') },
                  { value: 'base64', label: tr('encBase64') },
                  { value: 'dataUrl', label: tr('encDataUrl') },
                ],
                onChange: (value) => props.onChange(row.key, 'encoding', value),
              }),
            ),
          )
          : h('p', { className: 'dgi-hint' }, tr('hintCustomOnly')),
        h(
          'div',
          { className: 'dgi-panel-foot' },
          h(Btn, { variant: 'danger', disabled: props.saving, onClick: () => props.onRemove(row.key) }, tr('removeThis')),
          h(Btn, { variant: 'ghost', disabled: props.saving, onClick: props.onDone }, tr('done')),
        ),
      )
    }

    // ─────────────────────────────────────────────────────────────
    // 主组件
    // ─────────────────────────────────────────────────────────────

    function GeminiImageSection(props) {
      const locale = props && props.locale
      const [tag, setTag] = useState(() => readLocaleTag(locale))
      const [phase, setPhase] = useState('loading')
      const [errorCode, setErrorCode] = useState('errNet')
      const [errorDetail, setErrorDetail] = useState('')
      const [builtin, setBuiltin] = useState(STATIC_BUILTIN)
      const [rows, setRows] = useState([])
      const [disabledIds, setDisabledIds] = useState([])
      const [baseline, setBaseline] = useState({ rules: [], disabled: [] })
      const [editing, setEditing] = useState(null)
      const [errors, setErrors] = useState({})
      const [saving, setSaving] = useState(false)
      const [notice, setNotice] = useState(null)
      const [trialUrl, setTrialUrl] = useState('')
      const idRef = useRef(null)

      const tr = (key, params) => translate(tag, key, params)

      useEffect(() => {
        const apply = () => setTag(readLocaleTag(locale))
        apply()
        const off = subscribeLocale(locale, apply)
        return () => {
          if (typeof off === 'function') off()
        }
      }, [locale])

      const load = useCallback(async () => {
        setPhase('loading')
        setErrorCode('errNet')
        setErrorDetail('')
        setNotice(null)
        try {
          if (typeof fetch !== 'function') {
            setPhase('error')
            setErrorCode('errNet')
            return
          }
          const response = await fetch(API, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) {
            setPhase('error')
            setErrorCode('errStatus')
            setErrorDetail(String(response.status))
            return
          }
          let payload = null
          try {
            payload = await response.json()
          } catch (error) {
            payload = null
          }
          if (!payload || payload.ok === false) {
            setPhase('error')
            setErrorCode('errShape')
            setErrorDetail(String((payload && (payload.error || payload.note)) || ''))
            return
          }
          const nextBuiltin = Array.isArray(payload.builtin) && payload.builtin.length > 0 ? payload.builtin : STATIC_BUILTIN
          const nextCustom = Array.isArray(payload.custom) ? payload.custom.filter((item) => item !== null && typeof item === 'object') : []
          const fromList = Array.isArray(payload.disabled) ? payload.disabled.filter((id) => typeof id === 'string') : []
          const fromFlag = nextBuiltin.filter((rule) => rule && rule.disabled === true).map((rule) => String(rule.id))
          const nextDisabled = []
          const seen = {}
          for (const id of fromList.concat(fromFlag)) {
            if (seen[id]) continue
            seen[id] = true
            nextDisabled.push(id)
          }
          const nextRows = nextCustom.map(toDraft)
          setBuiltin(nextBuiltin)
          setRows(nextRows)
          setDisabledIds(nextDisabled)
          setBaseline({ rules: nextRows.map(fromDraft), disabled: nextDisabled.slice() })
          setPhase('ready')
          setErrors({})
          setEditing(null)
          setNotice(null)
        } catch (error) {
          setPhase('error')
          setErrorCode('errNet')
          setErrorDetail('')
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      // 打开编辑器时把焦点移到 ID 输入框（同时把编辑区带进视野）。
      useEffect(() => {
        if (editing === null) return
        const node = idRef.current
        if (!node || typeof node.focus !== 'function') return
        try {
          node.focus()
        } catch (error) {
          /* 忽略：focus 失败不影响编辑 */
        }
      }, [editing])

      const dirty = phase === 'ready' && draftSig(rows, disabledIds) !== sigOf(baseline.rules, baseline.disabled)
      const dirtyCount = dirty ? countChanges(rows, disabledIds, baseline) : 0

      const clearNotice = () => setNotice(null)

      const updateRow = useCallback((key, field, value) => {
        setRows((previous) =>
          previous.map((row) => (row.key === key ? Object.assign({}, row, { [field]: value }) : row)),
        )
        setErrors((previous) => {
          if (previous[key] === undefined) return previous
          const next = Object.assign({}, previous)
          delete next[key]
          return next
        })
        setNotice(null)
      }, [])

      const removeRow = useCallback((key) => {
        setRows((previous) => previous.filter((row) => row.key !== key))
        setErrors((previous) => {
          if (previous[key] === undefined) return previous
          const next = Object.assign({}, previous)
          delete next[key]
          return next
        })
        setEditing((current) => (current === key ? null : current))
        setNotice(null)
      }, [])

      const addRow = useCallback(() => {
        const row = blankRow()
        setRows((previous) => previous.concat([row]))
        setEditing(row.key)
        setNotice(null)
      }, [])

      const disableBuiltin = useCallback((id) => {
        setDisabledIds((previous) => (previous.indexOf(id) >= 0 ? previous : previous.concat([id])))
        setNotice(null)
      }, [])

      const restoreBuiltin = useCallback((id) => {
        setDisabledIds((previous) => previous.filter((item) => item !== id))
        setNotice(null)
      }, [])

      const restoreAll = useCallback(() => {
        setDisabledIds([])
        setNotice(null)
      }, [])

      // 撤销：回到最近一次读到的服务端状态，不发网络请求（baseline 就是那份快照）。
      const undoAll = useCallback(() => {
        setRows(baseline.rules.map(toDraft))
        setDisabledIds(baseline.disabled.slice())
        setEditing(null)
        setErrors({})
        setNotice(null)
      }, [baseline])

      const save = useCallback(async () => {
        if (saving) return
        const collected = collectErrors(rows)
        if (collected.count > 0) {
          setErrors(collected.byKey)
          setEditing(collected.firstKey)
          setNotice({ kind: 'error', code: 'fixErrors', n: collected.count })
          return
        }
        setSaving(true)
        setErrors({})
        setNotice(null)
        try {
          const response = await fetch(API, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ providers: rows.map(fromDraft), disabled: disabledIds.slice() }),
          })
          let payload = null
          try {
            payload = await response.json()
          } catch (error) {
            payload = null
          }
          if (!response.ok || !payload || payload.ok === false) {
            const detail = payload && (payload.error || payload.note)
            setNotice({
              kind: 'error',
              code: 'saveFailed',
              detail: String(detail || (response.status ? 'HTTP ' + response.status : '')),
            })
            return
          }
          const savedRows = rows.map((row) => {
            const next = toDraft(fromDraft(row))
            next.key = row.key
            return next
          })
          setRows(savedRows)
          setBaseline({ rules: savedRows.map(fromDraft), disabled: disabledIds.slice() })
          setEditing(null)
          setErrors({})
          setNotice({ kind: 'ok', code: 'savedNote' })
        } catch (error) {
          setNotice({ kind: 'error', code: 'saveFailedNet' })
        } finally {
          setSaving(false)
        }
      }, [disabledIds, rows, saving])

      const sheet = h('style', { key: 'dgi-styles' }, CSS_TEXT)

      if (phase === 'loading') {
        return h(
          'div',
          { className: 'dgi-root' },
          sheet,
          h(
            'header',
            { className: 'dgi-head' },
            h(
              'div',
              { className: 'dgi-head-text' },
              h('h2', null, tr('title')),
              h('p', { className: 'dgi-intro' }, tr('intro')),
            ),
            h('span', { className: 'dgi-pill', 'data-kind': 'loading' },
              h('span', { className: 'dgi-dot' }), tr('stLoading')),
          ),
          h('p', { className: 'dgi-sub', role: 'status' }, tr('loading')),
          h('div', { className: 'dgi-stats' },
            h('div', { className: 'dgi-skel' }),
            h('div', { className: 'dgi-skel' }),
            h('div', { className: 'dgi-skel' }),
            h('div', { className: 'dgi-skel' })),
          h('div', { className: 'dgi-skel dgi-skel-lg' }),
        )
      }

      if (phase === 'error') {
        const message = tr(errorCode, { status: errorDetail || '?' })
        return h(
          'div',
          { className: 'dgi-root' },
          sheet,
          h(
            'header',
            { className: 'dgi-head' },
            h(
              'div',
              { className: 'dgi-head-text' },
              h('h2', null, tr('title')),
              h('p', { className: 'dgi-intro' }, tr('intro')),
            ),
            h('span', { className: 'dgi-pill', 'data-kind': 'error' },
              h('span', { className: 'dgi-dot' }), tr('stError')),
          ),
          h(
            'div',
            { className: 'dgi-errorbox', role: 'alert' },
            h('p', { className: 'dgi-errorbox-title' }, message),
            errorDetail && errorCode === 'errShape'
              ? h('p', { className: 'dgi-errorbox-detail' }, tr('errDetail') + ': ' + errorDetail)
              : null,
            h('div', { className: 'dgi-panel-foot' },
              h(Btn, { variant: 'ghost', onClick: () => load() }, tr('retry'))),
          ),
        )
      }

      const runtime = buildRuntime(rows, builtin, disabledIds)
      const activeCount = runtime.active.length
      const builtinTotal = builtin.length
      const builtinOn = builtinTotal - runtime.off.length

      const statusKey = saving ? 'stSaving' : dirty ? 'stDirty' : notice && notice.kind === 'ok' ? 'stSaved' : 'stClean'
      const statusKind = saving ? 'saving' : dirty ? 'dirty' : notice && notice.kind === 'ok' ? 'saved' : 'clean'

      const header = h(
        'header',
        { className: 'dgi-head' },
        h(
          'div',
          { className: 'dgi-head-text' },
          h('h2', null, tr('title')),
          h('p', { className: 'dgi-intro' }, tr('intro')),
        ),
        h('span', { className: 'dgi-pill', 'data-kind': statusKind },
          h('span', { className: 'dgi-dot', 'data-kind': statusKind }),
          tr(statusKey, { n: dirtyCount })),
      )

      const overview = h(
        'section',
        { className: 'dgi-sec', 'aria-label': tr('ovActive') },
        h(
          'div',
          { className: 'dgi-stats' },
          h(StatTile, { value: String(activeCount), label: tr('ovActive'), hint: tr('ovActiveHint') }),
          h(StatTile, { value: String(rows.length), label: tr('ovCustom'), hint: tr('ovCustomHint') }),
          h(StatTile, { value: builtinOn + ' / ' + builtinTotal, label: tr('ovBuiltin'), hint: tr('ovBuiltinHint') }),
          h(StatTile, { value: String(runtime.off.length), label: tr('ovOff'), hint: tr('ovOffHint') }),
        ),
        h('p', { className: 'dgi-order' }, tr('ovOrder')),
      )

      const listItems = []
      if (rows.length === 0) {
        listItems.push(
          h(
            'li',
            { key: 'empty-custom', className: 'dgi-empty' },
            h('p', { className: 'dgi-empty-title' }, tr('emptyCustom')),
            h('p', { className: 'dgi-empty-hint' }, tr('emptyCustomHint')),
            h(Btn, { variant: 'ghost', disabled: saving, onClick: addRow }, tr('addRule')),
          ),
        )
      }
      for (const item of runtime.active) {
        listItems.push(
          h(RuleRow, {
            key: item.key,
            item: item,
            tr: tr,
            saving: saving,
            editing: editing === item.key,
            invalid: errors[item.key] !== undefined,
            onEdit: (key) => setEditing(key),
            onRemove: removeRow,
            onDisable: disableBuiltin,
            onRestore: restoreBuiltin,
          }),
        )
      }
      if (runtime.off.length > 0) {
        listItems.push(
          h(
            'li',
            { key: 'off-note', className: 'dgi-list-note' },
            h('span', { className: 'dgi-sub' }, tr('offHint', { n: runtime.off.length })),
            h(Btn, { variant: 'quiet', disabled: saving, onClick: restoreAll }, tr('restoreAll')),
          ),
        )
        for (const item of runtime.off) {
          listItems.push(
            h(RuleRow, {
              key: item.key,
              item: item,
              tr: tr,
              saving: saving,
              editing: false,
              invalid: false,
              onEdit: () => {},
              onRemove: () => {},
              onDisable: disableBuiltin,
              onRestore: restoreBuiltin,
            }),
          )
        }
      }

      const rulesSection = h(
        'section',
        { className: 'dgi-sec', 'aria-label': tr('rulesTitle') },
        h(SectionHead, {
          title: tr('rulesTitle'),
          count: tr('rulesCount', { n: activeCount }),
          right: h(Btn, { variant: 'quiet', disabled: saving, onClick: addRow }, '+ ' + tr('addRule')),
        }),
        h('ul', { className: 'dgi-list' }, listItems),
      )

      const editingRow = (() => {
        for (const row of rows) {
          if (row.key === editing) return row
        }
        return undefined
      })()

      const editorCard = editingRow
        ? h(RuleEditor, {
          row: editingRow,
          tr: tr,
          errors: errors[editingRow.key],
          saving: saving,
          idRef: idRef,
          onChange: updateRow,
          onRemove: removeRow,
          onDone: () => setEditing(null),
        })
        : h(
          'div',
          { className: 'dgi-panel' },
          h('h3', { className: 'dgi-panel-title' }, tr('editorTitle')),
          h(
            'div',
            { className: 'dgi-empty dgi-empty-inline' },
            h('p', { className: 'dgi-empty-title' }, tr('editorEmpty')),
            h('p', { className: 'dgi-empty-hint' }, tr('editorEmptyHint')),
          ),
          h(Btn, { variant: 'ghost', block: true, disabled: saving, onClick: addRow }, '+ ' + tr('addRule')),
        )

      const work = h(
        'div',
        { className: 'dgi-work' },
        rulesSection,
        h('aside', { className: 'dgi-side', 'aria-label': tr('editorTitle') }, editorCard),
      )

      // 试算
      const trialRaw = trialUrl.trim()
      let trial = null
      if (trialRaw.length > 0) {
        const parsed = parseUrl(trialRaw)
        if (parsed === undefined) {
          trial = { state: 'bad' }
        } else {
          const results = runtime.active.map((item) => ({ item: item, ev: evaluateRule(item.rule, parsed) }))
          const hits = results.filter((entry) => entry.ev.ok)
          trial = { state: 'ok', parsed: parsed, results: results, hits: hits }
        }
      }

      const trialBody = (() => {
        if (trial === null) return h('p', { className: 'dgi-sub' }, tr('trialEmpty'))
        if (trial.state === 'bad') {
          return h(
            'div',
            { className: 'dgi-errorbox', role: 'alert' },
            h('p', { className: 'dgi-errorbox-title' }, tr('trialBadUrl')),
            h('p', { className: 'dgi-errorbox-detail' }, tr('trialBadUrlHint')),
          )
        }
        const winner = trial.hits.length > 0 ? trial.hits[0].item : null
        const winnerCheck = trial.hits.length > 0 ? trial.hits[0].ev : null
        const head = winner
          ? h(
            'div',
            { className: 'dgi-trial-hit' },
            h(
              'div',
              { className: 'dgi-trial-title' },
              h('span', null, tr('trialHit')),
              h('strong', null, '#' + winner.priority + ' ' + (winner.id || tr('ruleUnnamed'))),
              lsourceTag(winner, tr),
              h(Badge, null, String(winner.rule.protocol || 'custom')),
            ),
            h(
              'div',
              { className: 'dgi-chips' },
              winnerCheck.checks.map((check, index) =>
                h(
                  'span',
                  { key: 'c' + index, className: 'dgi-chk', 'data-ok': check.ok ? 'true' : 'false' },
                  (check.ok ? '✓ ' : '✗ ') + tr(check.kind === 'host' ? 'checkHost' : check.kind === 'suffix' ? 'checkSuffix' : 'checkPath'),
                ),
              ),
              winnerCheck.defined === 0
                ? h('span', { className: 'dgi-chk', 'data-ok': 'false' }, tr('noWhen'))
                : null,
            ),
            h(
              'p',
              { className: 'dgi-trial-note' },
              trial.hits.length > 1 ? tr('trialFirst', { n: trial.hits.length }) : tr('trialOnly'),
            ),
            winner.source === 'custom' && winner.rule.custom && winner.rule.custom.images[0]
              ? h(
                'p',
                { className: 'dgi-trial-note' },
                tr('trialExtract') + ': ' + String(winner.rule.custom.images[0].dataPath || '—'),
              )
              : null,
            dirty ? h('p', { className: 'dgi-trial-note' }, tr('trialDraft')) : null,
          )
          : h(
            'div',
            { className: 'dgi-trial-hit', 'data-state': 'none' },
            h('div', { className: 'dgi-trial-title' }, tr('trialNone')),
            h('p', { className: 'dgi-trial-note' }, tr('trialNoneHint')),
            dirty ? h('p', { className: 'dgi-trial-note' }, tr('trialDraft')) : null,
          )

        const details = h(
          'ul',
          { className: 'dgi-trial-list' },
          trial.results.map((entry) => {
            const ok = entry.ev.ok
            const isWinner = winner !== null && entry.item.key === winner.key
            let why = tr('checkPass')
            if (!ok) {
              if (entry.ev.defined === 0) why = tr('noWhen')
              else {
                for (const check of entry.ev.checks) {
                  if (check.ok) continue
                  why = tr(check.kind === 'host' ? 'checkHost' : check.kind === 'suffix' ? 'checkSuffix' : 'checkPath') + ' ' + tr('checkFail')
                  if (check.invalid) why += ' · ' + tr('badRegex')
                  break
                }
              }
            }
            return h(
              'li',
              { key: entry.item.key, className: 'dgi-trial-row', 'data-hit': isWinner ? 'true' : undefined },
              h('span', { className: 'dgi-chk', 'data-ok': ok ? 'true' : 'false' }, ok ? '✓' : '✗'),
              h('code', { className: 'dgi-trial-id' }, '#' + entry.item.priority + ' ' + (entry.item.id || tr('ruleUnnamed'))),
              h('span', { className: 'dgi-trial-why' }, why),
            )
          }),
          runtime.off.map((item) =>
            h(
              'li',
              { key: item.key, className: 'dgi-trial-row' },
              h('span', { className: 'dgi-chk', 'data-ok': 'off' }, '–'),
              h('code', { className: 'dgi-trial-id' }, item.id),
              h('span', { className: 'dgi-trial-why' }, tr('trialOffNote')),
            ),
          ),
        )

        return h('div', { className: 'dgi-trial-results' },
          head,
          h(SectionHead, { title: tr('trialAll') }),
          details,
        )
      })()

      const trialSection = h(
        'section',
        { className: 'dgi-sec', 'aria-label': tr('trialTitle') },
        h(SectionHead, { title: tr('trialTitle'), sub: tr('trialHint') }),
        h(
          'div',
          { className: 'dgi-panel' },
          h(
            'div',
            { className: 'dgi-trial-input-row' },
            h('label', { className: 'dgi-sr-only', htmlFor: 'dgi-trial-input' }, tr('trialLabel')),
            h('input', {
              id: 'dgi-trial-input',
              type: 'text',
              className: 'dgi-input dgi-trial-input',
              value: trialUrl,
              placeholder: tr('trialPlaceholder'),
              spellCheck: false,
              autoComplete: 'off',
              onChange: (event) => setTrialUrl(event.target.value),
            }),
            trialRaw.length > 0 ? h(Btn, { variant: 'quiet', onClick: () => setTrialUrl('') }, tr('trialClear')) : null,
          ),
          trialBody,
        ),
      )

      const saveDetail = (() => {
        if (notice === null) return null
        if (notice.kind === 'ok') return { kind: 'ok', text: tr(notice.code) }
        const main = notice.code === 'fixErrors' ? tr('fixErrors', { n: notice.n }) : tr(notice.code)
        const detail = notice.detail ? ' · ' + notice.detail : ''
        return { kind: 'error', text: main + detail }
      })()

      const savebar = h(
        'div',
        { className: 'dgi-savebar' },
        h(
          'div',
          { className: 'dgi-save-status' },
          h('span', { className: 'dgi-dot', 'data-kind': dirty ? 'dirty' : saveDetail && saveDetail.kind === 'error' ? 'error' : 'clean' }),
          h(
            'div',
            { className: 'dgi-save-text' },
            h('p', { className: 'dgi-save-title' }, dirty ? tr('dirty', { n: dirtyCount }) : tr('clean')),
            saveDetail ? h('p', { className: 'dgi-save-detail', 'data-kind': saveDetail.kind, role: saveDetail.kind === 'error' ? 'alert' : 'status' }, saveDetail.text) : null,
          ),
        ),
        h(
          'div',
          { className: 'dgi-save-actions' },
          h(Btn, { variant: 'ghost', disabled: saving || !dirty, onClick: undoAll }, tr('undo')),
          h(Btn, { variant: 'primary', disabled: saving || !dirty, onClick: () => { save() } },
            saving ? tr('saving') : tr('save')),
        ),
      )

      return h('div', { className: 'dgi-root' }, sheet, header, overview, work, trialSection, savebar)
    }

    function lsourceTag(item, tr) {
      return item.source === 'custom' ? h(Badge, { kind: 'custom' }, tr('tagCustom')) : h(Badge, null, tr('tagBuiltin'))
    }

    // ─────────────────────────────────────────────────────────────
    // 侧边栏生图小会话（v0.3.0）：独立状态（模型 / 提示 / 图片 / 消息流），不写主对话。
    // 服务端数据：GET/POST /generations、DELETE /generations/{id}、GET /result-image。
    // ─────────────────────────────────────────────────────────────
    const TAB_KIND = 'dsh-gemini-image'
    const API_GENERATIONS = '/plugins/dsh-gemini-image/generations'
    const API_GENERATE_CONFIG = '/plugins/dsh-gemini-image/generate-config'
    const API_RESULT_IMAGE = '/plugins/dsh-gemini-image/result-image'
    const API_SESSION_IMAGES = '/plugins/dsh-gemini-image/session-images'
    const SIDE_IMAGE_MIMES = { 'image/jpeg': true, 'image/png': true, 'image/webp': true }
    const SIDE_STORAGE_KEY = 'dsh-gemini-image.v030.selection'
    const TAB_OPEN_KEY = 'dsh-gemini-image.v030.tabOpen'
    /** 服务端错误码 → 本地化文案键（服务端 error 文本只作诊断 title，不直接显示）。 */
    const SIDE_ERROR_KEYS = {
      generate_failed: 'sideSendFailedGeneric',
      internal_error: 'sideErrInternal',
      aborted: 'sideErrCancelled',
      too_large: 'sideErrTooLarge',
      unknown_provider: 'sideErrUnknownProvider',
      unsupported_provider: 'sideErrUnsupportedProvider',
      invalid_base_url: 'sideErrInvalidBaseUrl',
      missing_credential: 'sideErrMissingCredential',
      redirect_blocked: 'sideErrRedirectBlocked',
      upstream_error: 'sideErrUpstreamError',
      upstream_too_large: 'sideErrUpstreamTooLarge',
      bad_upstream_json: 'sideErrBadUpstreamJson',
      timeout: 'sideErrTimeout',
      invalid_generate_input: 'sideErrInvalidInput',
      unknown_session: 'sideErrUnknownSession',
      bad_request: 'sideErrBadRequest',
      bad_json: 'sideErrBadJson',
      body_too_large: 'sideErrBodyTooLarge',
      unsupported_media_type: 'sideErrUnsupportedMediaType',
      not_found: 'sideErrNotFound',
      method_not_allowed: 'sideErrMethodNotAllowed',
      auth_unavailable: 'sideErrAuthUnavailable',
      forbidden: 'sideErrForbidden',
      cancelled: 'sideErrCancelled',
      id_conflict: 'sideErrIdConflict',
    }

    function sideErrorKey(code) {
      return typeof code === 'string' && Object.prototype.hasOwnProperty.call(SIDE_ERROR_KEYS, code)
        ? SIDE_ERROR_KEYS[code]
        : ''
    }

    /** generate-config 的能力信息：providerId → { imageCapable, hasKey, models }。 */
    function modelCapability(capabilities, providerId) {
      return capabilities && typeof capabilities === 'object' && Object.prototype.hasOwnProperty.call(capabilities, providerId)
        ? capabilities[providerId]
        : undefined
    }

    function isImageModel(capabilities, providerId) {
      const cap = modelCapability(capabilities, providerId)
      return !!(cap && cap.imageCapable === true)
    }

    /** 客户端先生成记录 id（服务端接受该 id，取消时才能定位到进行中的生成）。 */
    function makeClientRecordId() {
      const stamp = Date.now().toString(36)
      const bytes = new Uint8Array(3)
      if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes)
      else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
      let hex = ''
      for (const byte of bytes) hex += byte.toString(16).padStart(2, '0')
      return 'gen-' + stamp + '-' + hex
    }

    function normalizeImageMime(value) {
      const mime = String(value === null || value === undefined ? '' : value).toLowerCase()
      if (mime === 'image/jpg') return 'image/jpeg'
      return SIDE_IMAGE_MIMES[mime] ? mime : ''
    }

    function bytesToBase64(bytes) {
      let binary = ''
      const chunkSize = 0x8000
      for (let index = 0; index < bytes.length; index += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunkSize))
      }
      return btoa(binary)
    }

    function readFileAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result === null || reader.result === undefined ? '' : reader.result))
        reader.onerror = () => reject(new Error('read failed'))
        reader.readAsDataURL(file)
      })
    }

    /** 用户消息里的图片附件（去重、按出现顺序）。 */
    function collectSessionImages(chat) {
      const out = []
      const seen = {}
      let nodes = []
      try {
        const raw = chat && chat.nodes
        if (raw && typeof raw.values === 'function') nodes = Array.from(raw.values())
        else if (Array.isArray(raw)) nodes = raw
      } catch (error) {
        nodes = []
      }
      for (const node of nodes) {
        const data = node && node.data ? node.data : node
        const role = String((node && node.kind) || (data && data.role) || '')
        if (role !== 'user') continue
        const content = data && data.content
        if (!Array.isArray(content)) continue
        for (const block of content) {
          if (!block || block.type !== 'image' || !block.attachment) continue
          const attachment = block.attachment
          const id = typeof attachment.attachmentId === 'string' ? attachment.attachmentId : ''
          if (id === '' || seen[id]) continue
          seen[id] = true
          out.push({
            attachmentId: id,
            mediaType: normalizeImageMime(attachment.mediaType),
            bytes: Number(attachment.bytes) || 0,
            name: String(attachment.name || ''),
            raw: attachment,
          })
        }
      }
      return out
    }

    /** 合并「当前聊天窗口」与「完整会话日志」里的用户图片，按 attachmentId 去重。 */
    function mergeSessionImages(windowImages, historyImages) {
      const out = []
      const seen = {}
      for (const item of [...(Array.isArray(windowImages) ? windowImages : []), ...(Array.isArray(historyImages) ? historyImages : [])]) {
        if (!item || typeof item.attachmentId !== 'string' || item.attachmentId === '' || seen[item.attachmentId]) continue
        seen[item.attachmentId] = true
        out.push(item)
      }
      return out
    }

    /** 模型目录快照 → 平铺选项。 */
    function flattenModelGroups(snapshot) {
      const out = []
      const groups = snapshot && Array.isArray(snapshot.groups) ? snapshot.groups : []
      for (const group of groups) {
        const providerId = String(group && group.id ? group.id : '')
        const providerName = String(group && group.name ? group.name : providerId)
        const models = group && Array.isArray(group.models) ? group.models : []
        for (const model of models) {
          if (!model || typeof model.id !== 'string' || model.id === '') continue
          out.push({ key: providerId + '::' + model.id, provider: providerId, providerName: providerName, model: model })
        }
      }
      return out
    }

    function imageModelScore(item) {
      const text = String(item.model.id || '') + ' ' + String(item.model.name || '')
      return /image|nano-banana|banana|imagen/i.test(text) ? 0 : 1
    }

    /** 优先选可生图且已有凭据的模型；名字/id 像生图模型的排前面。 */
    function pickImageModelKey(list, capabilities) {
      let pool = list.filter((item) => {
        const cap = modelCapability(capabilities, item.provider)
        return cap && cap.imageCapable === true && cap.hasKey === true
      })
      if (pool.length === 0) {
        pool = list.filter((item) => {
          const cap = modelCapability(capabilities, item.provider)
          return cap && cap.imageCapable === true
        })
      }
      if (pool.length === 0) return ''
      let best = pool[0]
      let bestScore = imageModelScore(best)
      for (const item of pool.slice(1)) {
        const score = imageModelScore(item)
        if (score < bestScore) {
          best = item
          bestScore = score
        }
      }
      return best.key
    }

    /** 默认选择：上次（生图可用的）→ 可生图模型 → 上次（任意）→ 当前会话模型 → 目录第一项。 */
    function pickDefaultModelKey(list, current, capabilities) {
      const hasCaps = capabilities && typeof capabilities === 'object' && Object.keys(capabilities).length > 0
      const saved = loadSavedSelection()
      if (saved) {
        const hit = list.find((item) => item.provider === saved.provider && item.model.id === saved.model)
        if (hit && (!hasCaps || isImageModel(capabilities, hit.provider))) return hit.key
      }
      const imageKey = pickImageModelKey(list, capabilities)
      if (imageKey) return imageKey
      if (saved) {
        const hit = list.find((item) => item.provider === saved.provider && item.model.id === saved.model)
        if (hit) return hit.key
      }
      if (current) {
        const currentModelId =
          typeof current.model === 'string'
            ? current.model
            : current.model && typeof current.model.id === 'string'
              ? current.model.id
              : ''
        const hit = list.find((item) => item.provider === current.provider && item.model.id === currentModelId)
        if (hit) return hit.key
      }
      return list.length > 0 ? list[0].key : ''
    }

    function loadSavedSelection() {
      try {
        const raw = window.localStorage.getItem(SIDE_STORAGE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed.provider === 'string' && typeof parsed.model === 'string') {
          return { provider: parsed.provider, model: parsed.model, effort: typeof parsed.effort === 'string' ? parsed.effort : '' }
        }
      } catch (error) {
        /* 忽略损坏的本地值 */
      }
      return null
    }

    function saveSelection(selection) {
      try {
        window.localStorage.setItem(SIDE_STORAGE_KEY, JSON.stringify(selection))
      } catch (error) {
        /* 忽略 */
      }
    }

    /** 生图请求的图片输入：读会话附件字节（不缓存，不写主对话）。 */
    async function readAttachmentBytes(ctx, sessionId, attachment) {
      const ui = ctx && typeof ctx.get === 'function' ? ctx.get('uiConversation') : undefined
      const sessions = ui && ui.sessions
      const binding = sessions && typeof sessions.binding === 'function' ? sessions.binding(sessionId) : undefined
      const session = binding && binding.session
      if (!session || typeof session.readAttachment !== 'function') throw new Error('attachment service unavailable')
      const res = await session.readAttachment(attachment)
      const value = res && res.value
      if (!res || res.ok !== true || !value || !value.data) throw new Error('attachment read failed')
      const bytes = value.data instanceof Uint8Array ? value.data : new Uint8Array(value.data)
      const mimeType = normalizeImageMime((value.attachment && value.attachment.mediaType) || attachment.mediaType)
      return { data: bytesToBase64(bytes), mimeType: mimeType, bytes: bytes.length }
    }

    /** 结果图作为下一轮输入时读取字节（GET /result-image，同源）。 */
    async function readResultImageBytes(sessionId, file) {
      const url =
        API_RESULT_IMAGE +
        '?sessionId=' + encodeURIComponent(sessionId) +
        '&file=' + encodeURIComponent(file)
      const res = await fetch(url, { credentials: 'same-origin' })
      if (!res || !res.ok) throw new Error('result image read failed')
      const blob = await res.blob()
      const dataUrl = await readFileAsDataUrl(blob)
      const comma = dataUrl.indexOf(',')
      const mimeType = normalizeImageMime(blob && blob.type)
      if (comma < 0 || !mimeType) throw new Error('result image read failed')
      return { mimeType: mimeType, data: dataUrl.slice(comma + 1) }
    }

    function formatClock(value) {
      try {
        const date = new Date(value)
        if (!Number.isFinite(date.getTime())) return ''
        const pad = (n) => (n < 10 ? '0' + n : String(n))
        return pad(date.getHours()) + ':' + pad(date.getMinutes())
      } catch (error) {
        return ''
      }
    }

    function labelOf(tag, key) {
      const dict = pickDict(tag)
      if (Object.prototype.hasOwnProperty.call(dict, key) || Object.prototype.hasOwnProperty.call(DICT.zh, key)) {
        return translate(tag, key)
      }
      return String(key)
    }

    function SideRecordCard(props) {
      const record = props.record && typeof props.record === 'object' ? props.record : {}
      const tr = props.tr
      const sessionId = props.sessionId
      const images = Array.isArray(record.images) ? record.images : []
      const failed = record.status === 'error'
      const meta = [record.provider, record.model]
        .filter((item) => typeof item === 'string' && item !== '')
        .join(' · ')
      return h(
        'article',
        { className: 'dgi-side-turn' },
        typeof record.prompt === 'string' && record.prompt !== ''
          ? h('div', { className: 'dgi-side-user' }, h('div', { className: 'dgi-side-bubble' }, record.prompt))
          : null,
        h(
          'div',
          { className: 'dgi-side-result' },
          typeof record.text === 'string' && record.text !== '' ? h('div', { className: 'dgi-side-text' }, record.text) : null,
          images.length > 0
            ? h(
                'div',
                { className: 'dgi-side-images' },
                images.map((image) =>
                  h(
                    'div',
                    { key: String(image.file), className: 'dgi-side-imagebox' },
                    h('img', {
                      className: 'dgi-side-img',
                      src:
                        API_RESULT_IMAGE +
                        '?sessionId=' +
                        encodeURIComponent(sessionId) +
                        '&file=' +
                        encodeURIComponent(String(image.file)),
                      alt: String(image.file || 'generated image'),
                      loading: 'lazy',
                    }),
                    typeof props.onUseImage === 'function' || typeof props.onDelete === 'function'
                      ? h(
                          'div',
                          { className: 'dgi-side-image-actions' },
                          typeof props.onUseImage === 'function'
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'dgi-side-link',
                                  onClick: () => {
                                    props.onUseImage(image)
                                  },
                                },
                                tr('sideUseAsInput'),
                              )
                            : null,
                        )
                      : null,
                  ),
                ),
              )
            : null,
          failed
            ? h(
                'div',
                {
                  className: 'dgi-side-err',
                  title: record.error && typeof record.error.message === 'string' ? record.error.message : undefined,
                },
                tr(sideErrorKey(record.error && record.error.code) || 'sideSendFailedGeneric'),
              )
            : null,
          h(
            'div',
            { className: 'dgi-side-meta' },
            h('span', null, meta),
            h('span', null, formatClock(record.createdAt)),
            typeof props.onDelete === 'function'
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'dgi-side-link',
                    onClick: () => {
                      props.onDelete(record.id)
                    },
                  },
                  tr('sideDelete'),
                )
              : null,
          ),
        ),
      )
    }
    function ImageSideTab(props) {
      const ctx = props && props.hostCtx
      const sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : ''
      const locale = (props && props.locale) || (ctx && ctx.locale)
      const [tag, setTag] = useState(() => readLocaleTag(locale))
      const tr = (key, params) => translate(tag, key, params)
      useSharedSheet()

      const [options, setOptions] = useState([])
      const [selectedKey, setSelectedKey] = useState('')
      const [effort, setEffort] = useState('')
      const [records, setRecords] = useState([])
      const [loading, setLoading] = useState(true)
      const [loadFailed, setLoadFailed] = useState(false)
      const [prompt, setPrompt] = useState('')
      const [picked, setPicked] = useState([])
      const [showAttachments, setShowAttachments] = useState(false)
      const [previews, setPreviews] = useState({})
      const [historyImages, setHistoryImages] = useState([])
      const [hoveredAttachment, setHoveredAttachment] = useState('')
      const [sending, setSending] = useState(false)
      const [sendError, setSendError] = useState('')
      const [sendErrorDetail, setSendErrorDetail] = useState('')
      const [notice, setNotice] = useState('')
      const [capabilities, setCapabilities] = useState({})
      const [configLoaded, setConfigLoaded] = useState(false)
      const seqRef = useRef(1)
      const pendingRef = useRef(null)
      const sessionRef = useRef(sessionId)
      sessionRef.current = sessionId
      const previousSessionRef = useRef(sessionId)
      const autoSelectedRef = useRef(true)
      const selectedKeyRef = useRef('')
      selectedKeyRef.current = selectedKey
      const capabilitiesRef = useRef({})
      const configLoadedRef = useRef(false)

      const chat = typeof props.useChat === 'function' ? props.useChat((snapshot) => snapshot) : undefined
      const windowImages = collectSessionImages(chat)
      const sessionImages = mergeSessionImages(windowImages, historyImages)
      const sessionImageKey = sessionImages.map((item) => item.attachmentId).join(',')

      useEffect(() => {
        const applyTag = () => setTag(readLocaleTag(locale))
        applyTag()
        const off = subscribeLocale(locale, applyTag)
        return () => {
          if (typeof off === 'function') off()
        }
      }, [locale])

      // O1：记住生图 tab 当前是否激活；刷新后 registerSidebar 据此自动重新选中。
      useEffect(() => {
        try {
          window.localStorage.setItem(TAB_OPEN_KEY, '1')
        } catch (error) {
          /* 忽略 */
        }
        return () => {
          try {
            window.localStorage.removeItem(TAB_OPEN_KEY)
          } catch (error) {
            /* 忽略 */
          }
        }
      }, [])

      // 模型目录：只读快照 + 订阅，选择存独立状态（localStorage），不调 directory.select。
      useEffect(() => {
        if (!sessionId || !ctx || typeof ctx.get !== 'function') return undefined
        let off
        let timer
        let tries = 0
        let stopped = false
        const attach = () => {
          if (stopped) return
          try {
            const directories = ctx.get('modelDirectories')
            const directory =
              directories && typeof directories.directoryFor === 'function' ? directories.directoryFor(sessionId) : undefined
            const store = directory && directory.store
            if (!store || typeof store.getSnapshot !== 'function') {
              tries += 1
              if (tries < 40) timer = setTimeout(attach, 300)
              return
            }
            const apply = () => {
              const snapshot = store.getSnapshot()
              const list = flattenModelGroups(snapshot)
              setOptions(list)
              setSelectedKey((previous) => {
                if (previous && list.some((item) => item.key === previous)) return previous
                const key = pickDefaultModelKey(list, snapshot && snapshot.current, capabilitiesRef.current)
                autoSelectedRef.current = true
                selectedKeyRef.current = key
                return key
              })
            }
            apply()
            if (typeof store.subscribe === 'function') off = store.subscribe(apply)
          } catch (error) {
            tries += 1
            if (tries < 40) timer = setTimeout(attach, 300)
          }
        }
        attach()
        return () => {
          stopped = true
          if (typeof off === 'function') off()
          if (timer) clearTimeout(timer)
        }
      }, [sessionId])

      useEffect(() => {
        let cancelled = false
        fetch(API_GENERATE_CONFIG, { credentials: 'same-origin' })
          .then((res) => res.json().catch(() => null))
          .then((body) => {
            if (cancelled) return
            if (!body || !Array.isArray(body.providers)) return
            const map = {}
            for (const item of body.providers) {
              if (!item || typeof item.id !== 'string') continue
              map[item.id] = {
                imageCapable: item.imageCapable === true,
                hasKey: item.hasKey === true,
                models: Array.isArray(item.models) ? item.models : [],
              }
            }
            capabilitiesRef.current = map
            configLoadedRef.current = true
            setCapabilities(map)
            setConfigLoaded(true)
          })
          .catch(() => {
            /* 能力信息拿不到时退回服务端判断 + 错误码本地化 */
          })
        return () => {
          cancelled = true
        }
      }, [])

      useEffect(() => {
        capabilitiesRef.current = capabilities
        if (!configLoaded || !autoSelectedRef.current) return
        const current = options.find((item) => item.key === selectedKeyRef.current)
        if (current && isImageModel(capabilities, current.provider)) return
        const nextKey = pickImageModelKey(options, capabilities)
        if (nextKey && nextKey !== selectedKeyRef.current) {
          selectedKeyRef.current = nextKey
          autoSelectedRef.current = true
          setSelectedKey(nextKey)
        }
      }, [capabilities, configLoaded, options])

      const selected = options.find((item) => item.key === selectedKey)
      const effortOptions =
        selected && selected.model.reasoning && Array.isArray(selected.model.reasoning.efforts)
          ? selected.model.reasoning.efforts
          : []

      useEffect(() => {
        if (!selected) return
        const saved = loadSavedSelection()
        let next = ''
        if (
          saved &&
          saved.provider === selected.provider &&
          saved.model === selected.model.id &&
          typeof saved.effort === 'string'
        ) {
          next = saved.effort
        } else if (selected.model.reasoning && typeof selected.model.reasoning.defaultEffort === 'string') {
          next = selected.model.reasoning.defaultEffort
        }
        const list = selected.model.reasoning && Array.isArray(selected.model.reasoning.efforts) ? selected.model.reasoning.efforts : []
        if (list.length > 0 && !list.some((item) => item.id === next)) next = list[0].id
        setEffort(list.length > 0 ? next : '')
      }, [selectedKey, options])

      const loadRecords = useCallback(async () => {
        if (!sessionId) {
          setRecords([])
          setLoading(false)
          return
        }
        setLoading(true)
        setLoadFailed(false)
        try {
          const res = await fetch(API_GENERATIONS + '?sessionId=' + encodeURIComponent(sessionId), {
            credentials: 'same-origin',
          })
          const body = await res.json().catch(() => null)
          if (res.ok && body && body.ok === true && Array.isArray(body.records)) {
            setRecords(body.records)
          } else {
            setLoadFailed(true)
          }
        } catch (error) {
          setLoadFailed(true)
        }
        setLoading(false)
      }, [sessionId])

      useEffect(() => {
        loadRecords()
      }, [loadRecords])

      useEffect(() => {
        const previousSession = previousSessionRef.current
        previousSessionRef.current = sessionId
        const pending = pendingRef.current
        if (pending && previousSession !== sessionId) {
          pending.cancelled = true
          pendingRef.current = null
          try {
            void fetch(
              API_GENERATIONS + '/' + encodeURIComponent(pending.id) + '?sessionId=' + encodeURIComponent(previousSession),
              {
                method: 'DELETE',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: '{}',
              },
            ).catch(() => {})
          } catch (error) {
            /* 忽略：本地 abort 兜底 */
          }
          try {
            if (pending.controller) pending.controller.abort()
          } catch (error) {
            /* 忽略 */
          }
        }
        setSending(false)
        setRecords([])
        setPicked([])
        setPrompt('')
        setSendError('')
        setSendErrorDetail('')
        setNotice('')
        setShowAttachments(false)
      }, [sessionId])

      // 完整会话的用户图片：chat snapshot 只含最近加载窗口，更早的图从会话日志补。
      useEffect(() => {
        if (!sessionId) {
          setHistoryImages([])
          return undefined
        }
        let cancelled = false
        fetch(API_SESSION_IMAGES + '?sessionId=' + encodeURIComponent(sessionId), { credentials: 'same-origin' })
          .then((res) => (res && res.ok ? res.json() : null))
          .then((json) => {
            if (cancelled || !json || json.ok !== true || !Array.isArray(json.images)) return
            const list = []
            const seen = {}
            for (const attachment of json.images) {
              const id = attachment && typeof attachment.attachmentId === 'string' ? attachment.attachmentId : ''
              if (id === '' || seen[id]) continue
              seen[id] = true
              list.push({
                attachmentId: id,
                mediaType: normalizeImageMime(attachment.mediaType),
                bytes: Number(attachment.bytes) || 0,
                name: String(attachment.name || ''),
                raw: attachment,
              })
            }
            if (!cancelled) setHistoryImages(list)
          })
          .catch(() => {})
        return () => {
          cancelled = true
        }
      }, [sessionId])

      // 会话图片附件预览（blob URL 由 uiConversation 管理）。
      useEffect(() => {
        if (!sessionId || sessionImages.length === 0) {
          setPreviews({})
          return undefined
        }
        let cancelled = false
        let ui
        try {
          ui = ctx && typeof ctx.get === 'function' ? ctx.get('uiConversation') : undefined
        } catch (error) {
          ui = undefined
        }
        if (!ui || typeof ui.imageUrl !== 'function') return undefined
        const list = sessionImages
        ;(async () => {
          const next = {}
          for (const info of list) {
            try {
              const url = await ui.imageUrl(sessionId, info.raw)
              if (typeof url === 'string' && url !== '') next[info.attachmentId] = url
            } catch (error) {
              /* 没有预览也能勾选 */
            }
          }
          if (!cancelled) setPreviews(next)
        })()
        return () => {
          cancelled = true
        }
      }, [sessionId, sessionImageKey])

      const onSelectModel = (event) => {
        const next = event && event.target ? String(event.target.value) : ''
        autoSelectedRef.current = false
        selectedKeyRef.current = next
        setSelectedKey(next)
        const hit = options.find((item) => item.key === next)
        if (hit) saveSelection({ provider: hit.provider, model: hit.model.id, effort: effort })
      }

      const onSelectEffort = (event) => {
        const next = event && event.target ? String(event.target.value) : ''
        setEffort(next)
        if (selected) saveSelection({ provider: selected.provider, model: selected.model.id, effort: next })
      }

      const toggleAttachment = (info) => {
        setNotice('')
        if (picked.some((item) => item.kind === 'attachment' && item.attachmentId === info.attachmentId)) {
          setPicked(picked.filter((item) => !(item.kind === 'attachment' && item.attachmentId === info.attachmentId)))
          return
        }
        if (!info.mediaType) {
          setNotice('sideBadType')
          return
        }
        seqRef.current += 1
        setPicked(
          picked.concat([
            {
              key: 'att-' + seqRef.current,
              kind: 'attachment',
              attachmentId: info.attachmentId,
              mediaType: info.mediaType,
              raw: info.raw,
              name: info.name,
            },
          ]),
        )
      }

      const removePicked = (key) => {
        setPicked(picked.filter((item) => item.key !== key))
      }

      const addLocalFiles = useCallback(
        async (fileList) => {
          const files = Array.from(fileList || [])
          if (files.length === 0) return
          setNotice('')
          const appended = []
          for (const file of files) {
            const mimeType = normalizeImageMime(file && file.type)
            if (!mimeType) {
              setNotice('sideBadType')
              continue
            }
            try {
              const dataUrl = await readFileAsDataUrl(file)
              const comma = dataUrl.indexOf(',')
              if (comma < 0) {
                setNotice('sideImageReadFailed')
                continue
              }
              seqRef.current += 1
              appended.push({
                key: 'local-' + seqRef.current,
                kind: 'local',
                mimeType: mimeType,
                data: dataUrl.slice(comma + 1),
                preview: dataUrl,
                name: String(file.name || 'image'),
              })
            } catch (error) {
              setNotice('sideImageReadFailed')
            }
          }
          if (appended.length > 0) setPicked((previous) => previous.concat(appended))
        },
        [picked],
      )

      const onPaste = (event) => {
        const files = event && event.clipboardData && event.clipboardData.files ? Array.from(event.clipboardData.files) : []
        if (files.length === 0) return
        event.preventDefault()
        addLocalFiles(files)
      }

      const onDrop = (event) => {
        if (!event) return
        event.preventDefault()
        const files = event.dataTransfer && event.dataTransfer.files ? event.dataTransfer.files : []
        if (files.length > 0) addLocalFiles(files)
      }

      const onDragOver = (event) => {
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
      }

      const send = useCallback(async () => {
        if (sending) return
        const text = prompt.trim()
        if (text === '' || !sessionId) return
        const sendSession = sessionId
        const target = options.find((item) => item.key === selectedKey)
        if (!target) {
          setSendError('sideNoModel')
          return
        }
        if (configLoadedRef.current) {
          const cap = modelCapability(capabilitiesRef.current, target.provider)
          if (!cap || cap.imageCapable !== true) {
            setSendError('sideNoImageModel')
            setSendErrorDetail('')
            return
          }
          if (cap.hasKey !== true) {
            setSendError('sideNoCredential')
            setSendErrorDetail('')
            return
          }
        }
        const clientId = makeClientRecordId()
        const controller = typeof AbortController === 'function' ? new AbortController() : undefined
        const pending = { id: clientId, controller: controller, cancelled: false }
        pendingRef.current = pending
        setSending(true)
        setSendError('')
        setSendErrorDetail('')
        setNotice('')
        try {
          const images = []
          for (const item of picked) {
            if (item.kind === 'local') {
              images.push({ mimeType: item.mimeType, data: item.data })
              continue
            }
            if (item.kind === 'result') {
              const resultImage = await readResultImageBytes(sendSession, item.file)
              images.push({ mimeType: resultImage.mimeType, data: resultImage.data })
              continue
            }
            const read = await readAttachmentBytes(ctx, sendSession, item.raw)
            const mimeType = normalizeImageMime(read.mimeType || item.mediaType)
            if (!mimeType) throw new Error('attachment read failed')
            images.push({ mimeType: mimeType, data: read.data })
          }
          const res = await fetch(API_GENERATIONS, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              id: clientId,
              sessionId: sendSession,
              provider: target.provider,
              model: target.model.id,
              prompt: text,
              images: images,
            }),
            signal: controller ? controller.signal : undefined,
          })
          const body = await res.json().catch(() => null)
          if (sessionRef.current !== sendSession) return
          const record = body && body.record && typeof body.record === 'object' ? body.record : undefined
          if (record) {
            setRecords((previous) => previous.filter((item) => item.id !== record.id).concat([record]))
          }
          if (res.ok && body && body.ok === true && record) {
            setPrompt('')
            setPicked([])
            setShowAttachments(false)
          } else if (!(body && body.code === 'cancelled')) {
            setSendError(sideErrorKey(body && body.code) || 'sideSendFailedGeneric')
            setSendErrorDetail(body && typeof body.error === 'string' ? body.error : '')
          }
        } catch (error) {
          if (sessionRef.current !== sendSession) {
            /* 会话已切换：忽略旧会话的结果。 */
          } else if (pending.cancelled) {
            /* 已请求取消：本轮不额外报错，刷新记录带出「生成已取消」。 */
            void loadRecords()
          } else if (
            error &&
            typeof error.message === 'string' &&
            (error.message === 'attachment service unavailable' ||
              error.message === 'attachment read failed' ||
              error.message === 'unsupported image type')
          ) {
            setSendError('sideAttachmentReadFailed')
          } else if (error && typeof error.message === 'string' && error.message === 'result image read failed') {
            setSendError('sideImageReadFailed')
          } else {
            setSendError('sideSendFailedGeneric')
          }
        } finally {
          if (pendingRef.current === pending) pendingRef.current = null
          if (sessionRef.current === sendSession) setSending(false)
        }
      }, [sending, prompt, picked, options, selectedKey, sessionId, ctx, loadRecords])

      const cancel = useCallback(async () => {
        const pending = pendingRef.current
        if (!pending) return
        pending.cancelled = true
        try {
          const res = await fetch(
            API_GENERATIONS + '/' + encodeURIComponent(pending.id) + '?sessionId=' + encodeURIComponent(sessionId),
            {
              method: 'DELETE',
              credentials: 'same-origin',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            },
          )
          if (res && res.ok) return
        } catch (error) {
          /* 落到本地 abort 兜底 */
        }
        try {
          if (pending.controller) pending.controller.abort()
        } catch (error) {
          /* 忽略 */
        }
      }, [sessionId])

      if (!sessionId) {
        return h(
          'div',
          { className: 'dgi-side' },
          h(
            'div',
            { className: 'dgi-side-flow' },
            h(
              'div',
              { className: 'dgi-side-empty' },
              h('div', { className: 'dgi-side-empty-icon' }, '✦'),
              h('div', { className: 'dgi-side-empty-title' }, tr('sideNoSession')),
            ),
          ),
        )
      }

      const timeline = h(
        'div',
        { className: 'dgi-side-flow' },
        loading ? h('div', { className: 'dgi-side-hint' }, tr('sideLoading')) : null,
        !loading && loadFailed
          ? h(
              'div',
              { className: 'dgi-side-hint dgi-side-warn' },
              tr('sideLoadFailed'),
              ' ',
              h(
                'button',
                {
                  type: 'button',
                  className: 'dgi-side-link',
                  onClick: () => {
                    loadRecords()
                  },
                },
                tr('sideRetry'),
              ),
            )
          : null,
        !loading && !loadFailed && records.length === 0
          ? h(
              'div',
              { className: 'dgi-side-empty' },
              h('div', { className: 'dgi-side-empty-icon' }, '✦'),
              h('div', { className: 'dgi-side-empty-title' }, tr('sideEmpty')),
              h('div', { className: 'dgi-side-empty-hint' }, tr('sideEmptyHint')),
            )
          : null,
        records.map((record) =>
          h(SideRecordCard, {
            key: record.id,
            record: record,
            tr: tr,
            sessionId: sessionId,
            onUseImage: (image) => {
              if (!image || typeof image.file !== 'string' || image.file === '') return
              const file = image.file
              setPicked((previous) => {
                if (previous.some((item) => item.kind === 'result' && item.file === file)) return previous
                seqRef.current += 1
                return previous.concat([
                  {
                    key: 'result-' + seqRef.current,
                    kind: 'result',
                    file: file,
                    mimeType: image.mimeType,
                    preview:
                      API_RESULT_IMAGE +
                      '?sessionId=' +
                      encodeURIComponent(sessionId) +
                      '&file=' +
                      encodeURIComponent(file),
                    name: file,
                  },
                ])
              })
            },
            onDelete: (id) => {
              ;(async () => {
                try {
                  const res = await fetch(
                    API_GENERATIONS + '/' + encodeURIComponent(id) + '?sessionId=' + encodeURIComponent(sessionId),
                    {
                      method: 'DELETE',
                      credentials: 'same-origin',
                      headers: { 'content-type': 'application/json' },
                      body: '{}',
                    },
                  )
                  if (res.ok) setRecords((previous) => previous.filter((item) => item.id !== id))
                } catch (error) {
                  /* 保留记录，下次刷新再对齐 */
                }
              })()
            },
          }),
        ),
        sending ? h('div', { className: 'dgi-side-wait' }, h('span', { className: 'dgi-side-wait-dot' }), tr('sideSending')) : null,
      )

      const pickedBar =
        picked.length > 0
          ? h(
              'div',
              { className: 'dgi-side-picked' },
              picked.map((item) =>
                h(
                  'span',
                  { key: item.key, className: 'dgi-side-chip' },
                  item.preview
                    ? h('img', { className: 'dgi-side-thumb', src: item.preview, alt: '' })
                    : h('span', { className: 'dgi-side-chip-name' }, tr('sideImage')),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dgi-side-chip-x',
                      title: tr('sideRemove'),
                      onClick: () => removePicked(item.key),
                    },
                    '×',
                  ),
                ),
              ),
            )
          : null

      const hoveredPreview = hoveredAttachment ? previews[hoveredAttachment] : ''
      const attachPanel = showAttachments
        ? h(
            'div',
            { className: 'dgi-side-attach' },
            hoveredPreview
              ? h('div', { className: 'dgi-side-attach-preview' }, h('img', { src: hoveredPreview, alt: '' }))
              : null,
            h('div', { className: 'dgi-side-attach-head' }, tr('sideAttachments')),
            sessionImages.length === 0
              ? h('div', { className: 'dgi-side-hint' }, tr('sideAttachmentEmpty'))
              : h(
                  'div',
                  { className: 'dgi-side-attach-list' },
                  sessionImages.map((info) => {
                    const active = picked.some(
                      (item) => item.kind === 'attachment' && item.attachmentId === info.attachmentId,
                    )
                    return h(
                      'button',
                      {
                        key: info.attachmentId,
                        type: 'button',
                        className: 'dgi-side-attach-item' + (active ? ' is-on' : ''),
                        onClick: () => toggleAttachment(info),
                        onMouseEnter: () => setHoveredAttachment(info.attachmentId),
                        onMouseLeave: () => setHoveredAttachment((current) => (current === info.attachmentId ? '' : current)),
                        onFocus: () => setHoveredAttachment(info.attachmentId),
                        onBlur: () => setHoveredAttachment((current) => (current === info.attachmentId ? '' : current)),
                      },
                      previews[info.attachmentId]
                        ? h('img', { className: 'dgi-side-thumb', src: previews[info.attachmentId], alt: '' })
                        : h('span', { className: 'dgi-side-chip-name' }, tr('sideImage')),
                      active ? h('span', { className: 'dgi-side-check' }, '✓') : null,
                    )
                  }),
                ),
          )
        : null

      const modelSelect = h(
        'select',
        {
          className: 'dgi-side-sel',
          value: selectedKey,
          disabled: options.length === 0,
          onChange: onSelectModel,
          title: tr('sideModel'),
        },
        options.length === 0
          ? h('option', { value: '' }, tr('sideModelUnavailable'))
          : options.map((item) => {
              const cap = modelCapability(capabilities, item.provider)
              let suffix = ''
              if (cap) {
                if (cap.imageCapable === true && cap.hasKey === true) suffix = ' · ' + tr('sideImageCapable')
                else if (cap.imageCapable === true) suffix = ' · ' + tr('sideImageNoKey')
                else suffix = ' · ' + tr('sideNotImageCapable')
              }
              return h('option', { key: item.key, value: item.key }, item.providerName + ' · ' + item.model.name + suffix)
            }),
      )

      const effortSelect =
        selected && effortOptions.length > 0
          ? h(
              'select',
              {
                className: 'dgi-side-sel dgi-side-effort',
                value: effort,
                onChange: onSelectEffort,
                title: tr('sideEffort'),
              },
              effortOptions.map((item) => h('option', { key: item.id, value: item.id }, item.name)),
            )
          : null

      const composer = h(
        'div',
        {
          className: 'dgi-side-composer',
          onDragOver: onDragOver,
          onDrop: onDrop,
        },
        pickedBar,
        attachPanel,
        h('textarea', {
          className: 'dgi-side-input',
          rows: 1,
          value: prompt,
          placeholder: tr('sidePromptPlaceholder'),
          onChange: (event) => setPrompt(event.target.value),
          onPaste: onPaste,
          onKeyDown: (event) => {
            if (event && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault()
              send()
            }
          },
        }),
        h(
          'div',
          { className: 'dgi-side-tools' },
          h(
            'label',
            { className: 'dgi-side-icon-btn', title: tr('sideAddImage') },
            '+',
            h('input', {
              type: 'file',
              accept: 'image/jpeg,image/png,image/webp',
              multiple: true,
              style: { display: 'none' },
              onChange: (event) => {
                const files = event.target.files
                addLocalFiles(files)
                event.target.value = ''
              },
            }),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'dgi-side-btn' + (showAttachments ? ' is-on' : ''),
              title: tr('sideAttachments') + (sessionImages.length > 0 ? ' · ' + sessionImages.length : ''),
              onClick: () => setShowAttachments(!showAttachments),
            },
            tr('sideAttachments') + (sessionImages.length > 0 ? ' ' + sessionImages.length : ''),
          ),
          h('span', { className: 'dgi-side-spacer' }),
          modelSelect,
          effortSelect,
          sending
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'dgi-side-send dgi-side-cancel',
                  title: tr('sideCancel'),
                  onClick: () => {
                    cancel()
                  },
                },
                '■',
              )
            : h(
                'button',
                {
                  type: 'button',
                  className: 'dgi-side-send',
                  title: tr('sideSend'),
                  disabled: prompt.trim() === '' || !selected,
                  onClick: () => {
                    send()
                  },
                },
                '↑',
              ),
        ),
        notice ? h('div', { className: 'dgi-side-hint dgi-side-warn' }, tr(notice)) : null,
        sendError
          ? h(
              'div',
              { className: 'dgi-side-warn', title: sendErrorDetail ? sendErrorDetail : undefined },
              labelOf(tag, 'sideSendFailed').split('{msg}').join(labelOf(tag, sendError)),
            )
          : null,
      )

      return h('div', { className: 'dgi-side' }, timeline, composer)
    }

    function SideDockPill(props) {
      const ctx = props && props.hostCtx
      const locale = (props && props.locale) || (ctx && ctx.locale)
      const [tag, setTag] = useState(() => readLocaleTag(locale))
      useSharedSheet()
      useEffect(() => {
        const applyTag = () => setTag(readLocaleTag(locale))
        applyTag()
        const off = subscribeLocale(locale, applyTag)
        return () => {
          if (typeof off === 'function') off()
        }
      }, [locale])
      const open = () => {
        try {
          const right = ctx && typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined
          if (right && typeof right.openTab === 'function') {
            const result = right.openTab(TAB_KIND)
            if (result && typeof result.catch === 'function') result.catch(() => {})
          }
        } catch (error) {
          /* 静默降级 */
        }
      }
      return h(
        'button',
        { type: 'button', className: 'dgi-side-pill', title: translate(tag, 'sideTitle'), onClick: open },
        h('span', { className: 'dgi-side-pill-dot' }, '✦'),
        h('span', null, translate(tag, 'sidePill')),
      )
    }

    /**
     * 注册右侧栏 tab 类型 + 对应的 panel body + composer dock 入口。
     * 侧边栏服务可能晚于插件 apply 就绪：轮询等待；始终没有就静默降级（设置页照常可用）。
     * @param {object} ctx - 插件上下文。
     * @returns {void}
     */
    function registerSidebar(ctx) {
      if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function' || typeof ctx.slots.register !== 'function') return
      let attempts = 0
      let stopped = false
      let timer
      const disposers = []
      const stop = () => {
        stopped = true
        if (timer) clearTimeout(timer)
        for (const dispose of disposers.splice(0)) {
          try {
            if (typeof dispose === 'function') dispose()
          } catch (error) {
            /* 忽略卸载失败 */
          }
        }
      }
      if (typeof ctx.effect === 'function') ctx.effect(() => stop, 'gemini-image: sidebar registration')
      const tryRegister = () => {
        if (stopped) return
        let tabs
        let right
        try {
          tabs = typeof ctx.get === 'function' ? ctx.get('sidebarRightTabs') : undefined
          right = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined
        } catch (error) {
          tabs = undefined
          right = undefined
        }
        if (!tabs || typeof tabs.register !== 'function' || !right || typeof right.openTab !== 'function') {
          attempts += 1
          if (attempts < 60) timer = setTimeout(tryRegister, 250)
          return
        }
        try {
          const dispose = tabs.register({
            id: TAB_KIND,
            kind: TAB_KIND,
            priority: 'extension',
            title: () => translate(readLocaleTag(ctx.locale), 'sideTitle'),
          })
          if (typeof dispose === 'function') disposers.push(dispose)
        } catch (error) {
          /* 注册失败：不注册 body，避免出现空 tab */
          return
        }
        try {
          ctx.slots.inject('sidebar.right.pane.tab', () =>
            ctx.slots.register({ name: 'sidebar.right.pane.tab', key: TAB_KIND }, (tabProps) =>
              h(ImageSideTab, Object.assign({}, tabProps, { hostCtx: ctx, locale: ctx.locale })),
            ),
          )
        } catch (error) {
          /* 忽略 */
        }
        try {
          ctx.slots.inject('conversation.composer.dock', function* () {
            yield ctx.slots.register(
              { name: 'conversation.composer.dock', id: TAB_KIND + '-pill', order: 99 },
              (pillProps) => h(SideDockPill, Object.assign({}, pillProps, { hostCtx: ctx, locale: ctx.locale })),
            )
          })
        } catch (error) {
          /* 忽略：pill 只是入口，没有它 tab 仍可手动打开 */
        }
        // O1：刷新前生图 tab 处于激活状态（localStorage 标记）→ 侧栏就绪后自动重新选中；失败重试约 9 秒。
        let reopenTimer
        let reopenTries = 0
        const tryReopen = () => {
          if (stopped) return
          let wanted = false
          try {
            wanted = window.localStorage.getItem(TAB_OPEN_KEY) === '1'
          } catch (error) {
            wanted = false
          }
          if (!wanted) return
          const retry = () => {
            if (stopped) return
            reopenTries += 1
            if (reopenTries < 12) reopenTimer = setTimeout(tryReopen, 700)
          }
          try {
            const opened = right.openTab(TAB_KIND)
            if (opened && typeof opened.then === 'function') opened.then(undefined, retry)
          } catch (error) {
            retry()
          }
        }
        reopenTimer = setTimeout(tryReopen, 500)
        disposers.push(() => clearTimeout(reopenTimer))
      }
      tryRegister()
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx && ctx.locale

        // 共享样式表：插件生命周期内先注入一次（组件 useSharedSheet 兜底，卸载时释放引用移除）。
        try {
          if (ctx && typeof ctx.effect === 'function') {
            ctx.effect(() => acquireSharedSheet(), 'gemini-image: shared stylesheet')
          }
        } catch (error) {
          /* 忽略 */
        }

        // 注册字典；失败不影响页面（组件内嵌 DICT 兜底）。
        try {
          if (locale && typeof locale.register === 'function' && typeof ctx.effect === 'function') {
            ctx.effect(() => locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'gemini-image: locale dictionaries')
          }
        } catch (error) {
          /* 忽略 */
        }

        const Section = (props) => h(GeminiImageSection, Object.assign({ locale: locale }, props))

        registerSidebar(ctx)

        if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'gemini-image',
              order: 40,
              label: () => pickDict(readLocaleTag(locale)).nav,
              locale: NS,
            },
            Section,
          ),
        )
      },
    }
  },
})
