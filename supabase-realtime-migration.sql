-- ============================================================
-- 进阶功能迁移：回复（楼中楼） + 实时推送
-- 用法：Supabase Dashboard → SQL Editor → New query → 粘贴 → Run
-- 可重复执行（报 "already exists / already member" 说明已完成）
-- ============================================================

-- 1. 加 parent_id：NULL = 主留言；有值 = 指向某条主留言的回复
alter table public.messages
  add column if not exists parent_id uuid
  references public.messages(id) on delete cascade;

-- 2. 按父留言查回复用
create index if not exists messages_parent_idx
  on public.messages (parent_id);

-- 3. 把表加入 Realtime 发布，前端才能收到变更推送
alter publication supabase_realtime add table public.messages;

-- 4. 自检
select relname as "表", relrowsecurity as "RLS已开启" from pg_class where relname = 'messages';
select column_name as "字段", data_type as "类型"
from information_schema.columns
where table_name = 'messages' and table_schema = 'public'
order by ordinal_position;
-- 应看到 parent_id；Realtime：Table Editor 里 messages 表头部会有 Realtime 标记，
-- 或 Dashboard → Database → Publications → supabase_realtime 中包含 messages
