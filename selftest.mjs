/**
 * 自测：不联网、不碰 DSH，只验证插件的行为边界。
 * 运行：node selftest.mjs
 *
 * 使用真实的 DSH 服务形状：`sessions` 是 SessionStore（`get(id).header.cwd`），
 * `llm/stream` 是 waterfall（next() 返回上游 chunk 流）。
 */
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { zstdCompressSync } from 'node:zlib'

const work = await mkdtemp(join(tmpdir(), 'genimg-'))

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const b64 = PNG.toString('base64')
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const imagePart = (text, mimeType = 'image/png') => ({
  candidates: [
    { content: { parts: [{ text }, { inlineData: { mimeType, data: b64 }, thoughtSignature: 'sig' }] } },
  ],
})

const chunkText = {
  candidates: [{ content: { parts: [{ text: '给你画好了：\n\n![蓝色方块](stream-block.png)' }] } }],
}
const chunkImage = {
  candidates: [
    { content: { parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }, { thoughtSignature: 'sig' }] } },
  ],
}

const originalFetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url
  const body = String(init?.body ?? '')
  if (url.includes('deepseek.com')) return json({ provider: 'other' })
  if (body.includes('"mode":"textonly"')) return json({ candidates: [{ content: { parts: [{ text: '纯文字，没有图' }] } }] })
  if (body.includes('"mode":"error"')) return json({ error: { code: 400 } }, 400)
  if (body.includes('"mode":"dup"')) return json(imagePart('![x](dup-name.png)'))
  if (body.includes('"mode":"proxy"')) return json(imagePart('![x](proxy-name.png)'))
  if (body.includes('"mode":"traverse"')) return json(imagePart('![pwn](../../evil.jpg)'))
  if (body.includes('"mode":"badmime"')) return json(imagePart('![x](evil.png)', 'text/plain'))
  if (body.includes('"mode":"noinject"')) return json(imagePart('画好了'))
  if (body.includes('"mode":"withref"')) return json(imagePart('![看图](ref-name.png)'))
  if (url.includes('/chat/completions')) {
    return json({
      choices: [
        {
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: '画好了 ![openai-block.png](openai-block.png)' },
              { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
            ],
          },
        },
      ],
    })
  }
  if (url.includes('/v1/messages')) {
    return json({
      content: [
        { type: 'text', text: '画好了 ![anthropic-block.png](anthropic-block.png)' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: b64 } },
      ],
    })
  }
  if (body.includes('"mode":"custom"')) {
    return json({ data: { out: [{ b64, mime: 'image/png' }] } })
  }
  // R3 回归：自定义规则 dataUrl 编码的响应形状（data URL 里是同一张 PNG）。
  if (url.includes('dataurl-')) {
    return json({ data: { out: [{ url: `data:image/png;base64,${b64}` }] } })
  }
  if (url.includes(':streamGenerateContent')) {
    const sse = [JSON.stringify(chunkText), JSON.stringify(chunkImage)]
      .map((line) => `data: ${line}`)
      .concat(['data: [DONE]', ''])
      .join('\n')
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  return json({
    candidates: [
      {
        content: {
          parts: [
            { text: '给你画好了：\n\n![蓝色方块](blue-block.png)\n\n512×512。' },
            { inlineData: { mimeType: 'image/png', data: b64 }, thoughtSignature: 'sig' },
          ],
        },
        finishReason: 'STOP',
      },
    ],
  })
}

globalThis.fetch = originalFetch

const listeners = {}
const cleanups = []

/** 自定义 provider 规则：同 Gemini 主机，但 path 只认 custom-test，提取走 jsonPath。 */
const customRule = {
  id: 'custom-gw',
  when: { path: '/custom-test:generateContent$/i' },
  protocol: 'custom',
  custom: { images: [{ dataPath: 'data.out[*].b64', mimePath: 'data.out[*].mime' }] },
}

/** R3 回归：设置页保存的驼峰 `dataUrl` 必须生效（t2 修复），且编码判断大小写不敏感。 */
const dataUrlRule = {
  id: 'dataurl-gw',
  when: { path: '/dataurl-test:generateContent$/i' },
  protocol: 'custom',
  custom: { images: [{ dataPath: 'data.out[*].url', encoding: 'dataUrl' }] },
}
const dataUrlUpperRule = {
  id: 'dataurl-upper-gw',
  when: { path: '/dataurl-upper-test:generateContent$/i' },
  protocol: 'custom',
  custom: { images: [{ dataPath: 'data.out[*].url', encoding: 'DATAURL' }] },
}
const dataUrlAsBase64Rule = {
  id: 'dataurl-b64-gw',
  when: { path: '/dataurl-b64-test:generateContent$/i' },
  protocol: 'custom',
  custom: { images: [{ dataPath: 'data.out[*].url', encoding: 'base64' }] },
}

const ctx = {
  inject(_deps, callback) {
    callback({ sessions: { get: (id) => ({ header: { cwd: work, id } }) } })
  },
  on(event, listener) {
    ;(listeners[event] ??= []).push(listener)
    return () => {
      listeners[event] = (listeners[event] ?? []).filter((fn) => fn !== listener)
    }
  },
  effect(fn) {
    cleanups.push(fn())
  },
}

const mod = await import('./index.js')
mod.apply(ctx, { providers: [customRule, dataUrlRule, dataUrlUpperRule, dataUrlAsBase64Rule] })

/** 模拟一次 llm/stream waterfall，返回下游收到的 chunk。 */
async function runStream(sessionId, text) {
  let current = () =>
    (async function* () {
      yield { index: 0, type: 'text-delta', text }
      yield { index: 0, type: 'text-finish', finishReason: { kind: 'stop' } }
    })()
  for (const listener of listeners['llm/stream'] ?? []) {
    const next = current
    current = () => listener({ sessionId, provider: 'geminiapi', api: 'google-generative-ai', options: {} }, next)
  }
  const chunks = []
  for await (const chunk of current()) chunks.push(chunk)
  return chunks
}

let failed = 0
const ok = (label, pass, detail = '') => {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${detail === '' ? '' : `  — ${detail}`}`)
  if (!pass) failed += 1
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 400))
const headers = (sessionId) => ({ 'x-deepseek-harness-session-id': sessionId })
const endpoint = (verb) => `https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:${verb}`
const names = async () => (await readdir(work)).sort()
const has = async (name) => (await names()).includes(name)

// 1) 一次性 JSON
const res1 = await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{}' })
const body1 = await res1.json()
await settle()
ok('响应体未被修改', body1.candidates[0].content.parts[1].inlineData.data === b64)
ok('JSON 响应按引用名落盘', await has('blue-block.png'))
ok('落盘字节与 base64 一致', (await readFile(join(work, 'blue-block.png'))).equals(PNG))

// 2) 流式 SSE
const res2 = await fetch(`${endpoint('streamGenerateContent')}?alt=sse`, { method: 'POST', headers: headers('sess1'), body: '{}' })
ok('流式响应原样可读', (await res2.text()).includes('stream-block.png'))
await settle()
ok('流式响应按引用名落盘', await has('stream-block.png'))
ok('流式落盘字节一致', (await readFile(join(work, 'stream-block.png'))).equals(PNG))

// 3) 同名已存在文件不覆盖
await writeFile(join(work, 'blue-block.png'), Buffer.from('keep-me'))
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{}' })
await settle()
ok('不覆盖已有文件', (await readFile(join(work, 'blue-block.png'), 'utf8')) === 'keep-me')

// 4) 非目标主机透传
const res4 = await fetch('https://api.deepseek.com/chat/completions', { method: 'POST', body: '{}' })
ok('非目标端点透传', (await res4.json()).provider === 'other')

// 5) 目标主机但只有文字（走真实 generateContent 路径）
const before5 = (await names()).length
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"textonly"}' })
await settle()
ok('无图片时不产生文件', (await names()).length === before5)

// 6) 错误响应不处理（走真实 generateContent 路径）
const res6 = await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"error"}' })
ok('错误响应原样返回', res6.status === 400)

// 7) EEXIST 真触发：两个会话先后引用同一个新名字
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"dup"}' })
await settle()
const firstDup = await readFile(join(work, 'dup-name.png'))
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess2'), body: '{"mode":"dup"}' })
await settle()
ok('重复引用同名图不覆盖', (await readFile(join(work, 'dup-name.png'))).equals(firstDup))

// 8) 走 bili 代理前缀（/bili/ + 完整上游地址）也能落盘
const proxied = `https://127.0.0.1:18787/bili/https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent`
const res8 = await fetch(proxied, { method: 'POST', headers: headers('sess1'), body: '{"mode":"proxy"}' })
ok('代理前缀响应可读', (await res8.json()).candidates[0].content.parts.length === 2)
await settle()
ok('代理前缀下按引用名落盘', await has('proxy-name.png'))

// 9) 穿越文件名收敛成纯文件名
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"traverse"}' })
await settle()
const siblings = await readdir(join(work, '..'))
ok('穿越名只落在工作区内', (await has('evil.jpg')) && !siblings.includes('evil.jpg'))

// 10) 非图片 mime 一律拒绝（B1 回归）
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"badmime"}' })
await settle()
ok('text/plain 不落盘', !(await has('evil.png')))

// 11) 模型正文没引用时，注入一条 Markdown 图片引用
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"noinject"}' })
await settle()
const chunks11 = await runStream('sess1', '画好了')
ok('正文无引用时注入一条', chunks11.some((chunk) => String(chunk?.text ?? '').includes('![生成图像](')))

// 12) 模型正文已引用同名图时不重复注入
await fetch(endpoint('generateContent'), { method: 'POST', headers: headers('sess1'), body: '{"mode":"withref"}' })
await settle()
const chunks12 = await runStream('sess1', '![看图](ref-name.png)')
ok('正文已引用时不重复注入', !chunks12.some((chunk) => String(chunk?.text ?? '').includes('![生成图像](ref-name.png)')))

// 15) OpenAI chat completions：content[].image_url 的 data URL
await fetch('https://api.openai.com/v1/chat/completions', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"openai"}',
})
await settle()
ok('OpenAI 图片按引用名落盘', await has('openai-block.png'))

// 16) Anthropic messages：content[].type === 'image'
await fetch('https://api.anthropic.com/v1/messages', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"anthropic"}',
})
await settle()
ok('Anthropic 图片按引用名落盘', await has('anthropic-block.png'))

// 17) 自定义 provider：jsonPath 提取（用户规则排在内置 gemini 规则之前）
const before17 = (await names()).length
await fetch('https://generativelanguage.googleapis.com/v1beta/models/custom-test:generateContent', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"custom"}',
})
await settle()
ok('自定义 provider 落盘一张', (await names()).length === before17 + 1)

// 18) R3 回归：自定义规则 dataUrl 编码（设置页写驼峰 dataUrl，t2 修复）
const beforeCamel = await names()
await fetch('https://generativelanguage.googleapis.com/v1beta/models/dataurl-test:generateContent', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"dataurl"}',
})
await settle()
const addedCamel = (await names()).filter((name) => !beforeCamel.includes(name))
ok('encoding=dataUrl 能落盘', addedCamel.length === 1, addedCamel.join(','))
ok('encoding=dataUrl 落盘字节一致', addedCamel.length === 1 && (await readFile(join(work, addedCamel[0]))).equals(PNG))

// 19) R3 回归：编码大小写不敏感（DATAURL）
const beforeUpper = await names()
await fetch('https://generativelanguage.googleapis.com/v1beta/models/dataurl-upper-test:generateContent', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"dataurl"}',
})
await settle()
const addedUpper = (await names()).filter((name) => !beforeUpper.includes(name))
ok('encoding=DATAURL 能落盘', addedUpper.length === 1, addedUpper.join(','))
ok('encoding=DATAURL 落盘字节一致', addedUpper.length === 1 && (await readFile(join(work, addedUpper[0]))).equals(PNG))

// 20) 回归：base64 分支仍不接受 data URL（原语义不变）
const beforeB64 = await names()
await fetch('https://generativelanguage.googleapis.com/v1beta/models/dataurl-b64-test:generateContent', {
  method: 'POST',
  headers: headers('sess1'),
  body: '{"mode":"dataurl"}',
})
await settle()
ok('encoding=base64 不接受 data URL', (await names()).length === beforeB64.length)

// 21) R3 回归：无 api/providerConfig 时按 baseURL 判定 Gemini（t2 修复）
const headerOf = (request) => {
  const target = new Headers()
  for (const listener of listeners['llm-pi-ai/request-headers'] ?? []) listener(request, target, () => target)
  return target.get('x-deepseek-harness-session-id')
}
ok(
  'Gemini baseURL 注入会话头',
  headerOf({ baseURL: 'https://generativelanguage.googleapis.com', provider: 'my-google-route', sessionId: 'hdr-gemini' }) ===
    'hdr-gemini',
)
ok(
  'Vertex baseURL 注入会话头',
  headerOf({ baseURL: 'https://us-central1-aiplatform.googleapis.com', provider: 'vertex-route', sessionId: 'hdr-vertex' }) ===
    'hdr-vertex',
)
ok('geminiapi 路由名兜底', headerOf({ provider: 'geminiapi', sessionId: 'hdr-legacy' }) === 'hdr-legacy')
ok(
  '非 Gemini baseURL 不注入',
  headerOf({ baseURL: 'https://api.deepseek.com', provider: 'deepseek', sessionId: 'hdr-other' }) === null,
)
ok('无 sessionId 不写头', headerOf({ baseURL: 'https://generativelanguage.googleapis.com' }) === null)


// 22) 请求白名单 golden：gemini / openai / anthropic 只产出白名单字段
process.env.DSH_HOME = join(work, 'dsh-home')
const generate = await import('./lib/generate.js')
const records = await import('./lib/records.js')
const genContents = [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }, { text: '把图改成蓝色' }] }]
const gemRequest = generate.buildGenerateRequest({ protocol: 'gemini', model: 'gemini-nano-banana-3', contents: genContents })
ok('gemini body 只有 contents+generationConfig', JSON.stringify(Object.keys(gemRequest.body).sort()) === '["contents","generationConfig"]')
ok('gemini generationConfig 默认 TEXT+IMAGE', JSON.stringify(gemRequest.body.generationConfig) === '{"responseModalities":["TEXT","IMAGE"]}')
ok('gemini path 固定', gemRequest.path === '/models/gemini-nano-banana-3:generateContent')
ok('gemini 恒无 system/tools/toolConfig', !/systemInstruction|"system"|"tools"|"toolConfig"/.test(JSON.stringify(gemRequest.body)))
const openaiRequest = generate.buildGenerateRequest({ protocol: 'openai', model: 'gpt-image-1', contents: genContents })
ok('openai body 只有 model+messages', JSON.stringify(Object.keys(openaiRequest.body).sort()) === '["messages","model"]')
ok('openai path 固定', openaiRequest.path === '/chat/completions')
const anthropicRequest = generate.buildGenerateRequest({ protocol: 'anthropic', model: 'claude-image', contents: genContents })
ok(
  'anthropic body 只有 model+max_tokens+messages',
  JSON.stringify(Object.keys(anthropicRequest.body).sort()) === '["max_tokens","messages","model"]',
)
ok('anthropic path 固定', anthropicRequest.path === '/messages')
let inputRejected = false
try {
  generate.buildGenerateRequest({ protocol: 'gemini', model: 'm', contents: [{ role: 'system', parts: [{ text: 'x' }] }] })
} catch (error) {
  inputRejected = error instanceof generate.GenerateInputError
}
ok('system 角色被拒绝', inputRejected)
inputRejected = false
try {
  generate.buildGenerateRequest({ protocol: 'bogus', model: 'm', contents: genContents })
} catch (error) {
  inputRejected = error instanceof generate.GenerateInputError
}
ok('未知协议被拒绝', inputRejected)
inputRejected = false
try {
  generate.buildGenerateRequest({
    protocol: 'gemini',
    model: 'm',
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/gif', data: b64 } }] }],
  })
} catch (error) {
  inputRejected = error instanceof generate.GenerateInputError
}
ok('非白名单图片 mime 被拒绝', inputRejected)
const dirtyRequest = generate.buildGenerateRequest({
  protocol: 'gemini',
  model: 'm',
  contents: [{ role: 'user', parts: [{ text: 'hi' }], systemInstruction: { parts: [{ text: 'evil' }] } }],
  generationConfig: { responseModalities: ['IMAGE'], temperature: 2, tools: [] },
})
ok('白名单外字段被丢弃', !/systemInstruction|temperature|tools/.test(JSON.stringify(dirtyRequest.body)))
ok('responseModalities 只保留白名单项', JSON.stringify(dirtyRequest.body.generationConfig) === '{"responseModalities":["IMAGE"]}')

// 23) 图片提取：三协议 + 去重 + 非图 mime 丢弃
const geminiPayload = {
  candidates: [
    {
      content: {
        parts: [
          { text: '好了' },
          { inlineData: { mimeType: 'image/png', data: b64 } },
          { inlineData: { mimeType: 'image/png', data: b64 } },
          { inlineData: { mimeType: 'text/plain', data: b64 } },
        ],
      },
    },
  ],
}
const gemCollected = generate.collectGenerated('gemini', geminiPayload)
ok('gemini 提取图片去重并丢弃非图 mime', gemCollected.images.length === 1 && gemCollected.images[0].mimeType === 'image/png')
ok('gemini 提取文本', gemCollected.text === '好了')
const openaiPayload = {
  choices: [
    {
      message: {
        content: [
          { type: 'text', text: 'ok' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
        ],
      },
    },
  ],
}
ok('openai 提取 data URL 图片', generate.collectGenerated('openai', openaiPayload).images.length === 1)
const anthropicPayload = {
  content: [
    { type: 'text', text: 'ok' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: b64 } },
  ],
}
ok('anthropic 提取图片', generate.collectGenerated('anthropic', anthropicPayload).images.length === 1)

// 24) GenerationRecord 持久化：sha256 文件名 / 不存图片字节 / 每会话 50 条 / 非法 id 拒绝
const REC_SESSION = 'test/session:1'
const firstRecId = records.createRecordId()
ok('记录 id 合法', records.isRecordId(firstRecId))
records.appendRecord(REC_SESSION, {
  id: firstRecId,
  provider: 'geminiapi',
  model: 'm',
  prompt: 'p',
  text: 't',
  images: [{ file: 'gen-a.png', mimeType: 'image/png', bytes: 3 }],
  status: 'ok',
})
const recFile = records.recordFile(REC_SESSION)
ok('记录文件位于 generations/ 且按 sha256 命名', /[\\/]generations[\\/][a-f0-9]{64}\.json$/.test(recFile))
const rawRec = await readFile(recFile, 'utf8')
ok('记录文件不含图片 base64 字节', !rawRec.includes(b64))
ok('记录可读回', records.readSessionRecords(REC_SESSION).length === 1)
ok('按 id 查找', records.findRecord(REC_SESSION, firstRecId)?.id === firstRecId)
for (let i = 0; i < 60; i += 1) {
  records.appendRecord(REC_SESSION, { id: records.createRecordId(), provider: 'geminiapi', model: 'm', prompt: `p${i}`, status: 'ok' })
}
const capped = records.readSessionRecords(REC_SESSION)
ok('每会话最多保留 50 条', capped.length === 50)
ok('删除记录', records.removeRecord(REC_SESSION, capped[capped.length - 1].id) === true && records.readSessionRecords(REC_SESSION).length === 49)
ok('非法记录 id 被拒绝', records.isRecordId('../../evil') === false && records.findRecord(REC_SESSION, '../../evil') === undefined)
ok('含路径字符的 sessionId 被哈希成安全文件名', !records.recordFile('..\\..\\evil').includes('..'))

// 25) Web API：鉴权 / 同源 / body 上限 / 拒绝重定向 / 生成 → 记录 → result-image / 穿越拒绝
const services = {}
const api = { handler: undefined, route: undefined, disposed: false, cleanups: [] }
const apiCtx = {
  inject(deps, callback) {
    if (Array.isArray(deps) && deps.includes('webServer')) {
      callback({
        webServer: {
          register(spec) {
            api.route = spec
            api.handler = spec.handler
            return () => {
              api.disposed = true
            }
          },
        },
        effect(fn) {
          api.cleanups.push(fn())
        },
      })
      return
    }
    callback({ sessions: { get: (id) => ({ header: { cwd: work, id } }) } })
  },
  get(name) {
    return services[name]
  },
  on() {
    return () => {}
  },
  effect(fn) {
    api.cleanups.push(fn())
  },
}
mod.apply(apiCtx, { providers: [] })
ok('Web API 已注册 handler', typeof api.handler === 'function')
services.loader = {
  store: {
    'llm-pi-ai': {
      options: {
        config: {
          providers: {
            geminiapi: {
              api: 'google-generative-ai',
              baseURL: 'http://upstream.test',
              apiKeyEnv: 'GEMINI_API_KEY',
              displayName: 'Gemini',
              models: [{ id: 'gemini-nano-banana-3', name: 'Nano Banana 3' }],
            },
          },
        },
      },
    },
  },
}
services.credentials = { resolve: async (ref) => (ref === 'GEMINI_API_KEY' ? 'test-key' : undefined) }

const mkReq = (method, url, options = {}) => {
  const headers = Object.assign({ host: '127.0.0.1:58114' }, options.headers ?? {})
  const reqListeners = {}
  const req = {
    method,
    url,
    headers,
    on(event, fn) {
      ;(reqListeners[event] ??= []).push(fn)
      return req
    },
    resume() {},
    setEncoding() {},
  }
  setImmediate(() => {
    if (options.body !== undefined) {
      const buf = Buffer.from(typeof options.body === 'string' ? options.body : JSON.stringify(options.body))
      for (const fn of reqListeners.data ?? []) fn(buf)
    }
    for (const fn of reqListeners.end ?? []) fn()
  })
  return req
}
const mkRes = () => ({
  statusCode: 0,
  headers: {},
  chunks: [],
  writableEnded: false,
  setHeader(name, value) {
    this.headers[String(name).toLowerCase()] = value
  },
  end(chunk) {
    if (chunk !== undefined) this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    this.writableEnded = true
  },
})
const callWith = async (getHandler, method, url, options = {}) => {
  const res = mkRes()
  await getHandler()(mkReq(method, url, options), res)
  const body = Buffer.concat(res.chunks)
  let parsed
  try {
    parsed = JSON.parse(body.toString('utf8'))
  } catch {
    parsed = undefined
  }
  return { status: res.statusCode, headers: res.headers, body, json: parsed }
}
const callApi = (...args) => callWith(() => api.handler, ...args)
const API = '/plugins/dsh-gemini-image'
const JSON_HEADERS = { 'content-type': 'application/json' }
const genBody = (extra = {}) =>
  Object.assign(
    {
      sessionId: 'sess1',
      provider: 'geminiapi',
      model: 'gemini-nano-banana-3',
      prompt: '画一个蓝色方块',
      images: [{ mimeType: 'image/png', data: b64 }],
    },
    extra,
  )

ok(
  'Web 路由声明 auth:"required"（鉴权由宿主路由层承担）',
  api.route?.kind === 'prefix' &&
    api.route?.path === API &&
    api.route?.auth === 'required' &&
    typeof api.route?.handler === 'function',
  JSON.stringify({ kind: api.route?.kind, path: api.route?.path, auth: api.route?.auth }),
)
ok(
  '没有 connection 服务时同源 GET 仍可用（不再 503 auth_unavailable）',
  (await callApi('GET', `${API}/generations?sessionId=sess1`)).status === 200,
)
ok(
  '无 connection 服务时同源 generate-config 正常返回',
  (await callApi('GET', `${API}/generate-config`)).status === 200,
)
ok(
  'Sec-Fetch-Site cross-site → 403',
  (await callApi('GET', `${API}/generations?sessionId=sess1`, { headers: { 'sec-fetch-site': 'cross-site' } })).status === 403,
)
ok(
  'Origin 与 Host 不一致 → 403',
  (await callApi('GET', `${API}/generations?sessionId=sess1`, { headers: { origin: 'https://evil.test' } })).status === 403,
)
ok(
  '同源 Origin 允许',
  (
    await callApi('GET', `${API}/generations?sessionId=sess1`, {
      headers: { origin: 'http://127.0.0.1:58114', 'sec-fetch-site': 'same-origin' },
    })
  ).status === 200,
)
ok(
  'Sec-Fetch-Site: none 允许',
  (
    await callApi('GET', `${API}/generations?sessionId=sess1`, {
      headers: { 'sec-fetch-site': 'none' },
    })
  ).status === 200,
)
ok(
  '畸形 Origin → 403',
  (
    await callApi('GET', `${API}/generations?sessionId=sess1`, {
      headers: { origin: 'http://[bad' },
    })
  ).status === 403,
)
services.credentials = { resolve: async (ref) => (ref === 'GEMINI_API_KEY' ? { value: 'wrapped-key' } : undefined) }
const wrappedKeyConfig = await callApi('GET', `${API}/generate-config`)
ok(
  'credentials.resolve 返回 {value} 时识别为有凭据',
  wrappedKeyConfig.status === 200 &&
    wrappedKeyConfig.json?.providers?.some((provider) => provider.id === 'geminiapi' && provider.hasKey === true),
)
services.credentials = { resolve: async (ref) => (ref === 'GEMINI_API_KEY' ? 'test-key' : undefined) }
ok(
  'providers 超大 body → 413',
  (
    await callApi('POST', `${API}/providers`, {
      headers: { 'content-type': 'application/json', 'content-length': String(2 * 1024 * 1024) },
      body: '{}',
    })
  ).status === 413,
)
ok('非法 JSON → 400', (await callApi('POST', `${API}/generations`, { headers: JSON_HEADERS, body: '{bad' })).status === 400)
const created = await callApi('POST', `${API}/generations`, { headers: JSON_HEADERS, body: genBody() })
ok(
  'POST /generations 成功并记录',
  created.status === 200 && created.json?.ok === true && created.json.record?.status === 'ok',
  `${created.status} ${created.body.toString('utf8').slice(0, 200)}`,
)
const createdRecord = created.json?.record
ok(
  '生成结果落盘且记录图片引用',
  Array.isArray(createdRecord?.images) && createdRecord.images.length === 1 && createdRecord.images[0].mimeType === 'image/png',
)
const listed = await callApi('GET', `${API}/generations?sessionId=sess1`)
ok('GET /generations 返回记录', listed.status === 200 && listed.json?.records?.some((item) => item.id === createdRecord?.id))
const fetched = await callApi('GET', `${API}/generations/${encodeURIComponent(createdRecord.id)}?sessionId=sess1`)
ok('GET /generations/{id} 返回记录', fetched.status === 200 && fetched.json?.record?.id === createdRecord.id)
const imageFile = createdRecord.images[0].file
const imageRes = await callApi('GET', `${API}/result-image?sessionId=sess1&file=${encodeURIComponent(imageFile)}`)
ok(
  'result-image 返回图片字节',
  imageRes.status === 200 && imageRes.headers['content-type'] === 'image/png' && imageRes.body.equals(PNG),
)
ok(
  'result-image 拒绝路径穿越',
  (await callApi('GET', `${API}/result-image?sessionId=sess1&file=${encodeURIComponent('../README.md')}`)).status === 400,
)
ok(
  'result-image 未记录文件 → 404',
  (await callApi('GET', `${API}/result-image?sessionId=sess1&file=${encodeURIComponent('missing.png')}`)).status === 404,
)
const badProvider = await callApi('POST', `${API}/generations`, {
  headers: JSON_HEADERS,
  body: genBody({ provider: 'nope' }),
})
ok(
  '未知 provider → 400 unknown_provider',
  badProvider.status === 400 && badProvider.json?.code === 'unknown_provider' && badProvider.json?.record?.status === 'error',
  `${badProvider.status} ${badProvider.body.toString('utf8').slice(0, 160)}`,
)
const deleted = await callApi('DELETE', `${API}/generations/${encodeURIComponent(createdRecord.id)}?sessionId=sess1`, {
  headers: JSON_HEADERS,
  body: '{}',
})
ok('DELETE 删除记录', deleted.status === 200 && deleted.json?.deleted === true)
ok(
  '删除后 GET → 404',
  (await callApi('GET', `${API}/generations/${encodeURIComponent(createdRecord.id)}?sessionId=sess1`)).status === 404,
)
for (const fn of api.cleanups) if (typeof fn === 'function') fn()
ok('卸载时调用 Web 路由 disposer', api.disposed === true)

// 26) 拒绝重定向：上游 302 → 502 redirect_blocked（独立模块实例 + 独立 fetch）
const api2 = { handler: undefined, cleanups: [] }
const services2 = {
  credentials: { resolve: async () => 'test-key' },
  loader: {
    store: {
      'llm-pi-ai': {
        options: {
          config: {
            providers: {
              geminiapi: { api: 'google-generative-ai', baseURL: 'http://upstream.test', apiKeyEnv: 'GEMINI_API_KEY' },
            },
          },
        },
      },
    },
  },
}
const ctx2 = {
  inject(deps, callback) {
    if (Array.isArray(deps) && deps.includes('webServer')) {
      callback({
        webServer: {
          register(spec) {
            api2.handler = spec.handler
            return () => {}
          },
        },
        effect(fn) {
          api2.cleanups.push(fn())
        },
      })
      return
    }
    callback({ sessions: { get: (id) => ({ header: { cwd: work, id } }) } })
  },
  get(name) {
    return services2[name]
  },
  on() {
    return () => {}
  },
  effect(fn) {
    api2.cleanups.push(fn())
  },
}
const savedFetch = globalThis.fetch
globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: 'https://evil.test/x' } })
const mod2 = await import('./index.js?selftest=redirect')
mod2.apply(ctx2, { providers: [] })
const redirectRes = await callWith(
  () => api2.handler,
  'POST',
  `${API}/generations`,
  { headers: JSON_HEADERS, body: genBody({ prompt: 'hi', images: [] }) },
)
ok(
  '上游重定向 → 502 redirect_blocked',
  redirectRes.status === 502 && redirectRes.json?.code === 'redirect_blocked',
  `${redirectRes.status} ${redirectRes.body.toString('utf8').slice(0, 160)}`,
)
for (const fn of api2.cleanups) if (typeof fn === 'function') fn()
globalThis.fetch = savedFetch

// 27) F1：provider 配置来自 loader.entries()（真实 DSH 0.2.2-rc.5 的 loader.store 没有 llm-pi-ai）；
//     F3：DELETE /generations/{id} 真正中止进行中的上游请求
const api3 = { handler: undefined, cleanups: [] }
const services3 = {
  credentials: { resolve: async (ref) => (ref === 'GEMINI_API_KEY' ? 'test-key' : undefined) },
  loader: {
    entries: () => [
      {
        options: {
          id: 'llm-pi-ai',
          config: {
            providers: {
              geminiapi: {
                api: 'google-generative-ai',
                baseURL: 'http://upstream.test',
                apiKeyEnv: 'GEMINI_API_KEY',
                displayName: 'Gemini',
                models: [{ id: 'gemini-nano-banana-3', name: 'Nano Banana 3' }],
              },
            },
          },
        },
      },
    ],
  },
}
const ctx3 = {
  inject(deps, callback) {
    if (Array.isArray(deps) && deps.includes('webServer')) {
      callback({
        webServer: {
          register(spec) {
            api3.handler = spec.handler
            return () => {}
          },
        },
        effect(fn) {
          api3.cleanups.push(fn())
        },
      })
      return
    }
    callback({ sessions: { get: (id) => ({ header: { cwd: work, id } }) } })
  },
  get(name) {
    return services3[name]
  },
  on() {
    return () => {}
  },
  effect(fn) {
    api3.cleanups.push(fn())
  },
}
let cancelSignal
const savedFetch3 = globalThis.fetch
globalThis.fetch = (url, options) =>
  new Promise((resolve, reject) => {
    cancelSignal = options && options.signal
    const onAbort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    if (cancelSignal && cancelSignal.aborted) onAbort()
    else if (cancelSignal && typeof cancelSignal.addEventListener === 'function')
      cancelSignal.addEventListener('abort', onAbort, { once: true })
    else onAbort()
  })
const mod3 = await import('./index.js?selftest=fixes')
mod3.apply(ctx3, { providers: [] })
const config3 = await callWith(() => api3.handler, 'GET', `${API}/generate-config`)
ok(
  'F1：generate-config 从 loader.entries() 读到真实 provider',
  config3.status === 200 &&
    Array.isArray(config3.json?.providers) &&
    config3.json.providers.some((p) => p.id === 'geminiapi' && p.imageCapable === true && p.hasKey === true),
  `${config3.status} ${config3.body.toString('utf8').slice(0, 200)}`,
)
const CANCEL_ID = 'gen-cancel-test-abc'
const pendingPost = callWith(() => api3.handler, 'POST', `${API}/generations`, {
  headers: JSON_HEADERS,
  body: genBody({ id: CANCEL_ID, prompt: '取消测试', images: [] }),
})
await new Promise((resolve) => setTimeout(resolve, 80))
ok(
  'F3：POST 已进入上游等待（signal 尚未中止）',
  cancelSignal !== null && typeof cancelSignal === 'object' && cancelSignal.aborted === false,
)
const cancelRes = await callWith(
  () => api3.handler,
  'DELETE',
  `${API}/generations/${CANCEL_ID}?sessionId=sess1`,
  { headers: JSON_HEADERS, body: '{}' },
)
ok(
  'F3：DELETE 进行中的生成 → 200 aborted',
  cancelRes.status === 200 && cancelRes.json?.aborted === true,
  `${cancelRes.status} ${cancelRes.body.toString('utf8').slice(0, 160)}`,
)
ok('F3：上游 signal 被中止', cancelSignal.aborted === true)
const cancelledPost = await pendingPost
ok(
  'F3：被取消的生成返回 400 cancelled 并记 error 记录',
  cancelledPost.status === 400 &&
    cancelledPost.json?.code === 'cancelled' &&
    cancelledPost.json?.record?.status === 'error' &&
    cancelledPost.json?.record?.error?.code === 'cancelled' &&
    cancelledPost.json?.record?.id === CANCEL_ID,
  `${cancelledPost.status} ${cancelledPost.body.toString('utf8').slice(0, 240)}`,
)
const listed3 = await callWith(() => api3.handler, 'GET', `${API}/generations?sessionId=sess1`)
ok('F3：取消后记录已落盘', listed3.status === 200 && listed3.json?.records?.some((item) => item.id === CANCEL_ID))
const deleteAgain = await callWith(
  () => api3.handler,
  'DELETE',
  `${API}/generations/${CANCEL_ID}?sessionId=sess1`,
  { headers: JSON_HEADERS, body: '{}' },
)
ok('F3：结束后 DELETE 走普通删除', deleteAgain.status === 200 && deleteAgain.json?.deleted === true)
for (const fn of api3.cleanups) if (typeof fn === 'function') fn()
globalThis.fetch = savedFetch3

// 28) H-7：设置页保存经 configEditor.edit 写入当前插件 entry；缺 entry 时报错且不写入
{
  const entry = { id: 'dsh-gemini-image' }
  let editCalls = 0
  let editedEntry
  let savedConfig
  const previousFiber = apiCtx.fiber
  apiCtx.fiber = { entry }
  services.configEditor = {
    async edit(target, updater) {
      editCalls += 1
      editedEntry = target
      savedConfig = updater({ providers: [{ id: 'old' }], disabled: [] })
    },
  }
  const saved = await callApi('POST', `${API}/providers`, {
    headers: JSON_HEADERS,
    body: JSON.stringify({ providers: [customRule], disabled: ['gemini'] }),
  })
  ok(
    'H-7：POST /providers 经 configEditor.edit 写入当前 entry',
    saved.status === 200 &&
      saved.json?.ok === true &&
      editCalls === 1 &&
      editedEntry === entry &&
      savedConfig?.providers?.length === 1 &&
      savedConfig.providers[0].id === 'custom-gw' &&
      savedConfig.disabled?.includes('gemini'),
    `${saved.status} ${saved.body.toString('utf8').slice(0, 160)}`,
  )
  ok(
    'H-7：保存的配置无 undefined 字段，JSON/YAML 往返后深比较相等',
    isDeepStrictEqual(JSON.parse(JSON.stringify(savedConfig)), savedConfig),
    JSON.stringify(savedConfig),
  )
  const emptyWhen = await callApi('POST', `${API}/providers`, {
    headers: JSON_HEADERS,
    body: JSON.stringify({
      providers: [{ id: 'empty-when', when: { host: [], hostSuffix: [] }, protocol: 'openai' }],
      disabled: [],
    }),
  })
  ok(
    'H-7：when 的空数组字段不会伪造有效匹配条件 → 400 且不调用 edit',
    emptyWhen.status === 400 && editCalls === 1,
    `${emptyWhen.status} ${emptyWhen.body.toString('utf8').slice(0, 160)}`,
  )
  apiCtx.fiber = undefined
  const missingEntry = await callApi('POST', `${API}/providers`, {
    headers: JSON_HEADERS,
    body: JSON.stringify({ providers: [customRule], disabled: ['gemini'] }),
  })
  ok(
    'H-7：缺少 fiber.entry 时保存 → 400 且不调用 edit',
    missingEntry.status === 400 && editCalls === 1 && typeof missingEntry.json?.error === 'string',
    `${missingEntry.status} ${missingEntry.body.toString('utf8').slice(0, 160)}`,
  )
  apiCtx.fiber = previousFiber
  delete services.configEditor
}

// 29) H-10：v4 会话日志（session.v4.jsonl.zstd）解析用户图片附件；分帧 zstd 逐帧解压
{
  const logRoot = join(work, 'dsh-home', 'sessions', 'ws-v4')
  const userImage = (attachmentId, extra = {}) => ({
    type: 'user/message',
    data: { content: [{ type: 'image', attachment: { attachmentId, mediaType: 'image/png', ...extra } }] },
  })
  await mkdir(join(logRoot, 'v4-plain'), { recursive: true })
  await writeFile(
    join(logRoot, 'v4-plain', 'session.v4.jsonl.zstd'),
    zstdCompressSync(
      Buffer.from(
        [
          JSON.stringify({
            type: 'user/message',
            data: {
              content: [
                { type: 'text', text: '看这两张' },
                { type: 'image', attachment: { attachmentId: 'att-v4-a', mediaType: 'image/png' } },
                { type: 'image', attachment: { attachmentId: 'att-v4-a', mediaType: 'image/png' } },
                { type: 'image', attachment: { attachmentId: 'att-v4-b', mediaType: 'image/jpeg' } },
                { type: 'image' },
              ],
            },
          }),
          JSON.stringify({
            type: 'assistant/message',
            data: { content: [{ type: 'image', attachment: { attachmentId: 'att-assistant' } }] },
          }),
          JSON.stringify(userImage('att-v4-b', { mediaType: 'image/jpeg' })),
        ].join('\n') + '\n',
      ),
    ),
  )
  const plainImages = await callApi('GET', `${API}/session-images?sessionId=v4-plain`)
  const plainIds = plainImages.json?.images?.map((item) => item.attachmentId)
  ok(
    'H-10：v4 会话日志解析用户图片附件（过滤/去重/保序）',
    plainImages.status === 200 && JSON.stringify(plainIds) === '["att-v4-a","att-v4-b"]',
    `${plainImages.status} ${JSON.stringify(plainIds)}`,
  )
  await mkdir(join(logRoot, 'v4-frames'), { recursive: true })
  await writeFile(
    join(logRoot, 'v4-frames', 'session.v4.jsonl.zstd'),
    Buffer.concat([
      zstdCompressSync(Buffer.from(JSON.stringify(userImage('att-frame-a')) + '\n')),
      zstdCompressSync(Buffer.from(JSON.stringify(userImage('att-frame-b')) + '\n')),
    ]),
  )
  const frameImages = await callApi('GET', `${API}/session-images?sessionId=v4-frames`)
  const frameIds = frameImages.json?.images?.map((item) => item.attachmentId)
  ok(
    'H-10：分帧 zstd 会话日志逐帧解压',
    frameImages.status === 200 && JSON.stringify(frameIds) === '["att-frame-a","att-frame-b"]',
    `${frameImages.status} ${JSON.stringify(frameIds)}`,
  )
}


// 13) 卸载后还原
cleanups.forEach((fn) => fn())
ok('卸载还原 fetch', globalThis.fetch === originalFetch)

// 14) 重复 apply 不套娃
mod.apply(ctx)
mod.apply(ctx)
cleanups.slice(1).forEach((fn) => fn())
ok('多次 apply 后仍能还原', globalThis.fetch === originalFetch)


// 15) v0.3.0 t7：静态契约（R1–R5 与 locale 一致性）
{
  const clientText = await readFile(new URL('./client.js', import.meta.url), 'utf8')
  const dictStart = clientText.indexOf('const DICT = {')
  let i = clientText.indexOf('{', dictStart)
  let depth = 0
  let q = ''
  let esc = false
  let end = -1
  for (; i < clientText.length; i += 1) {
    const ch = clientText[i]
    if (q) {
      if (esc) {
        esc = false
        continue
      }
      if (ch === '\\') {
        esc = true
        continue
      }
      if (ch === q) q = ''
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      q = ch
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        end = i + 1
        break
      }
    }
  }
  const DICT = new Function('return (' + clientText.slice(clientText.indexOf('{', dictStart), end) + ')')()
  for (const name of ['zh', 'en']) {
    const loc = JSON.parse(await readFile(new URL('./locale/' + name + '.json', import.meta.url), 'utf8'))
    const a = Object.keys(DICT[name]).sort()
    const b = Object.keys(loc).sort()
    const same = a.length === b.length && a.every((k, idx) => k === b[idx]) && a.every((k) => DICT[name][k] === loc[k])
    ok('v0.3.0：DICT 与 locale ' + name + ' 一致（' + a.length + ' 键）', same)
  }
  ok(
    'R1：客户端无人为图片数量/大小上限（常量与文案已移除）',
    !/SIDE_MAX_IMAGES|SIDE_MAX_IMAGE_BYTES|sideTooMany|sideImageTooLarge/.test(clientText),
  )
  ok(
    'R2：客户端运行时 fetch generate-config 并按 imageCapable/hasKey 标注与默认生图模型',
    /fetch\(API_GENERATE_CONFIG/.test(clientText) &&
      clientText.includes('imageCapable') &&
      clientText.includes('function pickDefaultModelKey(') &&
      clientText.includes('function pickImageModelKey('),
  )
  ok('R3：send 按会话绑定结果归属（sessionRef guard）', clientText.includes('sessionRef.current !== sendSession'))
  ok(
    'R4：错误码本地化 + 服务端 error 仅作诊断 title',
    clientText.includes('function sideErrorKey(') &&
      clientText.includes('sendErrorDetail') &&
      clientText.includes('title: record.error'),
  )
  ok(
    'R5：结果图可「用作输入」（readResultImageBytes + kind result）',
    clientText.includes('function readResultImageBytes(') && clientText.includes("kind === 'result'"),
  )
  const idxText = await readFile(new URL('./index.js', import.meta.url), 'utf8')
  const serverCodes = new Set()
  for (const m of idxText.matchAll(/fail\(\s*\d+\s*,\s*'([a-z0-9_]+)'/g)) serverCodes.add(m[1])
  for (const m of idxText.matchAll(/code:\s*'([a-z0-9_]+)'/g)) serverCodes.add(m[1])
  const mapBlock = clientText.slice(
    clientText.indexOf('const SIDE_ERROR_KEYS = {'),
    clientText.indexOf('function sideErrorKey'),
  )
  const mapped = new Set([...mapBlock.matchAll(/([a-z0-9_]+):\s*'side/g)].map((m) => m[1]))
  const missing = [...serverCodes].filter((code) => !mapped.has(code))
  ok('v0.3.0：服务端全部错误码在客户端有本地化映射', missing.length === 0, missing.join(','))

  // DSH 0.3.0 版本线适配：兼容声明、路由鉴权、React 19 元素工厂、公共 sessions.binding
  const pkg = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'))
  ok('0.3.x/0.4.x 版本线：engines.dsh 兼容 0.3.x 与 0.4.0-rc.1（>=0.3.0-0 <0.5.0）', pkg.engines?.dsh === '>=0.3.0-0 <0.5.0')
  ok(
    '0.3.x/0.4.x 版本线：peerDependencies.@deepseek-ai/dsh 与 engines.dsh 一致',
    pkg.peerDependencies?.['@deepseek-ai/dsh'] === pkg.engines?.dsh,
  )
  ok(
    'H-5：index.js 路由声明 auth:"required" 且无旧 connection.requestRejection 残留',
    /kind:\s*'prefix'[\s\S]{0,160}?path:\s*'\/plugins\/dsh-gemini-image'[\s\S]{0,120}?auth:\s*'required'/.test(idxText) &&
      !/connection\.requestRejection|authRejection|auth_unavailable/.test(idxText),
  )
  ok(
    'C-2：client.js 不再伪造 legacy React element / 不使用已废弃 React API',
    !/Symbol\.for\(['"]react\.element['"]\)|defaultProps|\$\$typeof|ReactDOM|findDOMNode|propTypes|forwardRef|createContext/.test(
      clientText,
    ),
  )
  ok(
    'C-2：client.js 通过宿主 React createElement 建元素',
    /require\(['"]react['"]\)/.test(clientText) &&
      clientText.includes('reactRuntime.createElement.apply(reactRuntime, arguments)'),
  )
  ok(
    'C-10：附件读取改用公共 sessions.binding（不再借 uiConversation.sessions）',
    clientText.includes("ctx.get('sessions')") &&
      clientText.includes('sessions.binding(sessionId)') &&
      !clientText.includes('ui.sessions'),
  )
  ok(
    'C-8/C-9/C-11/C-12：保留 useChat、modelDirectories、locale 与共享样式接口',
    clientText.includes('props.useChat') &&
      clientText.includes("ctx.get('modelDirectories')") &&
      clientText.includes('function readLocaleTag(') &&
      clientText.includes('function acquireSharedSheet()'),
  )

  const previousWindow = globalThis.window
  let definition
  const reactCalls = []
  const fakeReact = {
    createElement(type, props, ...children) {
      reactCalls.push({ type, props, children })
      return { __fakeReactElement: true, type, props, children }
    },
    useState(initial) {
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useCallback(fn) {
      return fn
    },
    useRef(value) {
      return { current: value }
    },
  }
  globalThis.window = {
    __ModuleLoader__: {
      load(def) {
        definition = def
      },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  }
  try {
    await import('./client.js?selftest=react19-client')
    const client = definition?.factory?.((name) => {
      if (name === 'react') return fakeReact
      throw new Error(`unexpected require: ${name}`)
    })
    ok(
      'C-1/C-4：client 模块注册 dsh-gemini-image 且 inject 为 [slots, locale]',
      definition?.id === 'dsh-gemini-image' &&
        typeof definition?.factory === 'function' &&
        JSON.stringify(client?.inject) === '["slots","locale"]',
    )
    const clientRegistrations = []
    const tabsRegistered = []
    const clientCleanups = []
    const locale = {
      getSnapshot() {
        return { active: 'zh', subscribe() {} }
      },
      register() {
        return () => {}
      },
    }
    const clientCtx = {
      locale,
      effect(fn) {
        const cleanup = fn()
        if (typeof cleanup === 'function') clientCleanups.push(cleanup)
      },
      slots: {
        inject(_name, register) {
          const result = register()
          if (result && typeof result.next === 'function') {
            let step = result.next()
            while (!step.done) step = result.next()
          }
          return result
        },
        register(spec, component) {
          clientRegistrations.push({ spec, component })
          return () => {}
        },
      },
      get(name) {
        if (name === 'sidebarRightTabs') {
          return {
            register(spec) {
              tabsRegistered.push(spec)
              return () => {}
            },
          }
        }
        if (name === 'sidebarRight') return { openTab: () => Promise.resolve() }
        return undefined
      },
    }
    try {
      client.apply(clientCtx)
      const settingsEntry = clientRegistrations.find((entry) => entry.spec?.name === 'settings.section')
      const settingsElement =
        typeof settingsEntry?.component === 'function' ? settingsEntry.component({ demo: true }) : undefined
      const settingsLabel = typeof settingsEntry?.spec?.label === 'function' ? settingsEntry.spec.label() : ''
      ok(
        'C-5：settings.section 注册形状保持，h 委托宿主 React createElement',
        settingsEntry?.spec?.id === 'gemini-image' &&
          settingsEntry?.spec?.order === 40 &&
          settingsEntry?.spec?.locale === 'settings.geminiImage' &&
          typeof settingsLabel === 'string' &&
          settingsLabel.length > 0 &&
          reactCalls.length === 1 &&
          settingsElement?.__fakeReactElement === true &&
          typeof reactCalls[0].type === 'function' &&
          reactCalls[0].props?.locale === locale,
      )
      const tab = tabsRegistered.find((spec) => spec?.id === 'dsh-gemini-image')
      const tabSlot = clientRegistrations.find((entry) => entry.spec?.name === 'sidebar.right.pane.tab')
      const dock = clientRegistrations.find((entry) => entry.spec?.name === 'conversation.composer.dock')
      ok(
        'C-6/C-7：sidebarRightTabs、sidebar.right.pane.tab、composer dock 注册形状保持',
        tab?.kind === 'dsh-gemini-image' &&
          tab?.priority === 'extension' &&
          typeof tab?.title === 'function' &&
          typeof tab.title() === 'string' &&
          tabSlot?.spec?.key === 'dsh-gemini-image' &&
          dock?.spec?.id === 'dsh-gemini-image-pill' &&
          dock?.spec?.order === 99,
      )
    } finally {
      for (const cleanup of clientCleanups) {
        try {
          cleanup()
        } catch {
          /* 忽略 */
        }
      }
    }

    // 负向断言：React runtime 缺 createElement 时 h 明确抛错，不伪造 legacy element。
    definition = undefined
    await import('./client.js?selftest=react19-no-create')
    const noCreateClient = definition?.factory?.((name) => {
      if (name === 'react') {
        return {
          useState: fakeReact.useState,
          useEffect() {},
          useCallback: fakeReact.useCallback,
          useRef: fakeReact.useRef,
        }
      }
      throw new Error(`unexpected require: ${name}`)
    })
    let noCreateSection
    const noCreateCleanups = []
    const noCreateCtx = {
      locale,
      effect(fn) {
        const cleanup = fn()
        if (typeof cleanup === 'function') noCreateCleanups.push(cleanup)
      },
      slots: {
        inject(_name, register) {
          const result = register()
          if (result && typeof result.next === 'function') {
            let step = result.next()
            while (!step.done) step = result.next()
          }
          return result
        },
        register(spec, component) {
          if (spec?.name === 'settings.section') noCreateSection = component
          return () => {}
        },
      },
      get(name) {
        if (name === 'sidebarRightTabs') return { register: () => () => {} }
        if (name === 'sidebarRight') return { openTab: () => undefined }
        return undefined
      },
    }
    let noCreateError
    try {
      noCreateClient.apply(noCreateCtx)
      noCreateSection({})
    } catch (error) {
      noCreateError = error
    } finally {
      for (const cleanup of noCreateCleanups) {
        try {
          cleanup()
        } catch {
          /* 忽略 */
        }
      }
    }
    ok(
      'C-2：React runtime 缺 createElement 时 Section 明确抛错',
      noCreateError instanceof Error && noCreateError.message === 'dsh-gemini-image: React runtime unavailable',
      noCreateError instanceof Error ? noCreateError.message : String(noCreateError),
    )
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }

  // 负向断言：附件读取缺 sessions / 缺 binding / res.ok=false 时抛出明确错误。
  const readAttachmentStart = clientText.indexOf('async function readAttachmentBytes(')
  let readAttachmentEnd = -1
  let braceDepth = 0
  let sawBrace = false
  for (let i = readAttachmentStart; readAttachmentStart >= 0 && i < clientText.length; i += 1) {
    const ch = clientText[i]
    if (ch === '{') {
      braceDepth += 1
      sawBrace = true
    } else if (ch === '}') {
      braceDepth -= 1
      if (sawBrace && braceDepth === 0) {
        readAttachmentEnd = i + 1
        break
      }
    }
  }
  let readAttachmentFunction
  if (readAttachmentStart >= 0 && readAttachmentEnd > readAttachmentStart) {
    readAttachmentFunction = new Function(
      'normalizeImageMime',
      'bytesToBase64',
      `return (${clientText.slice(readAttachmentStart, readAttachmentEnd)})`,
    )(
      (mimeType) => mimeType,
      (bytes) => Buffer.from(bytes).toString('base64'),
    )
  }
  const rejectsWithMessage = async (fn, message) => {
    try {
      await fn()
      return false
    } catch (error) {
      return error instanceof Error && error.message === message
    }
  }
  const missingSessionsCtx = { get: () => undefined }
  const missingBindingCtx = { get: () => ({}) }
  const failedReadCtx = {
    get: () => ({
      binding: () => ({
        session: {
          readAttachment: async () => ({
            ok: false,
            value: { attachment: { mediaType: 'image/png' }, data: new Uint8Array([1]) },
          }),
        },
      }),
    }),
  }
  ok(
    'C-10：缺 sessions/binding 时 readAttachmentBytes 明确抛错',
    typeof readAttachmentFunction === 'function' &&
      (await rejectsWithMessage(
        () => readAttachmentFunction(missingSessionsCtx, 'sess-neg', {}),
        'attachment service unavailable',
      )) &&
      (await rejectsWithMessage(
        () => readAttachmentFunction(missingBindingCtx, 'sess-neg', {}),
        'attachment service unavailable',
      )),
  )
  ok(
    'C-10：res.ok=false 时 readAttachmentBytes 明确抛错',
    typeof readAttachmentFunction === 'function' &&
      (await rejectsWithMessage(
        () => readAttachmentFunction(failedReadCtx, 'sess-neg', {}),
        'attachment read failed',
      )),
  )

  // R6/R7：模型标注仅提示，不拦截发送；已保存选择（无论标注）优先于默认推荐。
  // 以下回调与决策函数都从真实 client.js 源码提取后执行，避免只测一份复制出来的逻辑。
  const extractClientBraceBlock = (source, openIndex) => {
    if (openIndex < 0 || source[openIndex] !== '{') return ''
    let depth = 0
    let quote = ''
    let escaped = false
    let lineComment = false
    let blockComment = false
    for (let i = openIndex; i < source.length; i += 1) {
      const ch = source[i]
      const next = source[i + 1]
      if (lineComment) {
        if (ch === '\n') lineComment = false
        continue
      }
      if (blockComment) {
        if (ch === '*' && next === '/') {
          blockComment = false
          i += 1
        }
        continue
      }
      if (quote) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === quote) quote = ''
        continue
      }
      if (ch === '/' && next === '/') {
        lineComment = true
        i += 1
        continue
      }
      if (ch === '/' && next === '*') {
        blockComment = true
        i += 1
        continue
      }
      if (ch === "'" || ch === '"' || ch.charCodeAt(0) === 96) {
        quote = ch
        continue
      }
      if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) return source.slice(openIndex, i + 1)
      }
    }
    return ''
  }
  const extractClientFunctionSource = (name) => {
    const start = clientText.indexOf('function ' + name + '(')
    if (start < 0) return ''
    const open = clientText.indexOf('{', start)
    const block = extractClientBraceBlock(clientText, open)
    return block ? clientText.slice(start, open) + block : ''
  }
  const sendStart = clientText.indexOf('const send = useCallback(async () => {')
  const sendOpen = sendStart < 0 ? -1 : clientText.indexOf('{', sendStart)
  const sendBlock = extractClientBraceBlock(clientText, sendOpen)
  const sendSource = sendBlock ? 'async () => ' + sendBlock : ''
  const sideErrorKeysStart = clientText.indexOf('const SIDE_ERROR_KEYS = {')
  const sideErrorKeysBlock = extractClientBraceBlock(clientText, sideErrorKeysStart < 0 ? -1 : clientText.indexOf('{', sideErrorKeysStart))
  const sideErrorKeySource = extractClientFunctionSource('sideErrorKey')
  let sideErrorKey
  try {
    const SIDE_ERROR_KEYS = sideErrorKeysBlock ? new Function('return (' + sideErrorKeysBlock + ')')() : {}
    sideErrorKey = sideErrorKeySource ? new Function('SIDE_ERROR_KEYS', 'return (' + sideErrorKeySource + ')')(SIDE_ERROR_KEYS) : null
  } catch (error) {
    sideErrorKey = null
  }
  const apiGenerationsMatch = clientText.match(/const API_GENERATIONS = '([^']+)'/)
  const apiGenerations = apiGenerationsMatch ? apiGenerationsMatch[1] : ''
  const sendStaticOk =
    sendBlock !== '' &&
    !/sideNoImageModel|sideNoCredential|configLoadedRef|capabilitiesRef|imageCapable|hasKey|modelCapability/.test(sendBlock) &&
    sendBlock.includes('if (sending) return') &&
    sendBlock.includes("if (text === '' || !sessionId) return") &&
    sendBlock.includes('const target = options.find((item) => item.key === selectedKey)') &&
    sendBlock.includes("setSendError('sideNoModel')") &&
    sendBlock.includes('const res = await fetch(API_GENERATIONS, {') &&
    sendBlock.includes("method: 'POST'") &&
    sendBlock.includes('sessionId: sendSession,') &&
    sendBlock.includes('provider: target.provider,') &&
    sendBlock.includes('model: target.model.id,') &&
    sendBlock.includes('sessionRef.current !== sendSession') &&
    sendBlock.includes("setSendError(sideErrorKey(body && body.code) || 'sideSendFailedGeneric')") &&
    sendBlock.includes("setSendErrorDetail(body && typeof body.error === 'string' ? body.error : '')") &&
    typeof sideErrorKey === 'function'
  ok('R6：send 无能力/凭据预检，保留 guards、POST /generations 与服务端错误本地化', sendStaticOk, sendBlock === '' ? '未找到 send 回调' : '')

  const deprecatedSideKeys = ['sideNoImageModel', 'sideNoCredential']
  const localeZhR6 = JSON.parse(await readFile(new URL('./locale/zh.json', import.meta.url), 'utf8'))
  const localeEnR6 = JSON.parse(await readFile(new URL('./locale/en.json', import.meta.url), 'utf8'))
  const annotationsRetained = ['sideImageCapable', 'sideImageNoKey', 'sideNotImageCapable'].every(
    (key) => typeof DICT.zh[key] === 'string' && typeof DICT.en[key] === 'string' && typeof localeZhR6[key] === 'string' && typeof localeEnR6[key] === 'string',
  )
  const realErrorsRetained =
    sideErrorKey('unsupported_provider') === 'sideErrUnsupportedProvider' &&
    sideErrorKey('missing_credential') === 'sideErrMissingCredential' &&
    ['sideErrUnsupportedProvider', 'sideErrMissingCredential'].every(
      (key) =>
        typeof DICT.zh[key] === 'string' &&
        typeof DICT.en[key] === 'string' &&
        typeof localeZhR6[key] === 'string' &&
        typeof localeEnR6[key] === 'string',
    )
  const deprecatedGone =
    deprecatedSideKeys.every((key) => !clientText.includes(key) && !(key in DICT.zh) && !(key in DICT.en) && !(key in localeZhR6) && !(key in localeEnR6))
  ok('R6：三种标注与真实错误文案保留，两条旧预检文案已从 DICT/locale 清除', annotationsRetained && realErrorsRetained && deprecatedGone)

  const r6Target = { key: 'textonly::writer-model', provider: 'textonly', providerName: 'Text Only', model: { id: 'writer-model', name: 'Writer Model' } }
  const runSendCase = async (options = {}) => {
    const capabilities = options.capabilities === undefined ? {} : options.capabilities
    const response = options.response || { status: 200, body: { ok: true, record: { id: 'rec-r6', status: 'ok' } } }
    const sessionId = options.sessionId === undefined ? 'sess-r6' : options.sessionId
    const sessionRef = { current: sessionId }
    const pendingRef = { current: null }
    const requests = []
    const state = {
      sendErrors: [],
      sendErrorDetails: [],
      sendingChanges: [],
      notices: [],
      recordUpdates: [],
      promptValues: [],
      pickedValues: [],
      showAttachments: [],
      loadRecordsCalls: 0,
    }
    const env = {
      sending: options.sending === true,
      prompt: options.prompt === undefined ? '画一只猫' : options.prompt,
      sessionId,
      options: [r6Target],
      selectedKey: options.selectedKey === undefined ? r6Target.key : options.selectedKey,
      setSendError: (value) => { state.sendErrors.push(value) },
      setSendErrorDetail: (value) => { state.sendErrorDetails.push(value) },
      makeClientRecordId: () => 'gen-r6-test',
      pendingRef,
      setSending: (value) => { state.sendingChanges.push(value) },
      setNotice: (value) => { state.notices.push(value) },
      picked: [],
      ctx: {},
      readResultImageBytes: async () => { throw new Error('unexpected result image read') },
      readAttachmentBytes: async () => { throw new Error('unexpected attachment read') },
      normalizeImageMime: (value) => value,
      API_GENERATIONS: apiGenerations,
      fetch: async (url, init) => {
        requests.push({ url, method: init && init.method, headers: init && init.headers, body: JSON.parse(init && init.body ? init.body : '{}') })
        return {
          ok: response.status >= 200 && response.status < 300,
          status: response.status,
          json: async () => JSON.parse(JSON.stringify(response.body)),
        }
      },
      sessionRef,
      setRecords: (value) => { state.recordUpdates.push(typeof value === 'function' ? value([]) : value) },
      sideErrorKey,
      setPrompt: (value) => { state.promptValues.push(value) },
      setPicked: (value) => { state.pickedValues.push(value) },
      setShowAttachments: (value) => { state.showAttachments.push(value) },
      loadRecords: async () => { state.loadRecordsCalls += 1 },
      // 旧预检依赖的注入项：若有人恢复能力/凭据拦截，行为断言会真实地拦下发不出去。
      configLoadedRef: { current: options.configLoaded !== false },
      capabilitiesRef: { current: capabilities },
      modelCapability: (caps, providerId) =>
        caps && typeof caps === 'object' && Object.prototype.hasOwnProperty.call(caps, providerId) ? caps[providerId] : undefined,
    }
    let runError = ''
    try {
      const build = new Function('env', 'const { ' + Object.keys(env).join(', ') + ' } = env; return (' + sendSource + ')')
      const sendFn = build(env)
      await sendFn()
    } catch (error) {
      runError = error instanceof Error ? error.message : String(error)
    }
    return { requests, state, pendingRef, runError, sourceReady: sendSource !== '' }
  }
  const expectedR6Body = {
    id: 'gen-r6-test',
    sessionId: 'sess-r6',
    provider: r6Target.provider,
    model: r6Target.model.id,
    prompt: '画一只猫',
    images: [],
  }
  const postedR6 = (run) =>
    run.runError === '' &&
    run.requests.length === 1 &&
    run.requests[0].url === apiGenerations &&
    run.requests[0].method === 'POST' &&
    !!run.requests[0].headers &&
    run.requests[0].headers['content-type'] === 'application/json' &&
    isDeepStrictEqual(run.requests[0].body, expectedR6Body)
  const r6Detail = (run) => run.runError || 'requests=' + run.requests.length + ' errors=' + JSON.stringify(run.state.sendErrors) + ' url=' + (run.requests[0] ? run.requests[0].url : '')
  const completedR6 = (run) =>
    postedR6(run) &&
    isDeepStrictEqual(run.state.sendingChanges, [true, false]) &&
    run.state.sendErrors[run.state.sendErrors.length - 1] === '' &&
    run.pendingRef.current === null

  const r6AnnotatedRun = await runSendCase({
    capabilities: { [r6Target.provider]: { imageCapable: false, hasKey: true, models: [r6Target.model.id] } },
  })
  ok(
    'R6：configLoaded 后选中 imageCapable=false（非生图）仍真实 POST，成功后写记录并清空输入',
    completedR6(r6AnnotatedRun) &&
      r6AnnotatedRun.state.recordUpdates.length === 1 &&
      r6AnnotatedRun.state.recordUpdates[0][0] &&
      r6AnnotatedRun.state.recordUpdates[0][0].id === 'rec-r6' &&
      r6AnnotatedRun.state.promptValues[r6AnnotatedRun.state.promptValues.length - 1] === '' &&
      isDeepStrictEqual(r6AnnotatedRun.state.pickedValues[r6AnnotatedRun.state.pickedValues.length - 1], []) &&
      r6AnnotatedRun.state.showAttachments[r6AnnotatedRun.state.showAttachments.length - 1] === false,
    r6Detail(r6AnnotatedRun),
  )

  const r6MissingCapRun = await runSendCase({ capabilities: {} })
  ok('R6：provider 的 capability 缺失时 send 仍提交选中的模型', completedR6(r6MissingCapRun), r6Detail(r6MissingCapRun))

  const r6NoKeyRun = await runSendCase({
    capabilities: { [r6Target.provider]: { imageCapable: true, hasKey: false, models: [r6Target.model.id] } },
  })
  ok(
    'R6：hasKey=false（可生图缺凭据标注）时 send 仍提交，不返回 sideNoCredential',
    completedR6(r6NoKeyRun),
    r6Detail(r6NoKeyRun),
  )

  const r6ErrorCases = [
    { code: 'missing_credential', label: 'sideErrMissingCredential', diagnostic: 'provider textonly 缺少凭据（apiKeyEnv=TEST_KEY）' },
    { code: 'unsupported_provider', label: 'sideErrUnsupportedProvider', diagnostic: 'provider textonly 不是 google-generative-ai 协议，不能用于生图' },
  ]
  const r6ErrorRuns = []
  for (const item of r6ErrorCases) {
    const run = await runSendCase({
      capabilities: { [r6Target.provider]: { imageCapable: true, hasKey: true, models: [r6Target.model.id] } },
      response: {
        status: 400,
        body: { ok: false, code: item.code, error: item.diagnostic, record: { id: 'rec-' + item.code, status: 'error' } },
      },
    })
    r6ErrorRuns.push({ item, run })
  }
  const r6ErrorsOk = r6ErrorRuns.every(
    ({ item, run }) =>
      run.runError === '' &&
      postedR6(run) &&
      run.state.sendErrors[run.state.sendErrors.length - 1] === item.label &&
      run.state.sendErrorDetails[run.state.sendErrorDetails.length - 1] === item.diagnostic &&
      isDeepStrictEqual(run.state.sendingChanges, [true, false]) &&
      run.state.promptValues.length === 0 &&
      run.pendingRef.current === null,
  )
  ok(
    'R6：服务端 missing_credential / unsupported_provider 仍真实回传并本地化显示（error 仅作诊断）',
    r6ErrorsOk,
    JSON.stringify(
      r6ErrorRuns.map(({ run }) => ({
        error: run.runError,
        final: run.state.sendErrors[run.state.sendErrors.length - 1],
        detail: run.state.sendErrorDetails[run.state.sendErrorDetails.length - 1],
        posts: run.requests.length,
      })),
    ),
  )

  const r6GuardCases = [
    { name: 'sending', options: { sending: true } },
    { name: 'prompt', options: { prompt: '   ' } },
    { name: 'sessionId', options: { sessionId: '' } },
    { name: 'target', options: { selectedKey: 'missing::none' }, error: 'sideNoModel' },
  ]
  const r6GuardRuns = []
  for (const item of r6GuardCases) r6GuardRuns.push({ item, run: await runSendCase(item.options) })
  const r6GuardsOk = r6GuardRuns.every(({ item, run }) => {
    if (run.runError !== '' || run.requests.length !== 0 || run.state.sendingChanges.length !== 0) return false
    if (item.error) return run.state.sendErrors[run.state.sendErrors.length - 1] === item.error
    return run.state.sendErrors.length === 0
  })
  ok(
    'R6：sending / 空 prompt / 空 sessionId / 无匹配 target 的前置校验仍生效',
    r6GuardsOk,
    JSON.stringify(r6GuardRuns.map(({ item, run }) => ({ case: item.name, error: run.runError, posts: run.requests.length, sendErrors: run.state.sendErrors }))),
  )

  // R7 行为：真实源码里的模型选择函数在假 localStorage 上运行。
  const selectionFnNames = [
    'modelCapability',
    'isImageModel',
    'imageModelScore',
    'pickImageModelKey',
    'findSavedModelKey',
    'isRestoredSavedSelection',
    'pickDefaultModelKey',
    'loadSavedSelection',
    'saveSelection',
  ]
  const selectionFnSources = selectionFnNames.map(extractClientFunctionSource).filter(Boolean)
  const selectionStorageKey = 'dsh-gemini-image.v030.selection'
  const selectionStore = new Map()
  const selectionWindow = {
    localStorage: {
      getItem(key) { return selectionStore.has(key) ? selectionStore.get(key) : null },
      setItem(key, value) { selectionStore.set(key, String(value)) },
      removeItem(key) { selectionStore.delete(key) },
    },
  }
  let selectRuntime
  let selectBuildError = ''
  try {
    const buildSelection = new Function(
      'window',
      'SIDE_STORAGE_KEY',
      selectionFnSources.join('\n') +
        '\nreturn { ' +
        selectionFnNames.map((name) => name + ": typeof " + name + " === 'function' ? " + name + ' : undefined').join(', ') +
        ' }',
    )
    selectRuntime = buildSelection(selectionWindow, selectionStorageKey)
  } catch (error) {
    selectRuntime = null
    selectBuildError = error instanceof Error ? error.message : String(error)
  }
  const selectionCall = (thunk) => {
    if (!selectRuntime) return { value: undefined, error: selectBuildError || 'selection functions unavailable' }
    try {
      return { value: thunk(), error: '' }
    } catch (error) {
      return { value: undefined, error: error instanceof Error ? error.message : String(error) }
    }
  }
  const modelItem = (provider, id, name) => ({ key: provider + '::' + id, provider, providerName: provider, model: { id, name } })
  const selectModels = [
    modelItem('textlab', 'writer', 'Writer'),
    modelItem('nokey', 'banana-pro', 'Banana Pro'),
    modelItem('ready', 'image-fast', 'Image Fast'),
    modelItem('unlisted', 'mystery', 'Mystery'),
  ]
  const selectCaps = {
    textlab: { imageCapable: false, hasKey: true, models: ['writer'] },
    nokey: { imageCapable: true, hasKey: false, models: ['banana-pro'] },
    ready: { imageCapable: true, hasKey: true, models: ['image-fast'] },
  }

  const savedAnnotated = selectionCall(() => {
    selectRuntime.saveSelection({ provider: 'textlab', model: 'writer', effort: 'high' })
    const saved = selectRuntime.loadSavedSelection()
    const key = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'ready', model: 'image-fast' }, selectCaps)
    return {
      saved,
      key,
      isImage: selectRuntime.isImageModel(selectCaps, 'textlab'),
      located: selectRuntime.findSavedModelKey(selectModels, saved),
      restored: selectRuntime.isRestoredSavedSelection(selectModels, saved, key),
    }
  })
  ok(
    'R7：已保存的「非生图」模型优先于 imageCapable+hasKey 推荐（不传 saved 实参也生效）',
    savedAnnotated.error === '' &&
      savedAnnotated.value.isImage === false &&
      savedAnnotated.value.key === 'textlab::writer' &&
      savedAnnotated.value.located === 'textlab::writer' &&
      savedAnnotated.value.restored === true &&
      savedAnnotated.value.saved.provider === 'textlab' &&
      savedAnnotated.value.saved.model === 'writer' &&
      savedAnnotated.value.saved.effort === 'high',
    savedAnnotated.error || JSON.stringify(savedAnnotated.value),
  )

  const savedWithoutCap = selectionCall(() => {
    selectRuntime.saveSelection({ provider: 'unlisted', model: 'mystery', effort: '' })
    const saved = selectRuntime.loadSavedSelection()
    const key = selectRuntime.pickDefaultModelKey(selectModels, null, selectCaps)
    return {
      key,
      cap: selectRuntime.modelCapability(selectCaps, 'unlisted'),
      isImage: selectRuntime.isImageModel(selectCaps, 'unlisted'),
      restored: selectRuntime.isRestoredSavedSelection(selectModels, saved, key),
    }
  })
  ok(
    'R7：已保存模型所属 provider 无 capability 信息（cap 缺失）时仍优先恢复',
    savedWithoutCap.error === '' &&
      savedWithoutCap.value.cap === undefined &&
      savedWithoutCap.value.isImage === false &&
      savedWithoutCap.value.key === 'unlisted::mystery' &&
      savedWithoutCap.value.restored === true,
    savedWithoutCap.error || JSON.stringify(savedWithoutCap.value),
  )

  const savedNoKey = selectionCall(() => {
    selectRuntime.saveSelection({ provider: 'nokey', model: 'banana-pro', effort: '' })
    const saved = selectRuntime.loadSavedSelection()
    const key = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'ready', model: 'image-fast' }, selectCaps)
    return {
      key,
      cap: selectRuntime.modelCapability(selectCaps, 'nokey'),
      restored: selectRuntime.isRestoredSavedSelection(selectModels, saved, key),
    }
  })
  ok(
    'R7：已保存的「可生图（缺凭据）」模型（hasKey=false）优先恢复',
    savedNoKey.error === '' &&
      savedNoKey.value.cap.imageCapable === true &&
      savedNoKey.value.cap.hasKey === false &&
      savedNoKey.value.key === 'nokey::banana-pro' &&
      savedNoKey.value.restored === true,
    savedNoKey.error || JSON.stringify(savedNoKey.value),
  )

  const defaultRecommendations = selectionCall(() => {
    selectionStore.clear()
    const withKey = selectRuntime.pickImageModelKey(selectModels, selectCaps)
    const pickWithKey = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'textlab', model: 'writer' }, selectCaps)
    const capsNoKey = { textlab: selectCaps.textlab, nokey: selectCaps.nokey }
    const fallbackImageCapable = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'textlab', model: 'writer' }, capsNoKey)
    const capsNonImageOnly = { textlab: selectCaps.textlab }
    const currentInList = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'unlisted', model: 'mystery' }, capsNonImageOnly)
    const currentMissing = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'gone', model: 'nothing' }, capsNonImageOnly)
    return {
      withKey,
      pickWithKey,
      fallbackImageCapable,
      currentInList,
      currentMissing,
      restoredAuto: selectRuntime.isRestoredSavedSelection(selectModels, null, pickWithKey),
    }
  })
  ok(
    'R7：无 saved 的默认推荐仍为 可生图+有凭据 → 仅可生图 → 当前会话模型/首项（只是默认值）',
    defaultRecommendations.error === '' &&
      defaultRecommendations.value.withKey === 'ready::image-fast' &&
      defaultRecommendations.value.pickWithKey === 'ready::image-fast' &&
      defaultRecommendations.value.fallbackImageCapable === 'nokey::banana-pro' &&
      defaultRecommendations.value.currentInList === 'unlisted::mystery' &&
      defaultRecommendations.value.currentMissing === 'textlab::writer' &&
      defaultRecommendations.value.restoredAuto === false,
    defaultRecommendations.error || JSON.stringify(defaultRecommendations.value),
  )

  const staleSaved = selectionCall(() => {
    selectRuntime.saveSelection({ provider: 'textlab', model: 'deleted-model', effort: '' })
    const saved = selectRuntime.loadSavedSelection()
    const key = selectRuntime.pickDefaultModelKey(selectModels, null, selectCaps)
    return {
      key,
      located: selectRuntime.findSavedModelKey(selectModels, saved),
      restored: selectRuntime.isRestoredSavedSelection(selectModels, saved, key),
    }
  })
  ok(
    'R7：saved 已不在目录时不强行恢复，仍走默认推荐',
    staleSaved.error === '' && staleSaved.value.key === 'ready::image-fast' && staleSaved.value.located === '' && staleSaved.value.restored === false,
    staleSaved.error || JSON.stringify(staleSaved.value),
  )

  const onSelectStart = clientText.indexOf('const onSelectModel = (event) => {')
  const onSelectOpen = onSelectStart < 0 ? -1 : clientText.indexOf('{', onSelectStart)
  const onSelectBlock = extractClientBraceBlock(clientText, onSelectOpen)
  const onSelectSource = onSelectBlock ? '(event) => ' + onSelectBlock : ''
  const manualSelection = selectionCall(() => {
    selectionStore.clear()
    const autoSelectedRef = { current: true }
    const selectedKeyRef = { current: '' }
    const selectedUpdates = []
    const handler = new Function(
      'env',
      'const { autoSelectedRef, selectedKeyRef, setSelectedKey, options, effort, saveSelection } = env; return (' + onSelectSource + ')',
    )({
      autoSelectedRef,
      selectedKeyRef,
      setSelectedKey: (value) => { selectedUpdates.push(value) },
      options: selectModels,
      effort: 'high',
      saveSelection: selectRuntime.saveSelection,
    })
    const choices = []
    for (const key of ['textlab::writer', 'unlisted::mystery']) {
      autoSelectedRef.current = true
      selectedKeyRef.current = ''
      selectedUpdates.length = 0
      handler({ target: { value: key } })
      const saved = selectRuntime.loadSavedSelection()
      // “刷新”：丢掉当前选择状态，仅凭 localStorage 的 saved 重新选择。
      const restoredKey = selectRuntime.pickDefaultModelKey(selectModels, { provider: 'ready', model: 'image-fast' }, selectCaps)
      choices.push({
        key,
        auto: autoSelectedRef.current,
        selectedRef: selectedKeyRef.current,
        updates: selectedUpdates.slice(),
        saved,
        restoredKey,
        restored: selectRuntime.isRestoredSavedSelection(selectModels, saved, restoredKey),
      })
    }
    return choices
  })
  const manualSelectionOk =
    manualSelection.error === '' &&
    Array.isArray(manualSelection.value) &&
    manualSelection.value.length === 2 &&
    manualSelection.value.every(
      (item) =>
        item.auto === false &&
        item.selectedRef === item.key &&
        isDeepStrictEqual(item.updates, [item.key]) &&
        item.restoredKey === item.key &&
        item.restored === true &&
        item.saved.effort === 'high' &&
        item.key === item.saved.provider + '::' + item.saved.model,
    )
  ok(
    'R7：手动 onSelectModel 选择任意模型（含非生图/cap 缺失）保持选择并落盘，刷新后恢复',
    manualSelectionOk,
    manualSelection.error || JSON.stringify(manualSelection.value),
  )

  const attachStart = clientText.indexOf('const attach = () => {')
  const attachUpdateStart = attachStart < 0 ? -1 : clientText.indexOf('setSelectedKey((previous) => {', attachStart)
  const attachCall = attachUpdateStart < 0 ? -1 : clientText.indexOf('apply()', attachUpdateStart)
  const attachUpdate = attachCall > attachUpdateStart ? clientText.slice(attachUpdateStart, attachCall) : ''
  const autoEffectStart = clientText.indexOf('capabilitiesRef.current = capabilities')
  const autoEffectEnd = autoEffectStart < 0 ? -1 : clientText.indexOf('}, [capabilities, configLoaded, options])', autoEffectStart)
  const autoEffect = autoEffectEnd > autoEffectStart ? clientText.slice(autoEffectStart, autoEffectEnd) : ''
  const wiringOk =
    attachUpdate !== '' &&
    attachUpdate.includes('const saved = loadSavedSelection()') &&
    attachUpdate.includes('pickDefaultModelKey(list, snapshot && snapshot.current, capabilitiesRef.current, saved)') &&
    attachUpdate.includes('autoSelectedRef.current = !isRestoredSavedSelection(list, saved, key)') &&
    !attachUpdate.includes('autoSelectedRef.current = true') &&
    autoEffect.includes('if (!configLoaded || !autoSelectedRef.current) return') &&
    autoEffect.includes('pickImageModelKey(options, capabilities)')
  ok(
    'R7：首次 attach/apply 恢复 saved 时不置自动切换标志；能力加载 effect 仍受该标志保护',
    wiringOk,
    attachUpdate === '' || autoEffect === '' ? '未找到 attach/自动推荐代码段' : '',
  )
}

console.log(`\n${failed === 0 ? '全部通过' : `${failed} 项失败`}；临时目录 ${work}`)
if (failed > 0) process.exitCode = 1
