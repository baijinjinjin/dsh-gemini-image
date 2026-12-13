/**
 * 协议识别与图片提取：把「哪个请求属于哪家模型接口」与「响应里图片在哪」抽成纯函数。
 *
 * 设计约束：
 * - 只做判定与提取，不碰 fetch、不写文件、不读环境变量；
 * - 未知请求一律返回 undefined / 空数组，调用方原样透传；
 * - 所有字段路径都做了可选链保护，坏形状不会抛错。
 */

/** 内置协议表：先命中先用。 */
export const DEFAULT_PROVIDERS = [
  {
    id: 'gemini',
    when: { host: ['generativelanguage.googleapis.com'], path: '/(?:stream)?generateContent$/i' },
    protocol: 'gemini',
  },
  {
    id: 'vertex',
    when: { hostSuffix: ['-aiplatform.googleapis.com'], path: '/(?:stream)?generateContent$/i' },
    protocol: 'gemini',
  },
  {
    id: 'openai-chat',
    when: { path: '/chat/completions$/i' },
    protocol: 'openai',
  },
  {
    id: 'anthropic',
    when: { path: '/v1/messages$/i' },
    protocol: 'anthropic',
  },
]

/**
 * @param {string} url - 请求地址。
 * @param {Array<object>} providers - 规则表（内置 + 用户配置）。
 * @returns {{ id: string, protocol: string, custom?: object } | undefined} 命中的规则。
 */
export function matchProvider(url, providers = DEFAULT_PROVIDERS) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  for (const provider of providers) {
    if (matches(provider.when ?? {}, parsed)) return provider
  }
  return undefined
}

/**
 * @param {object} when - `{ host?: string[], hostSuffix?: string[], path?: string }`。
 * @param {URL} parsed - 解析后的地址。
 * @returns {boolean} 是否命中。
 */
function matches(when, parsed) {
  if (Array.isArray(when.host) && !when.host.includes(parsed.host)) return false
  if (Array.isArray(when.hostSuffix) && !when.hostSuffix.some((suffix) => parsed.host.endsWith(suffix))) {
    return false
  }
  if (typeof when.path === 'string') {
    const pattern = toRegExp(when.path)
    if (pattern === undefined || !pattern.test(parsed.pathname)) return false
  }
  return Array.isArray(when.host) || Array.isArray(when.hostSuffix) || typeof when.path === 'string'
}

/**
 * `when.path` 认两种写法：`/pattern/flags` 字面量风格（内置表就是这么写的），
 * 或裸正则源码（默认忽略大小写）。漏了这层解析，`new RegExp('.../i')`
 * 会把结尾的 `/i` 当成模式的一部分，规则永不命中。
 * @param {string} raw - 路径规则。
 * @returns {RegExp | undefined} 正则，写坏时 undefined。
 */
function toRegExp(raw) {
  if (raw.startsWith('/') && raw.lastIndexOf('/') > 0) {
    const end = raw.lastIndexOf('/')
    const body = raw.slice(1, end)
    const flags = raw.slice(end + 1)
    if (/^[a-z]*$/i.test(flags)) {
      try {
        return new RegExp(body, flags)
      } catch {
        return undefined
      }
    }
  }
  try {
    return new RegExp(raw, 'i')
  } catch {
    return undefined
  }
}

/**
 * 从响应帧里提取图片与文本。
 * @param {string} protocol - `gemini` | `openai` | `anthropic`。
 * @param {object[]} frames - 解析后的响应对象（SSE 为每帧一个元素）。
 * @param {object} [custom] - 自定义规则（`{ images: [{dataPath, mimePath?, encoding?}] }`）。
 * @returns {{ images: Array<{data: string, mimeType: string}>, texts: string[] }} 提取结果。
 */
export function extractImages(protocol, frames, custom) {
  const images = []
  const texts = []
  for (const frame of Array.isArray(frames) ? frames : []) {
    if (frame === null || typeof frame !== 'object') continue
    if (protocol === 'openai') openaiOf(frame, images, texts)
    else if (protocol === 'anthropic') anthropicOf(frame, images, texts)
    else if (protocol === 'custom') customOf(frame, custom, images)
    else geminiOf(frame, images, texts)
  }
  return { images, texts }
}

/** Gemini / Vertex：`candidates[].content.parts[].inlineData`，以及 Imagen 的 `predictions[]`。 */
function geminiOf(frame, images, texts) {
  for (const candidate of frame?.candidates ?? []) {
    for (const part of candidate?.content?.parts ?? []) {
      const inline = part?.inlineData ?? part?.inline_data
      if (inline !== undefined && inline !== null && typeof inline.data === 'string') {
        const mimeType = inline.mimeType ?? inline.mime_type
        if (typeof mimeType === 'string') images.push({ data: inline.data, mimeType })
      }
      if (typeof part?.text === 'string') texts.push(part.text)
    }
  }
  for (const prediction of frame?.predictions ?? []) {
    const data = prediction?.bytesBase64Encoded ?? prediction?.bytes_base64_encoded
    if (typeof data === 'string') images.push({ data, mimeType: 'image/png' })
  }
}

/** OpenAI：`message.images[].image_url` 与 content 里的 `image_url`，支持 data URL。 */
function openaiOf(frame, images, texts) {
  for (const choice of frame?.choices ?? []) {
    const message = choice?.message ?? choice?.delta
    if (message === null || typeof message !== 'object') continue
    if (typeof message.content === 'string') texts.push(message.content)
    for (const part of Array.isArray(message.content) ? message.content : []) {
      if (typeof part?.text === 'string') texts.push(part.text)
      const url = part?.image_url?.url ?? (typeof part?.image_url === 'string' ? part.image_url : undefined)
      if (typeof url === 'string') pushDataUrl(url, images)
    }
    for (const image of message.images ?? []) {
      const url = image?.image_url?.url ?? (typeof image?.image_url === 'string' ? image.image_url : undefined)
      if (typeof url === 'string') pushDataUrl(url, images)
    }
  }
}

/** Anthropic：`content[].type === 'image'` 的 base64 source。 */
function anthropicOf(frame, images, texts) {
  for (const block of Array.isArray(frame?.content) ? frame.content : []) {
    if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text)
    if (block?.type !== 'image') continue
    const source = block.source
    if (source?.type === 'base64' && typeof source.data === 'string') {
      images.push({ data: source.data, mimeType: typeof source.media_type === 'string' ? source.media_type : 'image/png' })
    }
    // 少数中转把图片塞在 url 字段里。
    if (typeof source?.url === 'string') pushDataUrl(source.url, images)
  }
}

/** 自定义：按用户给的路径取值，`a.b[].c` 支持数组展开。 */
function customOf(frame, custom, images) {
  const rules = Array.isArray(custom?.images) ? custom.images : []
  for (const rule of rules) {
    if (typeof rule?.dataPath !== 'string') continue
    const datas = pick(frame, rule.dataPath)
    const mimes = typeof rule.mimePath === 'string' ? pick(frame, rule.mimePath) : []
    datas.forEach((value, index) => {
      if (typeof value !== 'string') return
      const payload = normalizeData(value, rule.encoding ?? 'base64')
      if (payload === undefined) return
      const mimeType = typeof mimes[index] === 'string' ? mimes[index] : 'image/png'
      images.push({ data: payload, mimeType })
    })
  }
}

/**
 * 把 `data:image/png;base64,...` 拆成纯 base64 与 mime。
 * @param {string} url - 可能是 data URL，也可能是普通 URL（忽略）。
 * @param {Array<{data: string, mimeType: string}>} images - 收集结果。
 */
function pushDataUrl(url, images) {
  const match = /^data:([^;,]+);base64,(.+)$/is.exec(url)
  if (match === null) return
  images.push({ data: match[2].replace(/\s+/g, ''), mimeType: match[1] })
}

/**
 * @param {string} value - 原始字符串。
 * @param {string} encoding - `base64` 或 `dataUrl`（大小写不敏感）。
 * @returns {string | undefined} 纯 base64。
 */
function normalizeData(value, encoding) {
  // 设置页保存的是驼峰 `dataUrl`（index.js:726），这里曾只认全小写 `dataurl`，
  // 导致自定义规则的 dataUrl 分支永不生效、data URL 一律被丢弃。
  if (String(encoding).toLowerCase() === 'dataurl') {
    const match = /^data:[^;,]+;base64,(.+)$/is.exec(value)
    return match === null ? undefined : match[1].replace(/\s+/g, '')
  }
  return /^[A-Za-z0-9+/=\s]+$/.test(value) ? value.replace(/\s+/g, '') : undefined
}

/**
 * 按点路径取值，`[]` 表示摊平数组。
 * @param {unknown} root - 响应对象。
 * @param {string} path - 例如 `output[].image.base64`。
 * @returns {unknown[]} 所有命中的值。
 */
function pick(root, path) {
  let current = [root]
  for (const segment of path.split('.')) {
    // `items[]` 与 `items[*]` 等价：都表示「展开这个数组」。
    const expand = segment.endsWith('[]') || segment.endsWith('[*]')
    const key = segment.endsWith('[]') ? segment.slice(0, -2) : segment.endsWith('[*]') ? segment.slice(0, -3) : segment
    const next = []
    for (const node of current) {
      const value = node?.[key]
      if (value === undefined) continue
      if (expand && Array.isArray(value)) next.push(...value)
      else next.push(value)
    }
    current = next
  }
  return current
}

/**
 * 把用户配置与内置表合并：用户规则在前（优先级高）。
 * @param {unknown} config - 插件 config。
 * @returns {Array<object>} 规则表。
 */
export function buildProviders(config) {
  const custom = Array.isArray(config?.providers) ? config.providers.filter((p) => p !== null && typeof p === 'object') : []
  const disabled = Array.isArray(config?.disabled) ? config.disabled.filter((id) => typeof id === 'string') : []
  const builtin = disabled.length === 0 ? DEFAULT_PROVIDERS : DEFAULT_PROVIDERS.filter((p) => !disabled.includes(p.id))
  return [...custom, ...builtin]
}
