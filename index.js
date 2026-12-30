/**
 * dsh-gemini-image — 让 Gemini 图像模型的输出在聊天里真的显示出来。
 *
 * 背景（实测确认，非推测）：
 * 1. `gemini-nano-banana-3` 把图片放在 `candidates[0].content.parts[].inlineData`，
 *    文本部分经常为空（thinking 有内容、正文 0 字符）。
 * 2. DSH 的 Gemini 适配器（`@earendil-works/pi-ai`）只映射 `part.text` /
 *    `part.functionCall`，**inlineData 在解析阶段就被丢弃**；DSH 的
 *    `StreamChunk` 词汇表也只有 text / reasoning / tool-call，没有图片块。
 *    于是 assistant 消息里除了 thinking 之外什么都没有。
 * 3. 更糟的是：这条流有时在没有任何 `finishReason` 的情况下就结束了，
 *    pi-ai 会抛 "Google stream ended without a finish reason"，DSH 当成
 *    TRANSPORT 错误自动重试，用户看到的只是转圈和重试。
 *    实测中途中止报的是 "This operation was aborted"（stopReason=aborted），
 *    与上面那条错误不同，所以后者**不是**用户中止造成的。
 *
 * 因此本插件在 fetch 层直接包住响应流，做三件事：
 * - **边转发边解析**：原字节照常下行给 SDK，同时提取 inlineData 落盘；
 * - **补 finishReason**：整条流结束仍没有 finishReason 时，追加一个合成的
 *   `finishReason: "STOP"` 帧，让 pi-ai 正常收尾、不再误触发重试；
 * - **记录落盘文件名**：交给 `llm/stream` 在消息末尾补 markdown 图片引用，
 *   前端 `resolveWorkspacePath(cwd, path)` 才能把它渲染出来。
 *
 * 稳定性约定：
 * - 只处理 `generativelanguage.googleapis.com` 的 `:generateContent` /
 *   `:streamGenerateContent`；其它请求原样透传，连响应体都不读；
 * - 写文件用 `wx` 独占创建，绝不覆盖已有文件（冲突时换唯一名）；
 * - 任何一步失败都静默降级为「原样透传」，不影响推理本身；
 * - 卸载时把 fetch 还原（只有仍然是自己的包装才还原）。
 */

import { appendFile, writeFile } from 'node:fs/promises'
import { existsSync, appendFileSync, readFileSync, readdirSync, realpathSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdDecompressSync } from 'node:zlib'
import { DEFAULT_PROVIDERS, buildProviders, extractImages, matchProvider } from './lib/protocols.js'
import { GenerateInputError, IMAGE_MIMES, buildGenerateRequest, collectGenerated } from './lib/generate.js'
import { appendRecord, createRecordId, findRecord, isRecordId, readSessionRecords, removeRecord } from './lib/records.js'

const HOST = 'generativelanguage.googleapis.com'
/** 同时认 `:generateContent` 与流式的 `:streamGenerateContent`。 */
const GENERATE_PATH = /:(?:stream)?generateContent$/i
const SESSION_HEADER = 'x-deepseek-harness-session-id'
/** 单个响应体上限，超过就不碰（正常图片响应约 200KB，这里留足余量）。 */
const MAX_BYTES = 64 * 1024 * 1024
/** 文件名白名单：禁止路径分隔符、冒号和控制字符，中文等 Unicode 名字允许。 */
const SAFE_NAME = /^[^\\/:*?"<>|\u0000-\u001f][^\\/:*?"<>|\u0000-\u001f]{0,120}$/
/** 模型声明的文件名必须严格是「图片名」：字母数字开头，扩展名限图片类型。 */
const STRICT_IMAGE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}\.(?:jpg|jpeg|png|webp)$/i
const IMAGE_EXT = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
/** 诊断日志上限，超过就轮转为 .1，避免无限增长。 */
const MAX_LOG_BYTES = 2 * 1024 * 1024
/** 挂在包装函数上的自证标记，用来识别「这层包装是本插件装的」。 */
const PATCH_MARK = Symbol.for('dsh-gemini-image.patch')

export const name = 'dsh-gemini-image'

/** 不强制依赖任何服务：会话服务在 apply 里按需取，取不到就退回进程目录。 */
export const inject = []

/** 诊断日志固定落点：不依赖插件目录、不受符号链接影响。 */
const LOG_FILE = join(homedir(), '.dsh', 'logs', 'dsh-gemini-image.log')

/** 调试开关在调用时判定，不在模块加载时做文件系统探测（apply 之外无副作用）。 */
function debugEnabled() {
  if (process.env.DSH_GEMINI_IMAGE_DEBUG === '1') return true
  try {
    return existsSync(join(dirname(fileURLToPath(import.meta.url)), '.debug'))
  } catch {
    return false
  }
}

/** URL 里的凭据参数一律脱敏，避免日志落明文。 */
function redact(line) {
  return String(line).replace(/([?&](?:key|token|api_key|access_token)=)[^&\s]+/gi, '$1***')
}

/** 日志超过上限时轮转为 .1（只保留上一份，够排查用）。 */
function rotateLog() {
  try {
    if (statSync(LOG_FILE).size >= MAX_LOG_BYTES) renameSync(LOG_FILE, `${LOG_FILE}.1`)
  } catch {
    // 文件不存在或不可写：不轮转，不影响主体。
  }
}

/**
 * 启动/命中留痕：只走 console（DSH 自己收集），不写文件。
 * @param {string} line - 内容。
 */
function boot(line) {
  console.log(`[dsh-gemini-image] ${line}`)
}

/**
 * 调试日志：只有 DEBUG 才 console + 写文件；文件有 2MB 轮转、URL 脱敏。
 * @param {string} line - 内容。
 */
function trace(line) {
  if (!debugEnabled()) return
  const text = redact(line)
  console.log(`[dsh-gemini-image] ${text}`)
  try {
    rotateLog()
    appendFileSync(LOG_FILE, `${new Date().toISOString()} ${text}\n`)
  } catch {
    // 日志写不了也不影响插件主体。
  }
}

/**
 * 本机代理前缀：`http://127.0.0.1:<port>/bili/<原始 URL>`。
 * DSH 里的代理插件会把 LLM 请求整体改写到本机端口，原始地址被塞进路径，
 * 因此只看 `new URL(url).hostname` 永远不是 Gemini。
 */
const PROXY_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/(?:bili|__bili)\//i

/**
 * 剥掉本机代理前缀，还原被代理的真实地址；没有前缀就原样返回。
 * @param {string} raw - fetch 看到的地址。
 * @returns {string} 原始地址。
 */
function unwrapProxy(raw) {
  const match = PROXY_RE.exec(raw)
  if (match === null) return raw
  const rest = raw.slice(match[0].length)
  try {
    const decoded = decodeURIComponent(rest)
    return /^https?:\/\//i.test(decoded) ? decoded : rest
  } catch {
    return rest
  }
}

/**
 * @param {string} url - 请求地址（可能是本机代理改写后的）。
 * @param {Array<object>} providers - 协议规则表（用户配置 + 内置）。
 * @returns {{ provider: object, target: string } | undefined} 命中的协议与解包后的地址。
 */
function resolveTarget(url, providers) {
  const target = unwrapProxy(url)
  const provider = matchProvider(target, providers)
  return provider === undefined ? undefined : { provider, target }
}

/**
 * 从 text part 里取模型自己写的本地图片名：`![alt](name.jpg)`。
 * 只认相对名（不含协议、不含盘符），URL 形式一律忽略。
 * @param {string} text - 文本内容。
 * @returns {string | undefined} 文件名。
 */
function referencedName(text) {
  const match = /!\[[^\]]*\]\(\s*([^)\s]+)\s*\)/.exec(text)
  if (match === null) return undefined
  const raw = match[1]
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return undefined
  return raw
}

/**
 * 把引用收紧成纯文件名：去掉任何目录部分，只接受白名单字符。
 * @param {string} raw - 原始引用。
 * @returns {string | undefined} 可用文件名。
 */
function safeName(raw) {
  const trimmed = raw.split(/[?#]/)[0].replace(/\\/g, '/')
  const base = basename(trimmed)
  if (base === '' || base === '.' || base === '..') return undefined
  if (!SAFE_NAME.test(base)) return undefined
  return base
}

/**
 * @param {unknown} value - 服务对象或任意形状。
 * @returns {string | undefined} 目录。
 */
function dirOf(value) {
  if (typeof value !== 'string' || value === '') return undefined
  return value
}

/**
 * 从任意形状的会话对象里取工作目录。
 *
 * DSH 的 `sessions` 服务是 `SessionStore`：`get(id)` 返回 `Session`，
 * 工作目录在 **`header.cwd`** 上，不在对象顶层。早期版本只读 `value.cwd`，
 * 对真实服务永远取不到，图片就无处可写（宁可不动，也不写进进程目录）。
 * @param {unknown} value - 会话对象或任意形状。
 * @returns {string | undefined} 目录。
 */
function cwdOf(value) {
  if (value === undefined || value === null) return undefined
  const record = /** @type {Record<string, any>} */ (value)
  return dirOf(record.header?.cwd) ?? dirOf(record.cwd) ?? dirOf(record.workingDirectory)
}

/**
 * 把协议层提取的图片收敛成「可写入」列表：mime 白名单 + 内容去重。
 * 协议层只负责「图片在哪」，这里负责「能不能写、用什么扩展名」。
 * @param {Array<{data: string, mimeType: string}>} images - 协议层产出的图片。
 * @returns {{data: string, ext: string}[]} 可写入的图片。
 */
function writableOf(images) {
  const out = []
  for (const image of images) {
    if (typeof image?.data !== 'string') continue
    // 只接受白名单图片类型：text/plain 之类一律跳过，否则 mimeType 会成为
    // 「任意文件写入」的载体（模型被注入时可借它往工作区写 .npmrc/.env）。
    const mimeType = String(image.mimeType ?? '').toLowerCase()
    const ext = IMAGE_EXT[mimeType]
    if (ext === undefined) continue
    if (!out.some((item) => item.data === image.data)) out.push({ data: image.data, ext, mimeType })
  }
  return out
}

/**
 * @param {Response} response - 原始响应。
 * @returns {Headers} 去掉长度/编码声明后的响应头。
 */
function cleanHeaders(response) {
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('content-encoding')
  return headers
}

export function apply(ctx, config) {
  boot(`apply start pid=${process.pid} fetch=${typeof globalThis.fetch} url=${import.meta.url}`)
  if (typeof globalThis.fetch !== 'function') return
  /**
   * 插件配置。cordis 把插件 entry 的 config 作为 apply 的第二个参数传入；
   * 不能用 `ctx.config` 读（未声明 inject 时 cordis 的服务代理会直接抛错，
   * 让整个 fiber 变 failed）。
   */
  const pluginConfig = config !== null && typeof config === 'object' ? config : {}
  /** 协议规则表：用户配置在前（优先级高），内置表兜底。 */
  const providers = buildProviders(pluginConfig)

  // 已经装过（重复加载 / 热重载）就先收回自己那层，避免包装套包装。
  const previous = globalThis.fetch[PATCH_MARK]
  if (previous !== undefined) previous.dispose()

  const original = globalThis.fetch

  /** @type {any} */
  let sessions

  /** session id → 本次调用已落盘的文件名（供 llm/stream 注入引用）。 */
  const landed = new Map()

  /** 诊断用：记录所有经过本层 fetch 的主机名（去重，最多 80 个）。 */
  const seenHosts = new Set()

  try {
    ctx.inject(['sessions'], (scope) => {
      sessions = scope.sessions
    })
  } catch {
    // 注入失败就不落盘（只补帧），不影响其它功能。
  }

  /**
   * 把 session id 换成会话工作目录。拿不到就退回进程目录。
   * @param {string | undefined} sessionId - 请求头里的会话 id。
   * @returns {string} 绝对目录。
   */
  function workingDirectory(sessionId) {
    if (sessionId !== undefined && sessions !== undefined) {
      // 真实服务是 SessionStore：get(id) 返回 Session（目录在 header.cwd），
      // list() 返回 Session 数组。其余形状一并兼容。
      const list = sessions.list?.()
      const candidates = [
        sessions.get?.(sessionId),
        sessions.byId?.[sessionId],
        Array.isArray(list) ? list.find((entry) => entry?.id === sessionId) : undefined,
        list?.byId?.[sessionId],
        sessions.getSnapshot?.()?.byId?.[sessionId],
      ]
      for (const candidate of candidates) {
        const found = cwdOf(candidate)
        if (found !== undefined && isAbsolute(found)) return found
      }
      const fromFunction = dirOf(sessions.cwd?.(sessionId))
      if (fromFunction !== undefined && isAbsolute(fromFunction)) return fromFunction
    }
    // 拿不到会话目录就不写：写到进程 cwd（插件目录/安装目录）是污染，不是功能。
    return undefined
  }

  /**
   * 读一段请求头里声明的会话 id。
   * @param {RequestInit | undefined} init - fetch 初始化参数。
   * @param {unknown} input - fetch 的入参。
   * @returns {string | undefined} 会话 id。
   */
  function sessionIdOf(init, input) {
    try {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      const value = headers.get(SESSION_HEADER)
      return value === null || value === '' ? undefined : value
    } catch {
      return undefined
    }
  }

  /**
   * 通过 `llm-pi-ai/request-headers` waterfall 把会话 id 写进 HTTP 请求头。
   *
   * `geminiapi` 路由由 `@deepseek-ai/dsh-llm-pi-ai` 提供，它的 Gemini 适配器
   * 只把 `headers` 交给 `@google/genai`，`sessionId` 不会自动变成 HTTP 标头
   * （只有 `dsh-llm-deepseek` 会自己加）。这个 waterfall 的上下文自带
   * `sessionId`，是唯一能把它带进请求的官方接缝。
   * @param {any} request - 不可变的路由元数据。
   * @param {Headers} headers - 本次调用专属的标头副本。
   * @param {() => Headers} next - 继续后续监听器。
   * @returns {Headers} 处理后的标头。
   */
  function onRequestHeaders(request, headers, next) {
    const sessionId = request?.sessionId
    const baseURL = String(request?.baseURL ?? '')
    const provider = String(request?.provider ?? '')
    // 0.2.2-rc.5 的 PiAiRequestHeaderContext 只有 provider/model/baseURL/sessionId/purpose
    // （dsh-llm-pi-ai/src/types.ts:6-10），没有 api/providerConfig。改以 baseURL 主机判定
    // （与 fetch 层 resolveTarget 同源，覆盖 Gemini 与 Vertex），provider 名只作兜底。
    // 两个依据都拿不到时照加（保证落盘）；只有明确不是 Gemini 才跳过，
    // 避免把 DSH 的会话头塞给 DeepSeek/OpenAI 等无关 provider。
    const isGemini =
      baseURL === '' && provider === ''
        ? true
        : /generativelanguage\.googleapis\.com|-aiplatform\.googleapis\.com/i.test(baseURL) ||
          provider.toLowerCase() === 'geminiapi'
    if (isGemini && typeof sessionId === 'string' && sessionId !== '') {
      try {
        headers.set(SESSION_HEADER, sessionId)
      } catch {
        // 标头不可写就放弃这一条；其它监听器和推理照常进行。
      }
    }
    return next()
  }

  try {
    ctx.on('llm-pi-ai/request-headers', onRequestHeaders, { global: true })
  } catch {
    trace('llm-pi-ai/request-headers unavailable')
  }

  /**
   * 把图片落盘，返回真正写入的文件名。
   * @param {{images: Array<{data: string, mimeType: string}>, texts: string[]}} collected - 协议层提取结果。
   * @param {string | undefined} sessionId - 会话 id。
   * @returns {Promise<string[]>} 已落盘的文件名。
   */
  async function land(collected, sessionId) {
    const written = await landDetailed(collected, sessionId)
    return written.map((item) => item.file)
  }

  /**
   * 落盘并返回每张图的文件名/mime/字节数（生图记录需要 mime 与字节数）。
   * @param {{images: Array<{data: string, mimeType: string}>, texts: string[]}} collected - 协议层提取结果。
   * @param {string | undefined} sessionId - 会话 id。
   * @param {{declared?: boolean, prefix?: string}} [options] - declared=false 时不采用模型文本里声明的文件名。
   * @returns {Promise<Array<{file: string, mimeType: string, bytes: number}>>} 已落盘的图片。
   */
  async function landDetailed(collected, sessionId, options = {}) {
    const images = writableOf(collected?.images ?? [])
    if (images.length === 0) return []

    const dir = workingDirectory(sessionId)
    trace(`dir=${dir ?? '(none)'} images=${images.length}`)
    if (dir === undefined) return []

    const prefix =
      typeof options.prefix === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(options.prefix) ? options.prefix : 'gemini'
    // 模型文本里可能引用多张图，按出现顺序依次取名；取不到就用时间戳兜底。
    const declared =
      options.declared === false
        ? []
        : (collected?.texts ?? [])
            .join('\n')
            .split('\n')
            .map((line) => safeName(referencedName(line) ?? ''))
            .filter((name) => name !== undefined)

    const written = []
    let index = 0
    for (const { data, ext, mimeType } of images) {
      let buffer
      try {
        buffer = Buffer.from(data, 'base64')
      } catch {
        index += 1
        continue
      }
      if (buffer.length === 0) {
        index += 1
        continue
      }
      // 模型声明的名字只有在「严格是图片名」时才采用；.npmrc/.env/postcss.config.js
      // 这类名字一律回退到插件生成名，避免任意文件写入。
      const candidate = declared[index]
      const preferred = candidate !== undefined && STRICT_IMAGE_NAME.test(candidate) ? candidate : undefined
      const base = preferred ?? `${prefix}-${Date.now()}-${index}.${ext}`
      // 绝不覆盖已有文件：冲突时换一个唯一名，而不是放弃这张图。
      const names = [base, `${prefix}-${Date.now()}-${index}-${randomTag()}.${ext}`]
      for (const name of names) {
        try {
          await writeFile(join(dir, name), buffer, { flag: 'wx' })
          trace(`wrote ${join(dir, name)} ${buffer.length}B`)
          written.push({ file: name, mimeType, bytes: buffer.length })
          break
        } catch (error) {
          if (error?.code !== 'EEXIST') {
            trace(`write failed ${name}: ${error?.code ?? error}`)
            break
          }
        }
      }
      index += 1
    }
    return written
  }

  /** @returns {string} 短随机串，避免同名冲突。 */
  function randomTag() {
    return Math.random().toString(36).slice(2, 8)
  }

  /**
   * 记录本次调用落盘的文件，供 llm/stream 注入引用。
   * @param {string | undefined} sessionId - 会话 id。
   * @param {string[]} files - 文件名。
   */
  function remember(sessionId, files) {
    if (sessionId === undefined || files.length === 0) return
    landed.set(sessionId, files)
    // 5 分钟没被 llm/stream 取走就清掉，避免孤儿记录越积越多。
    const timer = setTimeout(() => landed.delete(sessionId), 5 * 60_000)
    timer.unref?.()
  }

  /**
   * 取走本次调用落盘的文件（读后即删）。
   * @param {string} sessionId - 会话 id。
   * @returns {string[]} 文件名。
   */
  function take(sessionId) {
    const files = landed.get(sessionId) ?? []
    landed.delete(sessionId)
    return files
  }

  /**
   * 包住 SSE 响应：原字节照常下行，同时解析 inlineData 落盘；
   * 整条流结束仍没有 finishReason 时补一个合成 STOP 帧。
   * @param {Response} response - 原始响应。
   * @param {string | undefined} sessionId - 会话 id。
   * @returns {Response} 包装后的响应。
   */
  function wrapSse(response, sessionId, provider) {
    // 惰性拿 reader：构造 Response 之前不锁原 body，构造失败时原响应仍然可读。
    let reader
    const getReader = () => (reader ??= response.body.getReader())
    const decoder = new TextDecoder()
    const encoder = new TextEncoder()
    /** 解析后的响应帧：逐帧收集，流结束时按协议统一提取图片与文本。 */
    const frames = []
    let buffer = ''
    let finishReason
    let seenBytes = 0

    /**
     * 解析一行 SSE。
     * @param {string} line - 一行原文。
     */
    function parseLine(line) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) return
      const payload = trimmed.slice(5).trim()
      if (payload === '' || payload === '[DONE]') return
      let frame
      try {
        frame = JSON.parse(payload)
      } catch {
        return
      }
      frames.push(frame)
      const candidate = frame?.candidates?.[0]
      if (candidate?.finishReason !== undefined) finishReason = candidate.finishReason
    }

    const stream = new ReadableStream({
      async pull(controller) {
        if (reader === undefined) getReader()
        if (seenBytes >= MAX_BYTES) {
          // 超过上限就不再读也不再转发：宁可截断，也不吃满内存。
          reader.cancel().catch(() => {})
          controller.close()
          return
        }
        const { done, value } = await reader.read()
        if (done) {
          if (buffer.trim() !== '') parseLine(buffer)
          buffer = ''
          // 先落盘：await 完成后再 close，保证 SDK 读到结尾时文件已经存在。
          try {
            const collected = extractImages(provider.protocol, frames, provider.custom)
            remember(sessionId, await land(collected, sessionId))
          } catch (error) {
            trace(`land failed: ${error?.message ?? error}`)
          }
          // 整条流没有任何 finishReason → 补一个，pi-ai 才不会抛
          // "Google stream ended without a finish reason" 并误触发重试。
          // 只对 Gemini 补：其它协议的 finish 字段名与语义不同。
          if (provider.protocol === 'gemini' && finishReason === undefined && frames.length > 0) {
            trace('inject synthetic STOP frame')
            const frame = { candidates: [{ content: { parts: [] }, finishReason: 'STOP' }] }
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(frame)}\n\n`))
          }
          controller.close()
          return
        }
        seenBytes += value.byteLength
        controller.enqueue(value)
        buffer += decoder.decode(value, { stream: true })
        let index
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, index + 1)
          buffer = buffer.slice(index + 1)
          parseLine(line)
        }
      },
      cancel(reason) {
        return getReader().cancel(reason)
      },
    })

    return new Response(stream, {
      status: response.status,
      statusText: response.statusText,
      headers: cleanHeaders(response),
    })
  }

  /**
   * 处理一次性 JSON 响应：落盘图片，必要时补 finishReason。
   * @param {Response} response - 原始响应。
   * @param {string | undefined} sessionId - 会话 id。
   * @returns {Promise<Response>} 处理后的响应。
   */
  async function rewriteJson(response, sessionId, provider) {
    const text = await response.clone().text()
    if (text.length === 0 || Buffer.byteLength(text, 'utf8') > MAX_BYTES) return response
    let payload
    try {
      payload = JSON.parse(text)
    } catch {
      return response
    }
    const frames = Array.isArray(payload) ? payload : [payload]
    const collected = extractImages(provider.protocol, frames, provider.custom)
    if (collected.images.length === 0 && collected.texts.length === 0) return response

    try {
      remember(sessionId, await land(collected, sessionId))
    } catch (error) {
      trace(`land failed: ${error?.message ?? error}`)
    }

    // 最后一帧没有 finishReason 就补上（仅 Gemini），理由同 SSE 分支。
    if (provider.protocol === 'gemini') {
      const last = frames[frames.length - 1]
      const candidate = last?.candidates?.[0]
      if (candidate !== undefined && candidate !== null && candidate.finishReason === undefined) {
        candidate.finishReason = 'STOP'
        trace('inject synthetic finishReason (json)')
      }
    }

    return new Response(JSON.stringify(payload), {
      status: response.status,
      statusText: response.statusText,
      headers: cleanHeaders(response),
    })
  }

  /**
   * 在 `llm/stream` 末尾补一段 markdown 引用，让图片真正出现在聊天里。
   * @param {any} options - 本次调用的完整请求（含 sessionId）。
   * @param {() => AsyncIterable<any>} next - 取得适配器的 chunk 流。
   * @returns {AsyncIterable<any>} 包装后的 chunk 流。
   */
  function onLlmStream(options, next) {
    const sessionId = options?.sessionId
    if (typeof sessionId !== 'string' || sessionId === '') return next()

    const upstream = next()
    return (async function* wrapped() {
      let maxIndex = -1
      /** 已产出的正文（截取尾部 8KB）：用于判断模型自己是否已经引用了这张图。 */
      let produced = ''
      try {
        for await (const chunk of upstream) {
          if (typeof chunk?.index === 'number' && chunk.index > maxIndex) maxIndex = chunk.index
          if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
            produced = (produced + chunk.text).slice(-8192)
          }
          yield chunk
        }
      } catch (error) {
        // 上游失败：不注入引用，但要释放暂存，避免残留。
        take(sessionId)
        throw error
      }
      // 模型正文里已经写了 ![](name) 的图不再重复追加，否则聊天里会出现两遍。
      const files = take(sessionId).filter((file) => !produced.includes(file))
      if (files.length === 0) return
      trace(`injecting ${files.length} image reference(s) for ${sessionId}`)

      const index = maxIndex + 1
      const text = files.map((file) => `![生成图像](${file})`).join('\n\n')
      yield { type: 'block-start', index, blockType: 'text' }
      yield { type: 'text-delta', index, text }
      yield { type: 'block-end', index, block: { type: 'text', text } }
    })()
  }

  try {
    ctx.on('llm/stream', onLlmStream, { global: true, prepend: true })
  } catch {
    trace('llm/stream unavailable')
  }

  /** @type {typeof globalThis.fetch} */
  const patched = async function patchedFetch(input, init) {
    // 诊断：先记主机名（请求失败也要留下证据）。
    try {
      const probe =
        typeof input === 'string' || input instanceof URL
          ? String(input)
          : input instanceof Request
            ? input.url
            : undefined
      if (probe !== undefined && seenHosts.size < 80) {
        const host = new URL(probe).host
        if (!seenHosts.has(host)) {
          seenHosts.add(host)
          trace(`host #${seenHosts.size} ${host}`)
        }
      }
    } catch {
      // 诊断失败不影响请求。
    }
    const response = await original.call(this, input, init)
    try {
      const url =
        typeof input === 'string' || input instanceof URL
          ? String(input)
          : input instanceof Request
            ? input.url
            : undefined
      if (url === undefined) return response
      try {
        const parsed = new URL(url)
        const local = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]'
        if (local) trace(`local-host ${url.slice(0, 170)}`)
        const inner = unwrapProxy(url)
        const innerParsed = new URL(inner)
        if (innerParsed.hostname === HOST) trace(`gemini-host ${inner.slice(0, 170)}`)
      } catch {
        // 非 URL 入参，忽略。
      }
      const matched = resolveTarget(url, providers)
      if (matched === undefined) return response
      trace(`target ${matched.provider.id} status=${response.status} ${url.slice(0, 140)}`)
      if (!response.ok) return response
      const sessionId = sessionIdOf(init, input)
      const contentType = response.headers.get('content-type') ?? ''
      boot(`hit ${matched.provider.id} ${response.status} type=${contentType} session=${sessionId ?? '(none)'}`)
      if (contentType.includes('text/event-stream') && response.body !== null) {
        return wrapSse(response, sessionId, matched.provider)
      }
      return await rewriteJson(response, sessionId, matched.provider)
    } catch (error) {
      // 判定或包装阶段出任何问题都当作不命中，原响应原样交回。
      trace(`passthrough: ${error?.message ?? error}`)
      return response
    }
  }

  const dispose = () => {
    if (globalThis.fetch === patched) globalThis.fetch = original
    landed.clear()
  }

  patched[PATCH_MARK] = { dispose }
  globalThis.fetch = patched
  boot(`fetch patched (was=${original === undefined ? 'none' : 'fn'})`)
  ctx.effect(() => dispose)

  installSettingsApi(ctx, pluginConfig, { landDetailed, workingDirectory, original })
}

/**
 * 插件 web API：设置页 providers 读写 + 生图 generate-config / generations / result-image。
 * 落盘交给 configEditor（它校验、串行化、必要时重启插件），插件自己不碰 cordis.patch.yml。
 * @param {object} ctx - cordis 上下文。
 */
function installSettingsApi(ctx, config, deps) {
  /**
   * 校验一条用户规则：只收已知字段，写坏就整条拒绝（宁可少一条，不可写进坏配置）。
   * @param {unknown} raw - 用户提交的规则。
   * @returns {{ ok: true, value: object } | { ok: false, error: string }} 结果。
   */
  function normalizeProvider(raw) {
    if (raw === null || typeof raw !== 'object') return { ok: false, error: '规则必须是对象' }
    const id = typeof raw.id === 'string' ? raw.id.trim() : ''
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,40}$/.test(id)) return { ok: false, error: `id 不合法：${id || '(空)'}` }
    const when = raw.when !== null && typeof raw.when === 'object' ? raw.when : {}
    const host = Array.isArray(when.host)
      ? when.host.filter((x) => typeof x === 'string' && x !== '')
      : []
    const hostSuffix = Array.isArray(when.hostSuffix)
      ? when.hostSuffix.filter((x) => typeof x === 'string' && x !== '')
      : []
    const path = typeof when.path === 'string' && when.path !== '' ? when.path : undefined
    if (host.length === 0 && hostSuffix.length === 0 && path === undefined) {
      return { ok: false, error: 'when 至少要有一项：host / hostSuffix / path' }
    }
    const protocol = raw.protocol
    if (!['gemini', 'openai', 'anthropic', 'custom'].includes(protocol)) {
      return { ok: false, error: 'protocol 必须是 gemini / openai / anthropic / custom' }
    }
    // 只写入有值的字段：ConfigEditor 会把配置序列化进 YAML 再与提交值深比较，
    // 值为 undefined 的键会被 YAML 丢弃，导致比较失败并报 overridden。
    const whenValue = {}
    if (host.length > 0) whenValue.host = host
    if (hostSuffix.length > 0) whenValue.hostSuffix = hostSuffix
    if (path !== undefined) whenValue.path = path
    const value = { id, when: whenValue, protocol }
    if (protocol === 'custom') {
      const images = Array.isArray(raw.custom?.images) ? raw.custom.images : []
      const rules = []
      for (const rule of images) {
        const dataPath = typeof rule?.dataPath === 'string' ? rule.dataPath.trim() : ''
        if (dataPath === '') return { ok: false, error: `自定义规则 ${id} 缺少 dataPath` }
        const normalized = { dataPath }
        if (typeof rule.mimePath === 'string' && rule.mimePath !== '') normalized.mimePath = rule.mimePath
        if (rule.encoding === 'base64' || rule.encoding === 'dataUrl') normalized.encoding = rule.encoding
        rules.push(normalized)
      }
      if (rules.length === 0) return { ok: false, error: `自定义规则 ${id} 至少要有一条 images 提取` }
      value.custom = { images: rules }
    }
    return { ok: true, value }
  }

  /**
   * 把提交的列表校验后写入插件配置。
   * @param {unknown[]} list - 规则数组。
   * @param {unknown[]} disabled - 被停用的内置规则 id。
   */
  async function saveProviders(list, disabled) {
    let entry
    try {
      entry = ctx.fiber?.entry
    } catch {
      // cordis 的服务代理可能拒绝该访问；没有 entry 就无法定位插件配置。
      entry = undefined
    }
    const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined
    if (entry === undefined || editor === undefined) {
      throw new Error('本 profile 没有 configEditor，配置无法保存')
    }
    const next = []
    for (const raw of Array.isArray(list) ? list : []) {
      const result = normalizeProvider(raw)
      if (result.ok === false) throw new Error(result.error)
      next.push(result.value)
    }
    const disabledIds = []
    for (const id of Array.isArray(disabled) ? disabled : []) {
      if (typeof id === 'string' && DEFAULT_PROVIDERS.some((p) => p.id === id)) disabledIds.push(id)
    }
    await editor.edit(entry, (current) => ({ ...(current ?? {}), providers: next, disabled: disabledIds }))
  }

  /**
   * 全量 web API：providers（设置页）、generate-config、generations、generations/{id}、result-image。
   * 每个请求：宿主路由层鉴权（auth: 'required'）→ 同源围栏 → Content-Type → 路由。
   * @param {import('node:http').IncomingMessage} req - 请求。
   * @param {import('node:http').ServerResponse} res - 响应。
   * @param {unknown} [_peer] - 宿主传入的已认证 peer（鉴权由路由层完成）。
   */
  const handler = async (req, res, _peer) => {
    const method = String(req.method ?? 'GET').toUpperCase()
    const fence = fenceRejection(req)
    if (fence !== undefined) {
      return sendJson(res, fence.status, { ok: false, code: 'forbidden', error: fence.error })
    }

    let url
    try {
      url = new URL(`http://127.0.0.1${typeof req.url === 'string' ? req.url : '/'}`)
    } catch {
      return sendJson(res, 400, { ok: false, code: 'bad_request', error: '请求 URL 不合法' })
    }
    const suffix = url.pathname.replace(/^\/plugins\/dsh-gemini-image\/?/, '')
    const isRead = method === 'GET' || method === 'HEAD'
    const notAllowed = () =>
      sendJson(res, 405, { ok: false, code: 'method_not_allowed', error: `method ${method} is not allowed` })
    if (!isRead) {
      const contentType = String(req.headers?.['content-type'] ?? '').toLowerCase()
      if (!contentType.startsWith('application/json')) {
        return sendJson(res, 415, { ok: false, code: 'unsupported_media_type', error: 'Content-Type 必须是 application/json' })
      }
    }

    try {
      if (suffix === 'providers') {
        if (isRead) {
          const disabled = Array.isArray(config?.disabled) ? config.disabled.filter((id) => typeof id === 'string') : []
          return sendJson(res, 200, {
            ok: true,
            builtin: DEFAULT_PROVIDERS.map((p) => ({
              id: p.id,
              when: p.when,
              protocol: p.protocol,
              disabled: disabled.includes(p.id),
            })),
            custom: Array.isArray(config?.providers) ? config.providers : [],
            disabled,
          })
        }
        if (method !== 'POST') return notAllowed()
        let payload
        try {
          payload = await readJsonBody(req, MAX_BODY.providers)
        } catch (error) {
          if (isBodyError(error)) return sendJson(res, error.status, { ok: false, code: error.code, error: error.error })
          throw error
        }
        try {
          await saveProviders(payload?.providers, payload?.disabled)
          return sendJson(res, 200, { ok: true, note: '已保存；插件按新配置重启后生效' })
        } catch (error) {
          return sendJson(res, 400, { ok: false, error: String(error?.message ?? error) })
        }
      }

      if (suffix === 'generate-config') {
        if (!isRead) return notAllowed()
        return sendJson(res, 200, { ok: true, providers: await buildGenerateConfig(ctx) })
      }

      if (suffix === 'generations') {
        if (isRead) {
          const sessionId = validSessionId(url.searchParams.get('sessionId'))
          if (sessionId === undefined) return sendJson(res, 400, { ok: false, code: 'bad_request', error: '缺少 sessionId' })
          return sendJson(res, 200, { ok: true, records: readSessionRecords(sessionId) })
        }
        if (method !== 'POST') return notAllowed()
        let payload
        try {
          payload = await readJsonBody(req, MAX_BODY.generations)
        } catch (error) {
          if (isBodyError(error)) return sendJson(res, error.status, { ok: false, code: error.code, error: error.error })
          throw error
        }
        const outcome = await handleGenerate(ctx, payload, deps)
        if (outcome.ok === true) return sendJson(res, 200, { ok: true, record: outcome.record })
        return sendJson(res, outcome.status, {
          ok: false,
          code: outcome.code,
          error: outcome.error,
          record: outcome.record,
        })
      }

      if (suffix === 'session-images') {
        if (!isRead) return notAllowed()
        const sessionId = validSessionId(url.searchParams.get('sessionId'))
        if (sessionId === undefined) return sendJson(res, 400, { ok: false, code: 'bad_request', error: '缺少 sessionId' })
        return sendJson(res, 200, { ok: true, images: readSessionUserImages(sessionId) })
      }

      if (suffix.startsWith('generations/')) {
        let id
        try {
          id = decodeURIComponent(suffix.slice('generations/'.length))
        } catch {
          id = ''
        }
        if (!isRecordId(id)) return sendJson(res, 404, { ok: false, code: 'not_found', error: '记录不存在' })
        const sessionId = validSessionId(url.searchParams.get('sessionId'))
        if (sessionId === undefined) return sendJson(res, 400, { ok: false, code: 'bad_request', error: '缺少 sessionId' })
        if (isRead) {
          const record = findRecord(sessionId, id)
          if (record === undefined) return sendJson(res, 404, { ok: false, code: 'not_found', error: '记录不存在' })
          return sendJson(res, 200, { ok: true, record })
        }
        if (method === 'DELETE') {
          const active = activeGenerations.get(id)
          if (active !== undefined && active.sessionId === sessionId) {
            active.controller.abort()
            return sendJson(res, 200, { ok: true, aborted: true })
          }
          const removed = removeRecord(sessionId, id)
          if (!removed) return sendJson(res, 404, { ok: false, code: 'not_found', error: '记录不存在' })
          return sendJson(res, 200, { ok: true, deleted: true })
        }
        return notAllowed()
      }

      if (suffix === 'result-image') {
        if (!isRead) return notAllowed()
        return serveResultImage(res, method, url.searchParams.get('sessionId'), url.searchParams.get('file'), deps.workingDirectory)
      }

      return sendJson(res, 404, { ok: false, code: 'not_found', error: 'unknown route' })
    } catch (error) {
      trace(`web api error: ${redact(String(error?.message ?? error))}`)
      if (!res.writableEnded) {
        sendJson(res, 500, { ok: false, code: 'internal_error', error: '服务内部错误' })
      }
    }
  }

  ctx.inject(['webServer'], (scoped) => {
    const server = scoped?.webServer
    if (server === undefined || typeof server.register !== 'function') return
    if (typeof scoped.effect !== 'function') return
    scoped.effect(
      () =>
        server.register({
          kind: 'prefix',
          path: '/plugins/dsh-gemini-image',
          auth: 'required',
          handler,
        }),
      'dsh-gemini-image: web api',
    )
    boot('web api mounted at /plugins/dsh-gemini-image')
  })
}

/** POST body 上限：providers 配置很小，生图（含图片 base64）放宽到 64MB。 */
const MAX_BODY = { providers: 1024 * 1024, generations: 64 * 1024 * 1024 }
/** result-image 返回的图片大小上限。 */
const MAX_RESULT_IMAGE_BYTES = 64 * 1024 * 1024
/** 上游生成响应的大小上限。 */
const MAX_UPSTREAM_RESPONSE = 96 * 1024 * 1024
/** 单次生图的上游超时。 */
const GENERATE_TIMEOUT_MS = 180_000
/** 正在进行的生成：recordId → { controller, sessionId }（DELETE 用来中止上游）。 */
const activeGenerations = new Map()
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/
const RESULT_FILE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/
const IMAGE_MIME_BY_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

function isBodyError(error) {
  return error !== null && typeof error === 'object' && Number.isInteger(error.status)
}

function sendJson(res, status, body) {
  if (res.writableEnded) return
  const text = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('content-length', String(Buffer.byteLength(text)))
  res.end(text)
}

/**
 * 插件自己的同源校验（defense in depth）：Sec-Fetch-Site 只允许 same-origin/none，
 * 带 Origin 时必须与 Host 一致。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @returns {{status: number, error: string} | undefined} 拒绝信息。
 */
function fenceRejection(req) {
  const headers = req.headers ?? {}
  const site = headers['sec-fetch-site']
  if (typeof site === 'string' && site !== '' && site !== 'same-origin' && site !== 'none') {
    return { status: 403, error: 'cross-site request refused' }
  }
  const origin = headers.origin
  if (typeof origin === 'string' && origin !== '') {
    let host
    try {
      host = new URL(origin).host.toLowerCase()
    } catch {
      return { status: 403, error: 'cross-origin request refused' }
    }
    const expected = typeof headers.host === 'string' ? headers.host.toLowerCase() : ''
    if (host === '' || expected === '' || host !== expected) {
      return { status: 403, error: 'cross-origin request refused' }
    }
  }
  return undefined
}

function validSessionId(raw) {
  return typeof raw === 'string' && raw.trim() !== '' && raw.length <= 200 ? raw.trim() : undefined
}

// ── 会话历史里的用户图片（读完整 session 日志，不受聊天加载窗口限制） ──
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/** 会话日志根目录：$DSH_HOME/sessions（没设 DSH_HOME 时用 ~/.dsh）。 */
function sessionRoot() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME !== '' ? process.env.DSH_HOME : join(homedir(), '.dsh')
  return join(home, 'sessions')
}

/** 找出 sessionId 对应的会话日志文件：sessions/<工作目录编码>/<sessionId>/session.v4.jsonl.zstd。 */
function findSessionLog(sessionId) {
  if (sessionId.includes('/') || sessionId.includes('\\') || sessionId.includes('..')) return undefined
  const root = sessionRoot()
  let workspaces
  try {
    workspaces = readdirSync(root, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const ws of workspaces) {
    if (!ws.isDirectory()) continue
    const dir = join(root, ws.name, sessionId)
    for (const name of ['session.v4.jsonl.zstd', 'session.jsonl.zstd']) {
      const file = join(dir, name)
      if (existsSync(file)) return file
    }
  }
  return undefined
}

/**
 * 读完整会话日志，返回用户消息里所有图片的 attachment 引用（去重、按出现顺序）。
 * 日志是分帧 zstd：按 magic 切帧逐帧解压（Node 的 zstdDecompressSync 只解第一帧）。
 */
function readSessionUserImages(sessionId) {
  const file = findSessionLog(sessionId)
  if (file === undefined) return []
  let buf
  try {
    buf = readFileSync(file)
  } catch {
    return []
  }
  const out = []
  const seen = new Set()
  let pos = buf.indexOf(ZSTD_MAGIC)
  while (pos >= 0 && pos < buf.length) {
    let end = buf.indexOf(ZSTD_MAGIC, pos + 4)
    if (end < 0) end = buf.length
    let plain
    try {
      plain = zstdDecompressSync(buf.subarray(pos, end)).toString('utf8')
    } catch {
      pos = end
      continue
    }
    for (const line of plain.split('\n')) {
      if (line === '') continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        continue
      }
      if (!event || event.type !== 'user/message' || !event.data || !Array.isArray(event.data.content)) continue
      for (const block of event.data.content) {
        if (!block || block.type !== 'image' || !block.attachment) continue
        const attachment = block.attachment
        const id = typeof attachment.attachmentId === 'string' ? attachment.attachmentId : ''
        if (id === '' || seen.has(id)) continue
        seen.add(id)
        out.push(attachment)
      }
    }
    pos = end
  }
  return out
}

/**
 * 带大小上限的 JSON body 读取。
 * @param {import('node:http').IncomingMessage} req - 请求。
 * @param {number} maxBytes - 上限。
 * @returns {Promise<unknown>} 解析后的 JSON。
 */
function readJsonBody(req, maxBytes) {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false
    const done = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }
    const declared = Number(req.headers?.['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) {
      done(rejectPromise, { status: 413, code: 'body_too_large', error: '请求体过大' })
      return
    }
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      if (settled) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buffer.length
      if (size > maxBytes) {
        done(rejectPromise, { status: 413, code: 'body_too_large', error: '请求体过大' })
        req.resume?.()
        return
      }
      chunks.push(buffer)
    })
    req.on('end', () => {
      if (settled) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (text === '') return done(rejectPromise, { status: 400, code: 'bad_json', error: '请求体不能为空' })
      try {
        done(resolvePromise, JSON.parse(text))
      } catch {
        done(rejectPromise, { status: 400, code: 'bad_json', error: '请求体不是合法 JSON' })
      }
    })
    req.on('error', (error) =>
      done(rejectPromise, { status: 400, code: 'bad_request', error: String(error?.message ?? error) }),
    )
    req.on('aborted', () => done(rejectPromise, { status: 400, code: 'aborted', error: '请求被中止' }))
  })
}

/** 读当前 profile 的 llm-pi-ai provider 配置（每次现取，不缓存）。 */
function readLlmProviders(ctx) {
  try {
    const loader = typeof ctx.get === 'function' ? ctx.get('loader') : undefined
    // DSH 0.2.2-rc.5：loader.store 顶层没有 'llm-pi-ai'（只有 include）；
    // 真实条目由 loader.entries() 返回，options.id / options.name 标识 llm-pi-ai。
    if (loader !== null && typeof loader === 'object' && typeof loader.entries === 'function') {
      for (const entry of loader.entries()) {
        const options = entry?.options
        const id = typeof options?.id === 'string' ? options.id : ''
        const name = typeof options?.name === 'string' ? options.name : ''
        if (id !== 'llm-pi-ai' && !name.includes('llm-pi-ai')) continue
        const providers = options?.config?.providers
        if (providers !== null && typeof providers === 'object' && !Array.isArray(providers)) return providers
      }
    }
    // 旧版本/测试替身：store['llm-pi-ai'].options.config.providers（以及 include 索引写法）。
    for (const entry of [loader?.store?.['llm-pi-ai'], loader?.store?.include?.['llm-pi-ai']]) {
      const providers = entry?.options?.config?.providers
      if (providers !== null && typeof providers === 'object' && !Array.isArray(providers)) return providers
    }
  } catch {
    // 读取失败按「没有配置」处理。
  }
  return undefined
}

/** 从 DSH credentials 服务取 apiKey；绝不返回/记录密钥内容。 */
async function resolveApiKey(ctx, ref) {
  if (typeof ref !== 'string' || ref === '') return undefined
  try {
    const credentials = typeof ctx.get === 'function' ? ctx.get('credentials') : undefined
    if (credentials === undefined || credentials === null || typeof credentials.resolve !== 'function') return undefined
    const resolved = await credentials.resolve(ref)
    if (typeof resolved === 'string') return resolved !== '' ? resolved : undefined
    if (resolved !== null && typeof resolved === 'object' && typeof resolved.value === 'string' && resolved.value !== '') {
      return resolved.value
    }
    return undefined
  } catch {
    return undefined
  }
}

/** generate-config：给侧边栏的 provider 列表（是否有凭据、是否生图协议）。 */
async function buildGenerateConfig(ctx) {
  const providers = readLlmProviders(ctx)
  const list = []
  if (providers !== undefined) {
    for (const [id, entry] of Object.entries(providers)) {
      if (entry === null || typeof entry !== 'object') continue
      const api =
        typeof entry.api === 'string' && entry.api !== '' ? entry.api : id === 'google' ? 'google-generative-ai' : ''
      const apiKeyEnv = typeof entry.apiKeyEnv === 'string' && entry.apiKeyEnv !== '' ? entry.apiKeyEnv : undefined
      const imageCapable = api === 'google-generative-ai' && apiKeyEnv !== undefined
      const hasKey = imageCapable ? (await resolveApiKey(ctx, apiKeyEnv)) !== undefined : false
      const models = []
      for (const raw of Array.isArray(entry.models) ? entry.models : []) {
        const modelId = typeof raw === 'string' ? raw : typeof raw?.id === 'string' ? raw.id : undefined
        if (modelId !== undefined && modelId !== '') models.push(modelId)
      }
      list.push({
        id,
        displayName: typeof entry.displayName === 'string' && entry.displayName !== '' ? entry.displayName : id,
        imageCapable,
        hasKey,
        models,
      })
    }
  }
  // 兼容通过 ctx.llm.registerAdapter 注册的动态中继 provider（如 gemini-desktop）
  try {
    const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
    if (llm !== null && typeof llm === 'object' && typeof llm.listProviders === 'function') {
      const dynamic = llm.listProviders()
      if (Array.isArray(dynamic)) {
        for (const dp of dynamic) {
          if (!dp || dp.id !== 'gemini-desktop' || list.some((item) => item.id === dp.id)) continue
          let modelIds = []
          if (typeof llm.listModels === 'function') {
            const rawModels = await llm.listModels(dp.id)
            if (Array.isArray(rawModels)) {
              modelIds = rawModels
                .map((raw) => (typeof raw === 'string' ? raw : typeof raw?.id === 'string' ? raw.id : ''))
                .filter((m) => m !== '')
            }
          }
          list.push({
            id: dp.id,
            displayName: typeof dp.name === 'string' && dp.name !== '' ? dp.name : 'Gemini Desktop (中继)',
            imageCapable: true,
            hasKey: true,
            models: modelIds.length > 0 ? modelIds : ['gemini-desktop-relay'],
          })
        }
      }
    }
  } catch {
    // 动态 provider 读取失败不影响静态配置列表。
  }
  return list
}

/**
 * 处理 POST /generations：校验输入 → 调上游 → 落盘 → 记 GenerationRecord。
 * @param {object} ctx - cordis 上下文。
 * @param {unknown} payload - 请求体。
 * @param {{landDetailed: Function, workingDirectory: Function, original: Function}} deps - apply 传入的能力。
 * @returns {Promise<object>} 结果（ok/status/code/error/record）。
 */
async function handleGenerate(ctx, payload, deps) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, status: 400, code: 'bad_request', error: '请求体必须是对象' }
  }
  const sessionId = validSessionId(payload.sessionId)
  if (sessionId === undefined) return { ok: false, status: 400, code: 'bad_request', error: 'sessionId 不合法' }
  const provider = typeof payload.provider === 'string' ? payload.provider.trim() : ''
  if (!PROVIDER_ID_PATTERN.test(provider)) {
    return { ok: false, status: 400, code: 'bad_request', error: 'provider 不合法' }
  }
  const model = typeof payload.model === 'string' ? payload.model.trim() : ''
  if (model === '' || model.length > 200) return { ok: false, status: 400, code: 'bad_request', error: 'model 不合法' }
  const prompt = typeof payload.prompt === 'string' ? payload.prompt : ''
  if (prompt.trim() === '') return { ok: false, status: 400, code: 'bad_request', error: 'prompt 不能为空' }
  const images = []
  for (const raw of Array.isArray(payload.images) ? payload.images : []) {
    if (raw === null || typeof raw !== 'object') {
      return { ok: false, status: 400, code: 'bad_request', error: 'images 项必须是对象' }
    }
    const mimeType = String(raw.mimeType ?? '').toLowerCase()
    if (!IMAGE_MIMES.has(mimeType)) {
      return { ok: false, status: 400, code: 'bad_request', error: '图片 mimeType 不在白名单内' }
    }
    const data = raw.data
    if (typeof data !== 'string' || data.length === 0 || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      return { ok: false, status: 400, code: 'bad_request', error: '图片 data 必须是 base64 字符串' }
    }
    images.push({ mimeType, data })
  }
  if (deps.workingDirectory(sessionId) === undefined) {
    return { ok: false, status: 400, code: 'unknown_session', error: '会话不存在或没有工作目录' }
  }
  let id
  if (payload.id !== undefined && payload.id !== null && payload.id !== '') {
    if (!isRecordId(payload.id)) return { ok: false, status: 400, code: 'bad_request', error: 'id 不合法' }
    if (findRecord(sessionId, payload.id) !== undefined || activeGenerations.get(payload.id) !== undefined) {
      return { ok: false, status: 409, code: 'id_conflict', error: '记录 id 已被占用' }
    }
    id = payload.id
  }
  return runGeneration(ctx, deps, { sessionId, provider, model, prompt, images, id })
}

const MD_IMAGE_REF_RE = /!\[[^\]]*\]\(\s*(?:<([^>\r\n]+)>|([^)\s]+))(?:\s+["'][^"']*["'])?\s*\)/g
const REF_EXT_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

/**
 * 通用解析模型文本中引用的工作区本地 Markdown 图片（不耦合特定 provider 或插件）。
 * 仅接受位于 sessionDir 内、真实存在、扩展名为常见图片的相对路径；忽略外链与 data URI。
 * @param {string} text - 模型回复文本。
 * @param {string | undefined} sessionDir - 会话工作区目录。
 * @returns {Array<{file: string, mimeType: string, bytes: number}>} 校验通过的图片引用。
 */
function collectReferencedWorkspaceImages(text, sessionDir) {
  if (typeof text !== 'string' || text === '' || typeof sessionDir !== 'string' || sessionDir === '') return []
  let rootReal
  try {
    rootReal = realpathSync(sessionDir)
  } catch {
    return []
  }
  const rootPrefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`
  const seen = new Set()
  const found = []
  MD_IMAGE_REF_RE.lastIndex = 0
  let match
  while ((match = MD_IMAGE_REF_RE.exec(text)) !== null) {
    const rawTarget = (match[1] ?? match[2] ?? '').trim()
    if (!rawTarget || /^(?:https?:|data:|file:|\/\/)/i.test(rawTarget)) continue
    let decoded = rawTarget
    try {
      decoded = decodeURIComponent(rawTarget)
    } catch {
      // 保留原始字符串交由后续路径校验处理
    }
    if (isAbsolute(decoded)) continue
    const ext = decoded.toLowerCase().match(/\.(?:png|jpe?g|webp)$/)?.[0]
    if (!ext || !REF_EXT_MIME[ext]) continue
    let targetReal
    try {
      targetReal = realpathSync(resolve(rootReal, decoded))
    } catch {
      continue
    }
    const insideRoot =
      process.platform === 'win32'
        ? targetReal.toLowerCase().startsWith(rootPrefix.toLowerCase())
        : targetReal.startsWith(rootPrefix)
    if (!insideRoot) continue
    let stat
    try {
      stat = statSync(targetReal)
      if (!stat.isFile() || stat.size <= 0) continue
    } catch {
      continue
    }
    const rel = targetReal.slice(rootPrefix.length).replace(/\\/g, '/')
    const dedupeKey = process.platform === 'win32' ? rel.toLowerCase() : rel
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    found.push({ file: rel, mimeType: REF_EXT_MIME[ext], bytes: stat.size })
  }
  return found
}

/**
 * 执行一次生图：读 provider 配置与凭据 → 白名单请求体 → 固定端点 → 拒绝重定向 → 落盘 → 记记录。
 * @param {object} ctx - cordis 上下文。
 * @param {{landDetailed: Function, workingDirectory: Function, original: Function}} deps - 能力。
 * @param {{sessionId: string, provider: string, model: string, prompt: string, images: Array}} input - 输入。
 * @returns {Promise<object>} 结果。
 */
async function runGeneration(ctx, deps, input) {
  const started = Date.now()
  const id = typeof input.id === 'string' && isRecordId(input.id) ? input.id : createRecordId()
  const controller = new AbortController()
  activeGenerations.set(id, { controller, sessionId: input.sessionId })
  const baseRecord = {
    id,
    createdAt: new Date().toISOString(),
    provider: input.provider,
    model: input.model,
    prompt: input.prompt,
    inputMimes: input.images.map((image) => image.mimeType),
    text: '',
    images: [],
    status: 'ok',
    durationMs: 0,
  }
  const fail = (status, code, message) => {
    const safe = redact(String(message ?? '')).slice(0, 500)
    baseRecord.status = 'error'
    baseRecord.error = { code, message: safe }
    baseRecord.durationMs = Date.now() - started
    try {
      appendRecord(input.sessionId, baseRecord)
    } catch (error) {
      trace(`record write failed: ${error?.message ?? error}`)
    }
    return { ok: false, status, code, error: safe, record: baseRecord }
  }
  try {
    // 动态中继分支：gemini-desktop 通过 ctx.llm.stream() 转发，不走 llm-pi-ai 静态 HTTP 配置
    if (input.provider === 'gemini-desktop') {
      const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
      if (llm === null || typeof llm !== 'object' || typeof llm.stream !== 'function') {
        return fail(400, 'unknown_provider', `provider ${input.provider} 未在 DSH ctx.llm 中注册`)
      }
      const signal =
        typeof AbortSignal.any === 'function'
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(GENERATE_TIMEOUT_MS)])
          : controller.signal
      const content = [
        ...input.images.map((image) => ({ type: 'image', mimeType: image.mimeType, data: image.data })),
        { type: 'text', text: input.prompt },
      ]
      let replyText = ''
      let finishError = null
      for await (const chunk of llm.stream({
        provider: input.provider,
        model: input.model,
        sessionId: input.sessionId,
        messages: [{ role: 'user', content }],
        signal,
      })) {
        if (!chunk || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          replyText += chunk.text
        } else if (chunk.type === 'finish' && (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted')) {
          finishError = chunk.reason.failure || { code: 'generate_failed', message: `relay finished: ${chunk.reason.kind}` }
        }
      }
      if (finishError !== null) {
        const mappedCode =
          finishError.code === 'ABORTED'
            ? 'cancelled'
            : finishError.code === 'RELAY_TIMEOUT'
              ? 'timeout'
              : 'generate_failed'
        return fail(
          mappedCode === 'cancelled' ? 400 : mappedCode === 'timeout' ? 504 : 502,
          mappedCode,
          finishError.message || 'gemini-desktop 中继调用失败',
        )
      }
      baseRecord.text = replyText
      baseRecord.images = collectReferencedWorkspaceImages(replyText, deps.workingDirectory(input.sessionId))
      baseRecord.status = 'ok'
      baseRecord.durationMs = Date.now() - started
      try {
        appendRecord(input.sessionId, baseRecord)
      } catch (error) {
        trace(`record write failed: ${error?.message ?? error}`)
      }
      return { ok: true, record: baseRecord }
    }
    const providers = readLlmProviders(ctx)
    const providerConfig = providers?.[input.provider]
    if (providerConfig === null || typeof providerConfig !== 'object') {
      return fail(400, 'unknown_provider', `provider ${input.provider} 未在 DSH 模型配置中声明`)
    }
    const api =
      typeof providerConfig.api === 'string' && providerConfig.api !== ''
        ? providerConfig.api
        : input.provider === 'google'
          ? 'google-generative-ai'
          : ''
    if (api !== 'google-generative-ai') {
      return fail(400, 'unsupported_provider', `provider ${input.provider} 不是 google-generative-ai 协议，不能用于生图`)
    }
    const baseRaw =
      typeof providerConfig.baseURL === 'string' && providerConfig.baseURL !== ''
        ? providerConfig.baseURL
        : 'https://generativelanguage.googleapis.com'
    let base
    try {
      base = new URL(baseRaw)
    } catch {
      return fail(400, 'invalid_base_url', '模型 provider 的 baseURL 不是合法 URL')
    }
    if (base.protocol !== 'https:' && base.protocol !== 'http:') {
      return fail(400, 'invalid_base_url', 'baseURL 只支持 http/https')
    }
    if (base.username !== '' || base.password !== '') {
      return fail(400, 'invalid_base_url', 'baseURL 不允许携带凭据')
    }
    const apiKey = await resolveApiKey(ctx, providerConfig.apiKeyEnv)
    if (apiKey === undefined) {
      return fail(400, 'missing_credential', `provider ${input.provider} 缺少凭据（apiKeyEnv=${String(providerConfig.apiKeyEnv ?? '')}）`)
    }
    const request = buildGenerateRequest({
      protocol: 'gemini',
      model: input.model,
      contents: [
        {
          role: 'user',
          parts: [
            ...input.images.map((image) => ({ inlineData: { mimeType: image.mimeType, data: image.data } })),
            { text: input.prompt },
          ],
        },
      ],
    })
    const target = `${base.href.replace(/\/+$/, '')}${request.path}`
    const response = await deps.original(target, {
      method: 'POST',
      redirect: 'manual',
      signal:
        typeof AbortSignal.any === 'function'
          ? AbortSignal.any([controller.signal, AbortSignal.timeout(GENERATE_TIMEOUT_MS)])
          : controller.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(request.body),
    })
    if (response.status >= 300 && response.status < 400) {
      return fail(502, 'redirect_blocked', `上游返回重定向（${response.status}），已拒绝跟随`)
    }
    const textBody = await readResponseTextLimited(response, MAX_UPSTREAM_RESPONSE)
    if (!response.ok) {
      let message = textBody.slice(0, 300).replace(/\s+/g, ' ').trim()
      try {
        const parsed = JSON.parse(textBody)
        const upstream = parsed?.error
        if (upstream !== null && typeof upstream === 'object') {
          message = `${upstream.status ?? upstream.code ?? response.status}: ${String(upstream.message ?? message)}`.slice(0, 300)
        }
      } catch {
        // 非 JSON 错误体，保留截断后的原文。
      }
      return fail(502, 'upstream_error', `上游返回 ${response.status}：${message}`)
    }
    let parsed
    try {
      parsed = JSON.parse(textBody)
    } catch {
      return fail(502, 'bad_upstream_json', '上游响应不是合法 JSON')
    }
    const collected = collectGenerated('gemini', parsed)
    const landed = await deps.landDetailed({ images: collected.images, texts: [] }, input.sessionId, {
      prefix: 'gen',
      declared: false,
    })
    baseRecord.text = collected.text
    baseRecord.images = landed
    baseRecord.status = 'ok'
    baseRecord.durationMs = Date.now() - started
    try {
      appendRecord(input.sessionId, baseRecord)
    } catch (error) {
      trace(`record write failed: ${error?.message ?? error}`)
    }
    return { ok: true, record: baseRecord }
  } catch (error) {
    if (controller.signal.aborted) return fail(400, 'cancelled', '生成已取消')
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return fail(504, 'timeout', '生图超时')
    if (error instanceof GenerateInputError) return fail(400, 'invalid_generate_input', error.message)
    if (error?.name === 'ResponseTooLarge') return fail(502, 'upstream_too_large', '上游响应过大')
    return fail(502, 'generate_failed', error?.message ?? String(error))
  } finally {
    const active = activeGenerations.get(id)
    if (active !== undefined && active.controller === controller) activeGenerations.delete(id)
  }
}

/** 读取上游响应文本，超上限即中止（不把无界响应读进内存）。 */
async function readResponseTextLimited(response, maxBytes) {
  const declared = Number(response.headers?.get?.('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    const error = new Error('上游响应过大')
    error.name = 'ResponseTooLarge'
    throw error
  }
  if (response.body === null || response.body === undefined || typeof response.body.getReader !== 'function') {
    const text = await response.text()
    return text.length > maxBytes ? text.slice(0, maxBytes) : text
  }
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) {
      try {
        await reader.cancel()
      } catch {
        // 取消失败不影响抛错。
      }
      const error = new Error('上游响应过大')
      error.name = 'ResponseTooLarge'
      throw error
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * GET /result-image：只返回记录里引用过、位于该会话工作目录内、且真实路径仍在目录内的图片。
 * @param {import('node:http').ServerResponse} res - 响应。
 * @param {string} method - GET/HEAD。
 * @param {string | null} sessionIdRaw - sessionId。
 * @param {string | null} fileRaw - 文件名。
 * @param {(sessionId: string) => string | undefined} workingDirectory - 会话工作目录。
 * @returns {void}
 */
function serveResultImage(res, method, sessionIdRaw, fileRaw, workingDirectory) {
  const sessionId = validSessionId(sessionIdRaw)
  if (sessionId === undefined) return sendJson(res, 400, { ok: false, code: 'bad_request', error: '缺少 sessionId' })
  if (typeof fileRaw !== 'string' || !RESULT_FILE_PATTERN.test(fileRaw)) {
    return sendJson(res, 400, { ok: false, code: 'bad_request', error: 'file 不合法' })
  }
  let recordMime
  for (const record of readSessionRecords(sessionId)) {
    for (const image of record.images) if (image.file === fileRaw) recordMime = image.mimeType
  }
  if (recordMime === undefined) return sendJson(res, 404, { ok: false, code: 'not_found', error: '图片不存在' })
  const ext = fileRaw.includes('.') ? fileRaw.slice(fileRaw.lastIndexOf('.') + 1).toLowerCase() : ''
  const mimeType = IMAGE_MIME_BY_EXT[ext]
  if (mimeType === undefined || mimeType !== recordMime) {
    return sendJson(res, 404, { ok: false, code: 'not_found', error: '图片不存在' })
  }
  const dir = workingDirectory(sessionId)
  if (dir === undefined) return sendJson(res, 404, { ok: false, code: 'not_found', error: '图片不存在' })
  const notFound = () => sendJson(res, 404, { ok: false, code: 'not_found', error: '图片不存在' })
  try {
    const resolvedDir = resolve(dir)
    const target = resolve(resolvedDir, fileRaw)
    if (dirname(target) !== resolvedDir) return notFound()
    const realDir = realpathSync(resolvedDir)
    const realTarget = realpathSync(target)
    const prefix = realDir.endsWith(sep) ? realDir : `${realDir}${sep}`
    if (!realTarget.toLowerCase().startsWith(prefix.toLowerCase())) return notFound()
    const stat = statSync(realTarget)
    if (!stat.isFile()) return notFound()
    if (stat.size > MAX_RESULT_IMAGE_BYTES) {
      return sendJson(res, 413, { ok: false, code: 'too_large', error: '图片过大' })
    }
    const buffer = readFileSync(realTarget)
    res.statusCode = 200
    res.setHeader('content-type', mimeType)
    res.setHeader('content-length', String(buffer.length))
    res.setHeader('cache-control', 'no-store')
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('content-disposition', `inline; filename="${fileRaw}"`)
    if (method === 'HEAD') return res.end()
    return res.end(buffer)
  } catch {
    return notFound()
  }
}
