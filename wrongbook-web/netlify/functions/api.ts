import { NETLIFY_PROXY_CONFIG } from '../config'

export async function handler(event: any) {
  const origin = String(
    process.env.SUPABASE_FUNCTION_ORIGIN ?? NETLIFY_PROXY_CONFIG.supabaseFunctionOrigin ?? '',
  )
    .trim()
    .replace(/\/+$/, '')
  if (!origin) {
    return {
      statusCode: 500,
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ message: '未配置 SUPABASE_FUNCTION_ORIGIN / netlify/config.ts' }),
    }
  }

  const rawPath = String(event?.path ?? '')
  const prefix = '/.netlify/functions/api'
  const rest = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length) : rawPath
  const path = `/api${rest || ''}`
  const qs = event?.rawQuery || ''
  const url = `${origin}${path}${qs ? `?${qs}` : ''}`

  const headers = new Headers()
  const inHeaders = event?.headers ?? {}
  for (const [k, v] of Object.entries(inHeaders)) {
    if (!k) continue
    if (k.toLowerCase() === 'host') continue
    if (k.toLowerCase() === 'content-length') continue
    if (v == null) continue
    headers.set(k, String(v))
  }

  const body =
    event?.body && event?.isBase64Encoded ? Buffer.from(event.body, 'base64') : event?.body ? event.body : undefined

  const res = await fetch(url, {
    method: event?.httpMethod ?? 'GET',
    headers,
    body: body as any,
  })

  const outHeaders: Record<string, string> = {}
  res.headers.forEach((v, k) => {
    if (k.toLowerCase() === 'content-encoding') return
    outHeaders[k] = v
  })

  const setCookie = res.headers.get('set-cookie')
  if (setCookie) outHeaders['set-cookie'] = setCookie

  const text = await res.text()
  return {
    statusCode: res.status,
    headers: outHeaders,
    body: text,
  }
}
