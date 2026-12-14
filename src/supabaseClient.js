// ============================================================
// Supabase 客户端（全项目唯一的数据库出口）
//
// 原理：Vite 在「构建时」把 import.meta.env.VITE_XXX 替换成
//      .env 里的实际字符串。所以源码里只有变量名，没有真值。
//      线上部署时，这个值来自 Cloudflare Pages 的环境变量。
// ============================================================
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// 早失败：变量缺失时立刻报错，比后面报 undefined 好查一百倍
if (!url || !key) {
  throw new Error('缺少 Supabase 环境变量，请检查根目录 .env 文件（变量名要带 VITE_ 前缀）')
}

export const supabase = createClient(url, key)
