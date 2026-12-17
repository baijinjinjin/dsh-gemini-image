/**
 * 生图会话记录（GenerationRecord）持久化。
 *
 * - 位置：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`；
 * - 原子写：先在目标目录写临时文件，再 rename 覆盖；
 * - 不存图片字节：只存工作区文件名、mime 与字节数；
 * - 每会话保留最近 50 条，读时容忍损坏文件（当空处理）；
 * - 每次读写都从磁盘重读，不在内存里缓存。
 */

import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** 每会话保留的记录条数上限。 */
export const MAX_RECORDS_PER_SESSION = 50
/** 提示词/文本在记录中的最大长度（记录只用于回显，不用于重放请求）。 */
export const MAX_PROMPT_CHARS = 4000
export const MAX_TEXT_CHARS = 4000
/** 记录 id 的形状（route 参数先过这个再查文件）。 */
export const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
/** 记录里引用的结果文件名：纯文件名，禁止路径分隔符。 */
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/

/** $DSH_HOME（调用时读，便于测试/隔离环境覆盖）。 */
export function dshHome() {
  const env = process.env.DSH_HOME
  return typeof env === 'string' && env !== '' ? env : join(homedir(), '.dsh')
}

export function pluginDataDir(home = dshHome()) {
  return join(home, 'plugin-data', 'dsh-gemini-image')
}

export function generationsDir(home = dshHome()) {
  return join(pluginDataDir(home), 'generations')
}

/** sessionId → 16 进制 sha256（文件名）。 */
export function sessionKey(sessionId) {
  return createHash('sha256').update(String(sessionId)).digest('hex')
}

export function recordFile(sessionId, home = dshHome()) {
  return join(generationsDir(home), `${sessionKey(sessionId)}.json`)
}

export function createRecordId() {
  return `gen-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
}

export function isRecordId(value) {
  return typeof value === 'string' && RECORD_ID_PATTERN.test(value)
}

function clip(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function isoOrNow(value) {
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN
  return Number.isFinite(time) ? new Date(time).toISOString() : new Date().toISOString()
}

/**
 * 把任意记录收敛成白名单字段（丢弃任何多余的、可能携带图片字节的字段）。
 * @param {unknown} raw - 记录。
 * @returns {object | undefined} 干净记录；id 非法返回 undefined。
 */
export function sanitizeRecord(raw) {
  if (raw === null || typeof raw !== 'object') return undefined
  const id = typeof raw.id === 'string' && RECORD_ID_PATTERN.test(raw.id) ? raw.id : undefined
  if (id === undefined) return undefined
  const record = {
    id,
    createdAt: isoOrNow(raw.createdAt),
    provider: clip(raw.provider, 120),
    model: clip(raw.model, 200),
    prompt: clip(raw.prompt, MAX_PROMPT_CHARS),
    inputMimes: Array.isArray(raw.inputMimes)
      ? raw.inputMimes.filter((item) => typeof item === 'string').map((item) => clip(item, 60)).slice(0, 100)
      : [],
    text: clip(raw.text, MAX_TEXT_CHARS),
    status: raw.status === 'error' ? 'error' : 'ok',
    images: [],
    durationMs: Number.isFinite(raw.durationMs) ? Math.max(0, Math.round(raw.durationMs)) : 0,
  }
  if (raw.error !== null && typeof raw.error === 'object') {
    record.error = { code: clip(raw.error.code, 60), message: clip(raw.error.message, 500) }
  }
  for (const image of Array.isArray(raw.images) ? raw.images : []) {
    const file = typeof image?.file === 'string' && SAFE_FILE_NAME.test(image.file) ? image.file : undefined
    if (file === undefined) continue
    if (record.images.length >= 50) break
    const mimeType = clip(image.mimeType, 40)
    if (!/^image\/(?:jpeg|jpg|png|webp)$/.test(mimeType)) continue
    const bytes = Number.isFinite(image.bytes) ? Math.max(0, Math.round(image.bytes)) : 0
    record.images.push({ file, mimeType, bytes })
  }
  return record
}

/**
 * 读一个会话的全部记录（按时间正序）。
 * @param {string} sessionId - 会话 id。
 * @param {string} [home] - DSH_HOME。
 * @returns {object[]} 记录数组；文件不存在或损坏时为空。
 */
export function readSessionRecords(sessionId, home = dshHome()) {
  let text
  try {
    text = readFileSync(recordFile(sessionId, home), 'utf8')
  } catch {
    return []
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return []
  }
  const list = Array.isArray(data?.records) ? data.records : []
  return list
    .map(sanitizeRecord)
    .filter((item) => item !== undefined)
    .slice(-MAX_RECORDS_PER_SESSION)
}

/** 原子写：临时文件 → rename 覆盖。 */
function writeRecords(sessionId, records, home) {
  const dir = generationsDir(home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = recordFile(sessionId, home)
  const tmp = `${file}.${process.pid}.${Date.now()}.${randomBytes(3).toString('hex')}.tmp`
  const body = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), records }, null, 2)
  try {
    writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // 临时文件清理失败不影响原始错误。
    }
    throw error
  }
}

/**
 * 追加一条记录（同 id 覆盖），只保留最近 limit 条。
 * @param {string} sessionId - 会话 id。
 * @param {object} rawRecord - 记录（先过白名单清洗）。
 * @param {{home?: string, limit?: number}} [options] - 选项。
 * @returns {{record: object, records: object[]} | undefined} 结果；记录非法返回 undefined。
 */
export function appendRecord(sessionId, rawRecord, options = {}) {
  const home = options.home ?? dshHome()
  const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : MAX_RECORDS_PER_SESSION
  const record = sanitizeRecord(rawRecord)
  if (record === undefined) return undefined
  const existing = readSessionRecords(sessionId, home).filter((item) => item.id !== record.id)
  existing.push(record)
  const records = existing.slice(-limit)
  writeRecords(sessionId, records, home)
  return { record, records }
}

/**
 * 按 id 查一条记录。
 * @param {string} sessionId - 会话 id。
 * @param {string} id - 记录 id。
 * @param {string} [home] - DSH_HOME。
 * @returns {object | undefined} 记录。
 */
export function findRecord(sessionId, id, home = dshHome()) {
  if (!isRecordId(id)) return undefined
  return readSessionRecords(sessionId, home).find((item) => item.id === id)
}

/**
 * 删除一条记录（不删工作区里的图片文件）。
 * @param {string} sessionId - 会话 id。
 * @param {string} id - 记录 id。
 * @param {string} [home] - DSH_HOME。
 * @returns {boolean} 是否删除了记录。
 */
export function removeRecord(sessionId, id, home = dshHome()) {
  if (!isRecordId(id)) return false
  const existing = readSessionRecords(sessionId, home)
  const remaining = existing.filter((item) => item.id !== id)
  if (remaining.length === existing.length) return false
  writeRecords(sessionId, remaining, home)
  return true
}
