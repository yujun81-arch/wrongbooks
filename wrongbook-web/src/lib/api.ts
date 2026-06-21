export type ApiError = {
  status: number
  message: string
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

async function parseJsonOrText(res: Response) {
  const ct = res.headers.get('content-type') ?? ''
  if (ct.includes('application/json')) return res.json()
  return res.text()
}

export async function apiRequest<T>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const headers = new Headers(init?.headers)
  let body = init?.body
  if (init && 'json' in init) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(init.json)
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
      body,
      credentials: 'include',
    })
  } catch (e: any) {
    const message =
      path.startsWith('/api/')
        ? '网络请求失败，请检查当前站点的 /api 代理或后端服务是否可用'
        : (e?.message ?? '网络请求失败')
    throw { status: 0, message } satisfies ApiError
  }

  if (!res.ok) {
    const payload = await parseJsonOrText(res)
    const msg =
      typeof payload === 'object' && payload && 'message' in payload
        ? String((payload as any).message)
        : `${res.status} ${res.statusText}`
    throw { status: res.status, message: msg } satisfies ApiError
  }

  return parseJsonOrText(res) as Promise<T>
}
