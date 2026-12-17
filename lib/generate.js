/**
 * 生图请求白名单：只允许 model / contents / generationConfig 进入上游请求体。
 *
 * 约束（与 v0.3.0 计划一致）：
 * - 恒无 system / developer 消息、tools、toolConfig、多轮系统消息；
 * - 只接受文本与内联图片（image/jpeg、image/png、image/webp）两种内容块；
 * - 每个协议只产出自己必需的白名单字段，未知字段一律丢弃而不是透传。
 */

/** 生图输入/输出接受的图片 mime 白名单。 */
export const IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp'])

/** 允许的内容角色。`system` / `developer` 等系统角色一律拒绝。 */
const ROLES = new Set(['user', 'assistant', 'model'])

/** 请求构造失败（校验不通过），由调用方转成 400。 */
export class GenerateInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'GenerateInputError'
    this.code = 'INVALID_GENERATE_INPUT'
  }
}

function fail(message) {
  throw new GenerateInputError(message)
}

/** 只保留 `{inlineData:{mimeType,data}}` 或 `{text}` 两种内容块。 */
function normalizeParts(parts) {
  if (!Array.isArray(parts) || parts.length === 0) fail('content parts 必须是非空数组')
  const out = []
  for (const part of parts) {
    if (part !== null && typeof part === 'object' && part.inlineData !== null && typeof part.inlineData === 'object') {
      const mimeType = String(part.inlineData.mimeType ?? '').toLowerCase()
      const data = part.inlineData.data
      if (!IMAGE_MIMES.has(mimeType)) fail(`图片 mimeType 不在白名单内：${mimeType || '(空)'}`)
      if (typeof data !== 'string' || data.length === 0) fail('图片 data 必须是非空 base64 字符串')
      out.push({ inlineData: { mimeType, data } })
    } else if (typeof part?.text === 'string' && part.text.length > 0) {
      out.push({ text: part.text })
    } else {
      fail('内容块只接受 text 或 inlineData')
    }
  }
  return out
}

/** 只保留 `role` + `parts`；拒绝一切系统角色。 */
function normalizeContents(contents) {
  if (!Array.isArray(contents) || contents.length === 0) fail('contents 必须是非空数组')
  return contents.map((content) => {
    const role = content !== null && typeof content === 'object' ? content.role : undefined
    if (!ROLES.has(role)) fail(`不允许的内容角色：${String(role)}（system / developer 消息一律拒绝）`)
    return { role, parts: normalizeParts(content.parts) }
  })
}

/** generationConfig 只放行 responseModalities（Gemini）。 */
function normalizeGeminiConfig(config) {
  const out = {}
  if (config !== null && typeof config === 'object' && config.responseModalities !== undefined) {
    if (!Array.isArray(config.responseModalities) || config.responseModalities.length === 0) {
      fail('responseModalities 必须是非空数组')
    }
    const modalities = []
    for (const item of config.responseModalities) {
      if (item !== 'TEXT' && item !== 'IMAGE') fail(`不支持的 responseModalities 项：${String(item)}`)
      if (!modalities.includes(item)) modalities.push(item)
    }
    out.responseModalities = modalities
  }
  if (out.responseModalities === undefined) out.responseModalities = ['TEXT', 'IMAGE']
  return out
}

/** Anthropic 必须的 max_tokens：只从 generationConfig.maxOutputTokens 取，常数兜底。 */
function maxOutputTokensOf(config) {
  const raw = config !== null && typeof config === 'object' ? config.maxOutputTokens : undefined
  if (raw === undefined) return 8192
  if (!Number.isInteger(raw) || raw < 1 || raw > 100000) fail('maxOutputTokens 必须是 1..100000 的整数')
  return raw
}

function dataUrlOf(inlineData) {
  return `data:${inlineData.mimeType};base64,${inlineData.data}`
}

/**
 * 构造上游生图请求。只产出白名单字段：
 * - gemini: `{ contents, generationConfig }`，路径 `/models/{model}:generateContent`；
 * - openai: `{ model, messages }`，路径 `/chat/completions`；
 * - anthropic: `{ model, max_tokens, messages }`，路径 `/messages`。
 * 恒无 system / tools / toolConfig / 多轮系统消息。
 * @param {{protocol?: string, model: string, contents: Array, generationConfig?: object}} input - 输入。
 * @returns {{protocol: string, model: string, path: string, body: object}} 请求。
 */
export function buildGenerateRequest(input) {
  const protocol = input?.protocol ?? 'gemini'
  const model = typeof input?.model === 'string' ? input.model.trim() : ''
  if (model === '') fail('model 不能为空')
  if (model.length > 200) fail('model 过长')
  const contents = normalizeContents(input?.contents)

  if (protocol === 'gemini') {
    const generationConfig = normalizeGeminiConfig(input?.generationConfig)
    return {
      protocol,
      model,
      path: `/models/${encodeURIComponent(model)}:generateContent`,
      body: { contents, generationConfig },
    }
  }

  if (protocol === 'openai') {
    const messages = contents.map((content) => ({
      role: content.role === 'model' ? 'assistant' : content.role,
      content: content.parts.map((part) =>
        part.text !== undefined
          ? { type: 'text', text: part.text }
          : { type: 'image_url', image_url: { url: dataUrlOf(part.inlineData) } },
      ),
    }))
    return { protocol, model, path: '/chat/completions', body: { model, messages } }
  }

  if (protocol === 'anthropic') {
    const messages = contents.map((content) => ({
      role: content.role === 'model' || content.role === 'assistant' ? 'assistant' : 'user',
      content: content.parts.map((part) =>
        part.text !== undefined
          ? { type: 'text', text: part.text }
          : { type: 'image', source: { type: 'base64', media_type: part.inlineData.mimeType, data: part.inlineData.data } },
      ),
    }))
    return {
      protocol,
      model,
      path: '/messages',
      body: { model, max_tokens: maxOutputTokensOf(input?.generationConfig), messages },
    }
  }

  fail(`不支持的生图协议：${String(protocol)}`)
}

/**
 * 从上游响应里提取生成结果：图片（mime 白名单 + 去重）与文本。
 * 支持 Gemini / OpenAI / Anthropic 三种响应形状。
 * @param {string} protocol - 协议名。
 * @param {object} payload - 解析后的 JSON 响应。
 * @returns {{ images: Array<{data: string, mimeType: string}>, text: string }} 结果。
 */
export function collectGenerated(protocol, payload) {
  const images = []
  const texts = []
  const pushImage = (data, mimeType) => {
    if (typeof data !== 'string' || data.length === 0) return
    const mime = String(mimeType ?? '').toLowerCase()
    if (!IMAGE_MIMES.has(mime)) return
    if (images.some((item) => item.data === data)) return
    images.push({ data, mimeType: mime })
  }
  if (payload !== null && typeof payload === 'object') {
    if (protocol === 'openai') {
      for (const choice of payload.choices ?? []) {
        const message = choice?.message ?? choice?.delta ?? {}
        if (typeof message.content === 'string') texts.push(message.content)
        const parts = Array.isArray(message.content) ? message.content : []
        for (const part of parts) {
          if (typeof part?.text === 'string') texts.push(part.text)
          const url = part?.image_url?.url ?? (typeof part?.image_url === 'string' ? part.image_url : undefined)
          if (typeof url === 'string') pushDataUrl(url, pushImage)
        }
        for (const image of message.images ?? []) {
          const url = image?.image_url?.url ?? (typeof image?.image_url === 'string' ? image.image_url : undefined)
          if (typeof url === 'string') pushDataUrl(url, pushImage)
        }
      }
    } else if (protocol === 'anthropic') {
      for (const block of Array.isArray(payload.content) ? payload.content : []) {
        if (block?.type === 'text' && typeof block.text === 'string') texts.push(block.text)
        if (block?.type !== 'image') continue
        const source = block.source
        if (source?.type === 'base64' && typeof source.data === 'string') {
          pushImage(source.data, source.media_type ?? 'image/png')
        }
        if (typeof source?.url === 'string') pushDataUrl(source.url, pushImage)
      }
    } else {
      for (const candidate of payload.candidates ?? []) {
        for (const part of candidate?.content?.parts ?? []) {
          const inline = part?.inlineData ?? part?.inline_data
          if (inline !== undefined && inline !== null && typeof inline.data === 'string') {
            pushImage(inline.data, inline.mimeType ?? inline.mime_type)
          }
          if (typeof part?.text === 'string') texts.push(part.text)
        }
      }
      for (const prediction of payload.predictions ?? []) {
        const data = prediction?.bytesBase64Encoded ?? prediction?.bytes_base64_encoded
        if (typeof data === 'string') pushImage(data, 'image/png')
      }
    }
  }
  return { images, text: texts.join('\n').trim() }
}

function pushDataUrl(url, pushImage) {
  if (typeof url !== 'string' || !url.startsWith('data:')) return
  const comma = url.indexOf(',')
  if (comma < 0) return
  const meta = url.slice(5, comma)
  const [mimeType, ...rest] = meta.split(';')
  if (!rest.some((item) => item.toLowerCase() === 'base64')) return
  pushImage(url.slice(comma + 1), mimeType)
}
