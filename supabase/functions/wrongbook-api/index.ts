type UserRole = 'child' | 'guardian'

type User = {
  id: string
  role: UserRole
  nickname: string
  points: number
}

type GuardianModelConfigRow = {
  guardianUserId: string
  providerLabel: string
  baseUrl: string
  model: string
  apiKey: string
  enabled: boolean
  enablePracticeVariants: boolean
  createdAt: string
  updatedAt: string
}

type EffectiveModelConfig = {
  source: 'default' | 'guardian'
  guardianUserId: string | null
  providerLabel: string
  baseUrl: string
  model: string
  apiKey: string
}

type PublicModelSourceInfo = {
  source: 'default' | 'guardian' | 'none'
  providerLabel: string
  model: string
  baseUrl: string
  available: boolean
}

const DEFAULT_GRADE_TERM = '四年级第二学期'
const DEFAULT_SUBJECT_LABEL = '数学'
const DEFAULT_ENTRY_DATE = '20260614'
const CHECKIN_POINTS = 5
const PRACTICE_CORRECT_POINTS = 2
const PRACTICE_COMPLETE_POINTS = 3

function mustEnv(name: string) {
  const v = (Deno.env.get(name) ?? '').trim()
  if (!v) throw new Error(`Missing env: ${name}`)
  return v
}

function nowIso() {
  return new Date().toISOString()
}

function todayKey() {
  return new Date().toISOString().slice(0, 10)
}

function todayCompactDate() {
  return todayKey().replace(/-/g, '')
}

function addDaysIso(baseIso: string, days: number) {
  const d = new Date(baseIso)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString()
}

function toB64(bytes: ArrayBuffer) {
  const u8 = new Uint8Array(bytes)
  let s = ''
  for (const b of u8) s += String.fromCharCode(b)
  return btoa(s)
}

function fromB64(b64: string) {
  const bin = atob(b64)
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return u8
}

async function pbkdf2Hash(password: string, saltB64: string) {
  const salt = fromB64(saltB64)
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt,
      iterations: 120_000,
    },
    keyMaterial,
    256,
  )
  return toB64(bits)
}

function newSaltB64() {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return toB64(salt.buffer)
}

function parseCookies(req: Request) {
  const raw = req.headers.get('cookie') ?? ''
  const out: Record<string, string> = {}
  for (const part of raw.split(';')) {
    const p = part.trim()
    if (!p) continue
    const idx = p.indexOf('=')
    if (idx < 0) continue
    const k = p.slice(0, idx).trim()
    const v = p.slice(idx + 1).trim()
    if (!k) continue
    out[k] = decodeURIComponent(v)
  }
  return out
}

function setCookie(name: string, value: string, opts: { maxAgeSec: number; secure: boolean }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Max-Age=${opts.maxAgeSec}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (opts.secure) parts.push('Secure')
  return parts.join('; ')
}

function clearCookie(name: string, opts: { secure: boolean }) {
  const parts = [`${name}=`, 'Max-Age=0', 'Path=/', 'HttpOnly', 'SameSite=Lax']
  if (opts.secure) parts.push('Secure')
  return parts.join('; ')
}

function jsonResponse(body: unknown, init: ResponseInit & { headers?: HeadersInit } = {}) {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(body), { ...init, headers })
}

function jsonError(message: string, status = 400, code?: string) {
  return jsonResponse({ code: code ?? 'ERR', message }, { status })
}

async function readJson(req: Request) {
  return (await req.json().catch(() => null)) as any
}

async function sbFetch(path: string, init: RequestInit = {}) {
  const base = mustEnv('SUPABASE_URL').replace(/\/+$/, '')
  const key = mustEnv('SUPABASE_SERVICE_ROLE_KEY')
  const headers = new Headers(init.headers)
  headers.set('apikey', key)
  headers.set('authorization', `Bearer ${key}`)
  return await fetch(`${base}/rest/v1${path}`, { ...init, headers })
}

async function sbJsonOrNull(res: Response) {
  return (await res.json().catch(() => null)) as any
}

async function sbText(res: Response) {
  return await res.text().catch(() => '')
}

async function sbErrorMessage(res: Response) {
  const json = await sbJsonOrNull(res)
  if (json && typeof json === 'object') {
    const m = String((json as any).message ?? (json as any).hint ?? (json as any).details ?? '').trim()
    if (m) return m
  }
  const t = await sbText(res)
  return t || `Upstream ${res.status}`
}

async function sbGetUserBySessionToken(token: string): Promise<User | null> {
  const now = nowIso()
  const q = `/sessions?token=eq.${encodeURIComponent(token)}&expires_at=gt.${encodeURIComponent(now)}&select=token,user_id,users(id,role,nickname,points)&limit=1`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) return null
  const rows = (await res.json().catch(() => [])) as any[]
  const row = rows?.[0]
  const u = row?.users
  if (!u) return null
  return {
    id: String(u.id),
    role: String(u.role) as any,
    nickname: String(u.nickname ?? ''),
    points: Number(u.points ?? 0),
  }
}

async function requireAuth(req: Request): Promise<{ user: User; sid: string } | Response> {
  const sid = parseCookies(req).sid ?? ''
  if (!sid) return jsonError('未登录', 401, 'UNAUTHORIZED')
  const user = await sbGetUserBySessionToken(sid)
  if (!user) return jsonError('登录已过期', 401, 'UNAUTHORIZED')
  return { user, sid }
}

async function canGuardianSeeChild(guardianId: string, childId: string) {
  const q = `/guardian_links?guardian_user_id=eq.${encodeURIComponent(guardianId)}&child_user_id=eq.${encodeURIComponent(childId)}&select=guardian_user_id&limit=1`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) return false
  const rows = (await res.json().catch(() => [])) as any[]
  return rows.length > 0
}

function maskApiKey(apiKey: string) {
  const text = String(apiKey ?? '').trim()
  if (!text) return ''
  if (text.length <= 8) return `${text.slice(0, 2)}****`
  return `${text.slice(0, 4)}****${text.slice(-4)}`
}

function mapGuardianModelConfigRow(row: any): GuardianModelConfigRow | null {
  if (!row?.guardian_user_id) return null
  return {
    guardianUserId: String(row.guardian_user_id ?? ''),
    providerLabel: String(row.provider_label ?? '自定义模型').trim() || '自定义模型',
    baseUrl: String(row.base_url ?? '').trim(),
    model: String(row.model ?? '').trim(),
    apiKey: String(row.api_key ?? '').trim(),
    enabled: Number(row.enabled ?? 0) === 1,
    enablePracticeVariants: Number(row.enable_practice_variants ?? 0) === 1,
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
}

async function getGuardianModelConfig(guardianUserId: string) {
  const q =
    `/guardian_model_configs?guardian_user_id=eq.${encodeURIComponent(guardianUserId)}` +
    `&select=guardian_user_id,provider_label,base_url,model,api_key,enabled,enable_practice_variants,created_at,updated_at&limit=1`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return mapGuardianModelConfigRow(rows?.[0] ?? null)
}

async function listLinkedGuardianIds(childUserId: string) {
  const q =
    `/guardian_links?child_user_id=eq.${encodeURIComponent(childUserId)}` +
    `&select=guardian_user_id,created_at&order=created_at.asc&limit=50`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return rows.map((row) => String(row.guardian_user_id ?? '').trim()).filter(Boolean)
}

async function getEffectiveModelConfig(user: User): Promise<EffectiveModelConfig | null> {
  const guardianIds = user.role === 'guardian' ? [user.id] : await listLinkedGuardianIds(user.id)
  for (const guardianId of guardianIds) {
    const row = await getGuardianModelConfig(guardianId)
    if (!row || !row.enabled || !row.apiKey || !row.baseUrl || !row.model) continue
    return {
      source: 'guardian',
      guardianUserId: guardianId,
      providerLabel: row.providerLabel,
      baseUrl: row.baseUrl.replace(/\/+$/, ''),
      model: row.model,
      apiKey: row.apiKey,
    }
  }

  const apiKey = (Deno.env.get('KIMI_API_KEY') ?? '').trim()
  if (!apiKey || apiKey === 'REPLACE_ME') return null
  return {
    source: 'default',
    guardianUserId: null,
    providerLabel: '系统默认 GLM',
    baseUrl: (Deno.env.get('KIMI_BASE_URL') ?? 'https://api.moonshot.cn/v1').trim().replace(/\/+$/, ''),
    model: (Deno.env.get('KIMI_MODEL') ?? 'GLM-5').trim(),
    apiKey,
  }
}

function getSystemDefaultModelConfig(): EffectiveModelConfig | null {
  const apiKey = (Deno.env.get('KIMI_API_KEY') ?? '').trim()
  if (!apiKey || apiKey === 'REPLACE_ME') return null
  return {
    source: 'default',
    guardianUserId: null,
    providerLabel: '系统默认 GLM',
    baseUrl: (Deno.env.get('KIMI_BASE_URL') ?? 'https://api.moonshot.cn/v1').trim().replace(/\/+$/, ''),
    model: (Deno.env.get('KIMI_MODEL') ?? 'GLM-5').trim(),
    apiKey,
  }
}

async function getEffectivePracticeVariantEnabled(user: User) {
  const guardianIds = user.role === 'guardian' ? [user.id] : await listLinkedGuardianIds(user.id)
  for (const guardianId of guardianIds) {
    const row = await getGuardianModelConfig(guardianId)
    if (row?.enablePracticeVariants) return true
  }
  return false
}

function publicGuardianModelConfig(row: GuardianModelConfigRow | null) {
  return {
    enabled: row?.enabled ?? false,
    enablePracticeVariants: row?.enablePracticeVariants ?? false,
    providerLabel: row?.providerLabel ?? '自定义模型',
    baseUrl: row?.baseUrl ?? '',
    model: row?.model ?? '',
    hasApiKey: Boolean(row?.apiKey),
    apiKeyMasked: row?.apiKey ? maskApiKey(row.apiKey) : '',
    updatedAt: row?.updatedAt ?? null,
  }
}

function publicModelSourceInfo(config: EffectiveModelConfig | null): PublicModelSourceInfo {
  if (!config) {
    return {
      source: 'none',
      providerLabel: '未配置',
      model: '',
      baseUrl: '',
      available: false,
    }
  }
  return {
    source: config.source,
    providerLabel: config.providerLabel,
    model: config.model,
    baseUrl: config.baseUrl,
    available: true,
  }
}

function normalizeModelConfigInput(body: any, current: GuardianModelConfigRow | null) {
  const enabled = body?.enabled == null ? (current?.enabled ?? true) : Boolean(body.enabled)
  const enablePracticeVariants =
    body?.enablePracticeVariants == null ? (current?.enablePracticeVariants ?? false) : Boolean(body.enablePracticeVariants)
  const providerLabel = String(body?.providerLabel ?? current?.providerLabel ?? '自定义模型').trim() || '自定义模型'
  const baseUrl = String(body?.baseUrl ?? current?.baseUrl ?? '').trim().replace(/\/+$/, '')
  const model = String(body?.model ?? current?.model ?? '').trim()
  const apiKey = body?.apiKey != null ? String(body.apiKey ?? '').trim() : (current?.apiKey ?? '')
  return { enabled, enablePracticeVariants, providerLabel, baseUrl, model, apiKey }
}

function validateModelConfigInput(input: {
  enabled: boolean
  providerLabel: string
  baseUrl: string
  model: string
  apiKey: string
}) {
  if (!input.enabled) return null
  if (!input.baseUrl) return '请填写模型接口地址'
  if (!/^https?:\/\//i.test(input.baseUrl)) return '模型接口地址必须以 http 或 https 开头'
  if (!input.model) return '请填写模型名称'
  if (!input.apiKey) return '请填写模型 API Key'
  return null
}

async function testModelConfigConnection(config: {
  providerLabel: string
  baseUrl: string
  model: string
  apiKey: string
}) {
  const payload = {
    model: config.model,
    messages: [
      { role: 'system', content: '你是一个测试助手。' },
      { role: 'user', content: '请只回复：连接成功' },
    ],
    temperature: 0,
    max_tokens: 20,
  }
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 12_000)
  try {
    const upstream = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify(payload),
      signal: ac.signal,
    })
    const json = await upstream.json().catch(() => null)
    const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
    if (!upstream.ok) {
      const errorText =
        String(json?.error?.message ?? json?.message ?? '').trim() || `接口返回 ${upstream.status}`
      return { ok: false, message: errorText }
    }
    return { ok: Boolean(text), message: text || '连接成功' }
  } catch (e: any) {
    return { ok: false, message: String(e?.message ?? '模型连接失败') }
  } finally {
    clearTimeout(t)
  }
}

async function getProblemOwnerId(problemId: string) {
  const q = `/problems?id=eq.${encodeURIComponent(problemId)}&select=owner_user_id&limit=1`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) return null
  const rows = (await res.json().catch(() => [])) as any[]
  const row = rows?.[0]
  return row?.owner_user_id ? String(row.owner_user_id) : null
}

function normalizeAnswer(s: string) {
  return canonicalizeAnswer(s)
}

function toHalfWidth(s: string) {
  return s.replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ')
}

function canonicalizeAnswer(s: string) {
  return toHalfWidth(String(s ?? ''))
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(?<=\d)[。．](?=\d)/g, '.')
    .replace(/[，,!！?？;；、:：·•（）()【】\[\]<>《》「」『』]/g, '')
    .replace(/(?<!\d)\.|\.(?!\d)/g, '')
    .replace(/[“”"'`]/g, '')
    .replace(/＋/g, '+')
    .replace(/－/g, '-')
    .replace(/[＝]/g, '=')
    .replace(/[×xX]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/^答案[:：=]?/, '')
    .replace(/^答[:：=]?/, '')
    .trim()
}

function stripComparablePrefix(s: string) {
  return s.replace(/^[=≈~]+/, '')
}

function comparableQuestionText(s: string) {
  return stripComparablePrefix(canonicalizeAnswer(s)).replace(/[?？_＿]/g, '')
}

function splitAnswerSegments(raw: string) {
  const text = toHalfWidth(String(raw ?? ''))
    .replace(/^答案[:：=]?\s*/, '')
    .replace(/^答[:：=]?\s*/, '')
    .trim()
  if (!text) return []
  const explicitParts = text
    .split(/[;；,，、\n\r\t]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (explicitParts.length > 1) return explicitParts
  const wideSpaceParts = text
    .split(/\s{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (wideSpaceParts.length > 1) return wideSpaceParts
  const singleSpaceParts = text
    .split(/\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (
    singleSpaceParts.length > 1 &&
    singleSpaceParts.every((part) => /[a-zA-Z\d\u4e00-\u9fa5]/.test(part) && part.length <= 24)
  ) {
    return singleSpaceParts
  }
  return [text]
}

function detailedAiReason(reason: string, solvedAnswer = '', solutionSteps: string[] = []) {
  const parts = [reason.trim()].filter(Boolean)
  if (solvedAnswer.trim()) parts.push(`模型求得答案：${solvedAnswer.trim()}`)
  if (solutionSteps.length > 0) {
    parts.push(`解题过程：${solutionSteps.map((step, idx) => `${idx + 1}. ${step}`).join('；')}`)
  }
  return parts.join(' ')
}

function numericValueOfAnswer(s: string) {
  const t = stripComparablePrefix(canonicalizeAnswer(s))
  if (!t) return null
  if (/^-?\d+(\.\d+)?%$/.test(t)) return Number(t.slice(0, -1)) / 100
  if (/^-?\d+\/-?\d+$/.test(t)) {
    const [a, b] = t.split('/').map(Number)
    if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null
    return a / b
  }
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t)
  return null
}

const UNIT_ALIAS: Record<string, { group: string; factor: number; normalized: string }> = {
  kg: { group: 'mass', factor: 1000, normalized: 'kg' },
  千克: { group: 'mass', factor: 1000, normalized: 'kg' },
  公斤: { group: 'mass', factor: 1000, normalized: 'kg' },
  g: { group: 'mass', factor: 1, normalized: 'g' },
  克: { group: 'mass', factor: 1, normalized: 'g' },
  mg: { group: 'mass', factor: 0.001, normalized: 'mg' },
  毫克: { group: 'mass', factor: 0.001, normalized: 'mg' },
  t: { group: 'mass', factor: 1000000, normalized: 't' },
  吨: { group: 'mass', factor: 1000000, normalized: 't' },
  km: { group: 'length', factor: 1000, normalized: 'km' },
  千米: { group: 'length', factor: 1000, normalized: 'km' },
  m: { group: 'length', factor: 1, normalized: 'm' },
  米: { group: 'length', factor: 1, normalized: 'm' },
  dm: { group: 'length', factor: 0.1, normalized: 'dm' },
  分米: { group: 'length', factor: 0.1, normalized: 'dm' },
  cm: { group: 'length', factor: 0.01, normalized: 'cm' },
  厘米: { group: 'length', factor: 0.01, normalized: 'cm' },
  mm: { group: 'length', factor: 0.001, normalized: 'mm' },
  毫米: { group: 'length', factor: 0.001, normalized: 'mm' },
  平方米: { group: 'area', factor: 1, normalized: '平方米' },
  m2: { group: 'area', factor: 1, normalized: '平方米' },
  '㎡': { group: 'area', factor: 1, normalized: '平方米' },
  平方厘米: { group: 'area', factor: 0.0001, normalized: '平方厘米' },
  cm2: { group: 'area', factor: 0.0001, normalized: '平方厘米' },
  平方分米: { group: 'area', factor: 0.01, normalized: '平方分米' },
  dm2: { group: 'area', factor: 0.01, normalized: '平方分米' },
  平方毫米: { group: 'area', factor: 0.000001, normalized: '平方毫米' },
  mm2: { group: 'area', factor: 0.000001, normalized: '平方毫米' },
  公顷: { group: 'area', factor: 10000, normalized: '公顷' },
  ha: { group: 'area', factor: 10000, normalized: '公顷' },
  l: { group: 'volume', factor: 1, normalized: 'l' },
  升: { group: 'volume', factor: 1, normalized: 'l' },
  ml: { group: 'volume', factor: 0.001, normalized: 'ml' },
  毫升: { group: 'volume', factor: 0.001, normalized: 'ml' },
  立方米: { group: 'volume', factor: 1000, normalized: '立方米' },
  m3: { group: 'volume', factor: 1000, normalized: '立方米' },
  立方分米: { group: 'volume', factor: 1, normalized: '立方分米' },
  dm3: { group: 'volume', factor: 1, normalized: '立方分米' },
  立方厘米: { group: 'volume', factor: 0.001, normalized: '立方厘米' },
  cm3: { group: 'volume', factor: 0.001, normalized: '立方厘米' },
  元: { group: 'money', factor: 1, normalized: '元' },
  块: { group: 'money', factor: 1, normalized: '元' },
  块钱: { group: 'money', factor: 1, normalized: '元' },
  元钱: { group: 'money', factor: 1, normalized: '元' },
  角: { group: 'money', factor: 0.1, normalized: '角' },
  毛: { group: 'money', factor: 0.1, normalized: '角' },
  角钱: { group: 'money', factor: 0.1, normalized: '角' },
  毛钱: { group: 'money', factor: 0.1, normalized: '角' },
  分钱: { group: 'money', factor: 0.01, normalized: '分' },
  h: { group: 'time', factor: 60, normalized: 'h' },
  小时: { group: 'time', factor: 60, normalized: 'h' },
  时: { group: 'time', factor: 60, normalized: 'h' },
  min: { group: 'time', factor: 1, normalized: 'min' },
  分: { group: 'time', factor: 1, normalized: 'min' },
  分钟: { group: 'time', factor: 1, normalized: 'min' },
  s: { group: 'time', factor: 1 / 60, normalized: 's' },
  秒: { group: 'time', factor: 1 / 60, normalized: 's' },
}

function normalizeUnitToken(unit: string) {
  const raw = canonicalizeAnswer(unit)
    .replace(/立方厘米/g, 'cm3')
    .replace(/立方分米/g, 'dm3')
    .replace(/立方米/g, 'm3')
    .replace(/平方厘米/g, '平方厘米')
    .replace(/平方分米/g, '平方分米')
    .replace(/平方米/g, '平方米')
    .replace(/公斤/g, '千克')
  return UNIT_ALIAS[raw] ?? null
}

const COMPOUND_UNIT_TOKENS = Object.keys(UNIT_ALIAS).sort((a, b) => b.length - a.length)
const COMPOUND_UNIT_TOKEN_REGEX = COMPOUND_UNIT_TOKENS.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')

function numericValueWithOptionalUnit(s: string) {
  const t = stripComparablePrefix(canonicalizeAnswer(s))
  if (!t) return null
  const m = t.match(/^(-?\d+(?:\.\d+)?%?|(-?\d+)\/(-?\d+)%?)([a-zA-Z\u4e00-\u9fa5㎡²³°]*)$/)
  if (!m) return null
  const numericPart = String(m[1] ?? '').trim()
  const unitPart = String(m[4] ?? '').trim()
  const value = numericValueOfAnswer(numericPart)
  if (value == null) return null
  const unit = unitPart ? normalizeUnitToken(unitPart) : null
  return {
    value,
    unitPart,
    unit,
    comparableValue: unit ? value * unit.factor : value,
  }
}

function parseCompoundQuantity(s: string) {
  const t = stripComparablePrefix(canonicalizeAnswer(s))
  if (!t) return null
  const moneyHints = /(元|块|角|毛|钱)/
  if (moneyHints.test(t)) {
    const tokenRe = /(-?\d+(?:\.\d+)?)(元钱|块钱|元|块|角钱|毛钱|角|毛|分钱|分)/g
    let consumed = ''
    let total = 0
    let matched = 0
    for (const m of t.matchAll(tokenRe)) {
      const full = String(m[0] ?? '')
      const num = Number(m[1] ?? '')
      const unit = String(m[2] ?? '')
      if (!Number.isFinite(num)) return null
      consumed += full
      matched++
      if (unit === '元' || unit === '块' || unit === '块钱' || unit === '元钱') total += num
      else if (unit === '角' || unit === '毛' || unit === '角钱' || unit === '毛钱') total += num * 0.1
      else if (unit === '分' || unit === '分钱') total += num * 0.01
    }
    if (matched > 0 && consumed === t) {
      return { group: 'money', comparableValue: total, normalizedUnit: '元' }
    }
  }

  const tokenRe = new RegExp(`(-?\\d+(?:\\.\\d+)?)(?:${COMPOUND_UNIT_TOKEN_REGEX})`, 'g')
  const exactRe = new RegExp(`^(-?\\d+(?:\\.\\d+)?)(?:${COMPOUND_UNIT_TOKEN_REGEX})+$`)
  if (!exactRe.test(t)) return null
  const segmentRe = new RegExp(`(-?\\d+(?:\\.\\d+)?)(` + COMPOUND_UNIT_TOKEN_REGEX + `)`, 'g')
  let consumed = ''
  let matched = 0
  let group = ''
  let total = 0
  for (const m of t.matchAll(segmentRe)) {
    const full = String(m[0] ?? '')
    const num = Number(m[1] ?? '')
    const unitToken = String(m[2] ?? '')
    const unit = normalizeUnitToken(unitToken)
    if (!Number.isFinite(num) || !unit) return null
    if (unit.group === 'money' && !moneyHints.test(t) && unitToken === '分') return null
    if (group && group !== unit.group) return null
    group = unit.group
    total += num * unit.factor
    consumed += full
    matched++
  }
  if (matched > 0 && consumed === t && group) {
    const normalizedUnit =
      group === 'time'
        ? '分钟'
        : group === 'money'
          ? '元'
          : group === 'length'
            ? '米'
            : group === 'mass'
              ? '克'
              : group === 'area'
                ? '平方米'
                : group === 'volume'
                  ? '升'
                  : ''
    return { group, comparableValue: total, normalizedUnit }
  }

  return null
}

function inferStoredGenerationMode(
  generationMode: string | null | undefined,
  variantQuestionText: unknown,
  variantAnswerText: unknown,
  variantMetaJson: unknown,
  sourceQuestionText: unknown,
  sourceAnswerText: unknown,
) {
  const rawMode = String(generationMode ?? '').trim()
  if (rawMode === 'variant_ai' || rawMode === 'variant_rule') return rawMode
  const variantMeta = safeParseMeta(variantMetaJson ?? null)
  const variantFlag = Boolean(variantMeta['practiceVariant'])
  const variantMode = String(variantMeta['practiceVariantMode'] ?? '').trim()
  const variantReason = String(variantMeta['practiceVariantReason'] ?? '').trim()
  const metaSourceQuestion = comparableQuestionText(String(variantMeta['sourceQuestionText'] ?? ''))
  const metaSourceAnswer = comparableQuestionText(String(variantMeta['sourceAnswerText'] ?? ''))
  if (variantMode === 'variant_ai' || variantMode === 'variant_rule') return variantMode
  if (variantFlag && variantReason && !['fallback_original', 'rule_not_matched', 'missing_text'].includes(variantReason)) {
    return 'variant_generated'
  }
  const variantQuestion = comparableQuestionText(String(variantQuestionText ?? ''))
  const sourceQuestion = metaSourceQuestion || comparableQuestionText(String(sourceQuestionText ?? ''))
  const variantAnswer = comparableQuestionText(String(variantAnswerText ?? ''))
  const sourceAnswer = metaSourceAnswer || comparableQuestionText(String(sourceAnswerText ?? ''))
  if ((variantQuestion && sourceQuestion && variantQuestion !== sourceQuestion) || (variantAnswer && sourceAnswer && variantAnswer !== sourceAnswer)) {
    return 'variant_generated'
  }
  return 'original'
}

function judgeSingleAnswer(input: string, expected: string) {
  const normalizedInput = canonicalizeAnswer(input)
  const normalizedExpected = canonicalizeAnswer(expected)
  if (!normalizedExpected) {
    return { isCorrect: false, matchType: 'missing_standard_answer', normalizedInput, normalizedExpected }
  }
  if (normalizedInput === normalizedExpected) {
    return { isCorrect: true, matchType: 'exact', normalizedInput, normalizedExpected }
  }
  const strippedInput = stripComparablePrefix(normalizedInput)
  const strippedExpected = stripComparablePrefix(normalizedExpected)
  if (strippedInput === strippedExpected) {
    return {
      isCorrect: true,
      matchType: 'normalized_text',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: false,
    }
  }
  const numericInput = numericValueOfAnswer(input)
  const numericExpected = numericValueOfAnswer(expected)
  if (numericInput != null && numericExpected != null && Math.abs(numericInput - numericExpected) < 1e-9) {
    return {
      isCorrect: true,
      matchType: 'numeric_equivalent',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: false,
    }
  }
  const compoundInput = parseCompoundQuantity(input)
  const compoundExpected = parseCompoundQuantity(expected)
  if (compoundInput && compoundExpected) {
    if (
      compoundInput.group === compoundExpected.group &&
      Math.abs(compoundInput.comparableValue - compoundExpected.comparableValue) < 1e-9
    ) {
      return {
        isCorrect: true,
        matchType: 'compound_unit_equivalent',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: false,
      }
    }
    return {
      isCorrect: false,
      matchType: 'compound_unit_mismatch',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: true,
    }
  }
  const numericWithUnitInput = numericValueWithOptionalUnit(input)
  const numericWithUnitExpected = numericValueWithOptionalUnit(expected)
  if (compoundInput && numericWithUnitExpected) {
    if (numericWithUnitExpected.unit) {
      if (
        compoundInput.group === numericWithUnitExpected.unit.group &&
        Math.abs(compoundInput.comparableValue - numericWithUnitExpected.comparableValue) < 1e-9
      ) {
        return {
          isCorrect: true,
          matchType: 'compound_unit_equivalent',
          normalizedInput: strippedInput,
          normalizedExpected: strippedExpected,
          deterministicMismatch: false,
        }
      }
      return {
        isCorrect: false,
        matchType: 'compound_unit_mismatch',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: true,
      }
    }
    if (Math.abs(compoundInput.comparableValue - numericWithUnitExpected.value) < 1e-9) {
      return {
        isCorrect: true,
        matchType: 'numeric_optional_unit',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: false,
      }
    }
    return {
      isCorrect: false,
      matchType: 'numeric_value_mismatch',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: true,
    }
  }
  if (numericWithUnitInput && compoundExpected) {
    if (numericWithUnitInput.unit) {
      if (
        numericWithUnitInput.unit.group === compoundExpected.group &&
        Math.abs(numericWithUnitInput.comparableValue - compoundExpected.comparableValue) < 1e-9
      ) {
        return {
          isCorrect: true,
          matchType: 'compound_unit_equivalent',
          normalizedInput: strippedInput,
          normalizedExpected: strippedExpected,
          deterministicMismatch: false,
        }
      }
      return {
        isCorrect: false,
        matchType: 'compound_unit_mismatch',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: true,
      }
    }
    if (Math.abs(numericWithUnitInput.value - compoundExpected.comparableValue) < 1e-9) {
      return {
        isCorrect: true,
        matchType: 'numeric_optional_unit',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: false,
      }
    }
    return {
      isCorrect: false,
      matchType: 'numeric_value_mismatch',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: true,
    }
  }
  if (numericWithUnitInput && numericWithUnitExpected) {
    const inputHasUnit = Boolean(numericWithUnitInput.unitPart)
    const expectedHasUnit = Boolean(numericWithUnitExpected.unitPart)
    if (inputHasUnit && expectedHasUnit) {
      if (
        numericWithUnitInput.unit &&
        numericWithUnitExpected.unit &&
        numericWithUnitInput.unit.group === numericWithUnitExpected.unit.group &&
        Math.abs(numericWithUnitInput.comparableValue - numericWithUnitExpected.comparableValue) < 1e-9
      ) {
        return {
          isCorrect: true,
          matchType: 'numeric_unit_equivalent',
          normalizedInput: strippedInput,
          normalizedExpected: strippedExpected,
          deterministicMismatch: false,
        }
      }
      return {
        isCorrect: false,
        matchType: 'numeric_unit_mismatch',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: true,
      }
    }
    if (inputHasUnit || expectedHasUnit) {
      if (Math.abs(numericWithUnitInput.value - numericWithUnitExpected.value) < 1e-9) {
        return {
          isCorrect: true,
          matchType: 'numeric_optional_unit',
          normalizedInput: strippedInput,
          normalizedExpected: strippedExpected,
          deterministicMismatch: false,
        }
      }
      return {
        isCorrect: false,
        matchType: 'numeric_value_mismatch',
        normalizedInput: strippedInput,
        normalizedExpected: strippedExpected,
        deterministicMismatch: true,
      }
    }
  }
  if (numericInput != null && numericExpected != null) {
    return {
      isCorrect: false,
      matchType: 'numeric_value_mismatch',
      normalizedInput: strippedInput,
      normalizedExpected: strippedExpected,
      deterministicMismatch: true,
    }
  }
  return {
    isCorrect: false,
    matchType: 'mismatch',
    normalizedInput: strippedInput,
    normalizedExpected: strippedExpected,
    deterministicMismatch: false,
  }
}

function judgeAnswer(input: string, expected: string) {
  const inputParts = splitAnswerSegments(input)
  const expectedParts = splitAnswerSegments(expected)
  if (expectedParts.length > 1 || inputParts.length > 1) {
    if (inputParts.length !== expectedParts.length) {
      return {
        isCorrect: false,
        matchType: 'multi_part_mismatch',
        normalizedInput: canonicalizeAnswer(input),
        normalizedExpected: canonicalizeAnswer(expected),
        deterministicMismatch: true,
      }
    }
    const partResults = inputParts.map((part, idx) => judgeSingleAnswer(part, expectedParts[idx] ?? ''))
    if (partResults.every((result) => result.isCorrect)) {
      return {
        isCorrect: true,
        matchType: 'multi_part_equivalent',
        normalizedInput: canonicalizeAnswer(input),
        normalizedExpected: canonicalizeAnswer(expected),
        deterministicMismatch: false,
      }
    }
    const failed = partResults.find((result) => !result.isCorrect)
    return {
      isCorrect: false,
      matchType: failed?.matchType ?? 'multi_part_mismatch',
      normalizedInput: canonicalizeAnswer(input),
      normalizedExpected: canonicalizeAnswer(expected),
      deterministicMismatch: Boolean(failed?.deterministicMismatch),
    }
  }
  return judgeSingleAnswer(input, expected)
}

function looksLikeChoiceQuestion(questionText: string) {
  const text = String(questionText ?? '')
  if (!text) return false
  if (/(单选|多选|选择题|选出|正确的是|错误的是|下列.*?是|下列.*?不是|哪个选项)/.test(text)) return true
  if (/[AＡ][\.．、:].*[BＢ][\.．、:].*[CＣ][\.．、:]/s.test(text)) return true
  if (/[A-DＡ-Ｄ]\s*[\.．、:：]\s*\S+[\s\S]{0,120}[B-DＢ-Ｄ]\s*[\.．、:：]\s*\S+/.test(text)) return true
  if (/\([A-Da-d]\)|（[A-Da-d]）/.test(text)) return true
  if (/(选项|答案).{0,6}[A-Da-dＡ-Ｄ]/.test(text)) return true
  return false
}

function looksLikeFillBlankQuestion(questionText: string, expected: string) {
  const text = String(questionText ?? '')
  if (!text) return false
  if (looksLikeChoiceQuestion(text)) return false
  if (/[＿_]{2,}|□|填空|横线上|括号里|括号内|写出|写成|填上合适的数|填上适当的数/.test(text)) return true
  if (/（\s*）|\(\s*\)|【\s*】|\[\s*\]/.test(text)) return true
  if (/答[:：]\s*$/.test(text)) return true
  const expectedText = String(expected ?? '').trim()
  if (expectedText && expectedText.length <= 18 && !/[。；;!！?？]/.test(expectedText)) return true
  if (/[:：=＝]\s*$/.test(text) && expectedText.length <= 24) return true
  return false
}

async function aiJudgeFillBlank(user: User, questionText: string, expected: string, answerInput: string) {
  const llm = await getEffectiveModelConfig(user)
  if (!llm) return null
  const prompt =
    `你是小学数学判题老师。请只针对填空题做判题辅助，并输出严格 JSON，不要有额外文字。\n` +
    `规则：\n` +
    `1. 先以标准答案为准，判断学生答案是否可视为正确。\n` +
    `2. 允许小学数学填空题中的同义表达、单位省略、格式差异、等价数值表达。\n` +
    `3. 如果学生答案和标准答案的数值不同，比如 0.035 和 3.5，必须判错，不能因为小数点遗漏或倍数差异判对。\n` +
    `4. 单位中英文同义可视为相同，例如 kg=千克，g=克，cm=厘米，m=米；但单位不同或量纲不同必须判错。\n` +
    `5. 如果学生答案和标准答案含义不一致，必须判错。\n` +
    `6. 输出 JSON：{"is_correct":boolean,"reason":string,"solved_answer":string,"solution_steps":string[]}\n`

  const payload = {
    model: llm.model,
    messages: [
      { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
      {
        role: 'user',
        content:
          `${prompt}\n题目：${questionText}\n标准答案：${expected}\n学生答案：${answerInput}`,
      },
    ],
  }

  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 12_000)
  try {
    const upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
      body: JSON.stringify(payload),
      signal: ac.signal,
    })
    const json = await upstream.json().catch(() => null)
    if (!upstream.ok) return null
    const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
    const parsed = extractJsonObject(text) as any
    if (!parsed || typeof parsed.is_correct !== 'boolean') return null
    return {
      isCorrect: Boolean(parsed.is_correct),
      reason: String(parsed.reason ?? '').trim(),
      solvedAnswer: String(parsed.solved_answer ?? '').trim(),
      solutionSteps: Array.isArray(parsed.solution_steps)
        ? parsed.solution_steps.map((it: unknown) => String(it ?? '').trim()).filter(Boolean).slice(0, 5)
        : [],
    }
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

function isVariantGenerationMode(value: string | null | undefined) {
  const mode = String(value ?? '').trim()
  return mode === 'variant_ai' || mode === 'variant_rule' || mode === 'variant_generated'
}

async function aiJudgeVariantAnswer(
  user: User,
  questionText: string,
  answerInput: string,
  sourceQuestionText = '',
  sourceAnswerText = '',
) {
  const llm = await getEffectiveModelConfig(user)
  if (!llm) return null
  const prompt =
    `你是小学四年级数学老师。请先独立求解当前练习题，再判断学生答案是否正确，只输出严格 JSON，不要有额外文字。\n` +
    `规则：\n` +
    `1. 必须以“当前练习题”为准独立求解，不能直接沿用原题答案。\n` +
    `2. 原题和原题答案只用于理解题型和知识点，不代表当前题答案。\n` +
    `3. 允许单位同义、格式差异、等价表达；数值不同必须判错。\n` +
    `4. 输出 JSON：{"is_correct":boolean,"reason":"...","solved_answer":"...","solution_steps":string[]}\n`

  const payload = {
    model: llm.model,
    messages: [
      { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
      {
        role: 'user',
        content:
          `${prompt}\n当前练习题：${questionText}\n学生答案：${answerInput}\n原题（仅供参考题型）：${sourceQuestionText}\n原题答案（不可直接沿用）：${sourceAnswerText}`,
      },
    ],
  }

  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 18_000)
  try {
    const upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
      body: JSON.stringify(payload),
      signal: ac.signal,
    })
    const json = await upstream.json().catch(() => null)
    if (!upstream.ok) return null
    const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
    const parsed = extractJsonObject(text) as any
    if (!parsed || typeof parsed.is_correct !== 'boolean') return null
    return {
      isCorrect: Boolean(parsed.is_correct),
      reason: String(parsed.reason ?? '').trim(),
      solvedAnswer: String(parsed.solved_answer ?? '').trim(),
      solutionSteps: Array.isArray(parsed.solution_steps)
        ? parsed.solution_steps.map((it: unknown) => String(it ?? '').trim()).filter(Boolean).slice(0, 5)
        : [],
    }
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

async function evaluatePracticeAnswer(
  user: User,
  questionText: string,
  expected: string,
  answerInput: string,
  context: {
    generationMode?: string | null
    sourceQuestionText?: string | null
    sourceAnswerText?: string | null
  } = {},
) {
  if (isVariantGenerationMode(context.generationMode)) {
    const aiVariant = await aiJudgeVariantAnswer(
      user,
      questionText,
      answerInput,
      String(context.sourceQuestionText ?? ''),
      String(context.sourceAnswerText ?? ''),
    )
    if (aiVariant) {
      return {
        isCorrect: aiVariant.isCorrect,
        matchType: 'ai_variant_judged',
        normalizedInput: canonicalizeAnswer(answerInput),
        normalizedExpected: '',
        aiReason:
          detailedAiReason(aiVariant.reason, aiVariant.solvedAnswer, aiVariant.solutionSteps) ||
          (aiVariant.isCorrect ? '变形题经大模型判定正确。' : '变形题经大模型判定错误。'),
      }
    }
    return {
      isCorrect: false,
      matchType: 'ai_variant_failed',
      normalizedInput: canonicalizeAnswer(answerInput),
      normalizedExpected: '',
      aiReason: '当前未能完成变形题智能判题，请稍后重试。',
    }
  }

  const direct = judgeAnswer(answerInput, expected)
  if (direct.isCorrect) {
    return { ...direct, aiReason: '' }
  }
  const isChoice = looksLikeChoiceQuestion(questionText)
  if (isChoice) {
    return { ...direct, aiReason: '' }
  }
  const isFillBlank = looksLikeFillBlankQuestion(questionText, expected)
  if (!isFillBlank && direct.deterministicMismatch && direct.matchType === 'numeric_value_mismatch') {
    return { ...direct, aiReason: '' }
  }
  const aiResult = await aiJudgeFillBlank(user, questionText, expected, answerInput)
  if (!aiResult) {
    return { ...direct, aiReason: '' }
  }
  if (aiResult.isCorrect) {
    return {
      isCorrect: true,
      matchType: 'ai_fill_blank',
      normalizedInput: direct.normalizedInput,
      normalizedExpected: direct.normalizedExpected,
      aiReason: detailedAiReason(aiResult.reason, aiResult.solvedAnswer, aiResult.solutionSteps),
    }
  }
  return { ...direct, aiReason: detailedAiReason(aiResult.reason, aiResult.solvedAnswer, aiResult.solutionSteps) }
}

function extractJsonObject(text: string) {
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first < 0 || last < 0 || last <= first) return null
  const slice = text.slice(first, last + 1)
  try {
    return JSON.parse(slice)
  } catch {
    return null
  }
}

function normalizeMistakeReasons(value: unknown) {
  const allowed = new Set(['careless', 'concept', 'reading', 'calc', 'method'])
  const arr = Array.isArray(value) ? value : []
  const out: string[] = []
  for (const it of arr) {
    const v = String(it ?? '').trim()
    if (!allowed.has(v)) continue
    if (!out.includes(v)) out.push(v)
    if (out.length >= 3) break
  }
  return out
}

function normalizeMistakeReason(value: unknown, reasons: string[]) {
  const allowed = new Set(['careless', 'concept', 'reading', 'calc', 'method'])
  const v = String(value ?? '').trim()
  if (allowed.has(v)) return v
  const cand = reasons.find((r) => allowed.has(r))
  return cand ?? 'careless'
}

function normalizeQuestionType(value: unknown, questionText: unknown) {
  const allowed = new Set(['calc', 'word', 'geometry', 'stat'])
  const v = String(value ?? '').trim()
  if (allowed.has(v)) return v
  const t = String(questionText ?? '')
  if (/(周长|面积|体积|角|长方形|正方形|平行四边形|三角形|梯形|圆|直径|半径)/.test(t)) return 'geometry'
  if (/(统计|平均|条形图|折线图|扇形图|表格)/.test(t)) return 'stat'
  if (/(小明|小红|爸爸|妈妈|老师|同学|买|卖|还剩|一共|每|分给|共有|需要)/.test(t)) return 'word'
  return 'calc'
}

type PracticeVariantSeed = {
  problemId: string
  questionText: string
  answerText: string
  meta: Record<string, unknown>
}

type PracticeVariantResult = {
  problemId: string
  questionText: string
  answerText: string | null
  generationMode: 'original' | 'variant_rule' | 'variant_ai'
  metaJson: string
}

function randomInt(min: number, max: number) {
  return min + Math.floor(Math.random() * (max - min + 1))
}

function replaceNumberMatches(text: string, replacements: number[]) {
  let idx = 0
  return text.replace(/\d+(?:\.\d+)?/g, (match) => {
    const value = replacements[idx++]
    return value == null ? match : String(value)
  })
}

function buildVariantMeta(seed: PracticeVariantSeed, mode: PracticeVariantResult['generationMode'], reason: string, extra: Record<string, unknown> = {}) {
  return stringifyMeta({
    ...seed.meta,
    practiceVariant: mode !== 'original',
    practiceVariantMode: mode,
    practiceVariantReason: reason,
    sourceProblemId: seed.problemId,
    sourceQuestionText: seed.questionText,
    sourceAnswerText: seed.answerText,
    ...extra,
  })
}

function buildOriginalPracticeVariant(seed: PracticeVariantSeed, reason = 'fallback_original'): PracticeVariantResult {
  return {
    problemId: seed.problemId,
    questionText: seed.questionText,
    answerText: seed.answerText,
    generationMode: 'original',
    metaJson: buildVariantMeta(seed, 'original', reason),
  }
}

function buildSimpleCalcVariant(seed: PracticeVariantSeed): PracticeVariantResult | null {
  const raw = seed.questionText.trim()
  const m = raw.match(/(\d+)\s*([+\-xX×*÷\/])\s*(\d+)\s*(?:[=＝]\s*(?:[?？＿_（）()【】\[\]]*)?)?/)
  if (!m) return null
  const op = String(m[2])
  let a = Number(m[1])
  let b = Number(m[3])
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null

  if (/[xX×*]/.test(op)) {
    a = Math.max(2, a + randomInt(1, 8))
    b = Math.max(2, b + randomInt(1, 5))
  } else if (op === '+' || op === '-') {
    a = Math.max(2, a + randomInt(2, 12))
    b = Math.max(2, b + randomInt(1, 9))
    if (op === '-' && b >= a) [a, b] = [b + randomInt(2, 12), a]
  } else {
    const divisor = Math.max(2, Math.min(12, b + randomInt(0, 4)))
    const quotient = Math.max(2, Math.floor(a / Math.max(1, b)) + randomInt(1, 4))
    a = divisor * quotient
    b = divisor
  }

  const displayOp = /[xX*]/.test(op) ? '×' : op === '/' ? '÷' : op
  const answer =
    displayOp === '+' ? a + b : displayOp === '-' ? a - b : displayOp === '×' ? a * b : b === 0 ? null : a / b
  if (answer == null || !Number.isFinite(answer)) return null
  const nextExpression = `${a} ${displayOp} ${b}`
  const questionText = raw.includes(String(m[0])) ? raw.replace(String(m[0]), nextExpression + ' = ?') : `${nextExpression} = ?`
  return {
    problemId: seed.problemId,
    questionText,
    answerText: null,
    generationMode: 'variant_rule',
    metaJson: buildVariantMeta(seed, 'variant_rule', 'calc_expression'),
  }
}

function buildUnitConversionVariant(seed: PracticeVariantSeed): PracticeVariantResult | null {
  const raw = seed.questionText.trim()
  const m = raw.match(/(\d+)\s*(千米|米|分米|厘米|毫米|吨|千克|公斤|克|升|毫升|小时|时|分钟|分|秒)\s*[=＝]?\s*(?:（\s*）|\(\s*\)|【\s*】|\[\s*\]|[_＿?？]+)?\s*(千米|米|分米|厘米|毫米|吨|千克|公斤|克|升|毫升|小时|时|分钟|分|秒)/)
  if (!m) return null
  const num = Number(m[1])
  const fromUnit = normalizeUnitToken(String(m[2]))
  const toUnit = normalizeUnitToken(String(m[3]))
  if (!fromUnit || !toUnit || fromUnit.group !== toUnit.group) return null
  const nextNum = Math.max(2, num + randomInt(1, 6))
  const nextAnswer = (nextNum * fromUnit.factor) / toUnit.factor
  if (!Number.isFinite(nextAnswer)) return null
  return {
    problemId: seed.problemId,
    questionText: raw.replace(String(num), String(nextNum)),
    answerText: null,
    generationMode: 'variant_rule',
    metaJson: buildVariantMeta(seed, 'variant_rule', 'unit_conversion'),
  }
}

function buildSimpleWordVariant(seed: PracticeVariantSeed): PracticeVariantResult | null {
  const text = seed.questionText.trim()
  const numbers = Array.from(text.matchAll(/\d+(?:\.\d+)?/g)).map((m) => Number(m[0]))
  if (numbers.length < 2 || numbers.length > 3) return null

  if (/(一共|共|多少|需要).{0,12}$/.test(text) && /每/.test(text) && !/(还剩|剩下|平均|分成)/.test(text)) {
    const a = Math.max(2, numbers[0] + randomInt(1, 6))
    const b = Math.max(2, numbers[1] + randomInt(1, 5))
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [a, b]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'word_multiply'),
    }
  }

  if (/(还剩|剩下)/.test(text)) {
    const a = Math.max(6, numbers[0] + randomInt(4, 10))
    const b = Math.max(1, Math.min(a - 1, numbers[1] + randomInt(1, 6)))
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [a, b]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'word_subtract'),
    }
  }

  if (/(平均|每段|每份|每盒|每个|每本|每支|每组)/.test(text) && /(几段|几份|几盒|几个|几本|几支|多少组|多少份|几次)/.test(text)) {
    const divisor = Math.max(2, numbers[1] + randomInt(0, 4))
    const quotient = Math.max(2, Math.floor(numbers[0] / Math.max(1, numbers[1])) + randomInt(1, 4))
    const dividend = divisor * quotient
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [dividend, divisor]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'word_divide'),
    }
  }

  return null
}

function buildGeometryVariant(seed: PracticeVariantSeed): PracticeVariantResult | null {
  const text = seed.questionText.trim()
  const numbers = Array.from(text.matchAll(/\d+(?:\.\d+)?/g)).map((m) => Number(m[0]))
  if (numbers.length === 0) return null

  if (/长方形/.test(text) && /周长/.test(text) && numbers.length >= 2) {
    const length = Math.max(2, numbers[0] + randomInt(1, 5))
    const width = Math.max(2, numbers[1] + randomInt(1, 4))
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [length, width]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'geometry_rectangle_perimeter'),
    }
  }
  if (/长方形/.test(text) && /面积/.test(text) && numbers.length >= 2) {
    const length = Math.max(2, numbers[0] + randomInt(1, 5))
    const width = Math.max(2, numbers[1] + randomInt(1, 4))
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [length, width]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'geometry_rectangle_area'),
    }
  }
  if (/正方形/.test(text) && /(?:周长|面积|边长)/.test(text) && numbers.length >= 1) {
    const side = Math.max(2, numbers[0] + randomInt(1, 5))
    const answer = /周长/.test(text) ? side * 4 : /面积/.test(text) ? side * side : side
    return {
      problemId: seed.problemId,
      questionText: replaceNumberMatches(text, [side]),
      answerText: null,
      generationMode: 'variant_rule',
      metaJson: buildVariantMeta(seed, 'variant_rule', 'geometry_square'),
    }
  }
  return null
}

function buildChoiceVariant(seed: PracticeVariantSeed): PracticeVariantResult | null {
  const text = seed.questionText.trim()
  if (!looksLikeChoiceQuestion(text)) return null
  const expected = canonicalizeAnswer(seed.answerText).replace(/[^a-d]/g, '').toUpperCase()
  if (!expected) return null
  const optionRegex = /([A-DＡ-Ｄ])[\.\．、:：]\s*([^A-DＡ-Ｄ]+?)(?=(?:[A-DＡ-Ｄ][\.\．、:：])|$)/g
  const options = Array.from(text.matchAll(optionRegex))
  if (options.length < 3) return null
  const labels = ['A', 'B', 'C', 'D']
  const labelMap = new Map(options.map((m) => [toHalfWidth(String(m[1])).toUpperCase(), String(m[2]).trim()]))
  const correctText = labelMap.get(expected)
  if (!correctText) return null
  const reordered = [expected, ...labels.filter((it) => it !== expected && labelMap.has(it))]
  const rotated = reordered.slice(1).concat(reordered[0])
  const nextCorrect = labels[0]
  const nextOptions = labels
    .map((label, idx) => {
      const sourceLabel = rotated[idx] ?? reordered[idx] ?? label
      const body = labelMap.get(sourceLabel)
      return body ? `${label}. ${body}` : ''
    })
    .filter(Boolean)
    .join('  ')
  const promptText = text.replace(optionRegex, '').trim() || text
  return {
    problemId: seed.problemId,
    questionText: `${promptText}\n${nextOptions}`,
    answerText: null,
    generationMode: 'variant_rule',
    metaJson: buildVariantMeta(seed, 'variant_rule', 'choice_reordered'),
  }
}

function buildRuleBasedPracticeVariant(seed: PracticeVariantSeed): PracticeVariantResult {
  const text = seed.questionText.trim()
  const answer = seed.answerText.trim()
  if (!text || !answer) return buildOriginalPracticeVariant(seed, 'missing_text')
  const built =
    buildSimpleCalcVariant(seed) ??
    buildUnitConversionVariant(seed) ??
    buildGeometryVariant(seed) ??
    buildSimpleWordVariant(seed) ??
    buildChoiceVariant(seed)
  return built ?? buildOriginalPracticeVariant(seed, 'rule_not_matched')
}

async function aiGeneratePracticeVariants(user: User, seeds: PracticeVariantSeed[]) {
  const llm = await getEffectiveModelConfig(user)
  if (!llm || seeds.length === 0) return new Map<string, PracticeVariantResult>()

  const out = new Map<string, PracticeVariantResult>()
  for (let offset = 0; offset < seeds.length; offset += 5) {
    const batch = seeds.slice(offset, offset + 5)
    const requestItems = batch.map((seed) => ({
      problem_id: seed.problemId,
      question_text: seed.questionText,
      answer_text: seed.answerText,
      question_type: normalizeQuestionType(seed.meta['questionType'], seed.questionText),
      knowledge_tags: metaTags(seed.meta).slice(0, 4),
      subject_label: metaSubjectLabel(seed.meta),
      grade_term: metaString(seed.meta, 'gradeTerm') || DEFAULT_GRADE_TERM,
    }))

    const prompt =
      `你是小学四年级数学老师。请根据每道原题生成一道同类变式题，只输出严格 JSON，不要任何额外文字。\n` +
      `要求：\n` +
      `1. 尽量为每一道题生成新题，只有在确实依赖图形或信息严重缺失时才允许返回 original。\n` +
      `2. 保持知识点、题型、难度接近，适合四年级学生。\n` +
      `3. 优先改数字、对象、场景，不要照抄原题。\n` +
      `4. 不要输出标准答案，只生成题目本身。\n` +
      `5. 输出 JSON 结构：{"items":[{"problem_id":"...","question_text":"...","generation_mode":"variant_ai|original","reason":"..."}]}\n` +
      `原题列表：\n${JSON.stringify(requestItems)}`

    const payload = {
      model: llm.model,
      messages: [
        { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
        { role: 'user', content: prompt },
      ],
    }

    const ac = new AbortController()
    const t = setTimeout(() => ac.abort(), 18_000)
    try {
      const upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
        body: JSON.stringify(payload),
        signal: ac.signal,
      })
      const json = await upstream.json().catch(() => null)
      if (!upstream.ok) continue
      const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
      const parsed = extractJsonObject(text) as any
      const items = Array.isArray(parsed?.items) ? parsed.items : []
      for (const raw of items) {
        const problemId = String(raw?.problem_id ?? '').trim()
        const seed = batch.find((it) => it.problemId === problemId)
        if (!seed) continue
        const questionText = String(raw?.question_text ?? '').trim()
        const generationMode = String(raw?.generation_mode ?? 'variant_ai').trim() === 'original' ? 'original' : 'variant_ai'
        if (!questionText) continue
        out.set(problemId, {
          problemId,
          questionText,
          answerText: null,
          generationMode,
          metaJson: buildVariantMeta(seed, generationMode, String(raw?.reason ?? 'ai_generated').trim() || 'ai_generated'),
        })
      }
    } catch {
      // ignore batch failure and keep fallback
    } finally {
      clearTimeout(t)
    }
  }
  return out
}

async function generatePracticeVariants(user: User, seeds: PracticeVariantSeed[]) {
  const ruleResults = new Map<string, PracticeVariantResult>()
  const unresolved: PracticeVariantSeed[] = []
  for (const seed of seeds) {
    const built = buildRuleBasedPracticeVariant(seed)
    ruleResults.set(seed.problemId, built)
    if (built.generationMode === 'original') unresolved.push(seed)
  }
  const aiResults = await aiGeneratePracticeVariants(user, unresolved)
  return seeds.map((seed) => aiResults.get(seed.problemId) ?? ruleResults.get(seed.problemId) ?? buildOriginalPracticeVariant(seed))
}

async function markDailyPractice(userId: string) {
  const day = todayKey()
  const res = await sbFetch(`/daily_activity?on_conflict=user_id,day`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify([{ user_id: userId, day, did_practice: 1 }]),
  })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
}

async function deleteDailyPractice(userId: string, day: string) {
  const res = await sbFetch(
    `/daily_activity?user_id=eq.${encodeURIComponent(userId)}&day=eq.${encodeURIComponent(day)}`,
    { method: 'DELETE' },
  )
  if (!res.ok) throw new Error(await sbErrorMessage(res))
}

async function calcStreakDays(userId: string) {
  const q = `/daily_activity?user_id=eq.${encodeURIComponent(userId)}&did_practice=eq.1&select=day&order=day.desc&limit=60`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) return 0
  const rows = (await res.json().catch(() => [])) as any[]
  const days = rows.map((r) => String(r.day))
  if (days.length === 0) return 0
  const today = todayKey()
  let streak = 0
  let cursor = today
  const set = new Set(days)
  while (set.has(cursor)) {
    streak++
    cursor = addDaysIso(`${cursor}T00:00:00.000Z`, -1).slice(0, 10)
  }
  return streak
}

async function listPracticeDays(userId: string, limit = 60) {
  const q =
    `/daily_activity?user_id=eq.${encodeURIComponent(userId)}` +
    `&did_practice=eq.1&select=day&order=day.desc&limit=${Math.max(1, limit)}`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return rows.map((row) => String(row.day ?? '').trim()).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day))
}

async function getUserTotalPoints(userId: string) {
  const res = await sbFetch(`/users?id=eq.${encodeURIComponent(userId)}&select=points&limit=1`, {
    method: 'GET',
    headers: { accept: 'application/json' },
  })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return Number(rows?.[0]?.points ?? 0)
}

async function awardUserPoints(
  userId: string,
  entries: { delta: number; reason: string; refType?: string; refId?: string }[],
  createdAt = nowIso(),
) {
  const valid = entries.filter((entry) => Number(entry.delta) !== 0)
  const currentPoints = await getUserTotalPoints(userId)
  if (valid.length === 0) {
    return { awardedPoints: 0, totalPoints: currentPoints }
  }
  const awardedPoints = valid.reduce((sum, entry) => sum + Number(entry.delta || 0), 0)
  const totalPoints = currentPoints + awardedPoints
  const up = await sbFetch(`/users?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify({ points: totalPoints, updated_at: createdAt }),
  })
  if (!up.ok) throw new Error(await sbErrorMessage(up))
  const ledger = await sbFetch('/points_ledger', {
    method: 'POST',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify(
      valid.map((entry) => ({
        id: crypto.randomUUID(),
        user_id: userId,
        delta: Number(entry.delta || 0),
        reason: entry.reason,
        ref_type: entry.refType ?? null,
        ref_id: entry.refId ?? null,
        created_at: createdAt,
      })),
    ),
  })
  if (!ledger.ok) throw new Error(await sbErrorMessage(ledger))
  return { awardedPoints, totalPoints }
}

async function listCheckinDays(userId: string, limit = 60) {
  const q =
    `/points_ledger?user_id=eq.${encodeURIComponent(userId)}` +
    `&reason=eq.checkin&select=ref_id,created_at&order=created_at.desc&limit=${Math.max(1, limit)}`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return Array.from(
    new Set(
      rows
        .map((row) => String(row.ref_id ?? '').trim())
        .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)),
    ),
  )
}

async function calcCheckinStreakDays(userId: string) {
  const days = await listCheckinDays(userId, 90)
  if (days.length === 0) return 0
  let streak = 0
  let cursor = todayKey()
  const set = new Set(days)
  while (set.has(cursor)) {
    streak++
    cursor = addDaysIso(`${cursor}T00:00:00.000Z`, -1).slice(0, 10)
  }
  return streak
}

async function hasCheckedInOnDay(userId: string, day: string) {
  const q =
    `/points_ledger?user_id=eq.${encodeURIComponent(userId)}` +
    `&reason=eq.checkin&ref_id=eq.${encodeURIComponent(day)}&select=id&limit=1`
  const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  return rows.length > 0
}

async function hasCheckedInToday(userId: string) {
  return hasCheckedInOnDay(userId, todayKey())
}

function sessionPracticeDay(row: { started_at?: unknown; ended_at?: unknown }) {
  const raw = String(row.ended_at ?? row.started_at ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : todayKey()
}

async function deletePointsLedgerEntries(ids: string[]) {
  if (ids.length === 0) return
  const qIds = toQuotedInList(ids)
  const res = await sbFetch(`/points_ledger?id=in.(${qIds})`, { method: 'DELETE' })
  if (!res.ok) throw new Error(await sbErrorMessage(res))
}

async function resolvePracticeSessionAccess(
  user: User,
  sessionId: string,
  requestedChildId = '',
) {
  const res = await sbFetch(
    `/practice_sessions?id=eq.${encodeURIComponent(sessionId)}&select=id,mode,started_at,ended_at,user_id&limit=1`,
    { method: 'GET', headers: { accept: 'application/json' } },
  )
  if (!res.ok) throw new Error(await sbErrorMessage(res))
  const rows = (await res.json().catch(() => [])) as any[]
  const session = rows?.[0]
  if (!session) return null

  const ownerUserId = String(session.user_id ?? '').trim()
  if (!ownerUserId) return null
  if (user.role === 'child') {
    if (ownerUserId !== user.id) return 'forbidden'
  } else {
    if (requestedChildId && requestedChildId !== ownerUserId) return 'forbidden'
    const ok = await canGuardianSeeChild(user.id, ownerUserId)
    if (!ok) return 'forbidden'
  }

  return {
    id: String(session.id ?? ''),
    mode: String(session.mode ?? 'random'),
    startedAt: String(session.started_at ?? ''),
    endedAt: session.ended_at == null ? null : String(session.ended_at),
    ownerUserId,
    practiceDay: sessionPracticeDay(session),
  }
}

function mapProblemRow(row: any) {
  return {
    id: String(row.id),
    subject: String(row.subject),
    status: String(row.status),
    imageUrl: row.image_url ?? null,
    ocrText: row.ocr_text ?? null,
    questionText: row.question_text ?? null,
    answerText: row.answer_text ?? null,
    metaJson: row.meta_json ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function safeParseMeta(raw: unknown) {
  if (!raw) return {}
  try {
    const v = JSON.parse(String(raw))
    return typeof v === 'object' && v ? (v as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function ensureMetaDefaults(meta: Record<string, unknown>) {
  return {
    ...meta,
    gradeTerm: String(meta['gradeTerm'] ?? '').trim() || DEFAULT_GRADE_TERM,
    subjectLabel: String(meta['subjectLabel'] ?? '').trim() || DEFAULT_SUBJECT_LABEL,
    entryDate: String(meta['entryDate'] ?? '').trim() || DEFAULT_ENTRY_DATE,
  }
}

function metaString(meta: Record<string, unknown>, key: string) {
  const v = meta[key]
  return typeof v === 'string' ? v.trim() : ''
}

function normalizeCompactDate(raw: unknown, fallback = DEFAULT_ENTRY_DATE) {
  const digits = String(raw ?? '').replace(/\D+/g, '')
  return digits.length === 8 ? digits : fallback
}

function inCompactDateRange(value: string, start: string, end: string) {
  if (!value) return false
  if (start && value < start) return false
  if (end && value > end) return false
  return true
}

function metaTags(meta: Record<string, unknown>) {
  const value = meta['knowledgeTags']
  const arr = Array.isArray(value) ? value : []
  return arr.map((it) => String(it ?? '').trim()).filter(Boolean)
}

function metaSubjectLabel(meta: Record<string, unknown>) {
  return metaString(meta, 'subjectLabel') || DEFAULT_SUBJECT_LABEL
}

function stringifyMeta(meta: Record<string, unknown>) {
  return JSON.stringify(ensureMetaDefaults(meta))
}

function nextMasteryStatus(current: string, answeredCorrectly: boolean) {
  if (!answeredCorrectly) return 'unmastered'
  if (current === 'practicing') return 'mastered'
  if (current === 'mastered') return 'mastered'
  return 'practicing'
}

function toQuotedInList(values: string[]) {
  return values.map((v) => `"${String(v).replace(/"/g, '')}"`).join(',')
}

function matchesPracticeMode(
  row: { meta_json?: string | null },
  mode: string,
  knowledgeTag: string,
  subjectLabel: string,
  gradeTerm: string,
  entryDateStart: string,
  entryDateEnd: string,
) {
  const meta = safeParseMeta(row.meta_json ?? null)
  const masteryStatus = metaString(meta, 'masteryStatus')
  const tags = metaTags(meta)
  const rowSubject = metaSubjectLabel(meta)
  const rowGradeTerm = metaString(meta, 'gradeTerm') || DEFAULT_GRADE_TERM
  const rowEntryDate = normalizeCompactDate(metaString(meta, 'entryDate'))
  if (subjectLabel && rowSubject !== subjectLabel) return false
  if (gradeTerm && rowGradeTerm !== gradeTerm) return false
  if ((entryDateStart || entryDateEnd) && !inCompactDateRange(rowEntryDate, entryDateStart, entryDateEnd)) return false
  if (mode === 'random') return true
  if (mode === 'unmastered') return masteryStatus !== 'mastered'
  if (mode === 'knowledge') return knowledgeTag ? tags.includes(knowledgeTag) : false
  return false
}

function withCors(req: Request, res: Response) {
  const origin = req.headers.get('origin')
  const allowed = (Deno.env.get('CORS_ORIGIN') ?? '').trim()
  if (!origin) return res
  if (allowed && allowed !== origin) return res
  const headers = new Headers(res.headers)
  headers.set('access-control-allow-origin', origin)
  headers.set('access-control-allow-credentials', 'true')
  headers.set('access-control-allow-headers', req.headers.get('access-control-request-headers') ?? 'content-type')
  headers.set('access-control-allow-methods', 'GET,POST,PATCH,DELETE,OPTIONS')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return withCors(req, new Response(null, { status: 204 }))

  const url = new URL(req.url)
  const p = url.pathname
  const apiIdx = p.lastIndexOf('/api/')
  const path = apiIdx >= 0 ? p.slice(apiIdx) : p
  const isSecure = url.protocol === 'https:'

  try {
    if (path === '/api/health') return withCors(req, jsonResponse({ ok: true }))

    if (path === '/api/auth/signup' && req.method === 'POST') {
      const body = await readJson(req)
      const username = String(body?.username ?? '').trim()
      const password = String(body?.password ?? '')
      const role = String(body?.role ?? '').trim()
      const nickname = String(body?.nickname ?? '').trim()

      if (!username || username.length < 3) return withCors(req, jsonError('用户名至少 3 个字符'))
      if (!password || password.length < 6) return withCors(req, jsonError('密码至少 6 个字符'))
      if (role !== 'child' && role !== 'guardian') return withCors(req, jsonError('role 不合法'))

      const check = await sbFetch(
        `/users?username=eq.${encodeURIComponent(username)}&select=id&limit=1`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!check.ok) return withCors(req, jsonError(await sbErrorMessage(check), 502))
      const exists = (await check.json().catch(() => [])) as any[]
      if (exists.length > 0) return withCors(req, jsonError('用户名已存在', 409))

      const id = crypto.randomUUID()
      const createdAt = nowIso()
      const salt = newSaltB64()
      const hash = await pbkdf2Hash(password, salt)

      const ins = await sbFetch('/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify([
          {
            id,
            username,
            role,
            nickname: nickname || username,
            password_salt: salt,
            password_hash: hash,
            points: 0,
            created_at: createdAt,
            updated_at: createdAt,
          },
        ]),
      })
      if (!ins.ok) return withCors(req, jsonError(await sbErrorMessage(ins), 502))

      const token = crypto.randomUUID()
      const expiresAt = addDaysIso(createdAt, 14)
      const sIns = await sbFetch('/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify([{ token, user_id: id, expires_at: expiresAt, created_at: createdAt }]),
      })
      if (!sIns.ok) return withCors(req, jsonError(await sbErrorMessage(sIns), 502))

      const res = jsonResponse({ ok: true })
      res.headers.set('set-cookie', setCookie('sid', token, { maxAgeSec: 60 * 60 * 24 * 14, secure: isSecure }))
      return withCors(req, res)
    }

    if (path === '/api/auth/login' && req.method === 'POST') {
      const body = await readJson(req)
      const username = String(body?.username ?? '').trim()
      const password = String(body?.password ?? '')
      if (!username || !password) return withCors(req, jsonError('缺少用户名或密码'))

      const q = `/users?username=eq.${encodeURIComponent(username)}&select=id,password_salt,password_hash&limit=1`
      const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
      if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
      const rows = (await res.json().catch(() => [])) as any[]
      const user = rows?.[0]
      if (!user) return withCors(req, jsonError('用户名或密码错误', 401))
      const calc = await pbkdf2Hash(password, String(user.password_salt))
      if (calc !== String(user.password_hash)) return withCors(req, jsonError('用户名或密码错误', 401))

      const token = crypto.randomUUID()
      const createdAt = nowIso()
      const expiresAt = addDaysIso(createdAt, 14)
      const sIns = await sbFetch('/sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify([{ token, user_id: String(user.id), expires_at: expiresAt, created_at: createdAt }]),
      })
      if (!sIns.ok) return withCors(req, jsonError(await sbErrorMessage(sIns), 502))

      const out = jsonResponse({ ok: true })
      out.headers.set('set-cookie', setCookie('sid', token, { maxAgeSec: 60 * 60 * 24 * 14, secure: isSecure }))
      return withCors(req, out)
    }

    if (path === '/api/auth/logout' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const sid = auth.sid
      const del = await sbFetch(`/sessions?token=eq.${encodeURIComponent(sid)}`, { method: 'DELETE' })
      if (!del.ok) return withCors(req, jsonError(await sbErrorMessage(del), 502))

      const out = jsonResponse({ ok: true })
      out.headers.set('set-cookie', clearCookie('sid', { secure: isSecure }))
      return withCors(req, out)
    }

    if (path === '/api/auth/me' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      return withCors(req, jsonResponse({ user: { id: u.id, role: u.role, nickname: u.nickname } }))
    }

    if (path === '/api/links' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role === 'guardian') {
        const q =
          `/guardian_links?guardian_user_id=eq.${encodeURIComponent(u.id)}&select=child_user_id,users!guardian_links_child_user_id_fkey(id,nickname)&limit=100`
        const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
        if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
        const rows = (await res.json().catch(() => [])) as any[]
        const accounts = rows
          .map((r) => r.users)
          .filter(Boolean)
          .map((x) => ({ id: String(x.id), nickname: String(x.nickname ?? '') }))
        return withCors(req, jsonResponse({ linkedRole: 'child', accounts }))
      }

      const q =
        `/guardian_links?child_user_id=eq.${encodeURIComponent(u.id)}&select=guardian_user_id,users!guardian_links_guardian_user_id_fkey(id,nickname)&limit=100`
      const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
      if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
      const rows = (await res.json().catch(() => [])) as any[]
      const accounts = rows
        .map((r) => r.users)
        .filter(Boolean)
        .map((x) => ({ id: String(x.id), nickname: String(x.nickname ?? '') }))
      return withCors(req, jsonResponse({ linkedRole: 'guardian', accounts }))
    }

    if (path === '/api/problems' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user

      const body = await readJson(req)
      const subject = String(body?.subject ?? 'math')
      if (subject !== 'math') return withCors(req, jsonError('仅支持 math'))

      const id = crypto.randomUUID()
      const ts = nowIso()
      const ins = await sbFetch('/problems', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=representation' },
        body: JSON.stringify([
          {
            id,
            owner_user_id: u.id,
            subject,
            status: 'draft',
            meta_json: stringifyMeta({
              gradeTerm: DEFAULT_GRADE_TERM,
              subjectLabel: DEFAULT_SUBJECT_LABEL,
              entryDate: todayCompactDate(),
            }),
            created_at: ts,
            updated_at: ts,
          },
        ]),
      })
      if (!ins.ok) return withCors(req, jsonError(await sbErrorMessage(ins), 502))
      const rows = (await ins.json().catch(() => [])) as any[]
      const problem = mapProblemRow(rows?.[0] ?? { id, subject, status: 'draft', created_at: ts, updated_at: ts })
      return withCors(req, jsonResponse({ problem }))
    }

    if (path.startsWith('/api/problems') && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user

      const m = path.match(/^\/api\/problems\/([^/]+)$/)
      if (m) {
        const id = decodeURIComponent(m[1])
        const ownerId = await getProblemOwnerId(id)
        if (!ownerId) return withCors(req, jsonError('不存在', 404))
        if (ownerId !== u.id) {
          if (u.role !== 'guardian') return withCors(req, jsonError('无权限', 403))
          const ok = await canGuardianSeeChild(u.id, ownerId)
          if (!ok) return withCors(req, jsonError('无权限', 403))
        }
        const q = `/problems?id=eq.${encodeURIComponent(id)}&select=id,subject,status,image_url,ocr_text,question_text,answer_text,meta_json,created_at,updated_at&limit=1`
        const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
        if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
        const rows = (await res.json().catch(() => [])) as any[]
        const row = rows?.[0]
        if (!row) return withCors(req, jsonError('不存在', 404))
        return withCors(req, jsonResponse({ problem: mapProblemRow(row) }))
      }

      const childId = String(url.searchParams.get('childId') ?? '').trim()
      const summaryOnly = String(url.searchParams.get('summary') ?? '').trim() === '1'
      let ownerIds: string[] = []

      if (u.role === 'guardian') {
        if (childId) {
          const ok = await canGuardianSeeChild(u.id, childId)
          if (!ok) return withCors(req, jsonError('无权限', 403))
          ownerIds = [childId]
        } else {
          const q =
            `/guardian_links?guardian_user_id=eq.${encodeURIComponent(u.id)}&select=child_user_id&limit=200`
          const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
          if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
          const rows = (await res.json().catch(() => [])) as any[]
          ownerIds = Array.from(new Set([u.id, ...rows.map((r) => String(r.child_user_id)).filter(Boolean)]))
        }
        if (ownerIds.length === 0) return withCors(req, jsonResponse({ problems: [] }))
      } else {
        ownerIds = [u.id]
      }

      const owners = `owner_user_id=in.(${ownerIds.map((x) => encodeURIComponent(x)).join(',')})`
      const select = summaryOnly
        ? 'id,subject,status,ocr_text,question_text,meta_json,created_at,updated_at'
        : 'id,subject,status,image_url,ocr_text,question_text,answer_text,meta_json,created_at,updated_at'
      const q = `/problems?${owners}&select=${select}&order=created_at.desc&limit=${summaryOnly ? 1000 : 200}`
      const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
      if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
      const rows = (await res.json().catch(() => [])) as any[]
      return withCors(req, jsonResponse({ problems: rows.map(mapProblemRow) }))
    }

    if (path.startsWith('/api/problems/') && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const m = path.match(/^\/api\/problems\/([^/]+)$/)
      if (!m) return withCors(req, jsonError('Not Found', 404))
      const id = decodeURIComponent(m[1])

      const ownerId = await getProblemOwnerId(id)
      if (!ownerId) return withCors(req, jsonError('不存在', 404))
      if (ownerId !== u.id) {
        if (u.role !== 'guardian') return withCors(req, jsonError('无权限', 403))
        const ok = await canGuardianSeeChild(u.id, ownerId)
        if (!ok) return withCors(req, jsonError('无权限', 403))
      }

      if (req.method === 'DELETE') {
        const del = await sbFetch(`/problems?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' })
        if (!del.ok) return withCors(req, jsonError(await sbErrorMessage(del), 502))
        return withCors(req, jsonResponse({ ok: true }))
      }

      const body = await readJson(req)
      const updates: any = { updated_at: nowIso() }
      if (body?.questionText != null) updates.question_text = String(body.questionText)
      if (body?.answerText != null) updates.answer_text = String(body.answerText)
      if (body?.ocrText != null) updates.ocr_text = String(body.ocrText)
      if (body?.status != null) updates.status = String(body.status)
      if (body?.metaJson != null) {
        if (body.metaJson == null) {
          updates.meta_json = stringifyMeta({ gradeTerm: DEFAULT_GRADE_TERM })
        } else {
          updates.meta_json = stringifyMeta(safeParseMeta(String(body.metaJson)))
        }
      }
      if (body?.imageUrl != null) updates.image_url = body.imageUrl == null ? null : String(body.imageUrl)

      const up = await sbFetch(`/problems?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', prefer: 'return=representation' },
        body: JSON.stringify(updates),
      })
      if (!up.ok) return withCors(req, jsonError(await sbErrorMessage(up), 502))
      const rows = (await up.json().catch(() => [])) as any[]
      const row = rows?.[0]
      if (!row) return withCors(req, jsonError('不存在', 404))
      return withCors(req, jsonResponse({ problem: mapProblemRow(row) }))
    }

    if (path === '/api/practice-sessions' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const childId = String(url.searchParams.get('childId') ?? '').trim()
      let targetUserId = u.id
      if (u.role === 'guardian') {
        if (!childId) return withCors(req, jsonError('缺少 childId'))
        const ok = await canGuardianSeeChild(u.id, childId)
        if (!ok) return withCors(req, jsonError('无权限', 403))
        targetUserId = childId
      }

      const limit = Math.max(1, Math.min(30, Number(url.searchParams.get('limit') ?? 12)))
      const sRes = await sbFetch(
        `/practice_sessions?user_id=eq.${encodeURIComponent(targetUserId)}&select=id,mode,started_at,ended_at&order=started_at.desc&limit=${limit}`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!sRes.ok) return withCors(req, jsonError(await sbErrorMessage(sRes), 502))
      const sessionRows = (await sRes.json().catch(() => [])) as any[]
      if (sessionRows.length === 0) return withCors(req, jsonResponse({ sessions: [] }))

      const sessionIds = sessionRows.map((row) => String(row.id ?? '')).filter(Boolean)
      const qIds = toQuotedInList(sessionIds)
      const itemRes = await sbFetch(
        `/practice_session_items?session_id=in.(${qIds})&select=session_id&limit=5000`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!itemRes.ok) return withCors(req, jsonError(await sbErrorMessage(itemRes), 502))
      const itemRows = (await itemRes.json().catch(() => [])) as any[]
      const attemptRes = await sbFetch(
        `/attempts?session_id=in.(${qIds})&select=session_id,is_correct&order=created_at.asc&limit=5000`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!attemptRes.ok) return withCors(req, jsonError(await sbErrorMessage(attemptRes), 502))
      const attemptRows = (await attemptRes.json().catch(() => [])) as any[]

      const itemCountMap = new Map<string, number>()
      const attemptCountMap = new Map<string, number>()
      const correctCountMap = new Map<string, number>()
      for (const row of itemRows) {
        const sessionId = String(row.session_id ?? '')
        if (!sessionId) continue
        itemCountMap.set(sessionId, (itemCountMap.get(sessionId) ?? 0) + 1)
      }
      for (const row of attemptRows) {
        const sessionId = String(row.session_id ?? '')
        if (!sessionId) continue
        attemptCountMap.set(sessionId, (attemptCountMap.get(sessionId) ?? 0) + 1)
        if (Number(row.is_correct ?? 0) === 1) {
          correctCountMap.set(sessionId, (correctCountMap.get(sessionId) ?? 0) + 1)
        }
      }

      return withCors(
        req,
        jsonResponse({
          sessions: sessionRows.map((row) => {
            const sessionId = String(row.id ?? '')
            return {
              id: sessionId,
              mode: String(row.mode ?? 'random'),
              startedAt: String(row.started_at ?? ''),
              endedAt: row.ended_at == null ? null : String(row.ended_at),
              itemCount: itemCountMap.get(sessionId) ?? 0,
              attemptCount: attemptCountMap.get(sessionId) ?? 0,
              correctCount: correctCountMap.get(sessionId) ?? 0,
            }
          }),
        }),
      )
    }

    if (path === '/api/practice-sessions' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'child') return withCors(req, jsonError('仅孩子账号可练习', 403))

      const body = await readJson(req)
      const mode = String(body?.mode ?? 'random')
      const limit = Math.max(1, Math.min(50, Number(body?.limit ?? 10)))
      const knowledgeTag = String(body?.knowledgeTag ?? '').trim()
      const subjectLabel = String(body?.subjectLabel ?? '').trim()
      const gradeTerm = String(body?.gradeTerm ?? '').trim()
      const entryDateStart = normalizeCompactDate(body?.entryDateStart ?? '', '')
      const entryDateEnd = normalizeCompactDate(body?.entryDateEnd ?? '', '')
      if (!['random', 'unmastered', 'knowledge'].includes(mode)) return withCors(req, jsonError('练习模式不支持'))
      if (mode === 'knowledge' && !knowledgeTag) return withCors(req, jsonError('缺少知识点'))

      const list = await sbFetch(
        `/problems?owner_user_id=eq.${encodeURIComponent(u.id)}&status=eq.ready&select=id,question_text,ocr_text,answer_text,meta_json&limit=2000`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!list.ok) return withCors(req, jsonError(await sbErrorMessage(list), 502))
      const rows = (await list.json().catch(() => [])) as any[]
      const candidates = rows
        .filter((r) => matchesPracticeMode(r, mode, knowledgeTag, subjectLabel, gradeTerm, entryDateStart, entryDateEnd))
        .filter((r) => String(r.id ?? '').trim())
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const t = candidates[i]
        candidates[i] = candidates[j]
        candidates[j] = t
      }
      const picked = candidates.slice(0, limit)
      if (picked.length === 0) return withCors(req, jsonError('当前筛选条件下没有可练习的错题'))

      const pickedSeeds: PracticeVariantSeed[] = picked.map((row) => {
        const questionText = String(row.question_text ?? row.ocr_text ?? '').trim()
        const meta = safeParseMeta(row.meta_json ?? null)
        return {
          problemId: String(row.id ?? ''),
          questionText,
          answerText: String(row.answer_text ?? '').trim(),
          meta,
        }
      })
      const usePracticeVariants = await getEffectivePracticeVariantEnabled(u)
      const variants = usePracticeVariants
        ? await generatePracticeVariants(u, pickedSeeds)
        : pickedSeeds.map((seed) => buildOriginalPracticeVariant(seed, 'feature_disabled'))

      const sessionId = crypto.randomUUID()
      const startedAt = nowIso()
      const sIns = await sbFetch('/practice_sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify([{ id: sessionId, user_id: u.id, mode, started_at: startedAt }]),
      })
      if (!sIns.ok) return withCors(req, jsonError(await sbErrorMessage(sIns), 502))
      const items = variants.map((variant, idx) => ({
        session_id: sessionId,
        idx,
        problem_id: variant.problemId,
        variant_question_text: variant.questionText,
        variant_answer_text: variant.answerText,
        variant_meta_json: variant.metaJson,
        generation_mode: variant.generationMode,
      }))
      const iIns = await sbFetch('/practice_session_items', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify(items),
      })
      if (!iIns.ok) return withCors(req, jsonError(await sbErrorMessage(iIns), 502))

      return withCors(req, jsonResponse({ sessionId }))
    }

    {
      const m = path.match(/^\/api\/practice-sessions\/([^/]+)$/)
      if (m && req.method === 'GET') {
        const auth = await requireAuth(req)
        if (auth instanceof Response) return withCors(req, auth)
        const u = auth.user
        const sessionId = decodeURIComponent(m[1])
        const childId = String(url.searchParams.get('childId') ?? '').trim()
        const session = await resolvePracticeSessionAccess(u, sessionId, childId)
        if (session === 'forbidden') return withCors(req, jsonError('无权限', 403))
        if (!session) return withCors(req, jsonError('会话不存在', 404))

        const itemsQ =
          `/practice_session_items?session_id=eq.${encodeURIComponent(sessionId)}` +
          `&select=idx,problem_id,variant_question_text,variant_answer_text,variant_meta_json,generation_mode,problems(question_text,ocr_text,answer_text)` +
          `&order=idx.asc&limit=200`
        const iRes = await sbFetch(itemsQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!iRes.ok) return withCors(req, jsonError(await sbErrorMessage(iRes), 502))
        const itemsRaw = (await iRes.json().catch(() => [])) as any[]
        const items = itemsRaw.map((r) => {
          const generationMode = inferStoredGenerationMode(
            String(r.generation_mode ?? 'original'),
            r.variant_question_text ?? null,
            r.variant_answer_text ?? null,
            r.variant_meta_json ?? null,
            r.problems?.question_text ?? r.problems?.ocr_text ?? null,
            r.problems?.answer_text ?? null,
          )
          return {
            idx: Number(r.idx ?? 0),
            problemId: String(r.problem_id),
            questionText: r.variant_question_text ?? r.problems?.question_text ?? null,
            ocrText: r.problems?.ocr_text ?? null,
            sourceQuestionText: r.problems?.question_text ?? r.problems?.ocr_text ?? null,
            expectedAnswer: isVariantGenerationMode(generationMode) ? null : (r.problems?.answer_text ?? null),
            generationMode,
            variantMetaJson: r.variant_meta_json ?? null,
          }
        })

        const attemptQ =
          `/attempts?session_id=eq.${encodeURIComponent(sessionId)}&select=id,problem_id,answer_input,is_correct,created_at&order=created_at.asc&limit=500`
        const aRes = await sbFetch(attemptQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!aRes.ok) return withCors(req, jsonError(await sbErrorMessage(aRes), 502))
        const attemptRows = (await aRes.json().catch(() => [])) as any[]
        const latestAttemptByProblem = new Map<string, any>()
        for (const row of attemptRows) {
          const problemId = String(row.problem_id ?? '')
          if (!problemId) continue
          latestAttemptByProblem.set(problemId, row)
        }
        const shouldRejudgeHistory = Boolean(session.endedAt)
        const reviewResults = await Promise.all(
          items.map(async (item) => {
            const attempt = latestAttemptByProblem.get(item.problemId)
            if (!attempt) return null
            const answerInput = String(attempt.answer_input ?? '')
            const expectedAnswer = item.expectedAnswer == null ? '' : String(item.expectedAnswer)
            if (!shouldRejudgeHistory) {
              const direct = judgeAnswer(answerInput, expectedAnswer)
              return {
                attemptId: String(attempt.id ?? ''),
                problemId: item.problemId,
                answerInput,
                expectedAnswer,
                isCorrect: Number(attempt.is_correct ?? 0) === 1,
                matchType: Number(attempt.is_correct ?? 0) === 1 ? (direct.isCorrect ? direct.matchType : 'history_review') : direct.matchType,
                aiReason: '',
                changed: false,
              }
            }
            const judged = await evaluatePracticeAnswer(u, String(item.questionText ?? item.ocrText ?? ''), expectedAnswer, answerInput, {
              generationMode: item.generationMode,
              sourceQuestionText: item.sourceQuestionText,
              sourceAnswerText: safeParseMeta(item.variantMetaJson ?? null)['sourceAnswerText'] == null
                ? ''
                : String(safeParseMeta(item.variantMetaJson ?? null)['sourceAnswerText'] ?? ''),
            })
            const nextIsCorrect = judged.isCorrect
            const prevIsCorrect = Number(attempt.is_correct ?? 0) === 1
            return {
              attemptId: String(attempt.id ?? ''),
              problemId: item.problemId,
              answerInput,
              expectedAnswer,
              isCorrect: nextIsCorrect,
              matchType: judged.matchType,
              aiReason: judged.aiReason,
              changed: nextIsCorrect !== prevIsCorrect,
            }
          }),
        )
        const changedReviews = reviewResults.filter((it) => it?.changed && it.attemptId)
        if (changedReviews.length > 0) {
          await Promise.all(
            changedReviews.map((review) =>
              sbFetch(`/attempts?id=eq.${encodeURIComponent(review!.attemptId)}`, {
                method: 'PATCH',
                headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
                body: JSON.stringify({ is_correct: review!.isCorrect ? 1 : 0 }),
              }).catch(() => null),
            ),
          )
        }
        const reviews = reviewResults
          .map((review) => {
            if (!review) return null
            return {
              problemId: review.problemId,
              answerInput: review.answerInput,
              expectedAnswer: review.expectedAnswer,
              isCorrect: review.isCorrect,
              matchType: review.matchType,
              aiReason: review.aiReason,
            }
          })
          .filter(Boolean)

        return withCors(
          req,
          jsonResponse({
            session: {
              id: session.id,
              mode: session.mode,
              startedAt: session.startedAt,
              endedAt: session.endedAt,
              items,
              reviews,
            },
          }),
        )
      }
      if (m && req.method === 'DELETE') {
        const auth = await requireAuth(req)
        if (auth instanceof Response) return withCors(req, auth)
        const u = auth.user
        const sessionId = decodeURIComponent(m[1])
        const childId = String(url.searchParams.get('childId') ?? '').trim()
        const session = await resolvePracticeSessionAccess(u, sessionId, childId)
        if (session === 'forbidden') return withCors(req, jsonError('无权限', 403))
        if (!session) return withCors(req, jsonError('会话不存在', 404))

        const ledgerRes = await sbFetch(
          `/points_ledger?user_id=eq.${encodeURIComponent(session.ownerUserId)}&select=id,delta,reason,ref_id&order=created_at.desc&limit=5000`,
          { method: 'GET', headers: { accept: 'application/json' } },
        )
        if (!ledgerRes.ok) return withCors(req, jsonError(await sbErrorMessage(ledgerRes), 502))
        const ledgerRows = (await ledgerRes.json().catch(() => [])) as any[]
        const sessionPrefix = `${sessionId}:`
        const matchedRows = ledgerRows.filter((row) => {
          const reason = String(row.reason ?? '')
          const refId = String(row.ref_id ?? '')
          return (reason === 'practice_complete' && refId === sessionId) || (reason === 'practice_correct' && refId.startsWith(sessionPrefix))
        })

        const siblingRes = await sbFetch(
          `/practice_sessions?user_id=eq.${encodeURIComponent(session.ownerUserId)}&ended_at=not.is.null&select=id,started_at,ended_at&limit=5000`,
          { method: 'GET', headers: { accept: 'application/json' } },
        )
        if (!siblingRes.ok) return withCors(req, jsonError(await sbErrorMessage(siblingRes), 502))
        const siblingRows = (await siblingRes.json().catch(() => [])) as any[]
        const hasOtherSameDay = siblingRows.some((row) => {
          const otherId = String(row.id ?? '')
          return otherId !== sessionId && sessionPracticeDay(row) === session.practiceDay
        })

        if (!hasOtherSameDay) {
          matchedRows.push(
            ...ledgerRows.filter(
              (row) => String(row.reason ?? '') === 'checkin' && String(row.ref_id ?? '') === session.practiceDay,
            ),
          )
        }

        const uniqueLedgerRows = Array.from(
          new Map(matchedRows.map((row) => [String(row.id ?? ''), row])).values(),
        ).filter((row) => String(row.id ?? '').trim())

        const removedPoints = uniqueLedgerRows.reduce((sum, row) => sum + Number(row.delta ?? 0), 0)
        if (uniqueLedgerRows.length > 0) {
          await deletePointsLedgerEntries(uniqueLedgerRows.map((row) => String(row.id)))
          const currentPoints = await getUserTotalPoints(session.ownerUserId)
          const nextPoints = Math.max(0, currentPoints - removedPoints)
          const up = await sbFetch(`/users?id=eq.${encodeURIComponent(session.ownerUserId)}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
            body: JSON.stringify({ points: nextPoints, updated_at: nowIso() }),
          })
          if (!up.ok) return withCors(req, jsonError(await sbErrorMessage(up), 502))
        }

        const del = await sbFetch(`/practice_sessions?id=eq.${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
        if (!del.ok) return withCors(req, jsonError(await sbErrorMessage(del), 502))

        if (!hasOtherSameDay) {
          await deleteDailyPractice(session.ownerUserId, session.practiceDay)
        }

        return withCors(req, jsonResponse({ ok: true, removedPoints }))
      }
    }

    {
      const m = path.match(/^\/api\/practice-sessions\/([^/]+)\/attempts$/)
      if (m && req.method === 'POST') {
        const auth = await requireAuth(req)
        if (auth instanceof Response) return withCors(req, auth)
        const u = auth.user
        if (u.role !== 'child') return withCors(req, jsonError('仅孩子账号可练习', 403))

        const sessionId = decodeURIComponent(m[1])
        const body = await readJson(req)
        const problemId = String(body?.problemId ?? '').trim()
        const answerInput = String(body?.answerInput ?? '')
        const timeMs = body?.timeMs == null ? null : Number(body.timeMs)
        if (!problemId) return withCors(req, jsonError('缺少 problemId'))

        const sQ =
          `/practice_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(u.id)}&select=id&limit=1`
        const sRes = await sbFetch(sQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!sRes.ok) return withCors(req, jsonError(await sbErrorMessage(sRes), 502))
        const sRows = (await sRes.json().catch(() => [])) as any[]
        if (sRows.length === 0) return withCors(req, jsonError('会话不存在', 404))

        const itemQ =
          `/practice_session_items?session_id=eq.${encodeURIComponent(sessionId)}` +
          `&problem_id=eq.${encodeURIComponent(problemId)}` +
          `&select=variant_question_text,variant_answer_text,variant_meta_json,generation_mode,problems!inner(question_text,answer_text,meta_json,owner_user_id)&limit=1`
        const itemRes = await sbFetch(itemQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!itemRes.ok) return withCors(req, jsonError(await sbErrorMessage(itemRes), 502))
        const itemRows = (await itemRes.json().catch(() => [])) as any[]
        const itemRow = itemRows?.[0]
        if (!itemRow) return withCors(req, jsonError('题目不存在', 404))
        const ownerUserId = String(itemRow.problems?.owner_user_id ?? '')
        if (ownerUserId !== u.id) return withCors(req, jsonError('无权限', 403))

        const generationMode = inferStoredGenerationMode(
          String(itemRow.generation_mode ?? 'original'),
          itemRow.variant_question_text ?? null,
          itemRow.variant_answer_text ?? null,
          itemRow.variant_meta_json ?? null,
          itemRow.problems?.question_text ?? null,
          itemRow.problems?.answer_text ?? null,
        )
        const expected = String(
          isVariantGenerationMode(generationMode) ? (itemRow.variant_answer_text ?? '') : (itemRow.problems?.answer_text ?? ''),
        )
        const questionText = String(itemRow.variant_question_text ?? itemRow.problems?.question_text ?? '')
        const variantMeta = safeParseMeta(itemRow.variant_meta_json ?? null)
        const judged = await evaluatePracticeAnswer(u, questionText, expected, answerInput, {
          generationMode,
          sourceQuestionText: String(itemRow.problems?.question_text ?? ''),
          sourceAnswerText: String(variantMeta['sourceAnswerText'] ?? itemRow.problems?.answer_text ?? ''),
        })
        const isCorrect = judged.isCorrect ? 1 : 0
        let pointsAwarded = 0

        const attemptId = crypto.randomUUID()
        const ins = await sbFetch('/attempts', {
          method: 'POST',
          headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify([
            {
              id: attemptId,
              session_id: sessionId,
              problem_id: problemId,
              answer_input: answerInput,
              is_correct: isCorrect,
              time_ms: timeMs,
              used_hint_count: 0,
              created_at: nowIso(),
            },
          ]),
        })
        if (!ins.ok) return withCors(req, jsonError(await sbErrorMessage(ins), 502))

        if (isCorrect) {
          const priorCorrectRes = await sbFetch(
            `/attempts?session_id=eq.${encodeURIComponent(sessionId)}&problem_id=eq.${encodeURIComponent(problemId)}&is_correct=eq.1&select=id&limit=2`,
            { method: 'GET', headers: { accept: 'application/json' } },
          )
          if (!priorCorrectRes.ok) return withCors(req, jsonError(await sbErrorMessage(priorCorrectRes), 502))
          const priorCorrectRows = (await priorCorrectRes.json().catch(() => [])) as any[]
          if (priorCorrectRows.length <= 1) {
            const awarded = await awardUserPoints(
              u.id,
              [
                {
                  delta: PRACTICE_CORRECT_POINTS,
                  reason: 'practice_correct',
                  refType: 'practice_problem',
                  refId: `${sessionId}:${problemId}`,
                },
              ],
              nowIso(),
            )
            pointsAwarded = awarded.awardedPoints
          }
        }

        return withCors(
          req,
          jsonResponse({
            attemptId,
            isCorrect: Boolean(isCorrect),
            expectedAnswer: isVariantGenerationMode(generationMode) ? '' : expected,
            normalizedInput: judged.normalizedInput,
            normalizedExpected: judged.normalizedExpected,
            matchType: judged.matchType,
            aiReason: judged.aiReason,
            pointsAwarded,
          }),
        )
      }
    }

    {
      const m = path.match(/^\/api\/practice-sessions\/([^/]+)\/complete$/)
      if (m && req.method === 'POST') {
        const auth = await requireAuth(req)
        if (auth instanceof Response) return withCors(req, auth)
        const u = auth.user
        if (u.role !== 'child') return withCors(req, jsonError('仅孩子账号可练习', 403))

        const sessionId = decodeURIComponent(m[1])
        const sQ =
          `/practice_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(u.id)}&select=started_at,ended_at&limit=1`
        const sRes = await sbFetch(sQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!sRes.ok) return withCors(req, jsonError(await sbErrorMessage(sRes), 502))
        const sRows = (await sRes.json().catch(() => [])) as any[]
        const session = sRows?.[0]
        if (!session) return withCors(req, jsonError('会话不存在', 404))
        if (session.ended_at) {
          const streakDays = await calcStreakDays(u.id)
          return withCors(req, jsonResponse({ points: 0, streakDays }))
        }

        const aQ = `/attempts?session_id=eq.${encodeURIComponent(sessionId)}&select=problem_id,is_correct&limit=500`
        const aRes = await sbFetch(aQ, { method: 'GET', headers: { accept: 'application/json' } })
        if (!aRes.ok) return withCors(req, jsonError(await sbErrorMessage(aRes), 502))
        const attempts = (await aRes.json().catch(() => [])) as any[]
        const total = attempts.length
        const correct = attempts.filter((r) => Number(r.is_correct) === 1).length

        const itemRes = await sbFetch(
          `/practice_session_items?session_id=eq.${encodeURIComponent(sessionId)}&select=problem_id&limit=200`,
          { method: 'GET', headers: { accept: 'application/json' } },
        )
        if (!itemRes.ok) return withCors(req, jsonError(await sbErrorMessage(itemRes), 502))
        const itemRows = (await itemRes.json().catch(() => [])) as any[]
        const problemIds = Array.from(
          new Set(itemRows.map((r) => String(r.problem_id ?? '')).filter(Boolean)),
        )
        const correctness = new Map<string, boolean>()
        for (const row of attempts) {
          const pid = String(row.problem_id ?? '')
          if (!pid) continue
          const current = correctness.get(pid) ?? true
          correctness.set(pid, current && Number(row.is_correct) === 1)
        }
        if (problemIds.length > 0) {
          const qIds = toQuotedInList(problemIds)
          const pRes = await sbFetch(
            `/problems?id=in.(${qIds})&owner_user_id=eq.${encodeURIComponent(u.id)}&select=id,meta_json&limit=200`,
            { method: 'GET', headers: { accept: 'application/json' } },
          )
          if (!pRes.ok) return withCors(req, jsonError(await sbErrorMessage(pRes), 502))
          const rows = (await pRes.json().catch(() => [])) as any[]
          for (const row of rows) {
            const problemId = String(row.id ?? '')
            if (!problemId) continue
            const meta = safeParseMeta(row.meta_json ?? null)
            const current = metaString(meta, 'masteryStatus')
            meta['masteryStatus'] = nextMasteryStatus(current, correctness.get(problemId) ?? false)
            const up = await sbFetch(`/problems?id=eq.${encodeURIComponent(problemId)}&owner_user_id=eq.${encodeURIComponent(u.id)}`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
              body: JSON.stringify({ meta_json: stringifyMeta(meta), updated_at: nowIso() }),
            })
            if (!up.ok) return withCors(req, jsonError(await sbErrorMessage(up), 502))
          }
        }

        const ts = nowIso()
        await markDailyPractice(u.id)
        let autoCheckinPoints = 0
        if (total > 0 && !(await hasCheckedInToday(u.id))) {
          const awarded = await awardUserPoints(
            u.id,
            [{ delta: CHECKIN_POINTS, reason: 'checkin', refType: 'daily', refId: todayKey() }],
            ts,
          )
          autoCheckinPoints = awarded.awardedPoints
        }
        const streak = await calcStreakDays(u.id)
        const points = total > 0 ? PRACTICE_COMPLETE_POINTS : 0

        const end = await sbFetch(`/practice_sessions?id=eq.${encodeURIComponent(sessionId)}&user_id=eq.${encodeURIComponent(u.id)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
          body: JSON.stringify({ ended_at: ts }),
        })
        if (!end.ok) return withCors(req, jsonError(await sbErrorMessage(end), 502))
        await awardUserPoints(
          u.id,
          points > 0
            ? [{ delta: points, reason: 'practice_complete', refType: 'practice_session', refId: sessionId }]
            : [],
          ts,
        )

        return withCors(
          req,
          jsonResponse({
            points,
            streakDays: streak,
            masteryUpdated: problemIds.length,
            correctCount: correct,
            totalCount: total,
            autoCheckinPoints,
          }),
        )
      }
    }

    if (path === '/api/growth' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'child') return withCors(req, jsonError('仅孩子账号可查看成长页', 403))

      const points = await getUserTotalPoints(u.id)
      const practiceDays = await listPracticeDays(u.id, 30)
      const todayCheckedIn = practiceDays.includes(todayKey())
      const streakDays = await calcStreakDays(u.id)
      const todayStart = `${todayKey()}T00:00:00.000Z`

      const todayRes = await sbFetch(
        `/points_ledger?user_id=eq.${encodeURIComponent(u.id)}&created_at=gte.${encodeURIComponent(todayStart)}&select=delta,reason,created_at&order=created_at.desc&limit=100`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!todayRes.ok) return withCors(req, jsonError(await sbErrorMessage(todayRes), 502))
      const todayRows = (await todayRes.json().catch(() => [])) as any[]
      const todayBreakdown = { checkin: 0, practiceCorrect: 0, practiceComplete: 0, total: 0 }
      for (const row of todayRows) {
        const delta = Number(row.delta ?? 0)
        const reason = String(row.reason ?? '')
        todayBreakdown.total += delta
        if (reason === 'checkin') todayBreakdown.checkin += delta
        if (reason === 'practice_correct') todayBreakdown.practiceCorrect += delta
        if (reason === 'practice_complete') todayBreakdown.practiceComplete += delta
      }

      const recentRes = await sbFetch(
        `/points_ledger?user_id=eq.${encodeURIComponent(u.id)}&select=delta,reason,ref_type,ref_id,created_at&order=created_at.desc&limit=20`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!recentRes.ok) return withCors(req, jsonError(await sbErrorMessage(recentRes), 502))
      const recentRows = (await recentRes.json().catch(() => [])) as any[]

      const checkinSet = new Set(practiceDays)
      const recentWeek = Array.from({ length: 7 }, (_, idx) => {
        const offset = 6 - idx
        const day = addDaysIso(`${todayKey()}T00:00:00.000Z`, -offset).slice(0, 10)
        return {
          day,
          checkedIn: checkinSet.has(day),
        }
      })

      return withCors(
        req,
        jsonResponse({
          summary: {
            points,
            streakDays,
            todayCheckedIn,
            todayBreakdown,
          },
          recentWeek,
          recentEvents: recentRows.map((row) => ({
            delta: Number(row.delta ?? 0),
            reason: String(row.reason ?? ''),
            refType: row.ref_type == null ? null : String(row.ref_type),
            refId: row.ref_id == null ? null : String(row.ref_id),
            createdAt: String(row.created_at ?? ''),
          })),
        }),
      )
    }

    if (path === '/api/growth/check-in' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'child') return withCors(req, jsonError('仅孩子账号可打卡', 403))
      const totalPoints = await getUserTotalPoints(u.id)
      const streakDays = await calcStreakDays(u.id)
      const alreadyCheckedIn = (await listPracticeDays(u.id, 1)).includes(todayKey())
      return withCors(
        req,
        jsonResponse({
          alreadyCheckedIn,
          pointsAwarded: 0,
          totalPoints,
          streakDays,
          message: '现在改为完成一次练习后自动打卡，不需要手动点击。',
        }),
      )
    }

    if (path === '/api/stats/overview' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user

      const childId = String(url.searchParams.get('childId') ?? '').trim()
      const gradeTermFilter = String(url.searchParams.get('gradeTerm') ?? '').trim()
      const subjectLabelFilter = String(url.searchParams.get('subjectLabel') ?? '').trim()
      const entryDateFilter = normalizeCompactDate(url.searchParams.get('entryDate') ?? '', '')
      const entryDateStart = normalizeCompactDate(url.searchParams.get('entryDateStart') ?? '', '')
      const entryDateEnd = normalizeCompactDate(url.searchParams.get('entryDateEnd') ?? '', '')
      let targetUserId = u.id
      if (u.role === 'guardian') {
        if (!childId) return withCors(req, jsonError('缺少 childId'))
        const ok = await canGuardianSeeChild(u.id, childId)
        if (!ok) return withCors(req, jsonError('无权限', 403))
        targetUserId = childId
      }

      const sRes = await sbFetch(
        `/practice_sessions?user_id=eq.${encodeURIComponent(targetUserId)}&select=id&limit=1`,
        { method: 'GET', headers: { accept: 'application/json', prefer: 'count=exact' } },
      )
      let totalSessions = Number(sRes.headers.get('content-range')?.split('/')?.[1] ?? 0)

      const aRes = await sbFetch(
        `/attempts?select=is_correct,practice_sessions!inner(user_id)&practice_sessions.user_id=eq.${encodeURIComponent(targetUserId)}&limit=1`,
        { method: 'GET', headers: { accept: 'application/json', prefer: 'count=exact' } },
      )
      let totalAttempts = Number(aRes.headers.get('content-range')?.split('/')?.[1] ?? 0)
      let correct = 0
      if (totalAttempts > 0) {
        const aRes2 = await sbFetch(
          `/attempts?select=is_correct,practice_sessions!inner(user_id)&practice_sessions.user_id=eq.${encodeURIComponent(targetUserId)}&limit=5000`,
          { method: 'GET', headers: { accept: 'application/json' } },
        )
        if (aRes2.ok) {
          const rows = (await aRes2.json().catch(() => [])) as any[]
          correct = rows.reduce((acc, r) => acc + Number(r.is_correct ?? 0), 0)
        }
      }

      const pRes = await sbFetch(`/users?id=eq.${encodeURIComponent(targetUserId)}&select=points&limit=1`, {
        method: 'GET',
        headers: { accept: 'application/json' },
      })
      const pointsRow = pRes.ok ? ((await pRes.json().catch(() => [])) as any[])[0] : null

      const problemsRes = await sbFetch(
        `/problems?owner_user_id=eq.${encodeURIComponent(targetUserId)}&select=id,status,meta_json&limit=5000`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      const allProblemRows = problemsRes.ok ? ((await problemsRes.json().catch(() => [])) as any[]) : []
      const problemRows = allProblemRows.filter((row) => {
        const meta = safeParseMeta(row.meta_json ?? null)
        if (gradeTermFilter && (metaString(meta, 'gradeTerm') || DEFAULT_GRADE_TERM) !== gradeTermFilter) return false
        if (subjectLabelFilter && metaSubjectLabel(meta) !== subjectLabelFilter) return false
        if (entryDateFilter && normalizeCompactDate(metaString(meta, 'entryDate'), '') !== entryDateFilter) return false
        if ((entryDateStart || entryDateEnd) && !inCompactDateRange(normalizeCompactDate(metaString(meta, 'entryDate'), ''), entryDateStart, entryDateEnd)) return false
        return true
      })
      const filteredProblemIds = new Set(problemRows.map((row) => String(row.id ?? '')).filter(Boolean))
      const totalProblems = problemRows.length
      const readyProblems = problemRows.filter((r) => String(r.status) === 'ready').length
      const draftProblems = problemRows.filter((r) => String(r.status) === 'draft').length
      const mastery = { unmastered: 0, practicing: 0, mastered: 0, untagged: 0 }
      const tagMap = new Map<string, number>()
      const reasonMap = new Map<string, number>()
      const gradeTermMap = new Map<string, number>()
      const subjectMap = new Map<string, number>()
      for (const row of problemRows) {
        const meta = safeParseMeta(row.meta_json ?? null)
        const masteryStatus = metaString(meta, 'masteryStatus')
        if (masteryStatus === 'unmastered') mastery.unmastered++
        else if (masteryStatus === 'practicing') mastery.practicing++
        else if (masteryStatus === 'mastered') mastery.mastered++
        else mastery.untagged++

        for (const tag of metaTags(meta)) {
          tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1)
        }
        const gradeTerm = metaString(meta, 'gradeTerm') || DEFAULT_GRADE_TERM
        gradeTermMap.set(gradeTerm, (gradeTermMap.get(gradeTerm) ?? 0) + 1)
        const subjectLabel = metaSubjectLabel(meta)
        subjectMap.set(subjectLabel, (subjectMap.get(subjectLabel) ?? 0) + 1)
        const mistakeReason = metaString(meta, 'mistakeReason')
        if (mistakeReason) reasonMap.set(mistakeReason, (reasonMap.get(mistakeReason) ?? 0) + 1)
      }
      const topKnowledgeTags = Array.from(tagMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({ label, count }))
      const topMistakeReasons = Array.from(reasonMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([label, count]) => ({ label, count }))
      const topGradeTerms = Array.from(gradeTermMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({ label, count }))
      const topSubjects = Array.from(subjectMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, count]) => ({ label, count }))

      const streak = await calcStreakDays(targetUserId)
      const hasProblemFilter = Boolean(gradeTermFilter || subjectLabelFilter || entryDateFilter || entryDateStart || entryDateEnd)
      const recentDays: { date: string; count: number }[] = []
      const recentDayMap = new Map<string, number>()
      for (let i = 6; i >= 0; i--) {
        const day = new Date(Date.now() - i * 86400000)
        recentDayMap.set(day.toISOString().slice(0, 10), 0)
      }
      if (hasProblemFilter) {
        if (filteredProblemIds.size === 0) {
          totalAttempts = 0
          correct = 0
          totalSessions = 0
        } else {
          const aRes3 = await sbFetch(
            `/attempts?select=is_correct,problem_id,session_id,practice_sessions!inner(user_id,ended_at)&practice_sessions.user_id=eq.${encodeURIComponent(targetUserId)}&limit=5000`,
            { method: 'GET', headers: { accept: 'application/json' } },
          )
          if (aRes3.ok) {
            const rows = (await aRes3.json().catch(() => [])) as any[]
            const filteredAttempts = rows.filter((r) => filteredProblemIds.has(String(r.problem_id ?? '')))
            totalAttempts = filteredAttempts.length
            correct = filteredAttempts.reduce((acc, r) => acc + Number(r.is_correct ?? 0), 0)
            const sessionDayMap = new Map<string, string>()
            for (const row of filteredAttempts) {
              const sessionId = String(row.session_id ?? '').trim()
              const endedAt = String(row.practice_sessions?.ended_at ?? '').trim()
              if (!sessionId || !endedAt) continue
              if (!sessionDayMap.has(sessionId)) sessionDayMap.set(sessionId, endedAt.slice(0, 10))
            }
            totalSessions = sessionDayMap.size
            for (const day of sessionDayMap.values()) {
              if (!recentDayMap.has(day)) continue
              recentDayMap.set(day, (recentDayMap.get(day) ?? 0) + 1)
            }
          } else {
            totalAttempts = 0
            correct = 0
            totalSessions = 0
          }
        }
      }
      const correctRate = totalAttempts === 0 ? 0 : correct / totalAttempts
      if (!hasProblemFilter) {
        const endedRes = await sbFetch(
          `/practice_sessions?user_id=eq.${encodeURIComponent(targetUserId)}&select=ended_at&ended_at=not.is.null&order=ended_at.desc&limit=500`,
          { method: 'GET', headers: { accept: 'application/json' } },
        )
        if (endedRes.ok) {
          const endedRows = (await endedRes.json().catch(() => [])) as any[]
          for (const row of endedRows) {
            const raw = String(row.ended_at ?? '')
            const key = raw.slice(0, 10)
            if (!recentDayMap.has(key)) continue
            recentDayMap.set(key, (recentDayMap.get(key) ?? 0) + 1)
          }
        }
      }
      for (const [date, count] of recentDayMap.entries()) recentDays.push({ date, count })

      return withCors(
        req,
        jsonResponse({
          overview: {
            totalSessions,
            totalAttempts,
            correctRate,
            streakDays: streak,
            points: Number(pointsRow?.points ?? 0),
            totalProblems,
            readyProblems,
            draftProblems,
            mastery,
            topKnowledgeTags,
            topMistakeReasons,
            topGradeTerms,
            topSubjects,
            recentPracticeDays: recentDays,
          },
        }),
      )
    }

    if (path === '/api/guardian/model-config' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'guardian') return withCors(req, jsonError('仅家长可配置大模型', 403))
      const row = await getGuardianModelConfig(u.id)
      const effective = await getEffectiveModelConfig(u)
      const defaultConfig = getSystemDefaultModelConfig()
      return withCors(
        req,
        jsonResponse({
          config: publicGuardianModelConfig(row),
          effectiveConfig: publicModelSourceInfo(effective),
          defaultConfig: publicModelSourceInfo(defaultConfig),
        }),
      )
    }

    if (path === '/api/guardian/model-config' && req.method === 'PATCH') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'guardian') return withCors(req, jsonError('仅家长可配置大模型', 403))

      const body = await readJson(req)
      const current = await getGuardianModelConfig(u.id)
      const normalized = normalizeModelConfigInput(body, current)
      const validationError = validateModelConfigInput(normalized)
      if (validationError) return withCors(req, jsonError(validationError))

      const ts = nowIso()
      const payload = {
        guardian_user_id: u.id,
        provider_label: normalized.providerLabel,
        base_url: normalized.baseUrl,
        model: normalized.model,
        api_key: normalized.apiKey,
        enabled: normalized.enabled ? 1 : 0,
        enable_practice_variants: normalized.enablePracticeVariants ? 1 : 0,
        created_at: current?.createdAt ?? ts,
        updated_at: ts,
      }
      const up = await sbFetch(`/guardian_model_configs?on_conflict=guardian_user_id`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify([payload]),
      })
      if (!up.ok) return withCors(req, jsonError(await sbErrorMessage(up), 502))
      const rows = (await up.json().catch(() => [])) as any[]
      const row = mapGuardianModelConfigRow(rows?.[0] ?? payload)
      const effective = await getEffectiveModelConfig(u)
      const defaultConfig = getSystemDefaultModelConfig()
      return withCors(
        req,
        jsonResponse({
          ok: true,
          config: publicGuardianModelConfig(row),
          effectiveConfig: publicModelSourceInfo(effective),
          defaultConfig: publicModelSourceInfo(defaultConfig),
        }),
      )
    }

    if (path === '/api/guardian/model-config' && req.method === 'DELETE') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'guardian') return withCors(req, jsonError('仅家长可配置大模型', 403))
      const del = await sbFetch(`/guardian_model_configs?guardian_user_id=eq.${encodeURIComponent(u.id)}`, { method: 'DELETE' })
      if (!del.ok) return withCors(req, jsonError(await sbErrorMessage(del), 502))
      const effective = await getEffectiveModelConfig(u)
      const defaultConfig = getSystemDefaultModelConfig()
      return withCors(
        req,
        jsonResponse({
          ok: true,
          config: publicGuardianModelConfig(null),
          effectiveConfig: publicModelSourceInfo(effective),
          defaultConfig: publicModelSourceInfo(defaultConfig),
        }),
      )
    }

    if (path === '/api/guardian/model-config/test' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'guardian') return withCors(req, jsonError('仅家长可配置大模型', 403))
      const body = await readJson(req)
      const current = await getGuardianModelConfig(u.id)
      const useDefault = Boolean(body?.useDefault)
      if (useDefault) {
        const defaultConfig = getSystemDefaultModelConfig()
        if (!defaultConfig) return withCors(req, jsonError('系统默认模型未配置', 404))
        const tested = await testModelConfigConnection(defaultConfig)
        return withCors(
          req,
          jsonResponse({
            ok: tested.ok,
            source: 'default',
            providerLabel: defaultConfig.providerLabel,
            message: tested.message,
          }),
        )
      }

      const normalized = normalizeModelConfigInput(body, current)
      const validationError = validateModelConfigInput(normalized)
      if (validationError) return withCors(req, jsonError(validationError))
      const tested = await testModelConfigConnection(normalized)
      return withCors(
        req,
        jsonResponse({
          ok: tested.ok,
          source: 'guardian',
          providerLabel: normalized.providerLabel,
          message: tested.message,
        }),
      )
    }

    if (path === '/api/guardian/invite' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user

      const code = Math.random().toString(36).slice(2, 8).toUpperCase()
      const createdAt = nowIso()
      const expiresAt = addDaysIso(createdAt, 7)
      const ins = await sbFetch('/invites', {
        method: 'POST',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify([
          { code, creator_user_id: u.id, creator_role: u.role, expires_at: expiresAt, created_at: createdAt },
        ]),
      })
      if (!ins.ok) return withCors(req, jsonError(await sbErrorMessage(ins), 502))
      return withCors(req, jsonResponse({ code }))
    }

    if (path === '/api/guardian/bind' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const body = await readJson(req)
      const code = String(body?.code ?? '').trim().toUpperCase()
      if (!code) return withCors(req, jsonError('缺少 code'))

      const q = `/invites?code=eq.${encodeURIComponent(code)}&select=code,creator_user_id,creator_role,expires_at&limit=1`
      const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
      if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
      const rows = (await res.json().catch(() => [])) as any[]
      const invite = rows?.[0]
      if (!invite) return withCors(req, jsonError('绑定码不存在', 404))
      if (String(invite.expires_at ?? '') <= nowIso()) return withCors(req, jsonError('绑定码已过期', 410))

      const creatorId = String(invite.creator_user_id)
      const creatorRole = String(invite.creator_role) as UserRole

      let guardianId = ''
      let childId = ''
      if (u.role === 'guardian' && creatorRole === 'child') {
        guardianId = u.id
        childId = creatorId
      } else if (u.role === 'child' && creatorRole === 'guardian') {
        guardianId = creatorId
        childId = u.id
      } else {
        return withCors(req, jsonError('绑定码角色不匹配', 400))
      }

      const ts = nowIso()
      const link = await sbFetch(`/guardian_links?on_conflict=guardian_user_id,child_user_id`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify([{ guardian_user_id: guardianId, child_user_id: childId, created_at: ts }]),
      })
      if (!link.ok) return withCors(req, jsonError(await sbErrorMessage(link), 502))

      const del = await sbFetch(`/invites?code=eq.${encodeURIComponent(code)}`, { method: 'DELETE' })
      if (!del.ok) return withCors(req, jsonError(await sbErrorMessage(del), 502))

      return withCors(req, jsonResponse({ ok: true }))
    }

    if (path === '/api/guardian/children' && req.method === 'GET') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      if (u.role !== 'guardian') return withCors(req, jsonResponse({ children: [] }))

      const q =
        `/guardian_links?guardian_user_id=eq.${encodeURIComponent(u.id)}&select=child_user_id,users!guardian_links_child_user_id_fkey(id,nickname)&limit=200`
      const res = await sbFetch(q, { method: 'GET', headers: { accept: 'application/json' } })
      if (!res.ok) return withCors(req, jsonError(await sbErrorMessage(res), 502))
      const rows = (await res.json().catch(() => [])) as any[]
      const children = rows
        .map((r) => r.users)
        .filter(Boolean)
        .map((x) => ({ id: String(x.id), nickname: String(x.nickname ?? '') }))
      return withCors(req, jsonResponse({ children }))
    }

    if (path === '/api/ocr/cloud' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)

      const apiKey = (Deno.env.get('OCR_SPACE_API_KEY') ?? 'helloworld').trim() || 'helloworld'
      const body = await readJson(req)
      const imageDataUrl = String(body?.imageDataUrl ?? '')
      if (!imageDataUrl.startsWith('data:image/')) return withCors(req, jsonError('缺少或非法图片', 400))

      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), 15_000)
      const form = new FormData()
      form.set('apikey', apiKey)
      form.set('language', 'chs')
      form.set('isOverlayRequired', 'false')
      form.set('base64Image', imageDataUrl)

      const res = await fetch('https://api.ocr.space/parse/image', { method: 'POST', body: form, signal: ac.signal }).finally(
        () => clearTimeout(t),
      )
      if (!res.ok) return withCors(req, jsonError('云OCR请求失败', 502))
      const json = (await res.json().catch(() => null)) as any
      const parsedText = String(json?.ParsedResults?.[0]?.ParsedText ?? '').trim()
      const isErrored = Boolean(json?.IsErroredOnProcessing)
      const errMsg =
        Array.isArray(json?.ErrorMessage) && json.ErrorMessage.length > 0
          ? String(json.ErrorMessage[0])
          : String(json?.ErrorMessage ?? '')

      if (isErrored) return withCors(req, jsonError(errMsg || '云OCR处理失败', 502))
      if (!parsedText) return withCors(req, jsonError('云OCR未识别到文本', 422))
      return withCors(req, jsonResponse({ text: parsedText, provider: 'ocr.space' }))
    }

    if (path === '/api/worksheets/generate' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const llm = await getEffectiveModelConfig(u)
      if (!llm) return withCors(req, jsonError('未配置可用的大模型', 501))

      const body = await readJson(req)
      const inputIds = Array.isArray(body?.problemIds) ? body.problemIds : []
      const problemIds = inputIds.map((v) => String(v ?? '').trim()).filter(Boolean).slice(0, 60)
      const count = Math.max(4, Math.min(20, Number(body?.count ?? 10)))
      const subjectLabel = String(body?.subjectLabel ?? '').trim() || DEFAULT_SUBJECT_LABEL
      const gradeTerm = String(body?.gradeTerm ?? '').trim()
      const entryDate = normalizeCompactDate(body?.entryDate ?? '', '')
      if (problemIds.length === 0) return withCors(req, jsonError('请先选择错题', 400))

      const qIds = toQuotedInList(problemIds)
      const pRes = await sbFetch(
        `/problems?id=in.(${qIds})&select=id,owner_user_id,question_text,answer_text,meta_json&limit=100`,
        { method: 'GET', headers: { accept: 'application/json' } },
      )
      if (!pRes.ok) return withCors(req, jsonError(await sbErrorMessage(pRes), 502))
      const allRows = (await pRes.json().catch(() => [])) as any[]
      const allowedRows: any[] = []
      for (const row of allRows) {
        const ownerId = String(row.owner_user_id ?? '')
        if (!ownerId) continue
        if (ownerId === u.id) {
          allowedRows.push(row)
          continue
        }
        if (u.role === 'guardian' && (await canGuardianSeeChild(u.id, ownerId))) {
          allowedRows.push(row)
        }
      }
      if (allowedRows.length === 0) return withCors(req, jsonError('没有可用于生成的错题', 403))

      const sourceProblems = allowedRows.slice(0, 8).map((row) => {
        const meta = safeParseMeta(row.meta_json ?? null)
        return {
          question_text: String(row.question_text ?? ''),
          answer_text: String(row.answer_text ?? ''),
          subject_label: metaSubjectLabel(meta),
          entry_date: normalizeCompactDate(metaString(meta, 'entryDate')),
          grade_term: metaString(meta, 'gradeTerm') || DEFAULT_GRADE_TERM,
          knowledge_tags: metaTags(meta),
          mistake_reason: metaString(meta, 'mistakeReason'),
          mastery_status: metaString(meta, 'masteryStatus'),
        }
      })

      const teacherRole = `${gradeTerm || DEFAULT_GRADE_TERM}${subjectLabel}老师`
      const prompt =
        `你是小学${teacherRole}。请根据给定错题样本，生成一份可打印的巩固练习，输出严格 JSON，不要任何额外文字。\n` +
        `要求：\n` +
        `1. 共生成 ${count} 题，难度和知识点贴近样本错题。\n` +
        `2. 优先覆盖样本中的知识点与错因，题目要是全新题，不要照抄原题。\n` +
        `3. 题目适合 ${gradeTerm || DEFAULT_GRADE_TERM} 学生，学科为 ${subjectLabel}，表述简洁，便于打印。\n` +
        `4. 如果给了参考录入日期 ${entryDate || '未指定'}，可适度贴近该阶段的学习进度，但不要在题目中直接写出日期。\n` +
        `5. 输出 JSON 结构：{"title":string,"summary":string,"exercises":[{"question":string,"answer":string,"knowledgeTag":string,"mistakeFocus":"careless"|"concept"|"reading"|"calc"|"method","difficulty":1|2|3|4|5}]}\n` +
        `6. exercises 必须是数组，长度必须为 ${count}。`

      const payload = {
        model: llm.model,
        messages: [
          { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
          {
            role: 'user',
            content:
              `${prompt}\n\n样本错题：\n` +
              JSON.stringify(sourceProblems, null, 2),
          },
        ],
      }

      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), 25_000)
      const upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
        body: JSON.stringify(payload),
        signal: ac.signal,
      }).finally(() => clearTimeout(t))

      const json = await upstream.json().catch(() => null)
      if (!upstream.ok) {
        const msg = String(json?.error?.message ?? json?.message ?? '').trim() || '练习题生成失败'
        return withCors(req, jsonError(msg, 502))
      }
      const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
      const parsed = extractJsonObject(text) as any
      if (!parsed || !Array.isArray(parsed.exercises)) return withCors(req, jsonError('练习题生成结果格式不正确', 502))

      const exercises = parsed.exercises
        .map((it: any) => ({
          question: String(it?.question ?? '').trim(),
          answer: String(it?.answer ?? '').trim(),
          knowledgeTag: String(it?.knowledgeTag ?? '').trim(),
          mistakeFocus: normalizeMistakeReason(it?.mistakeFocus, []),
          difficulty: Math.max(1, Math.min(5, Number(it?.difficulty ?? 3))),
        }))
        .filter((it: any) => it.question)
        .slice(0, count)

      if (exercises.length === 0) return withCors(req, jsonError('练习题生成为空', 502))
      return withCors(
        req,
        jsonResponse({
          worksheet: {
            title: String(parsed.title ?? `${gradeTerm || DEFAULT_GRADE_TERM}${subjectLabel}错题巩固练习`),
            summary: String(parsed.summary ?? ''),
            exercises,
            sourceCount: allowedRows.length,
            subjectLabel,
            gradeTerm: gradeTerm || DEFAULT_GRADE_TERM,
            entryDate: entryDate || '',
          },
        }),
      )
    }

    if (path === '/api/vision/analyze' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const llm = await getEffectiveModelConfig(u)
      if (!llm) return withCors(req, jsonError('未配置可用的大模型', 501))

      const body = await readJson(req)
      const imageDataUrl = String(body?.imageDataUrl ?? '')
      if (!imageDataUrl.startsWith('data:image/')) return withCors(req, jsonError('缺少或非法图片', 400))
      if (imageDataUrl.length > 3_500_000) return withCors(req, jsonError('图片过大', 413))

      const prompt = `你是小学四年级数学老师。请从图片中提取题目，并输出严格JSON（不要任何额外文字）。\n\nJSON字段：\n- question_text: string 题干\n- answer_text: string 标准答案（尽量简短，可用于判对错）\n- solution_steps: string[] 解题步骤（条目化）\n- knowledge_tags: string[] 知识点标签（例如：小数/分数/面积/周长/平均数/行程/方程/应用题等）\n- question_type: \"calc\"|\"word\"|\"geometry\"|\"stat\" 题型（从这四个里选一个最贴合的）\n- mistake_reason: \"careless\"|\"concept\"|\"reading\"|\"calc\"|\"method\" 根因推荐值（从这五个里选一个最可能的）\n- mistake_reasons: (\"careless\"|\"concept\"|\"reading\"|\"calc\"|\"method\")[] 根因候选（按可能性从高到低，最多 3 个）`

      const payload = {
        model: llm.model,
        messages: [
          { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
          {
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: imageDataUrl } },
              { type: 'text', text: prompt },
            ],
          },
        ],
      }

      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), 32_000)
      let upstream: Response
      try {
        upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
          body: JSON.stringify(payload),
          signal: ac.signal,
        })
      } catch (e: any) {
        clearTimeout(t)
        const aborted = e?.name === 'AbortError'
        return withCors(req, jsonError(aborted ? '智能识别超时，请稍后重试或裁剪更小范围' : '智能识别请求失败', 502))
      } finally {
        clearTimeout(t)
      }

      const json = await upstream.json().catch(() => null)
      if (!upstream.ok) {
        const msg = String(json?.error?.message ?? json?.message ?? '').trim() || '大模型请求失败'
        return withCors(req, jsonError(msg, 502))
      }

      const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
      const parsed = extractJsonObject(text)
      if (!parsed) return withCors(req, jsonResponse({ rawText: text, provider: llm.providerLabel }))

      const reasons = normalizeMistakeReasons((parsed as any).mistake_reasons)
      const normalized = {
        ...parsed,
        provider: llm.providerLabel,
        rawText: text,
        mistake_reasons: reasons,
        mistake_reason: normalizeMistakeReason((parsed as any).mistake_reason, reasons),
        question_type: normalizeQuestionType((parsed as any).question_type, (parsed as any).question_text),
      }
      return withCors(req, jsonResponse(normalized))
    }

    if (path === '/api/vision/solve' && req.method === 'POST') {
      const auth = await requireAuth(req)
      if (auth instanceof Response) return withCors(req, auth)
      const u = auth.user
      const llm = await getEffectiveModelConfig(u)
      if (!llm) return withCors(req, jsonError('未配置可用的大模型', 501))

      const body = await readJson(req)
      const questionText = String(body?.questionText ?? '').trim()
      if (!questionText) return withCors(req, jsonError('缺少题干', 400))

      const prompt =
        `你是小学数学老师。请根据题干重新解题，并输出严格 JSON，不要输出任何额外文字。\n` +
        `JSON 字段要求：\n` +
        `- answer_text: string 标准答案，尽量简短，可用于自动判题\n` +
        `- solution_steps: string[] 分步解题过程，按顺序给出，最多 4 步，尽量简洁\n` +
        `- knowledge_tags: string[] 相关知识点，最多 4 个\n` +
        `- question_type: "calc"|"word"|"geometry"|"stat" 从这四个里选一个最贴合的\n`

      const payload = {
        model: llm.model,
        temperature: 0,
        max_tokens: 600,
        messages: [
          { role: 'system', content: '你是一个擅长小学数学题处理的人工智能助手。' },
          {
            role: 'user',
            content: `${prompt}\n题干如下：\n${questionText}`,
          },
        ],
      }

      const ac = new AbortController()
      const t = setTimeout(() => ac.abort(), 50_000)
      let upstream: Response
      try {
        upstream = await fetch(`${llm.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
          body: JSON.stringify(payload),
          signal: ac.signal,
        })
      } catch (e: any) {
        clearTimeout(t)
        const aborted = e?.name === 'AbortError'
        return withCors(req, jsonError(aborted ? '重新解题超时，请稍后重试' : '重新解题请求失败', 502))
      } finally {
        clearTimeout(t)
      }

      const json = await upstream.json().catch(() => null)
      if (!upstream.ok) {
        const msg = String(json?.error?.message ?? json?.message ?? '').trim() || '重新解题失败'
        return withCors(req, jsonError(msg, 502))
      }

      const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
      const parsed = extractJsonObject(text) as any
      if (!parsed) return withCors(req, jsonError('重新解题结果格式不正确', 502))

      return withCors(
        req,
        jsonResponse({
          provider: llm.providerLabel,
          answer_text: String(parsed?.answer_text ?? '').trim(),
          solution_steps: Array.isArray(parsed?.solution_steps)
            ? parsed.solution_steps.map((it: unknown) => String(it ?? '').trim()).filter(Boolean).slice(0, 6)
            : [],
          knowledge_tags: Array.isArray(parsed?.knowledge_tags)
            ? parsed.knowledge_tags.map((it: unknown) => String(it ?? '').trim()).filter(Boolean).slice(0, 4)
            : [],
          question_type: normalizeQuestionType(parsed?.question_type, questionText),
        }),
      )
    }

    return withCors(req, jsonError('Not Found', 404, 'NOT_FOUND'))
  } catch (e: any) {
    return withCors(req, jsonError(e?.message ?? 'Internal Server Error', 500, 'INTERNAL'))
  }
})
