import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api, ApiError, type BoardJob, type Meta, type ParseRequest } from '../lib/api'
import { bookmarkletHref } from '../lib/bookmarklet'

type Tab = 'url' | 'board' | 'text' | 'role'
const TABS: { id: Tab; label: string }[] = [
  { id: 'url', label: '職缺網址' },
  { id: 'board', label: '公司職缺頁' },
  { id: 'text', label: '貼上職缺內容' },
  { id: 'role', label: '選擇職位' },
]
const HINTS: Record<Tab, string> = {
  url: '支援 104、Greenhouse、Lever、Ashby，以及有標準職缺資料的公司官網。',
  board: '貼上公司在 Greenhouse、Lever 或 Ashby 的職缺頁，列出所有職缺後挑一個練習。',
  text: '系統會從內容裡找出 Python、SQL、Docker 這類技能來出題。',
  role: '選好職位後，下一步還能自己增減技能。',
}

function Bookmarklet() {
  const link = useRef<HTMLAnchorElement>(null)
  // React 會擋掉 javascript: 連結，所以在掛載後才設定書籤的網址
  useEffect(() => { link.current?.setAttribute('href', bookmarkletHref(new URL(import.meta.env.BASE_URL, window.location.origin).href)) }, [])
  return (
    <details className="helper">
      <summary>網站讀不到？用書籤小工具從瀏覽器帶入</summary>
      <ol>
        <li>把這個按鈕拖到瀏覽器的書籤列：<a ref={link} className="btn small bookmarklet" onClick={e => e.preventDefault()}>帶入面試練習室</a></li>
        <li>在瀏覽器打開想投的職缺頁（104 或任何公司官網）。</li>
        <li>點書籤列上的「帶入面試練習室」，職缺內容就會帶過來。</li>
      </ol>
      <p className="hint">書籤只讀取你正在看的頁面上看得到的文字，不會讀取登入資料，也不會把資料送到其他網站。</p>
    </details>
  )
}

export default function Home() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [tab, setTab] = useState<Tab>(() => (TABS.some(t => t.id === params.get('tab')) ? params.get('tab') as Tab : 'url'))
  const [url, setUrl] = useState('')
  const [boardUrl, setBoardUrl] = useState('')
  const [board, setBoard] = useState<BoardJob[] | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [role, setRole] = useState('backend')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => { api.meta().then(setMeta).catch(() => setMeta(null)) }, [])

  function choose(next: Tab, focus = false) {
    setTab(next)
    setError('')
    if (focus) tabRefs.current[TABS.findIndex(t => t.id === next)]?.focus()
  }

  function onTabKey(e: KeyboardEvent, i: number) {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (d) choose(TABS[(i + d + TABS.length) % TABS.length].id, true)
  }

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

  async function loadBoard() {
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

  function submit(e: FormEvent) {
    e.preventDefault()
    if (tab === 'board') return void loadBoard()
    parse(tab === 'url' ? { source: 'url', url }
      : tab === 'text' ? { source: 'text', text, title } : { source: 'role', role })
  }

  const button = { url: '讀取職缺', board: '列出職缺', text: '整理職缺', role: '使用這個職位' }[tab]

  return (
    <>
      <section className="sheet intro">
        <div className="sheet-head">
          <h1>把想投的職缺，<br />變成一場模擬面試。</h1>
          <p className="lede">面試官會先問三題人資題，再依職缺需要的技能問三題技術題。可以打字或直接用說的回答，結束後拿到一份逐題評核表。</p>
        </div>

        <div className="sources" role="tablist" aria-label="職缺來源">
          {TABS.map((t, i) => (
            <button key={t.id} ref={el => { tabRefs.current[i] = el }} role="tab" id={`tab-${t.id}`}
              aria-controls="source-panel" aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1}
              onClick={() => choose(t.id)} onKeyDown={e => onTabKey(e, i)}>
              {t.label}
            </button>
          ))}
        </div>

        <form id="source-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="source-panel" onSubmit={submit}>
          {tab === 'url' && (
            <label className="line-field">
              <span>職缺網址</span>
              <input type="url" inputMode="url" autoComplete="off" required maxLength={2000} value={url}
                onChange={e => setUrl(e.target.value)} placeholder="https://www.104.com.tw/job/… 或公司官網的職缺頁" />
            </label>
          )}
          {tab === 'board' && (
            <label className="line-field">
              <span>公司職缺頁</span>
              <input type="url" inputMode="url" autoComplete="off" required maxLength={2000} value={boardUrl}
                onChange={e => setBoardUrl(e.target.value)} placeholder="https://boards.greenhouse.io/公司代號" />
            </label>
          )}
          {tab === 'text' && (
            <>
              <label className="line-field">
                <span>職稱</span>
                <input type="text" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="例如：後端工程師（Python）" />
              </label>
              <label className="box-field">
                <span>工作內容與條件</span>
                <textarea rows={7} maxLength={6000} required value={text} onChange={e => setText(e.target.value)}
                  placeholder="把職缺頁上的工作內容、擅長工具、條件要求整段貼上來。" />
              </label>
            </>
          )}
          {tab === 'role' && (
            <fieldset className="roles">
              <legend>還沒有特定職缺？先從常見職位練起。</legend>
              {(meta?.roles ?? []).map(r => (
                <label className="role" key={r.id}>
                  <input type="radio" name="role" value={r.id} checked={role === r.id} onChange={() => setRole(r.id)} />
                  <span className="role-title">{r.title}</span>
                  <span className="role-tags">{r.tags.slice(0, 4).join('、')}</span>
                </label>
              ))}
              {!meta && <p className="hint">職位清單載入中…</p>}
            </fieldset>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="form-foot">
            <p className="hint">{HINTS[tab]}</p>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? '讀取中…' : button}</button>
          </div>

          {tab === 'board' && board && (
            board.length === 0 ? <p className="hint">這個職缺頁目前沒有公開的職缺。</p> : (
              <div className="board">
                <p className="hint">共 {board.length} 個職缺，選一個開始練習。</p>
                <ul>
                  {board.map(j => (
                    <li key={j.url}>
                      <button type="button" disabled={busy} onClick={() => parse({ source: 'url', url: j.url })}>
                        <span className="board-title">{j.title}</span>
                        {j.location && <span className="board-loc">{j.location}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}
          {(tab === 'url' || tab === 'text') && <Bookmarklet />}
        </form>
      </section>

      <section className="steps" aria-label="練習流程">
        <ol>
          <li><strong>確認職缺</strong><span>檢查職稱和技能，想加強的技能可以自己補上。</span></li>
          <li><strong>回答六題</strong><span>面試官會念出題目，回答太簡短時會追問一次。</span></li>
          <li><strong>看評核表</strong><span>四個面向逐題給分，附上可以怎麼回答得更好。</span></li>
        </ol>
        {meta && (
          <p className={`mode ${meta.mode}`}>
            {meta.mode === 'gemini'
              ? '由 Gemini 依職缺出技術題、追問與評分。'
              : '目前是離線模式：題目來自內建題庫，評分依規則計算。設定 GEMINI_API_KEY 就能啟用 AI 出題與評分。'}
          </p>
        )}
      </section>
    </>
  )
}
