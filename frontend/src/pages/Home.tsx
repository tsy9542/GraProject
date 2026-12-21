import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError, type Meta, type ParseRequest } from '../lib/api'

type Tab = 'url' | 'text' | 'role'
const TABS: { id: Tab; label: string }[] = [
  { id: 'url', label: '104 職缺網址' },
  { id: 'text', label: '貼上職缺內容' },
  { id: 'role', label: '選擇職位' },
]

export default function Home() {
  const navigate = useNavigate()
  const [meta, setMeta] = useState<Meta | null>(null)
  const [tab, setTab] = useState<Tab>('url')
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const [role, setRole] = useState('backend')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => { api.meta().then(setMeta).catch(() => setMeta(null)) }, [])

  function onTabKey(e: KeyboardEvent, i: number) {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    const next = (i + d + TABS.length) % TABS.length
    setTab(TABS[next].id)
    tabRefs.current[next]?.focus()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const body: ParseRequest = tab === 'url' ? { source: 'url', url }
      : tab === 'text' ? { source: 'text', text, title } : { source: 'role', role }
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

  const button = { url: '讀取職缺', text: '整理職缺', role: '使用這個職位' }[tab]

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
              onClick={() => { setTab(t.id); setError('') }} onKeyDown={e => onTabKey(e, i)}>
              {t.label}
            </button>
          ))}
        </div>

        <form id="source-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="source-panel" onSubmit={submit}>
          {tab === 'url' && (
            <label className="line-field">
              <span>職缺網址</span>
              <input type="url" inputMode="url" autoComplete="off" required value={url} onChange={e => setUrl(e.target.value)}
                placeholder="https://www.104.com.tw/job/…" />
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
            <p className="hint">
              {tab === 'url' && '讀不到的話，改用「貼上職缺內容」一樣可以練習。'}
              {tab === 'text' && '系統會從內容裡找出 Python、SQL、Docker 這類技能來出題。'}
              {tab === 'role' && '選好職位後，下一步還能自己增減技能。'}
            </p>
            <button className="btn primary" type="submit" disabled={busy}>{busy ? '讀取中…' : button}</button>
          </div>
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
