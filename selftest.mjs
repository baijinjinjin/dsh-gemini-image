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

// 13) 卸载后还原
cleanups.forEach((fn) => fn())
ok('卸载还原 fetch', globalThis.fetch === originalFetch)

// 14) 重复 apply 不套娃
mod.apply(ctx)
mod.apply(ctx)
cleanups.slice(1).forEach((fn) => fn())
ok('多次 apply 后仍能还原', globalThis.fetch === originalFetch)

console.log(`\n${failed === 0 ? '全部通过' : `${failed} 项失败`}；临时目录 ${work}`)
if (failed > 0) process.exitCode = 1
