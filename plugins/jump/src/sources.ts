// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="@biliworkshop/sdk" />

export interface Segment {
  uuid?: string
  start: number
  end: number
  category?: string
  action?: string
  votes?: number
  locked?: number
  source?: string
  cid?: string
  videoID?: string
}

interface DanmakuItem {
  time: number
  text: string
}

export interface LlmConfig {
  enabled: boolean
  endpoint: string
  model: string
  apiKey: string
}

export const DEFAULT_LLM: LlmConfig = {
  enabled: false,
  endpoint: 'https://api.openai.com/v1/chat/completions',
  model: 'gpt-4o-mini',
  apiKey: ''
}

export let llmConfig: LlmConfig = { ...DEFAULT_LLM }
export function setLlmConfig(next: LlmConfig): void {
  llmConfig = { ...DEFAULT_LLM, ...next }
}

const bili = window.bili as any
const CACHE_PREFIX = 'jump:cache:'
const CACHE_TTL = 12 * 60 * 60 * 1000
const COMMUNITY_HOSTS = ['https://bsb.prts.cc', 'https://bsb.mugendaimewtype.com']
const CATEGORIES = ['sponsor', 'intro', 'outro', 'selfpromo', 'interaction']
const ACTION_TYPES = ['skip', 'mute', 'full', 'poi']

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

async function fetchJson(url: string): Promise<any> {
  if (!bili.http) throw new Error('http 权限未开启')
  const response = await bili.http.fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29,
  28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25,
  54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52
]

function md5Hex(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const length = bytes.length
  const padded = new Uint8Array((((length + 8) >> 6) + 1) * 64)
  padded.set(bytes)
  padded[length] = 0x80
  const view = new DataView(padded.buffer)
  const bits = length * 8
  view.setUint32(padded.length - 8, bits >>> 0, true)
  view.setUint32(padded.length - 4, Math.floor(bits / 0x100000000), true)
  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
  const K = new Uint32Array(64)
  for (let index = 0; index < 64; index += 1) {
    K[index] = Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0
  }
  const M = new Uint32Array(16)
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      M[index] = view.getUint32(offset + index * 4, true)
    }
    let A = a0
    let B = b0
    let C = c0
    let D = d0
    for (let index = 0; index < 64; index += 1) {
      let F = 0
      let g = 0
      if (index < 16) {
        F = (B & C) | (~B & D)
        g = index
      } else if (index < 32) {
        F = (D & B) | (~D & C)
        g = (5 * index + 1) % 16
      } else if (index < 48) {
        F = B ^ C ^ D
        g = (3 * index + 5) % 16
      } else {
        F = C ^ (B | ~D)
        g = (7 * index) % 16
      }
      const sum = (A + F + K[index] + M[g]) >>> 0
      const shift = shifts[(index >> 4) * 4 + (index % 4)]
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0
      const oldD = D
      D = C
      C = B
      B = (B + rotated) >>> 0
      A = oldD
    }
    a0 = (a0 + A) >>> 0
    b0 = (b0 + B) >>> 0
    c0 = (c0 + C) >>> 0
    d0 = (d0 + D) >>> 0
  }
  const hex = (value: number): string => {
    let result = ''
    for (let index = 0; index < 4; index += 1) {
      result += ((value >>> (index * 8)) & 0xff).toString(16).padStart(2, '0')
    }
    return result
  }
  return hex(a0) + hex(b0) + hex(c0) + hex(d0)
}

let wbiKeys: { imgKey: string; subKey: string; ts: number } | undefined

async function getWbiKeys(): Promise<{ imgKey: string; subKey: string }> {
  if (wbiKeys && Date.now() - wbiKeys.ts < 3600000) return wbiKeys
  const nav = await fetchJson('https://api.bilibili.com/x/web-interface/nav')
  const imgUrl = nav?.data?.wbi_img?.img_url
  const subUrl = nav?.data?.wbi_img?.sub_url
  if (!imgUrl || !subUrl) throw new Error('无法获取 WBI key')
  const imgKey = String(imgUrl).split('/').pop()!.split('.')[0]
  const subKey = String(subUrl).split('/').pop()!.split('.')[0]
  wbiKeys = { imgKey, subKey, ts: Date.now() }
  return wbiKeys
}

async function signWbi(params: Record<string, string | number>): Promise<string> {
  const keys = await getWbiKeys()
  const raw = keys.imgKey + keys.subKey
  const mixinKey = MIXIN_KEY_ENC_TAB.map((index) => raw[index]).join('').slice(0, 32)
  const wts = Math.floor(Date.now() / 1000)
  const query = Object.keys(params)
    .sort()
    .map((key) => `${key}=${encodeURIComponent(String(params[key]))}`)
    .join('&')
  const wRid = md5Hex(query + mixinKey)
  return `${query}&w_rid=${wRid}&wts=${wts}`
}

interface SubtitleCue {
  from: number
  to: number
  content: string
}

async function fetchSubtitleCues(aid: number, cid: number): Promise<SubtitleCue[]> {
  try {
    const query = await signWbi({ aid, cid })
    const json = await fetchJson(`https://api.bilibili.com/x/player/wbi/v2?${query}`)
    const subtitles = json?.data?.subtitle?.subtitles
    if (!Array.isArray(subtitles)) return []
    const subtitle = subtitles.find(
      (item: any) => item && typeof item.subtitle_url === 'string' && item.subtitle_url
    )
    if (!subtitle) return []
    let url = String(subtitle.subtitle_url)
    if (url.startsWith('//')) url = `https:${url}`
    const data = await fetchJson(url)
    const body = Array.isArray(data?.body) ? data.body : []
    return body
      .map((item: any) => ({
        from: Number(item.from),
        to: Number(item.to),
        content: String(item.content ?? '')
      }))
      .filter((item: SubtitleCue) => Number.isFinite(item.from) && Number.isFinite(item.to) && item.content)
  } catch {
    return []
  }
}

function detectSubtitleSegments(cues: SubtitleCue[], videoDuration: number): Segment[] {
  if (cues.length === 0) return []
  const SPONSOR =
    /本期视频由|本期节目由|本视频由|由.{0,12}赞助|赞助方|赞助商|本期视频.{0,8}赞助|本视频.{0,8}赞助|赞助播出|恰饭|商单|商务合作|合作推广|品牌赞助|独家赞助|特约赞助|品牌方|官方合作伙伴/
  const STRONG_CTA =
    /评论区.{0,8}(链接|置顶)|置顶.{0,6}链接|下单.{0,8}(优惠|专属|折扣|立减)|专属优惠|优惠码|折扣码|领券|领卷|小黄车|橱窗|购买链接/
  const CTA =
    /广告|推广|关注(?!点|度)|点赞|投币|收藏|三连|转发|充电专属|充电独享|充电支持|点个?订阅|订阅一下|小铃铛|公众号|私信|评论区|置顶|下单|购买|领券|领卷|优惠|折扣|抽奖|链接|粉丝福利|福利价/
  const INTRO = /大家好|欢迎来到|欢迎收看|今天给大家|本期视频/
  const MAIN = /正片开始|那我们开始|回到正题|废话不多说|直接开始|进入正题|话不多说|开始吧/
  const THANKS = /感谢.{0,12}(支持|赞助)/
  const OUTRO =
    /以上就是本期|本期视频就到这里|本期视频到这里|本期视频的全部内容|我们下期|下期再见|下期视频再见|感谢.{0,10}(观看|收看|看到这里)/
  const END_ZONE = 0.9
  const sorted = [...cues].sort((a, b) => a.from - b.from)
  interface Block {
    start: number
    end: number
    score: number
    strong: boolean
    strongHits: number
    outro: boolean
  }
  const blocks: Block[] = []
  let block: Block | null = null
  let firstMain: SubtitleCue | undefined
  const flush = (): void => {
    if (!block) return
    const length = block.end - block.start
    if (length <= 240 && (length >= 3 || (block.strong && length >= 1.5))) blocks.push(block)
    block = null
  }
  for (const cue of sorted) {
    const text = cue.content
    const sponsor = SPONSOR.test(text)
    const thanks = THANKS.test(text) && videoDuration > 0 && cue.from >= videoDuration * 0.85
    const strongCta = STRONG_CTA.test(text)
    const cta = CTA.test(text)
    const intro = INTRO.test(text)
    const main = MAIN.test(text)
    const outro = OUTRO.test(text)
    if (main && !firstMain && cue.from < 180) firstMain = cue
    const strong = sponsor || thanks || strongCta
    const score =
      (sponsor ? 5 : 0) +
      (thanks ? 3 : 0) +
      (strongCta ? 4 : 0) +
      (outro ? 2 : 0) +
      (cta ? 2 : 0) +
      (intro ? 1 : 0)
    if (score > 0) {
      if (block && cue.from - block.end > 20) flush()
      if (!block) {
        block = {
          start: cue.from,
          end: cue.to,
          score: 0,
          strong: false,
          strongHits: 0,
          outro: false
        }
      }
      block.end = Math.max(block.end, cue.to)
      block.score += score
      block.outro = block.outro || outro
      if (strong) {
        block.strong = true
        block.strongHits += 1
      }
    } else if (block && cue.from - block.end > 6) {
      flush()
    }
    if (main && block) {
      block.end = Math.max(block.end, cue.to)
      block.score += 1
      flush()
    }
  }
  flush()
  const limit = videoDuration > 0 ? videoDuration : Number.MAX_SAFE_INTEGER
  const segments = blocks
    .filter((item) => {
      if (item.strong) return true
      if (item.start < 30 && item.score >= 2) return true
      if (videoDuration > 0 && item.start >= videoDuration * END_ZONE && (item.outro || item.score >= 4)) {
        return true
      }
      return false
    })
    .slice(0, 3)
    .map((item) => {
      const autoSkip = item.strong && (item.strongHits >= 2 || item.end - item.start >= 10)
      return {
        start: Math.max(0, item.start - 1),
        end: Math.min(limit, item.end + 1),
        category: 'subtitle',
        votes: autoSkip ? 2 : 1
      }
    })
  if (segments.length === 0 && firstMain) {
    const intro = sorted.slice(0, 3).some((item) => INTRO.test(item.content))
    if (intro && firstMain.to <= limit) {
      segments.push({ start: 0, end: firstMain.to, category: 'subtitle', votes: 1 })
    }
  }
  return segments
}

interface LlmResult {
  segments: Segment[]
  error?: string
  cues: number
  chars: number
}

function parseLlmJson(raw: string): unknown {
  let text = raw.trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start >= 0 && end > start) text = text.slice(start, end + 1)
  return JSON.parse(text)
}

async function fetchLlmSegments(cues: SubtitleCue[], videoDuration: number): Promise<LlmResult> {
  const result: LlmResult = { segments: [], cues: 0, chars: 0 }
  if (!bili.http) {
    result.error = 'http 权限未开启'
    return result
  }
  if (!llmConfig.endpoint) {
    result.error = '未配置 endpoint'
    return result
  }
  const sorted = [...cues].sort((a, b) => a.from - b.from)
  const lines: string[] = []
  let chars = 0
  for (const cue of sorted) {
    if (lines.length >= 400 || chars >= 12000) break
    const content = cue.content.replace(/\s+/g, ' ').trim()
    if (!content) continue
    const line = `[${cue.from.toFixed(1)}-${cue.to.toFixed(1)}] ${content}`
    if (chars + line.length > 12000) break
    lines.push(line)
    chars += line.length + 1
  }
  result.cues = lines.length
  result.chars = chars
  if (lines.length === 0) {
    result.error = '字幕为空'
    return result
  }
  const system = [
    '你是视频空降助手。下面是一个视频的字幕，按时间排序，时间单位是秒。',
    '找出应当跳过的片段：赞助/广告/口播推广、片头、片尾、求关注等与正片无关的内容。',
    '不要标记正片内容。只输出 JSON 数组，不要解释、不要代码块。',
    '格式：[{"start":12.3,"end":45.6,"category":"sponsor"}]',
    'category 取值：sponsor、intro、outro、selfpromo、interaction。没有可跳过内容时输出 []。'
  ].join('\n')
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (llmConfig.apiKey) headers.Authorization = `Bearer ${llmConfig.apiKey}`
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('请求超时')), 30000)
    })
    const response = await Promise.race([
      bili.http.fetch(llmConfig.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: llmConfig.model,
          temperature: 0,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: lines.join('\n') }
          ]
        })
      }),
      timeout
    ])
    if (!response.ok) {
      result.error = `HTTP ${response.status}`
      return result
    }
    const payload = (await response.json()) as Record<string, any>
    const content = payload?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      result.error = '响应缺少 choices[0].message.content'
      return result
    }
    const parsed = parseLlmJson(content)
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as any)?.segments)
        ? (parsed as any).segments
        : []
    const limit = videoDuration > 0 ? videoDuration : Number.MAX_SAFE_INTEGER
    result.segments = list
      .map((item: any) => ({
        start: Number(item?.start ?? item?.segment?.[0]),
        end: Number(item?.end ?? item?.segment?.[1]),
        category: typeof item?.category === 'string' ? item.category : 'sponsor',
        votes: 1
      }))
      .filter((item: Segment) => Number.isFinite(item.start) && Number.isFinite(item.end))
      .map((item: Segment) => ({
        ...item,
        start: Math.max(0, item.start),
        end: Math.min(limit, item.end)
      }))
      .filter((item: Segment) => item.end > item.start + 1)
      .sort((a: Segment, b: Segment) => a.start - b.start)
      .slice(0, 8)
  } catch (error) {
    result.error = (error as Error)?.message ?? String(error)
  }
  return result
}

async function resolveInfo(manifest: Record<string, unknown>): Promise<{
  bvid?: string
  aid?: number
  cid?: number
  duration?: number
}> {
  let bvid = typeof manifest.bvid === 'string' && manifest.bvid ? manifest.bvid : undefined
  let aid = typeof manifest.aid === 'number' ? manifest.aid : undefined
  let cid = typeof manifest.cid === 'number' ? manifest.cid : undefined
  let durationValue = typeof manifest.duration === 'number' ? manifest.duration : undefined
  if (!bvid && aid) {
    try {
      const json = await fetchJson(`https://api.bilibili.com/x/web-interface/view?aid=${aid}`)
      const data = json?.data
      if (data) {
        if (typeof data.bvid === 'string') bvid = data.bvid
        if (typeof data.cid === 'number') cid = cid ?? data.cid
        if (typeof data.duration === 'number') durationValue = durationValue ?? data.duration
      }
    } catch {
      // Local fallback can still use aid/cid.
    }
  }
  return { bvid, aid, cid, duration: durationValue }
}

async function fetchCommunity(bvid: string, cid?: number): Promise<Segment[]> {
  const prefix = (await sha256Hex(bvid)).slice(0, 4)
  const categories = encodeURIComponent(JSON.stringify(CATEGORIES))
  const actionTypes = encodeURIComponent(JSON.stringify(ACTION_TYPES))
  for (const host of COMMUNITY_HOSTS) {
    try {
      const url = `${host}/api/skipSegments/${prefix}?categories=${categories}&actionTypes=${actionTypes}`
      const json = await fetchJson(url)
      const list = Array.isArray(json) ? json : []
      const video = list.find((item: any) => item && item.videoID === bvid)
      if (!video || !Array.isArray(video.segments)) continue
      const segments = video.segments
        .filter((item: any) => !item.cid || !cid || String(item.cid) === String(cid))
        .map((item: any) => ({
          start: Number(item.segment?.[0] ?? 0),
          end: Number(item.segment?.[1] ?? 0),
          category: typeof item.category === 'string' ? item.category : undefined
        }))
        .filter((item: Segment) => item.end > item.start + 1)
        .sort((a: Segment, b: Segment) => a.start - b.start)
      if (segments.length > 0) return segments
    } catch {
      // Try the next mirror.
    }
  }
  return []
}

function readVarint(bytes: Uint8Array, offset: number): [number, number] {
  let value = 0
  let shift = 0
  while (offset < bytes.length) {
    const byte = bytes[offset]
    offset += 1
    if (shift < 32) value += (byte & 0x7f) * Math.pow(2, shift)
    shift += 7
    if (!(byte & 0x80)) break
    if (shift > 63) break
  }
  return [value, offset]
}

function forEachField(bytes: Uint8Array, callback: (field: number, wire: number, value: number | Uint8Array) => void): void {
  let offset = 0
  while (offset < bytes.length) {
    let key: number
    ;[key, offset] = readVarint(bytes, offset)
    const field = key >>> 3
    const wire = key & 7
    if (wire === 0) {
      let value: number
      ;[value, offset] = readVarint(bytes, offset)
      callback(field, wire, value)
    } else if (wire === 2) {
      let length: number
      ;[length, offset] = readVarint(bytes, offset)
      const start = offset
      offset += length
      callback(field, wire, bytes.subarray(start, Math.min(offset, bytes.length)))
    } else if (wire === 1) {
      offset += 8
    } else if (wire === 5) {
      offset += 4
    } else {
      break
    }
  }
}

function parseDanmaku(bytes: Uint8Array): DanmakuItem[] {
  const items: DanmakuItem[] = []
  const decoder = new TextDecoder('utf-8')
  forEachField(bytes, (field, wire, value) => {
    if (field !== 1 || wire !== 2 || !(value instanceof Uint8Array)) return
    let progress = 0
    let text = ''
    forEachField(value, (innerField, innerWire, innerValue) => {
      if (innerField === 2 && innerWire === 0 && typeof innerValue === 'number') progress = innerValue
      if (innerField === 7 && innerWire === 2 && innerValue instanceof Uint8Array) text = decoder.decode(innerValue)
    })
    if (text && progress > 0) items.push({ time: progress / 1000, text })
  })
  return items
}

function decodeXmlEntities(text: string): string {
  const safeChar = (code: number): string =>
    Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => safeChar(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeChar(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function parseXmlDanmaku(xml: string): DanmakuItem[] {
  const items: DanmakuItem[] = []
  const re = /<d\s+p="([^"]*)"\s*>([\s\S]*?)<\/d>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(xml))) {
    const time = Number(match[1].split(',')[0])
    const text = decodeXmlEntities(match[2]).trim()
    if (text && Number.isFinite(time) && time > 0) items.push({ time, text })
  }
  return items
}

function cnNumber(input: string): number {
  const digits: Record<string, number> = {
    零: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9
  }
  if (!input) return 0
  let total = 0
  let current = 0
  for (const char of input) {
    if (char === '十') {
      total += (current || 1) * 10
      current = 0
    } else if (char === '百') {
      total += (current || 1) * 100
      current = 0
    } else if (digits[char] !== undefined) {
      current = digits[char]
    }
  }
  return total + current
}

function parseTimeText(text: string): number | undefined {
  const colon = text.match(/(\d{1,2})\s*[:：]\s*(\d{1,2})/)
  if (colon) {
    const minutes = Number(colon[1])
    const seconds = Number(colon[2])
    if (seconds < 60) return minutes * 60 + seconds
  }
  const fenDigits = text.match(/(\d{1,3})\s*分\s*(\d{1,2})?秒?/)
  if (fenDigits) {
    const minutes = Number(fenDigits[1])
    const seconds = fenDigits[2] ? Number(fenDigits[2]) : 0
    if (minutes > 0 || seconds > 0) return minutes * 60 + seconds
  }
  const fen = text.match(/([一-龥]{1,4})分\s*([一-龥]{0,4})?秒?/)
  if (fen) {
    const minutes = cnNumber(fen[1])
    const seconds = fen[2] ? cnNumber(fen[2]) : 0
    if (minutes > 0 || seconds > 0) return minutes * 60 + seconds
  }
  const miao = text.match(/([一-龥]{1,4})秒/)
  if (miao) {
    const seconds = cnNumber(miao[1])
    if (seconds > 0) return seconds
  }
  return undefined
}

const JUMP_WORDS = /空降|指路|坐标|正片开始|正片|进入正片|片头结束|省流|直达|跳转|快进|高能/

function extractJumpPoint(items: DanmakuItem[], videoDuration: number): { point: number; votes: number } | undefined {
  const targets: number[] = []
  for (const item of items) {
    if (!JUMP_WORDS.test(item.text)) continue
    // “跳伞”通常表示跳到结尾/高能，不等同于跳过片头，单独忽略。
    if (/跳伞/.test(item.text) && !/空降|指路|坐标|正片/.test(item.text)) continue
    const right = item.text.match(/向右\s*(\d+)\s*下/)
    const target = right ? item.time + Number(right[1]) * 5 : parseTimeText(item.text)
    if (typeof target !== 'number' || !Number.isFinite(target)) continue
    if (target < 8 || target > videoDuration - 2) continue
    if (target <= item.time + 5) continue
    targets.push(target)
  }
  if (targets.length === 0) return undefined
  targets.sort((a, b) => a - b)
  let best: { values: number[] } | undefined
  let cluster: number[] = []
  for (const target of targets) {
    if (cluster.length === 0 || target - cluster[cluster.length - 1] <= 2) {
      cluster.push(target)
    } else {
      if (!best || cluster.length > best.values.length) best = { values: cluster }
      cluster = [target]
    }
  }
  if (!best || cluster.length > best.values.length) best = { values: cluster }
  if (!best || best.values.length === 0) return undefined
  const point = best.values.reduce((sum, value) => sum + value, 0) / best.values.length
  return { point, votes: best.values.length }
}

async function fetchLocal(
  info: { aid?: number; cid?: number; duration?: number },
  skipSegments = false
): Promise<{ point: number; votes: number } | undefined> {
  if (!info.aid || !info.cid || !info.duration) return undefined
  if (!bili.http) return undefined
  const all: DanmakuItem[] = []
  if (!skipSegments) {
    for (let index = 1; index <= 10; index += 1) {
      try {
        const url = `https://api.bilibili.com/x/v2/dm/web/seg.so?type=1&oid=${info.cid}&pid=${info.aid}&segment_index=${index}`
        const response = await bili.http.fetch(url)
        if (!response.ok) break
        const buffer = await response.arrayBuffer()
        const items = parseDanmaku(new Uint8Array(buffer))
        if (items.length === 0) break
        all.push(...items)
      } catch {
        break
      }
    }
  }
  if (all.length > 0) {
    const result = extractJumpPoint(all, info.duration)
    if (result) return result
  }
  // Fallback: the legacy XML endpoint returns the full pool and covers videos whose
  // protobuf segments failed or extend past segment 10.
  try {
    const response = await bili.http.fetch(`https://api.bilibili.com/x/v1/dm/list.so?oid=${info.cid}`)
    if (response.ok) {
      const items = parseXmlDanmaku(await response.text())
      bili.host.log(`jump xml danmaku cid=${info.cid} items=${items.length}`)
      if (items.length > 0) {
        const result = extractJumpPoint(items, info.duration)
        if (result) return result
      }
    }
  } catch (error) {
    bili.host.log(`jump xml danmaku error: ${(error as Error)?.message ?? String(error)}`)
  }
  return undefined
}

export {
  sha256Hex,
  formatTime,
  fetchJson,
  fetchSubtitleCues,
  detectSubtitleSegments,
  fetchLlmSegments,
  resolveInfo,
  fetchLocal
}
