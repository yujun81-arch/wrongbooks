# wrongbooks

小学错题本 Web 项目，包含前端、后端函数、练习流程和发布包。

## 目录说明

- `wrongbook-web/`：React + Vite 前端
- `supabase/`：Supabase Edge Function 与 SQL migrations
- `wrongbook-worker/`：辅助 worker 项目
- `upload/wrongbook-web/`：当前可直接发布的前端产物
- `DEPLOY.md`：部署说明

## 本地开发

前端：

```bash
cd wrongbook-web
npm install
npm run dev
```

前端构建：

```bash
cd wrongbook-web
npm install
npm run build
```

## 部署

参考 `DEPLOY.md`。
