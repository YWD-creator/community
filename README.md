# 小社区 · 可上线的留言板

一个部署在 Cloudflare Pages、数据存在 Supabase 的极简社区：**注册 / 登录 / 退出 · 发布留言 · 只能删除自己的留言**。
没有自建后端——权限由数据库的行级安全（RLS）保证。

**线上地址**：https://community-xxxx.pages.dev　←（部署后替换成真实地址）

---

## 技术栈

| 层 | 用了什么 | 承担什么 |
|---|---|---|
| 前端 | Vite + 原生 JS（无框架）+ 手写 CSS | 界面与交互 |
| 托管 | Cloudflare Pages | 静态文件 + 全球 CDN + 自动 HTTPS |
| 后端 | Supabase（Auth + PostgreSQL + RLS） | 身份认证、数据存储、**权限判断** |

> 这个项目没有自己的服务器。浏览器直接与 Supabase 通信，所以"谁能读、谁能写、谁能删"必须在数据库层判断，而不能写在前端代码里。

---

## 本地运行

```bash
npm install
```

在项目根目录新建 `.env`（参考 `.env.example`）：

```
VITE_SUPABASE_URL=https://<你的项目>.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_<你的key>
```

```bash
npm run dev      # http://localhost:5173
npm run build    # 产物在 dist/
```

> `.env` 已在 `.gitignore` 中，不会进仓库。线上环境变量配在 Cloudflare Pages 的 Settings → Variables and Secrets 里。

---

## 权限设计（本项目的核心）

数据表 `public.messages`：

```sql
create table public.messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid()
              references auth.users(id) on delete cascade,
  content     text not null check (char_length(content) between 1 and 500),
  author_name text,
  created_at  timestamptz not null default now()
);
alter table public.messages enable row level security;
```

三条策略，角色一律为 `authenticated`（未登录的 `anon` 一条政策都没有）：

| 操作 | 策略 | 效果 |
|---|---|---|
| 读取 | `for select to authenticated using (true)` | 登录用户可读全部；未登录读不到 |
| 发布 | `for insert with check ((select auth.uid()) = user_id)` | 只能以自己的身份发布 |
| 删除 | `for delete using ((select auth.uid()) = user_id)` | 只能删除自己的留言 |

三个关键设计：

1. **`user_id` 列默认值为 `auth.uid()`**，前端不传这个字段——从源头上消除"伪造作者"的可能。
2. **读 / 写 / 删三条策略分开写**，不使用 `for all using (true)`，避免把删除权限一并放开。
3. **前端隐藏删除按钮只是体验优化**，真正的拦截在数据库。即使有人绕过界面直接调用接口，也只能删掉自己的留言。

---

## 密钥管理

- `sb_publishable_…`（旧称 anon key）：**公开可见是设计如此**，权限受 RLS 约束，打包进前端是正常做法。
- `sb_secret_…`（旧称 service_role）：**绕过全部 RLS**，等价于数据库管理员，从未出现在任何前端代码或环境变量中。
- 验证方式：构建后在产物中搜索**完整的**密钥字符串。注意 `service_role` 这个词本身会命中 supabase-js 的库代码（它用来识别密钥类型），所以正确做法是匹配「前缀 + 足够长的随机串」：

```powershell
# 应为 0：完整 secret 密钥不存在
[regex]::Matches((Get-Content dist/assets/*.js -Raw), 'sb_secret_[A-Za-z0-9_]{20,}').Count
# 应为 1：公开密钥被正常内联（设计如此）
[regex]::Matches((Get-Content dist/assets/*.js -Raw), 'sb_publishable_[A-Za-z0-9_]{20,}').Count
```

---

## 已知限制

- 未实现实时聊天（进阶层功能，留待后续）。
- 关闭了 Supabase 的邮箱验证（免费版内置邮件服务限流 2 封/小时，仅适用于练习项目；真实产品必须开启）。
- Free 计划的项目约一周无人访问会被自动暂停，访问时若提示不可用，可在 Supabase 控制台点 **Restore** 恢复。

---

## 界面

基础布局与交互风格参考了组件库思路，未直接复制第三方代码。
若后续引入 [guanmo-ai/ui-moments](https://github.com/guanmo-ai/ui-moments) 等开源组件，将在此注明来源与改动内容。

---

## 免责声明

本项目为课程练习作品，代码在 AI 辅助下完成，但每一处权限设计、部署配置均由作者本人执行并理解其原理。
