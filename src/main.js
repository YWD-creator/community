// ============================================================
// 小社区 · 主逻辑
//
// v2 进阶层：实时消息 + 回复（楼中楼）
//   - 回复不单独建表，复用 messages 表，用 parent_id 指回主留言
//   - 实时：订阅 messages 表的 postgres_changes，收到变化就重新加载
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
const liveBadge   = $('live-badge')

// 当前登录会话（null 表示未登录）
let session = null

// 实时通道（登录时创建，退出时销毁）
let liveChannel = null

// 重载防抖计时器
let reloadTimer = null

// ---------------- 小工具 ----------------
function setMsg(el, text, type = 'error') {
  if (!el) return
  el.textContent = text || ''
  el.className = 'msg' + (text ? ' ' + type : '')
}

function formatTime(iso) {
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ---------------- 渲染：单条回复 ----------------
function createReply(reply, isOwn) {
  const li = document.createElement('li')
  li.className = 'reply'

  const head = document.createElement('div')
  head.className = 'reply-head'

  const author = document.createElement('span')
  author.className = 'reply-author'
  author.textContent = reply.author_name || '匿名'

  const time = document.createElement('span')
  time.className = 'time'
  time.textContent = formatTime(reply.created_at)

  head.append(author, time)

  const body = document.createElement('p')
  body.className = 'reply-body'
  body.textContent = reply.content

  if (isOwn) {
    const del = document.createElement('button')
    del.className = 'btn-del'
    del.type = 'button'
    del.textContent = '删除'
    del.addEventListener('click', () => handleDelete(reply.id))
    head.append(del)
  }

  li.append(head, body)

  return li
}

// ---------------- 渲染：回复表单 ----------------
function createReplyForm(parentId) {
  const form = document.createElement('form')
  form.className = 'reply-form'
  form.hidden = true

  const ta = document.createElement('textarea')
  ta.rows = 2
  ta.maxLength = 500
  ta.placeholder = '回复这条留言…'

  const row = document.createElement('div')
  row.className = 'row'

  const btn = document.createElement('button')
  btn.type = 'submit'
  btn.className = 'btn primary small'
  btn.textContent = '发送回复'

  const msg = document.createElement('p')
  msg.className = 'msg'

  row.append(btn)
  form.append(ta, row, msg)

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const text = ta.value.trim()
    if (!text) {
      setMsg(msg, '内容不能为空')
      return
    }
    if (text.length > 500) {
      setMsg(msg, '最多 500 字')
      return
    }

    btn.disabled = true
    setMsg(msg, '')

    const { error } = await supabase.from('messages').insert({
      content: text,
      author_name: session.user.email,
      parent_id: parentId,
    })

    btn.disabled = false

    if (error) {
      setMsg(msg, error.message)
      return
    }

    ta.value = ''
    form.hidden = true
    await loadMessages()
  })

  return form
}

// ---------------- 渲染：主留言（含回复） ----------------
function createItem(msg, isOwn, replies = []) {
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
  body.textContent = msg.content

  li.append(head, body)

  // 回复列表
  if (replies.length) {
    const ul = document.createElement('ul')
    ul.className = 'replies'
    for (const r of replies) {
      ul.append(createReply(r, r.user_id === session.user.id))
    }
    li.append(ul)
  }

  // 操作区：回复 / 删除
  const actions = document.createElement('div')
  actions.className = 'item-actions'

  const replyBtn = document.createElement('button')
  replyBtn.type = 'button'
  replyBtn.className = 'btn-reply'
  replyBtn.textContent = replies.length ? `回复（${replies.length}）` : '回复'

  const replyForm = createReplyForm(msg.id)
  replyBtn.addEventListener('click', () => {
    replyForm.hidden = !replyForm.hidden
    if (!replyForm.hidden) replyForm.querySelector('textarea').focus()
  })

  actions.append(replyBtn)

  if (isOwn) {
    const del = document.createElement('button')
    del.className = 'btn-del'
    del.type = 'button'
    del.textContent = '删除'
    del.addEventListener('click', () => handleDelete(msg.id))
    actions.append(del)
  }

  li.append(actions, replyForm)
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
  startRealtime()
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

  if (!data.session) {
    setMsg(authMsg, '注册成功，请直接登录', 'ok')
  }
}

// 登录
async function handleSignIn() {
  const email = emailIn.value.trim()
  const password = passIn.value

  if (!email || !password) {
    setMsg(authMsg, '请输入邮箱和密码')
    return
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    setMsg(authMsg, error.message)
    return
  }

  passIn.value = ''
}

// 退出
async function handleSignOut() {
  stopRealtime()
  await supabase.auth.signOut()
  listEl.innerHTML = ''
  emptyEl.hidden = true
  contentIn.value = ''
  counter.textContent = '0 / 500'
  setMsg(postMsg, '')
}


// ============================================================
//                        数据三件套
// ============================================================

// 拉取留言（主留言 + 回复一次全部拉回，在前端分层）
async function loadMessages() {
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: true })

  if (error) {
    setMsg(postMsg, error.message)
    return
  }

  renderList(data || [])
}

// 发布主留言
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

// 删除留言（主留言会级联删除它的回复）
async function handleDelete(id) {
  if (!confirm('确定删除这条留言吗？')) return

  const { error } = await supabase.from('messages').delete().eq('id', id)

  if (error) {
    setMsg(postMsg, error.message)
    return
  }

  await loadMessages()
}

// 渲染列表：按 parent_id 把回复挂到主留言下
function renderList(rows) {
  listEl.innerHTML = ''

  const tops = []
  const repliesByParent = new Map()

  for (const row of rows) {
    if (row.parent_id) {
      const list = repliesByParent.get(row.parent_id) || []
      list.push(row)
      repliesByParent.set(row.parent_id, list)
    } else {
      tops.push(row)
    }
  }

  // 主留言按时间正序（最早的在上，像聊天室）
  for (const top of tops) {
    const isOwn = top.user_id === session.user.id
    listEl.append(createItem(top, isOwn, repliesByParent.get(top.id) || []))
  }

  emptyEl.hidden = tops.length > 0
  listEl.scrollTop = listEl.scrollHeight
}


// ============================================================
//                        实时订阅
// ============================================================
function scheduleReload() {
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => loadMessages(), 250)
}

function startRealtime() {
  if (liveChannel) return

  liveChannel = supabase
    .channel('messages-live')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'messages' },
      scheduleReload
    )
    .subscribe((status) => {
      if (!liveBadge) return
      if (status === 'SUBSCRIBED') {
        liveBadge.textContent = '实时'
        liveBadge.classList.add('on')
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        liveBadge.textContent = '实时未连接'
        liveBadge.classList.remove('on')
      }
    })
}

function stopRealtime() {
  if (liveChannel) {
    supabase.removeChannel(liveChannel)
    liveChannel = null
  }
  if (liveBadge) {
    liveBadge.textContent = '实时'
    liveBadge.classList.remove('on')
  }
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
      stopRealtime()
      listEl.innerHTML = ''
      emptyEl.hidden = true
      contentIn.value = ''
      counter.textContent = '0 / 500'
      showAuth()
    }
  })
}

boot()
