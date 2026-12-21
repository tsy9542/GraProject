import { useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { api, ApiError, type Job } from '../lib/api'

export default function Confirm() {
  const location = useLocation()
  const navigate = useNavigate()
  const initial = (location.state as { job?: Job } | null)?.job
  const [job, setJob] = useState<Job | undefined>(initial)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!job) return <Navigate to="/" replace />

  const set = <K extends keyof Job>(key: K, value: Job[K]) => setJob({ ...job, [key]: value })

  function addTags() {
    const fresh = draft.split(/[,，、]/).map(s => s.trim()).filter(Boolean)
    const tags = [...job!.tags]
    for (const t of fresh) if (!tags.some(x => x.toLowerCase() === t.toLowerCase())) tags.push(t)
    set('tags', tags)
    setDraft('')
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addTags() }
    if (e.key === 'Backspace' && !draft && job!.tags.length) set('tags', job!.tags.slice(0, -1))
  }

  async function start(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const tags = draft.trim() ? [...job!.tags, ...draft.split(/[,，、]/).map(s => s.trim()).filter(Boolean)] : job!.tags
      const { id } = await api.createInterview({ ...job!, tags })
      navigate(`/interviews/${id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '無法建立面試，請再試一次。')
      setBusy(false)
    }
  }

  return (
    <form className="sheet confirm" onSubmit={start}>
      <div className="sheet-head">
        <h1>確認這次要面試的職缺</h1>
        <p className="lede">題目會依下面的技能挑選。有想特別練習的技能，可以自己加進去。</p>
      </div>

      <div className="grid-2">
        <label className="line-field">
          <span>職稱</span>
          <input type="text" required maxLength={80} value={job.title} onChange={e => set('title', e.target.value)} />
        </label>
        <label className="line-field">
          <span>公司</span>
          <input type="text" maxLength={80} value={job.company} onChange={e => set('company', e.target.value)}
            placeholder="選填，填了會多一題「為什麼想加入我們」" />
        </label>
      </div>

      {(job.categories.length > 0 || job.url) && (
        <p className="categories">
          {job.categories.length > 0 && <><span>職務類別</span>{job.categories.join('、')}</>}
          {job.url && <a className="source-link" href={job.url} target="_blank" rel="noopener noreferrer nofollow">查看原始職缺</a>}
        </p>
      )}

      <div className="box-field">
        <span id="tags-label">技能</span>
        <div className="chips" role="group" aria-labelledby="tags-label">
          <ul>
            {job.tags.map((t, i) => (
              <li key={t}>{t}
                <button type="button" aria-label={`移除 ${t}`} onClick={() => set('tags', job.tags.filter((_, j) => j !== i))}>×</button>
              </li>
            ))}
          </ul>
          <input type="text" aria-label="新增技能" maxLength={40} value={draft} onChange={e => setDraft(e.target.value)}
            onKeyDown={onKey} onBlur={() => draft && addTags()} placeholder="輸入技能後按 Enter，例如 Docker" />
        </div>
        {job.tags.length === 0 && <p className="hint warn">沒有找到可以對應題庫的技能，技術題會改用通用題。建議至少加一兩個。</p>}
      </div>

      <label className="box-field">
        <span>工作內容</span>
        <textarea rows={8} maxLength={6000} value={job.description} onChange={e => set('description', e.target.value)} />
      </label>

      {error && <p className="error" role="alert">{error}</p>}
      <div className="form-foot">
        <Link className="btn quiet" to="/">換一個職缺</Link>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? '正在準備題目…' : '開始面試'}</button>
      </div>
    </form>
  )
}
