import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, type BoardJob, type Meta, type ParseRequest } from '../lib/api'
import { bookmarkletHref } from '../lib/bookmarklet'

type Panel = 'none' | 'roles' | 'board' | 'bookmarklet'

const looksLikeUrl = (s: string) =>
  /^(https?:\/\/|www\.)\S+$/i.test(s.trim()) || /^[\w-]+(\.[\w-]+)+\/\S*$/.test(s.trim())

function Bookmarklet() {
  const link = useRef<HTMLAnchorElement>(null)
  // React 會擋掉 javascript: 連結，所以在掛載後才設定書籤的網址
  useEffect(() => {
    link.current?.setAttribute('href', bookmarkletHref(new URL(import.meta.env.BASE_URL, window.location.origin).href))
  }, [])
  return (
    <div className="panel">
      <p>有些網站（例如 104）會擋掉自動讀取。這時可以用書籤，從你自己的瀏覽器把職缺帶進來：</p>
      <ol>
        <li>把這個按鈕拖到書籤列：<a ref={link} className="btn small bookmarklet" onClick={e => e.preventDefault()}>帶入資人知面</a></li>
        <li>打開想投的職缺頁，點書籤列上的「帶入資人知面」。</li>
      </ol>
      <p className="hint">書籤只讀取頁面上看得到的文字，不會讀取登入資料，也不會送到其他網站。</p>
    </div>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [query, setQuery] = useState('')
  const [panel, setPanel] = useState<Panel>(params.get('tab') === 'role' ? 'roles' : 'none')
  const [boardUrl, setBoardUrl] = useState('')
  const [board, setBoard] = useState<BoardJob[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { api.meta().then(setMeta).catch(() => setMeta(null)) }, [])
  useEffect(() => { box.current?.focus() }, [])

  // 輸入框隨內容長高：貼網址時是一行，貼整段職缺內容時自動展開
  useEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`
  }, [query])

  async function parse(body: ParseRequest) {
    setBusy(true)
    setError('')
    try {
      const job = await api.parseJob(body)
      navigate('/confirm', { state: { job } })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '發生未預期的錯誤，請再試一次。')
      setBusy(false)
    }
  }

  function start(e?: FormEvent) {
    e?.preventDefault()
    const q = query.trim()
    if (!q) { setError('貼上職缺網址或職缺內容。還沒有職缺的話，可以按「隨機練習一個職位」。'); return }
    parse(looksLikeUrl(q) ? { source: 'url', url: q } : { source: 'text', text: q, title: '' })
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter 送出；Shift + Enter 換行（貼職缺內容時用）
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); start() }
  }

  function lucky() {
    const roles = meta?.roles ?? []
    if (roles.length) parse({ source: 'role', role: roles[Math.floor(Math.random() * roles.length)].id })
  }

  async function loadBoard(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setBoard(null)
    try {
      setBoard((await api.board(boardUrl)).jobs)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '讀取職缺頁失敗。')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (p: Panel) => { setPanel(panel === p ? 'none' : p); setError('') }

  return (
    <div className="home">
      <h1 className="logo">
        <span className="logo-mark">資人知面</span>
        <span className="logo-sub">資訊人員 AI 面試訓練</span>
      </h1>

      <form className="search" onSubmit={start} role="search">
        <label htmlFor="job-input" className="sr-only">職缺網址或職缺內容</label>
        <svg className="search-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5" /></svg>
        <textarea id="job-input" ref={box} rows={1} value={query} maxLength={6000} spellCheck={false}
          onChange={e => setQuery(e.target.value)} onKeyDown={onKey}
          placeholder="貼上職缺網址或職缺內容" aria-describedby="search-hint" />
      </form>
      <p id="search-hint" className="sr-only">按 Enter 開始，Shift 加 Enter 換行。</p>

      <div className="actions">
        <button className="btn soft" type="button" onClick={() => start()} disabled={busy}>{busy ? '讀取中…' : '開始面試'}</button>
        <button className="btn soft" type="button" onClick={lucky} disabled={busy || !meta}>隨機練習一個職位</button>
      </div>

      {error && <p className="error center" role="alert">{error}</p>}

      <nav className="more" aria-label="其他職缺來源">
        <button type="button" aria-expanded={panel === 'roles'} onClick={() => toggle('roles')}>選擇職位</button>
        <button type="button" aria-expanded={panel === 'board'} onClick={() => toggle('board')}>公司職缺頁</button>
        <button type="button" aria-expanded={panel === 'bookmarklet'} onClick={() => toggle('bookmarklet')}>網站讀不到？</button>
      </nav>

      {panel === 'roles' && (
        <div className="panel roles-grid">
          {(meta?.roles ?? []).map(r => (
            <button key={r.id} type="button" className="role-chip" disabled={busy} onClick={() => parse({ source: 'role', role: r.id })}>
              <span className="role-title">{r.title}</span>
              <span className="role-tags">{r.tags.slice(0, 3).join('、')}</span>
            </button>
          ))}
        </div>
      )}

      {panel === 'board' && (
        <div className="panel">
          <form className="board-form" onSubmit={loadBoard}>
            <label htmlFor="board-url">公司在 Greenhouse、Lever 或 Ashby 的職缺頁</label>
            <div className="board-row">
              <input id="board-url" type="url" required value={boardUrl} onChange={e => setBoardUrl(e.target.value)}
                placeholder="https://boards.greenhouse.io/公司代號" />
              <button className="btn soft" type="submit" disabled={busy}>列出職缺</button>
            </div>
          </form>
          {board && (board.length === 0 ? <p className="hint">這個職缺頁目前沒有公開的職缺。</p> : (
            <ul className="board">
              {board.map(j => (
                <li key={j.url}>
                  <button type="button" disabled={busy} onClick={() => parse({ source: 'url', url: j.url })}>
                    <span className="board-title">{j.title}</span>
                    {j.location && <span className="board-loc">{j.location}</span>}
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}

      {panel === 'bookmarklet' && <Bookmarklet />}

      <footer className="home-foot">
        {meta && <span>{meta.mode === 'gemini' ? 'Gemini 出題與評分' : '離線模式：內建題庫與規則評分'}</span>}
        <Link to="/history">練習紀錄</Link>
        <a href="https://github.com/tsy9542/ai-interview-coach" target="_blank" rel="noopener noreferrer">GitHub</a>
      </footer>
    </div>
  )
}
