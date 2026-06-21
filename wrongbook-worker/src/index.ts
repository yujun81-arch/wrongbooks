import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { SCHEMA_SQL } from './schema'

type Env = {
  DB: D1Database
  CORS_ORIGIN: string
  OCR_SPACE_API_KEY?: string
  KIMI_API_KEY?: string
  KIMI_BASE_URL?: string
  KIMI_MODEL?: string
  DEBUG_SERVER_URL?: string
  DEBUG_SESSION_ID?: string
}

type AuthedUser = {
  id: string
  role: 'child' | 'guardian'
  nickname: string
  points: number
}

type HonoVars = {
  user: AuthedUser
}

const app = new Hono<{ Bindings: Env; Variables: HonoVars }>()

let schemaReady = false
async function ensureSchema(db: D1Database) {
  if (schemaReady) return
  const stmts = SCHEMA_SQL.split(';')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const stmt of stmts) {
    await db.prepare(stmt).run()
  }
  const cols = (await db.prepare(`PRAGMA table_info(problems)`).all()) as any
  const hasMeta = Boolean((cols.results ?? []).find((r: any) => String(r.name) === 'meta_json'))
  if (!hasMeta) {
    await db.prepare(`ALTER TABLE problems ADD COLUMN meta_json TEXT`).run()
  }
  schemaReady = true
}

app.use(
  '*',
  cors({
    origin: (origin, c) => {
      const allowed = c.env.CORS_ORIGIN
      if (!origin) return allowed
      if (origin === allowed) return origin
      if (origin.startsWith('http://localhost:')) return origin
      if (origin.startsWith('http://127.0.0.1:')) return origin
      return allowed
    },
    credentials: true,
  }),
)

app.use('*', async (c, next) => {
  await ensureSchema(c.env.DB)
  await next()
})

function jsonError(c: any, message: string, status = 400) {
  return c.json({ message }, status)
}

function jsonErrorWithDetails(c: any, message: string, status = 400, details?: unknown) {
  return c.json(details === undefined ? { message } : { message, details }, status)
}

function okJson(c: any, data: unknown, status = 200) {
  return c.json(data, status)
}

function nowIso() {
  return new Date().toISOString()
}

function todayKey() {
  return new Date().toISOString().slice(0, 10)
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

const requireAuth: MiddlewareHandler = async (c, next) => {
  const sid = getCookie(c, 'sid')
  if (!sid) return jsonError(c, '未登录', 401)
  const now = nowIso()
  const row = (await c.env.DB.prepare(
    `SELECT u.id as id, u.role as role, u.nickname as nickname, u.points as points
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ?1 AND s.expires_at > ?2
     LIMIT 1`,
  )
    .bind(sid, now)
    .first()) as any
  if (!row) return jsonError(c, '登录已过期', 401)
  c.set('user', {
    id: String(row.id),
    role: row.role,
    nickname: String(row.nickname),
    points: Number(row.points ?? 0),
  })
  await next()
}

function setSessionCookie(c: any, token: string) {
  const isSecure = new URL(c.req.url).protocol === 'https:'
  setCookie(c, 'sid', token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 14,
  })
}

function clearSessionCookie(c: any) {
  deleteCookie(c, 'sid', { path: '/' })
}

async function createSession(db: D1Database, userId: string) {
  const token = crypto.randomUUID()
  const createdAt = nowIso()
  const expiresAt = addDaysIso(createdAt, 14)
  await db
    .prepare(`INSERT INTO sessions(token, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)`)
    .bind(token, userId, expiresAt, createdAt)
    .run()
  return token
}

app.post('/api/auth/signup', async (c) => {
  const body = (await c.req.json().catch(() => null)) as any
  const username = String(body?.username ?? '').trim()
  const password = String(body?.password ?? '')
  const role = String(body?.role ?? '').trim()
  const nickname = String(body?.nickname ?? '').trim()

  if (!username || username.length < 3) return jsonError(c, '用户名至少 3 个字符')
  if (!password || password.length < 6) return jsonError(c, '密码至少 6 个字符')
  if (role !== 'child' && role !== 'guardian') return jsonError(c, 'role 不合法')

  const existing = await c.env.DB.prepare(`SELECT 1 FROM users WHERE username = ?1 LIMIT 1`).bind(username).first()
  if (existing) return jsonError(c, '用户名已存在', 409)

  const id = crypto.randomUUID()
  const createdAt = nowIso()
  const salt = newSaltB64()
  const hash = await pbkdf2Hash(password, salt)
  await c.env.DB.prepare(
    `INSERT INTO users(id, username, role, nickname, password_salt, password_hash, points, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)`,
  )
    .bind(id, username, role, nickname || username, salt, hash, createdAt, createdAt)
    .run()

  const token = await createSession(c.env.DB, id)
  setSessionCookie(c, token)
  return okJson(c, { ok: true })
})

app.post('/api/auth/login', async (c) => {
  const body = (await c.req.json().catch(() => null)) as any
  const username = String(body?.username ?? '').trim()
  const password = String(body?.password ?? '')
  if (!username || !password) return jsonError(c, '缺少用户名或密码')

  const user = (await c.env.DB.prepare(
    `SELECT id, password_salt as salt, password_hash as hash FROM users WHERE username = ?1 LIMIT 1`,
  )
    .bind(username)
    .first()) as any
  if (!user) return jsonError(c, '用户名或密码错误', 401)

  const calc = await pbkdf2Hash(password, String(user.salt))
  if (calc !== String(user.hash)) return jsonError(c, '用户名或密码错误', 401)

  const token = await createSession(c.env.DB, String(user.id))
  setSessionCookie(c, token)
  return okJson(c, { ok: true })
})

app.post('/api/auth/logout', requireAuth, async (c) => {
  const sid = getCookie(c, 'sid')
  if (sid) {
    await c.env.DB.prepare(`DELETE FROM sessions WHERE token = ?1`).bind(sid).run()
  }
  clearSessionCookie(c)
  return okJson(c, { ok: true })
})

app.get('/api/auth/me', requireAuth, async (c) => {
  const u = c.get('user')
  return okJson(c, { user: { id: u.id, role: u.role, nickname: u.nickname } })
})

app.post('/api/problems', requireAuth, async (c) => {
  const u = c.get('user')
  const body = (await c.req.json().catch(() => null)) as any
  const subject = String(body?.subject ?? 'math')
  if (subject !== 'math') return jsonError(c, '仅支持 math')

  const id = crypto.randomUUID()
  const ts = nowIso()
  await c.env.DB.prepare(
    `INSERT INTO problems(id, owner_user_id, subject, status, created_at, updated_at)
     VALUES (?1, ?2, ?3, 'draft', ?4, ?5)`,
  )
    .bind(id, u.id, subject, ts, ts)
    .run()

  const problem = (await c.env.DB.prepare(
    `SELECT id, subject, status, image_url as imageUrl, ocr_text as ocrText, question_text as questionText,
            answer_text as answerText, meta_json as metaJson, created_at as createdAt, updated_at as updatedAt
     FROM problems WHERE id = ?1 LIMIT 1`,
  )
    .bind(id)
    .first()) as any

  return okJson(c, { problem })
})

app.get('/api/problems', requireAuth, async (c) => {
  const u = c.get('user')
  const childId = String(c.req.query('childId') ?? '').trim()
  if (u.role === 'guardian') {
    if (childId) {
      const ok = await canGuardianSeeChild(c.env.DB, u.id, childId)
      if (!ok) return jsonError(c, '无权限', 403)
      const rows = (await c.env.DB.prepare(
        `SELECT id, subject, status, image_url as imageUrl, ocr_text as ocrText, question_text as questionText,
                answer_text as answerText, meta_json as metaJson, created_at as createdAt, updated_at as updatedAt
         FROM problems
         WHERE owner_user_id = ?1
         ORDER BY updated_at DESC
         LIMIT 200`,
      )
        .bind(childId)
        .all()) as any
      return okJson(c, { problems: rows.results ?? [] })
    }

    const rows = (await c.env.DB.prepare(
      `SELECT p.id, p.subject, p.status, p.image_url as imageUrl, p.ocr_text as ocrText, p.question_text as questionText,
              p.answer_text as answerText, p.meta_json as metaJson, p.created_at as createdAt, p.updated_at as updatedAt
       FROM problems p
       JOIN guardian_links g ON g.child_user_id = p.owner_user_id
       WHERE g.guardian_user_id = ?1
       ORDER BY p.updated_at DESC
       LIMIT 200`,
    )
      .bind(u.id)
      .all()) as any
    return okJson(c, { problems: rows.results ?? [] })
  }
  const ownerId = u.id
  const rows = (await c.env.DB.prepare(
    `SELECT id, subject, status, image_url as imageUrl, ocr_text as ocrText, question_text as questionText,
            answer_text as answerText, meta_json as metaJson, created_at as createdAt, updated_at as updatedAt
     FROM problems
     WHERE owner_user_id = ?1
     ORDER BY updated_at DESC
     LIMIT 200`,
  )
    .bind(ownerId)
    .all()) as any
  return okJson(c, { problems: rows.results ?? [] })
})

app.delete('/api/problems/:id', requireAuth, async (c) => {
  const u = c.get('user')
  const id = c.req.param('id')
  let ownerId = u.id
  if (u.role === 'guardian') {
    const pidOwner = await getProblemOwnerId(c.env.DB, id)
    if (!pidOwner) return jsonError(c, '不存在', 404)
    const ok = await canGuardianSeeChild(c.env.DB, u.id, pidOwner)
    if (!ok) return jsonError(c, '无权限', 403)
    ownerId = pidOwner
  }
  const res = await c.env.DB.prepare(`DELETE FROM problems WHERE id = ?1 AND owner_user_id = ?2`).bind(id, ownerId).run()
  if ((res.meta?.changes ?? 0) === 0) return jsonError(c, '不存在', 404)
  return okJson(c, { ok: true })
})

app.get('/api/problems/:id', requireAuth, async (c) => {
  const u = c.get('user')
  const id = c.req.param('id')
  let ownerId = u.id
  if (u.role === 'guardian') {
    const pidOwner = await getProblemOwnerId(c.env.DB, id)
    if (!pidOwner) return jsonError(c, '不存在', 404)
    const ok = await canGuardianSeeChild(c.env.DB, u.id, pidOwner)
    if (!ok) return jsonError(c, '无权限', 403)
    ownerId = pidOwner
  }
  const row = (await c.env.DB.prepare(
    `SELECT id, subject, status, image_url as imageUrl, ocr_text as ocrText, question_text as questionText,
            answer_text as answerText, meta_json as metaJson, created_at as createdAt, updated_at as updatedAt
     FROM problems
     WHERE id = ?1 AND owner_user_id = ?2
     LIMIT 1`,
  )
    .bind(id, ownerId)
    .first()) as any
  if (!row) return jsonError(c, '不存在', 404)
  return okJson(c, { problem: row })
})

app.patch('/api/problems/:id', requireAuth, async (c) => {
  const u = c.get('user')
  const id = c.req.param('id')
  const body = (await c.req.json().catch(() => null)) as any
  const fields: { col: string; key: string }[] = [
    { col: 'question_text', key: 'questionText' },
    { col: 'answer_text', key: 'answerText' },
    { col: 'ocr_text', key: 'ocrText' },
    { col: 'meta_json', key: 'metaJson' },
    { col: 'status', key: 'status' },
  ]

  let ownerId = u.id
  if (u.role === 'guardian') {
    const pidOwner = await getProblemOwnerId(c.env.DB, id)
    if (!pidOwner) return jsonError(c, '不存在', 404)
    const ok = await canGuardianSeeChild(c.env.DB, u.id, pidOwner)
    if (!ok) return jsonError(c, '无权限', 403)
    ownerId = pidOwner
  }

  const updates: string[] = []
  const binds: any[] = [id, ownerId]
  for (const f of fields) {
    if (!(f.key in (body ?? {}))) continue
    if (f.key === 'status') {
      const s = String(body[f.key])
      if (!['draft', 'ready', 'archived'].includes(s)) return jsonError(c, 'status 不合法')
      if (u.role === 'child' && s !== 'draft') return jsonError(c, '需要家长审核', 403)
    }
    updates.push(`${f.col} = ?${binds.length + 1}`)
    binds.push(body[f.key] ?? null)
  }

  if (updates.length === 0) return jsonError(c, '没有可更新字段')

  updates.push(`updated_at = ?${binds.length + 1}`)
  binds.push(nowIso())

  const res = await c.env.DB.prepare(
    `UPDATE problems SET ${updates.join(', ')} WHERE id = ?1 AND owner_user_id = ?2`,
  )
    .bind(...binds)
    .run()
  if ((res.meta?.changes ?? 0) === 0) return jsonError(c, '不存在', 404)

  const row = (await c.env.DB.prepare(
    `SELECT id, subject, status, image_url as imageUrl, ocr_text as ocrText, question_text as questionText,
            answer_text as answerText, meta_json as metaJson, created_at as createdAt, updated_at as updatedAt
     FROM problems
     WHERE id = ?1 AND owner_user_id = ?2
     LIMIT 1`,
  )
    .bind(id, ownerId)
    .first()) as any
  return okJson(c, { problem: row })
})

app.post('/api/practice-sessions', requireAuth, async (c) => {
  const u = c.get('user')
  const body = (await c.req.json().catch(() => null)) as any
  const mode = String(body?.mode ?? 'random')
  const limit = Math.max(1, Math.min(50, Number(body?.limit ?? 10)))
  if (mode !== 'random') return jsonError(c, '仅支持 random')

  const sessionId = crypto.randomUUID()
  const startedAt = nowIso()
  await c.env.DB.prepare(
    `INSERT INTO practice_sessions(id, user_id, mode, started_at) VALUES (?1, ?2, ?3, ?4)`,
  )
    .bind(sessionId, u.id, mode, startedAt)
    .run()

  const picked = (await c.env.DB.prepare(
    `SELECT id FROM problems WHERE owner_user_id = ?1 AND status = 'ready' ORDER BY RANDOM() LIMIT ?2`,
  )
    .bind(u.id, limit)
    .all()) as any

  const ids = (picked.results ?? []).map((r: any) => String(r.id))
  if (ids.length > 0) {
    const stmts = ids.map((pid: string, idx: number) =>
      c.env.DB.prepare(`INSERT INTO practice_session_items(session_id, idx, problem_id) VALUES (?1, ?2, ?3)`).bind(
        sessionId,
        idx,
        pid,
      ),
    )
    await c.env.DB.batch(stmts)
  }

  return okJson(c, { sessionId })
})

app.get('/api/practice-sessions/:id', requireAuth, async (c) => {
  const u = c.get('user')
  const sessionId = c.req.param('id')
  const session = (await c.env.DB.prepare(
    `SELECT id, mode, started_at as startedAt, ended_at as endedAt
     FROM practice_sessions
     WHERE id = ?1 AND user_id = ?2
     LIMIT 1`,
  )
    .bind(sessionId, u.id)
    .first()) as any
  if (!session) return jsonError(c, '会话不存在', 404)

  const items = (await c.env.DB.prepare(
    `SELECT i.idx as idx, p.id as problemId, p.question_text as questionText, p.ocr_text as ocrText
     FROM practice_session_items i
     JOIN problems p ON p.id = i.problem_id
     WHERE i.session_id = ?1
     ORDER BY i.idx ASC`,
  )
    .bind(sessionId)
    .all()) as any

  return okJson(c, { session: { ...session, items: items.results ?? [] } })
})

function normalizeAnswer(s: string) {
  return s.replace(/\s+/g, '').replace(/＋/g, '+').replace(/＝/g, '=').trim()
}

app.post('/api/practice-sessions/:id/attempts', requireAuth, async (c) => {
  const u = c.get('user')
  const sessionId = c.req.param('id')
  const body = (await c.req.json().catch(() => null)) as any
  const problemId = String(body?.problemId ?? '').trim()
  const answerInput = String(body?.answerInput ?? '')
  const timeMs = body?.timeMs == null ? null : Number(body.timeMs)

  if (!problemId) return jsonError(c, '缺少 problemId')

  const session = await c.env.DB.prepare(`SELECT 1 FROM practice_sessions WHERE id = ?1 AND user_id = ?2 LIMIT 1`)
    .bind(sessionId, u.id)
    .first()
  if (!session) return jsonError(c, '会话不存在', 404)

  const p = (await c.env.DB.prepare(`SELECT answer_text as answerText FROM problems WHERE id = ?1 AND owner_user_id = ?2 LIMIT 1`)
    .bind(problemId, u.id)
    .first()) as any
  if (!p) return jsonError(c, '题目不存在', 404)

  const expected = String(p.answerText ?? '')
  const isCorrect =
    expected.length > 0 && normalizeAnswer(answerInput) === normalizeAnswer(expected) ? 1 : 0

  const attemptId = crypto.randomUUID()
  await c.env.DB.prepare(
    `INSERT INTO attempts(id, session_id, problem_id, answer_input, is_correct, time_ms, used_hint_count, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7)`,
  )
    .bind(attemptId, sessionId, problemId, answerInput, isCorrect, timeMs, nowIso())
    .run()

  return okJson(c, { attemptId, isCorrect: Boolean(isCorrect) })
})

async function markDailyPractice(db: D1Database, userId: string) {
  const day = todayKey()
  await db
    .prepare(
      `INSERT INTO daily_activity(user_id, day, did_practice)
       VALUES (?1, ?2, 1)
       ON CONFLICT(user_id, day) DO UPDATE SET did_practice = 1`,
    )
    .bind(userId, day)
    .run()
}

async function calcStreakDays(db: D1Database, userId: string) {
  const rows = (await db
    .prepare(`SELECT day FROM daily_activity WHERE user_id = ?1 AND did_practice = 1 ORDER BY day DESC LIMIT 60`)
    .bind(userId)
    .all()) as any
  const days = (rows.results ?? []).map((r: any) => String(r.day))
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

app.post('/api/practice-sessions/:id/complete', requireAuth, async (c) => {
  const u = c.get('user')
  const sessionId = c.req.param('id')

  const session = (await c.env.DB.prepare(`SELECT started_at as startedAt, ended_at as endedAt FROM practice_sessions WHERE id = ?1 AND user_id = ?2 LIMIT 1`)
    .bind(sessionId, u.id)
    .first()) as any
  if (!session) return jsonError(c, '会话不存在', 404)
  if (session.endedAt) return okJson(c, { ok: true })

  const attempts = (await c.env.DB.prepare(`SELECT is_correct as isCorrect FROM attempts WHERE session_id = ?1`)
    .bind(sessionId)
    .all()) as any
  const total = (attempts.results ?? []).length
  const correct = (attempts.results ?? []).filter((r: any) => Number(r.isCorrect) === 1).length

  await markDailyPractice(c.env.DB, u.id)
  const streak = await calcStreakDays(c.env.DB, u.id)
  const points = total + correct * 2 + Math.min(10, streak)

  const ts = nowIso()
  await c.env.DB.prepare(`UPDATE practice_sessions SET ended_at = ?1 WHERE id = ?2 AND user_id = ?3`).bind(ts, sessionId, u.id).run()
  await c.env.DB.prepare(`UPDATE users SET points = points + ?1, updated_at = ?2 WHERE id = ?3`).bind(points, ts, u.id).run()
  await c.env.DB.prepare(
    `INSERT INTO points_ledger(id, user_id, delta, reason, ref_type, ref_id, created_at)
     VALUES (?1, ?2, ?3, 'practice_complete', 'practice_session', ?4, ?5)`,
  )
    .bind(crypto.randomUUID(), u.id, points, sessionId, ts)
    .run()

  return okJson(c, { points, streakDays: streak })
})

async function canGuardianSeeChild(db: D1Database, guardianId: string, childId: string) {
  const row = await db
    .prepare(`SELECT 1 FROM guardian_links WHERE guardian_user_id = ?1 AND child_user_id = ?2 LIMIT 1`)
    .bind(guardianId, childId)
    .first()
  return Boolean(row)
}

async function getProblemOwnerId(db: D1Database, problemId: string) {
  const row = (await db.prepare(`SELECT owner_user_id as ownerId FROM problems WHERE id = ?1 LIMIT 1`).bind(problemId).first()) as any
  return row ? String(row.ownerId) : null
}

app.get('/api/stats/overview', requireAuth, async (c) => {
  const u = c.get('user')
  const childIdParam = c.req.query('childId') ?? ''
  let targetUserId = u.id

  if (u.role === 'guardian') {
    const childId = String(childIdParam).trim()
    if (!childId) return jsonError(c, '缺少 childId')
    const ok = await canGuardianSeeChild(c.env.DB, u.id, childId)
    if (!ok) return jsonError(c, '无权限', 403)
    targetUserId = childId
  }

  const sessions = (await c.env.DB.prepare(`SELECT COUNT(1) as n FROM practice_sessions WHERE user_id = ?1`)
    .bind(targetUserId)
    .first()) as any
  const attempts = (await c.env.DB.prepare(
    `SELECT COUNT(1) as n, SUM(is_correct) as c FROM attempts a JOIN practice_sessions s ON s.id = a.session_id WHERE s.user_id = ?1`,
  )
    .bind(targetUserId)
    .first()) as any
  const pointsRow = (await c.env.DB.prepare(`SELECT points FROM users WHERE id = ?1`).bind(targetUserId).first()) as any

  const streak = await calcStreakDays(c.env.DB, targetUserId)
  const totalAttempts = Number(attempts?.n ?? 0)
  const correct = Number(attempts?.c ?? 0)
  const correctRate = totalAttempts === 0 ? 0 : correct / totalAttempts

  return okJson(c, {
    overview: {
      totalSessions: Number(sessions?.n ?? 0),
      totalAttempts,
      correctRate,
      streakDays: streak,
      points: Number(pointsRow?.points ?? 0),
    },
  })
})

app.post('/api/guardian/invite', requireAuth, async (c) => {
  const u = c.get('user')
  const code = Math.random().toString(36).slice(2, 8).toUpperCase()
  const createdAt = nowIso()
  const expiresAt = addDaysIso(createdAt, 7)
  await c.env.DB.prepare(
    `INSERT INTO invites(code, creator_user_id, creator_role, expires_at, created_at)
     VALUES (?1, ?2, ?3, ?4, ?5)`,
  )
    .bind(code, u.id, u.role, expiresAt, createdAt)
    .run()
  return okJson(c, { code })
})

app.post('/api/guardian/bind', requireAuth, async (c) => {
  const u = c.get('user')
  const body = (await c.req.json().catch(() => null)) as any
  const code = String(body?.code ?? '').trim().toUpperCase()
  if (!code) return jsonError(c, '缺少 code')

  const invite = (await c.env.DB.prepare(
    `SELECT code, creator_user_id as creatorId, creator_role as creatorRole, expires_at as expiresAt
     FROM invites WHERE code = ?1 LIMIT 1`,
  )
    .bind(code)
    .first()) as any
  if (!invite) return jsonError(c, '邀请码不存在', 404)
  if (String(invite.expiresAt) <= nowIso()) return jsonError(c, '邀请码已过期', 410)

  const creatorId = String(invite.creatorId)
  const creatorRole = String(invite.creatorRole)
  if (creatorRole === u.role) return jsonError(c, '同角色不能互绑')

  const guardianId = u.role === 'guardian' ? u.id : creatorId
  const childId = u.role === 'child' ? u.id : creatorId

  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO guardian_links(guardian_user_id, child_user_id, created_at) VALUES (?1, ?2, ?3)`,
  )
    .bind(guardianId, childId, nowIso())
    .run()

  return okJson(c, { ok: true })
})

app.get('/api/guardian/children', requireAuth, async (c) => {
  const u = c.get('user')
  if (u.role !== 'guardian') return okJson(c, { children: [] })
  const rows = (await c.env.DB.prepare(
    `SELECT child_user_id as id, u.nickname as nickname
     FROM guardian_links g
     JOIN users u ON u.id = g.child_user_id
     WHERE g.guardian_user_id = ?1
     ORDER BY g.created_at DESC`,
  )
    .bind(u.id)
    .all()) as any
  return okJson(c, { children: rows.results ?? [] })
})

app.get('/api/links', requireAuth, async (c) => {
  const u = c.get('user')
  if (u.role === 'guardian') {
    const rows = (await c.env.DB.prepare(
      `SELECT child_user_id as id, u.nickname as nickname
       FROM guardian_links g
       JOIN users u ON u.id = g.child_user_id
       WHERE g.guardian_user_id = ?1
       ORDER BY g.created_at DESC`,
    )
      .bind(u.id)
      .all()) as any
    return okJson(c, { linkedRole: 'child', accounts: rows.results ?? [] })
  }
  const rows = (await c.env.DB.prepare(
    `SELECT guardian_user_id as id, u.nickname as nickname
     FROM guardian_links g
     JOIN users u ON u.id = g.guardian_user_id
     WHERE g.child_user_id = ?1
     ORDER BY g.created_at DESC`,
  )
    .bind(u.id)
    .all()) as any
  return okJson(c, { linkedRole: 'guardian', accounts: rows.results ?? [] })
})

app.post('/api/ocr/cloud', requireAuth, async (c) => {
  const body = (await c.req.json().catch(() => null)) as any
  const imageDataUrl = String(body?.imageDataUrl ?? '')
  if (!imageDataUrl.startsWith('data:image/')) return jsonError(c, '缺少或非法图片', 400)
  if (imageDataUrl.length > 2_500_000) return jsonError(c, '图片过大', 413)

  const apiKey = (c.env.OCR_SPACE_API_KEY ?? '').trim() || 'helloworld'

  const form = new FormData()
  form.set('apikey', apiKey)
  form.set('language', 'chs')
  form.set('OCREngine', '2')
  form.set('scale', 'true')
  form.set('isOverlayRequired', 'false')
  form.set('base64Image', imageDataUrl)

  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), 12_000)
  const res = await fetch('https://api.ocr.space/parse/image', { method: 'POST', body: form, signal: ac.signal }).finally(
    () => clearTimeout(t),
  )
  if (!res.ok) return jsonError(c, '云OCR请求失败', 502)

  const json = (await res.json().catch(() => null)) as any
  const parsedText = String(json?.ParsedResults?.[0]?.ParsedText ?? '').trim()
  const isErrored = Boolean(json?.IsErroredOnProcessing)
  const errMsg =
    Array.isArray(json?.ErrorMessage) && json.ErrorMessage.length > 0
      ? String(json.ErrorMessage[0])
      : String(json?.ErrorMessage ?? '')

  if (isErrored) return jsonError(c, errMsg || '云OCR处理失败', 502)
  if (!parsedText) return jsonError(c, '云OCR未识别到文本', 422)

  return okJson(c, { text: parsedText, provider: 'ocr.space' })
})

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

app.post('/api/vision/analyze', requireAuth, async (c) => {
  // #region debug-point H1-H5:entry
  ;(() => {
    const url = (c.env.DEBUG_SERVER_URL ?? '').trim()
    const sid = (c.env.DEBUG_SESSION_ID ?? '').trim()
    if (!url || !sid) return
    fetch(url, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: sid,
        runId: 'pre-fix',
        hypothesisId: 'H1-H5',
        location: 'wrongbook-worker/src/index.ts:/api/vision/analyze',
        msg: '[DEBUG] vision analyze entry',
        data: {
          hasKey: Boolean((c.env.KIMI_API_KEY ?? '').trim()),
          baseUrl: (c.env.KIMI_BASE_URL ?? '').trim(),
          model: (c.env.KIMI_MODEL ?? '').trim(),
        },
      }),
    }).catch(() => {})
  })()
  // #endregion

  const key = (c.env.KIMI_API_KEY ?? '').trim()
  if (!key || key === 'REPLACE_ME') return jsonError(c, '未配置大模型Key', 501)

  const baseUrl = (c.env.KIMI_BASE_URL ?? 'https://api.moonshot.cn/v1').trim().replace(/\/+$/, '')
  const model = (c.env.KIMI_MODEL ?? 'GLM-5').trim()

  const body = (await c.req.json().catch(() => null)) as any
  const imageDataUrl = String(body?.imageDataUrl ?? '')
  if (!imageDataUrl.startsWith('data:image/')) return jsonError(c, '缺少或非法图片', 400)
  if (imageDataUrl.length > 3_500_000) return jsonError(c, '图片过大', 413)

  const prompt = `你是小学四年级数学老师。请从图片中提取题目，并输出严格JSON（不要任何额外文字）。\n\nJSON字段：\n- question_text: string 题干\n- answer_text: string 标准答案（尽量简短，可用于判对错）\n- solution_steps: string[] 解题步骤（条目化）\n- knowledge_tags: string[] 知识点标签（例如：小数/分数/面积/周长/平均数/行程/方程/应用题等）\n- question_type: \"calc\"|\"word\"|\"geometry\"|\"stat\" 题型（从这四个里选一个最贴合的）\n- mistake_reason: \"careless\"|\"concept\"|\"reading\"|\"calc\"|\"method\" 根因推荐值（从这五个里选一个最可能的）\n- mistake_reasons: (\"careless\"|\"concept\"|\"reading\"|\"calc\"|\"method\")[] 根因候选（按可能性从高到低，最多 3 个）`

  const payload = {
    model,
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
  const t = setTimeout(() => ac.abort(), 15_000)
  let res: Response
  try {
    // #region debug-point H2-H3:before-fetch
    ;(() => {
      const url = (c.env.DEBUG_SERVER_URL ?? '').trim()
      const sid = (c.env.DEBUG_SESSION_ID ?? '').trim()
      if (!url || !sid) return
      fetch(url, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          runId: 'pre-fix',
          hypothesisId: 'H2-H3',
          location: 'wrongbook-worker/src/index.ts:/api/vision/analyze',
          msg: '[DEBUG] before kimi fetch',
          data: {
            upstream: `${baseUrl}/chat/completions`,
            model,
            imageDataUrlLen: imageDataUrl.length,
          },
        }),
      }).catch(() => {})
    })()
    // #endregion

    res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: ac.signal,
    }).finally(() => clearTimeout(t))
  } catch (e: any) {
    // #region debug-point H3:fetch-throw
    ;(() => {
      const url = (c.env.DEBUG_SERVER_URL ?? '').trim()
      const sid = (c.env.DEBUG_SESSION_ID ?? '').trim()
      if (!url || !sid) return
      fetch(url, {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          runId: 'pre-fix',
          hypothesisId: 'H3',
          location: 'wrongbook-worker/src/index.ts:/api/vision/analyze',
          msg: '[DEBUG] kimi fetch threw',
          data: { name: String(e?.name ?? ''), message: String(e?.message ?? ''), stack: String(e?.stack ?? '') },
        }),
      }).catch(() => {})
    })()
    // #endregion
    const debugOn = Boolean((c.env.DEBUG_SESSION_ID ?? '').trim())
    const details = debugOn ? { name: String(e?.name ?? ''), message: String(e?.message ?? ''), stack: String(e?.stack ?? '') } : undefined
    const status = String(e?.name ?? '') === 'AbortError' ? 504 : 502
    const msg = status === 504 ? '大模型请求超时' : '大模型请求异常'
    return jsonErrorWithDetails(c, msg, status, details)
  }

  // #region debug-point H1-H2:upstream-status
  ;(() => {
    const url = (c.env.DEBUG_SERVER_URL ?? '').trim()
    const sid = (c.env.DEBUG_SESSION_ID ?? '').trim()
    if (!url || !sid) return
    fetch(url, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: sid,
        runId: 'pre-fix',
        hypothesisId: 'H1-H2',
        location: 'wrongbook-worker/src/index.ts:/api/vision/analyze',
        msg: '[DEBUG] kimi upstream responded',
        data: { ok: res.ok, status: res.status, statusText: res.statusText },
      }),
    }).catch(() => {})
  })()
  // #endregion

  if (!res.ok) {
    const debugOn = Boolean((c.env.DEBUG_SESSION_ID ?? '').trim())
    const errText = await res.text().catch(() => '')
    const details = debugOn
      ? { upstream: `${baseUrl}/chat/completions`, status: res.status, statusText: res.statusText, body: errText.slice(0, 4000) }
      : undefined
    return jsonErrorWithDetails(c, '大模型请求失败', 502, details)
  }

  const jsonText = await res.text().catch(() => '')
  const json = (jsonText ? JSON.parse(jsonText) : null) as any
  const text = String(json?.choices?.[0]?.message?.content ?? '').trim()
  if (!text) return jsonError(c, '大模型未返回文本', 502)

  const parsed = extractJsonObject(text)
  if (!parsed) return okJson(c, { rawText: text, provider: 'kimi' })

  const mistakeReasons = normalizeMistakeReasons((parsed as any)?.mistake_reasons)
  const mistakeReason = normalizeMistakeReason((parsed as any)?.mistake_reason, mistakeReasons)
  const questionType = normalizeQuestionType((parsed as any)?.question_type, (parsed as any)?.question_text)
  return okJson(c, { ...parsed, question_type: questionType, mistake_reason: mistakeReason, mistake_reasons: mistakeReasons, provider: 'kimi' })
})

app.notFound((c) => jsonError(c, 'Not Found', 404))

export default app
