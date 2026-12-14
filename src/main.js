// ============================================================
// 小社区 · 主逻辑
//
// 阅读顺序建议：
//   1. 视图切换（showAuth / showApp）—— 界面怎么切
//   2. handleSignUp / handleSignIn / handleSignOut —— 身份三件套
//   3. loadMessages / handlePost / handleDelete —— 数据三件套
//   4. renderList —— 数据怎么变成界面
// ============================================================
import { supabase } from './supabaseClient.js'

// ---------------- DOM ----------------
const $ = (id) => document.getElementById(id)

const authView  = $('auth-view')
const appView   = $('app-view')
const emailIn   = $('email')
const passIn    = $('password')
const authMsg   = $('auth-msg')
const btnLogin  = $('btn-login')
const btnSignup = $('btn-signup')

const currentUser = $('current-user')
const btnLogout   = $('btn-logout')
const postForm    = $('post-form')
const contentIn   = $('content')
const counter     = $('counter')
const btnPost     = $('btn-post')
const postMsg     = $('post-msg')
const listEl      = $('list')
const emptyEl     = $('empty')

// 当前登录会话（null 表示未登录）
let session = null

// ---------------- 小工具 ----------------
function setMsg(el, text, type = 'error') {
  el.textContent = text || ''
  el.className = 'msg' + (text ? ' ' + type : '')
}

function formatTime(iso) {
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 把一条留言变成 DOM 节点。isOwn 为 true 时才挂删除按钮。 */
function createItem(msg, isOwn) {
  const li = document.createElement('li')
  li.className = 'item'

  const head = document.createElement('div')
  head.className = 'item-head'

  const avatar = document.createElement('span')
  avatar.className = 'avatar'
  avatar.textContent = (msg.author_name || '?').charAt(0)

  const author = document.createElement('span')
  author.className = 'author'
  author.textContent = msg.author_name || '匿名'

  const time = document.createElement('span')
  time.className = 'time'
  time.textContent = formatTime(msg.created_at)

  head.append(avatar, author, time)

  const body = document.createElement('p')
  body.className = 'body'
  body.textContent = msg.content          // textContent 而非 innerHTML：天然防 XSS

  li.append(head, body)

  if (isOwn) {
    const foot = document.createElement('div')
    foot.className = 'item-foot'
    const del = document.createElement('button')
    del.className = 'btn-del'
    del.type = 'button'
    del.textContent = '删除'
    del.addEventListener('click', () => handleDelete(msg.id))
    foot.append(del)
    li.append(foot)
  }

  return li
}

// ---------------- 视图切换 ----------------
function showAuth() {
  authView.hidden = false
  appView.hidden = true
}

async function showApp(s) {
  session = s
  authView.hidden = true
  appView.hidden = false
  currentUser.textContent = s.user.email
  currentUser.title = s.user.email
  await loadMessages()
}


// ============================================================
//                        身份三件套
// ============================================================

// 注册
async function handleSignUp() {
  const email = emailIn.value.trim()
  const password = passIn.value

  if (!email || password.length < 6) {
    setMsg(authMsg, '请输入邮箱，密码至少 6 位')
    return
  }

  const { data, error } = await supabase.auth.signUp({ email, password })

  if (error) {
    setMsg(authMsg, error.message)
    return
  }

  // 注册成功但没拿到会话 —— 说明后台开启了邮箱验证
  if (!data.session) {
    setMsg(authMsg, '注册成功，请直接登录', 'ok')
  }
  // 有会话时什么都不用做：onAuthStateChange 会自动切到留言板
}

// 登录
async function handleSignIn() {
  const email = emailIn.value.trim()
  const password = passIn.value

  if (!email || !password) {
    setMsg(authMsg, '请输入邮箱和密码')
    return
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    setMsg(authMsg, error.message)   // 常见：Invalid login credentials
    return
  }

  passIn.value = ''                  // 登录成功后清掉密码
}

// 退出
async function handleSignOut() {
  await supabase.auth.signOut()
  // 立刻清掉界面上的旧数据，不等 onAuthStateChange
  listEl.innerHTML = ''
  emptyEl.hidden = true
  contentIn.value = ''
  counter.textContent = '0 / 500'
  setMsg(postMsg, '')
}


// ============================================================
//                        数据三件套
// ============================================================

// 拉取留言列表
async function loadMessages() {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: false })

  if (error) {
    setMsg(postMsg, error.message)
    return
  }

  renderList(data || [])
}

// 发布留言
async function handlePost() {
  const text = contentIn.value.trim()

  if (!text) {
    setMsg(postMsg, '内容不能为空')
    return
  }
  if (text.length > 500) {
    setMsg(postMsg, '最多 500 字')
    return
  }

  // 注意：只传 content。user_id 由数据库列默认值 auth.uid() 自动填，
  //      前端就算想伪造也伪造不了。
  const { error } = await supabase
    .from('messages')
    .insert({ content: text, author_name: session.user.email })

  if (error) {
    setMsg(postMsg, error.message)
    return
  }

  contentIn.value = ''
  counter.textContent = '0 / 500'
  setMsg(postMsg, '')
  await loadMessages()
}

// 删除留言
async function handleDelete(id) {
  if (!confirm('确定删除这条留言吗？')) return

  const { error } = await supabase
    .from('messages')
    .delete()
    .eq('id', id)

  if (error) {
    setMsg(postMsg, error.message)
    return
  }

  // 删别人的留言不会报错，只是"删除 0 行" —— 这是 RLS 在过滤
  await loadMessages()
}

// 渲染列表
function renderList(rows) {
  listEl.innerHTML = ''

  for (const msg of rows) {
    const isOwn = msg.user_id === session.user.id   // 只给自己的留言显示删除按钮
    listEl.append(createItem(msg, isOwn))
  }

  // 空状态提示
  emptyEl.hidden = rows.length > 0
}


// ============================================================
//                        事件绑定
// ============================================================
contentIn.addEventListener('input', () => {
  counter.textContent = `${contentIn.value.length} / 500`
})

btnSignup.addEventListener('click', handleSignUp)
btnLogout.addEventListener('click', handleSignOut)

postForm.addEventListener('submit', async (e) => {
  e.preventDefault()
  btnPost.disabled = true
  setMsg(postMsg, '')
  await handlePost()
  btnPost.disabled = false
})

$('auth-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  btnLogin.disabled = true
  setMsg(authMsg, '')
  await handleSignIn()
  btnLogin.disabled = false
})

// ---------------- 启动 ----------------
// getSession：页面加载时问一次"现在有通行证吗"
// onAuthStateChange：之后每次登录/退出/刷新 token 都会通知
async function boot() {
  const { data } = await supabase.auth.getSession()

  if (data.session) {
    await showApp(data.session)
  } else {
    showAuth()
  }

  supabase.auth.onAuthStateChange(async (event, newSession) => {
    if (newSession) {
      await showApp(newSession)
    } else {
      session = null
      listEl.innerHTML = ''
      emptyEl.hidden = true
      contentIn.value = ''
      counter.textContent = '0 / 500'
      showAuth()
    }
  })
}

boot()
