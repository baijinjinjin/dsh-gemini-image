/**
 * 自测：不联网、不碰 DSH，只验证插件的行为边界。
 * 运行：node selftest.mjs
 *
 * 使用真实的 DSH 服务形状：`sessions` 是 SessionStore（`get(id).header.cwd`），
 * `llm/stream` 是 waterfall（next() 返回上游 chunk 流）。
 */
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
const api = { handler: undefined, cleanups: [] }
const apiCtx = {
  inject(deps, callback) {
    if (Array.isArray(deps) && deps.includes('webServer')) {
      callback({
        webServer: {
          register(spec) {
            api.handler = spec.handler
            return () => {}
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
services.connection = { requestRejection: () => undefined }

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

services.connection.requestRejection = () => 403
ok('鉴权拒绝 → 403', (await callApi('GET', `${API}/generations?sessionId=sess1`)).status === 403)
services.connection.requestRejection = () => {
  throw new Error('boom')
}
ok('鉴权异常 fail-closed → 403', (await callApi('GET', `${API}/generations?sessionId=sess1`)).status === 403)
services.connection = undefined
ok('鉴权服务缺失 → 503', (await callApi('GET', `${API}/generations?sessionId=sess1`)).status === 503)
services.connection = { requestRejection: () => undefined }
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

// 26) 拒绝重定向：上游 302 → 502 redirect_blocked（独立模块实例 + 独立 fetch）
const api2 = { handler: undefined, cleanups: [] }
const services2 = {
  connection: { requestRejection: () => undefined },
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
  connection: { requestRejection: () => undefined },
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
}

console.log(`\n${failed === 0 ? '全部通过' : `${failed} 项失败`}；临时目录 ${work}`)
if (failed > 0) process.exitCode = 1
