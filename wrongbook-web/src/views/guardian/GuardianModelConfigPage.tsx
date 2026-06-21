import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { apiRequest } from '../../lib/api'
import { useAuth } from '../../state/auth'

type ModelConfigResponse = {
  config: {
    enabled: boolean
    enablePracticeVariants: boolean
    providerLabel: string
    baseUrl: string
    model: string
    hasApiKey: boolean
    apiKeyMasked: string
    updatedAt: string | null
  }
  effectiveConfig: {
    source: 'default' | 'guardian' | 'none'
    providerLabel: string
    model: string
    baseUrl: string
    available: boolean
  }
  defaultConfig: {
    source: 'default' | 'guardian' | 'none'
    providerLabel: string
    model: string
    baseUrl: string
    available: boolean
  }
}

const EMPTY_CONFIG = {
  enabled: false,
  enablePracticeVariants: false,
  providerLabel: '自定义模型',
  baseUrl: '',
  model: '',
  apiKey: '',
  hasApiKey: false,
  apiKeyMasked: '',
  updatedAt: null as string | null,
}

export function GuardianModelConfigPage() {
  const auth = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)
  const [testTip, setTestTip] = useState<string | null>(null)
  const [testingCustom, setTestingCustom] = useState(false)
  const [testingDefault, setTestingDefault] = useState(false)
  const [effectiveConfig, setEffectiveConfig] = useState<ModelConfigResponse['effectiveConfig']>({
    source: 'none',
    providerLabel: '未配置',
    model: '',
    baseUrl: '',
    available: false,
  })
  const [defaultConfig, setDefaultConfig] = useState<ModelConfigResponse['defaultConfig']>({
    source: 'none',
    providerLabel: '未配置',
    model: '',
    baseUrl: '',
    available: false,
  })
  const [form, setForm] = useState(EMPTY_CONFIG)

  const applyResponse = (res: ModelConfigResponse) => {
    setForm({
      enabled: res.config.enabled,
      enablePracticeVariants: res.config.enablePracticeVariants,
      providerLabel: res.config.providerLabel || '自定义模型',
      baseUrl: res.config.baseUrl || '',
      model: res.config.model || '',
      apiKey: '',
      hasApiKey: res.config.hasApiKey,
      apiKeyMasked: res.config.apiKeyMasked || '',
      updatedAt: res.config.updatedAt,
    })
    setEffectiveConfig(res.effectiveConfig)
    setDefaultConfig(res.defaultConfig)
  }

  useEffect(() => {
    if (auth.status !== 'authed' || auth.user.role !== 'guardian') {
      setLoading(false)
      return
    }
    let active = true
    void (async () => {
      try {
        const res = await apiRequest<ModelConfigResponse>('/api/guardian/model-config')
        if (!active) return
        applyResponse(res)
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载配置失败')
      } finally {
        if (!active) return
        setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [auth.status, auth.status === 'authed' ? auth.user.role : ''])

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setErr(null)
    setOk(null)
    setTestTip(null)
    try {
      const res = await apiRequest<ModelConfigResponse & { ok: boolean }>('/api/guardian/model-config', {
        method: 'PATCH',
        json: {
          enabled: form.enabled,
          enablePracticeVariants: form.enablePracticeVariants,
          providerLabel: form.providerLabel,
          baseUrl: form.baseUrl,
          model: form.model,
          apiKey: form.apiKey || undefined,
        },
      })
      applyResponse(res)
      setOk('已保存，家长账号和已绑定孩子会优先使用这套模型配置。')
    } catch (e: any) {
      setErr(e?.message ?? '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const resetToDefault = async () => {
    setSaving(true)
    setErr(null)
    setOk(null)
    setTestTip(null)
    try {
      const res = await apiRequest<ModelConfigResponse & { ok: boolean }>('/api/guardian/model-config', { method: 'DELETE' })
      applyResponse(res)
      setOk('已恢复系统默认模型配置。')
    } catch (e: any) {
      setErr(e?.message ?? '恢复默认失败')
    } finally {
      setSaving(false)
    }
  }

  const testCustomConfig = async () => {
    setTestingCustom(true)
    setErr(null)
    setOk(null)
    setTestTip(null)
    try {
      const res = await apiRequest<{ ok: boolean; source: string; providerLabel: string; message: string }>(
        '/api/guardian/model-config/test',
        {
          method: 'POST',
          json: {
            enabled: form.enabled,
            enablePracticeVariants: form.enablePracticeVariants,
            providerLabel: form.providerLabel,
            baseUrl: form.baseUrl,
            model: form.model,
            apiKey: form.apiKey || undefined,
          },
        },
      )
      setTestTip(`${res.ok ? '测试通过' : '测试失败'}：${res.message}`)
    } catch (e: any) {
      setErr(e?.message ?? '测试失败')
    } finally {
      setTestingCustom(false)
    }
  }

  const testDefaultModel = async () => {
    setTestingDefault(true)
    setErr(null)
    setOk(null)
    setTestTip(null)
    try {
      const res = await apiRequest<{ ok: boolean; source: string; providerLabel: string; message: string }>(
        '/api/guardian/model-config/test',
        {
          method: 'POST',
          json: { useDefault: true },
        },
      )
      setTestTip(`${res.ok ? '默认模型可用' : '默认模型不可用'}：${res.message}`)
    } catch (e: any) {
      setErr(e?.message ?? '默认模型测试失败')
    } finally {
      setTestingDefault(false)
    }
  }

  if (auth.status !== 'authed') return null

  if (auth.user.role !== 'guardian') {
    return (
      <div className="page">
        <div className="card form">
          <h1>模型配置</h1>
          <div className="muted">只有家长账号可以配置家庭共用的大模型接口。</div>
          <Link className="btn" to="/guardian">
            返回家长页
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="page guardianConfigPage">
      <div className="card guardianConfigHero">
        <div className="pill">模型配置</div>
        <h1>给家长和孩子统一配置大模型</h1>
        <div className="muted">保存后，识图录题、重新解题、组卷等大模型能力都会优先走这里配置的接口。</div>
        <div className="guardianConfigScope">
          <span className="pill">作用范围：当前家长</span>
          <span className="pill">作用范围：已绑定孩子</span>
          <span className="pill">练习变形：{form.enablePracticeVariants ? '已开启' : '默认关闭'}</span>
        </div>
      </div>

      {err ? <div className="error">{err}</div> : null}
      {ok ? <div className="muted guardianConfigSuccess">{ok}</div> : null}
      {testTip ? <div className="muted guardianConfigSuccess">{testTip}</div> : null}

      {loading ? (
        <div className="card">
          <div className="muted">正在加载模型配置…</div>
        </div>
      ) : (
        <>
          <div className="card guardianConfigStatusGrid">
            <div className="guardianConfigStatusCard">
              <div className="guardianSectionTitle">当前生效模型</div>
              <div className="muted">
                {effectiveConfig.available
                  ? `${effectiveConfig.source === 'guardian' ? '家长自定义' : '系统默认'}：${effectiveConfig.providerLabel}`
                  : '当前没有可用模型'}
              </div>
              <div className="muted">{effectiveConfig.model || '未配置模型名'}</div>
              <div className="muted guardianConfigUrl">{effectiveConfig.baseUrl || '未配置接口地址'}</div>
            </div>
            <div className="guardianConfigStatusCard">
              <div className="guardianSectionTitle">系统默认模型</div>
              <div className="muted">{defaultConfig.available ? defaultConfig.providerLabel : '未配置默认模型'}</div>
              <div className="muted">{defaultConfig.model || '未配置模型名'}</div>
              <div className="muted guardianConfigUrl">{defaultConfig.baseUrl || '未配置接口地址'}</div>
              <button className="btnSecondary btnSmall" type="button" disabled={testingDefault} onClick={testDefaultModel}>
                {testingDefault ? '测试中…' : '测试默认模型'}
              </button>
            </div>
          </div>

          <form className="card form guardianConfigForm" onSubmit={save}>
          <div className="guardianConfigGrid">
            <label className="field guardianConfigToggle">
              <span>练习采用变形题</span>
              <select
                value={form.enablePracticeVariants ? '1' : '0'}
                onChange={(e) => setForm((current) => ({ ...current, enablePracticeVariants: e.target.value === '1' }))}
              >
                <option value="0">关闭，默认原题练习</option>
                <option value="1">开启，生成变形题练习</option>
              </select>
            </label>

            <label className="field guardianConfigToggle">
              <span>启用自定义模型</span>
              <select
                value={form.enabled ? '1' : '0'}
                onChange={(e) => setForm((current) => ({ ...current, enabled: e.target.value === '1' }))}
              >
                <option value="1">启用</option>
                <option value="0">关闭，使用系统默认</option>
              </select>
            </label>

            <label className="field">
              <span>配置名称</span>
              <input
                value={form.providerLabel}
                onChange={(e) => setForm((current) => ({ ...current, providerLabel: e.target.value }))}
                placeholder="例如：家庭专用 DeepSeek"
              />
            </label>
          </div>

          <label className="field">
            <span>接口地址</span>
            <input
              value={form.baseUrl}
              onChange={(e) => setForm((current) => ({ ...current, baseUrl: e.target.value }))}
              placeholder="https://your-api.example.com/v1"
            />
          </label>

          <label className="field">
            <span>模型名称</span>
            <input
              value={form.model}
              onChange={(e) => setForm((current) => ({ ...current, model: e.target.value }))}
              placeholder="例如：gpt-4o-mini / deepseek-chat"
            />
          </label>

          <label className="field">
            <span>API Key</span>
            <input
              value={form.apiKey}
              onChange={(e) => setForm((current) => ({ ...current, apiKey: e.target.value }))}
              placeholder={form.hasApiKey ? `已保存：${form.apiKeyMasked}` : '输入新的 API Key'}
            />
          </label>

          <div className="guardianConfigHint">
            <div className="muted">
              当前采用 OpenAI 兼容接口格式：<code>/chat/completions</code>
            </div>
            <div className="muted">
              {form.updatedAt ? `最近更新：${new Date(form.updatedAt).toLocaleString()}` : '当前还没有保存过家庭自定义模型。'}
            </div>
            <div className="muted">如果关闭“启用自定义模型”，系统会自动回退到上面显示的默认模型。</div>
          </div>

          <div className="row guardianConfigActions">
            <button className="btn" type="submit" disabled={saving}>
              {saving ? '保存中…' : '保存配置'}
            </button>
            <button className="btnSecondary" type="button" disabled={testingCustom || saving} onClick={testCustomConfig}>
              {testingCustom ? '测试中…' : '测试当前配置'}
            </button>
            <button className="btnSecondary" type="button" disabled={saving} onClick={resetToDefault}>
              恢复系统默认
            </button>
            <Link className="btnSecondary" to="/guardian">
              返回家长页
            </Link>
          </div>
          </form>
        </>
      )}
    </div>
  )
}
