# 部署（Supabase + Netlify）

## 目标架构
- 数据库：Supabase Postgres
- 后端 API：Supabase Edge Functions（函数名：`wrongbook-api`）
- 前端：Netlify（`*.netlify.app`）
- 前端通过 Netlify Functions 反向代理 `/api/*`，避免跨站 Cookie 导致登录态不稳定

---

## Supabase 侧：你需要找到哪些参数

进入 Supabase 项目后台：

### 1) Project Ref
- 位置：Project Settings → General → Reference ID（或 Project Ref）

### 2) API URL 与 Keys
- 位置：Project Settings → API
- 你会看到：
  - Project URL（`SUPABASE_URL`，形如 `https://xxxx.supabase.co`）
  - `anon` key（前端用得到时才需要）
  - `service_role` key（只给后端用，绝不要放前端）

### 3) Edge Functions URL（后端部署完成后）
部署函数 `wrongbook-api` 后，函数访问地址一般是：
- `https://<project-ref>.functions.supabase.co/wrongbook-api`

---

## Supabase：初始化数据库（建表）

本仓库已准备好迁移脚本：
- `supabase/migrations/0001_init.sql`

做法：
1. 安装并登录 Supabase CLI
2. 在仓库根目录执行：
   - `supabase init`
   - `supabase link --project-ref <你的ProjectRef>`
3. 推送迁移：
   - `supabase db push`

---

## Supabase：创建/部署 Edge Function（后端）

已准备函数骨架：
- `supabase/functions/wrongbook-api/index.ts`

部署流程：
1. `supabase functions deploy wrongbook-api`
2. 配置后端 secrets（示例，按需增减）：
   - `supabase secrets set KIMI_API_KEY=...`
   - `supabase secrets set KIMI_BASE_URL=...`
   - `supabase secrets set KIMI_MODEL=...`
   - `supabase secrets set OCR_SPACE_API_KEY=...`
   - （后续迁移到 Supabase Postgres 后，会用到）
     - `SUPABASE_URL=...`
     - `SUPABASE_SERVICE_ROLE_KEY=...`

---

## Netlify：部署前端（app.netlify.com）

本仓库已添加：
- 根目录 `netlify.toml`：构建目录、发布目录、以及 `/api/*` 代理配置
- `wrongbook-web/netlify/functions/api.ts`：把 `/api/*` 转发到 Supabase Function
- `wrongbook-web/.env.example`：前端环境变量示例

### 1) 创建站点
1. Netlify → Add new site → Import from Git
2. 选择本仓库

### 2) 配置环境变量
Netlify → Site configuration → Environment variables：
- `SUPABASE_FUNCTION_ORIGIN`：
  - 值填：`https://<project-ref>.functions.supabase.co/wrongbook-api`

前端的 `VITE_API_BASE_URL` 推荐留空（使用同域 `/api`）。
注意不要在 `wrongbook-web/.env.local` 写死本地后端地址，因为它会影响生产构建；本地开发请用 `wrongbook-web/.env.development.local`。

### 不想在 Netlify 控制台配变量（可选）
如果你希望把代理目标集中写在仓库配置里（以后改配置文件即可），可以编辑：
- `wrongbook-web/netlify/config.ts`
把 `supabaseFunctionOrigin` 填成你的函数地址。
此时 Netlify 控制台的 `SUPABASE_FUNCTION_ORIGIN` 可不配置。

---

## 验证

前端部署后：
1. 打开 `https://<site>.netlify.app/`
2. 注册/登录
3. 观察 Network 请求是否都走同域 `/api/...`（而不是直接请求 `supabase.co` 域名）

---

## 常见部署报错：Module not found (deno.land)
如果你在控制台网页部署函数时遇到：
- `Module not found "https://deno.land/x/..."`  
把远程 import 换成 `npm:` 形式，例如：
- `import { Hono } from 'npm:hono@4.9.6'`
