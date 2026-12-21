import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, DIMENSIONS, KIND_LABEL, type Dimension, type Interview } from '../lib/api'

const DIMS = Object.keys(DIMENSIONS) as Dimension[]

function Ticks({ value, label }: { value: number; label: string }) {
  return (
    <span className="ticks" role="img" aria-label={`${label} ${value} 分（滿分 5 分）`}>
      {[1, 2, 3, 4, 5].map(n => <i key={n} className={n <= value ? 'on' : ''} />)}
    </span>
  )
}

function verdict(score: number) {
  if (score >= 80) return '表現亮眼'
  if (score >= 60) return '有基本功'
  if (score >= 40) return '還需練習'
  return '從頭準備'
}

export default function Report() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<Interview | null>(null)
  const [error, setError] = useState('')
  const [again, setAgain] = useState(false)

  useEffect(() => {
    api.interview(id).then(d => {
      if (d.status !== 'done') navigate(`/interviews/${id}`, { replace: true })
      else setData(d)
    }).catch(err => setError(err instanceof ApiError ? err.message : '載入失敗。'))
  }, [id, navigate])

  if (error) return <section className="sheet narrow"><h1>{error}</h1><Link className="btn primary" to="/">回到首頁</Link></section>
  if (!data) return <p className="loading">載入評核表…</p>

  const overall = data.overall ?? 0
  const evaluated = data.items.filter(it => it.evaluation)
  const avg = (d: Dimension) => evaluated.length
    ? evaluated.reduce((s, it) => s + it.evaluation!.scores[d], 0) / evaluated.length : 0

  async function retry() {
    setAgain(true)
    try {
      const { id: next } = await api.createInterview(data!.job)
      navigate(`/interviews/${next}`)
    } catch {
      setAgain(false)
    }
  }

  return (
    <article className="sheet report">
      <header className="report-head">
        <div>
          <p className="form-no">面試評核表</p>
          <h1>{data.job.title}</h1>
          <p className="meta-line">
            {data.job.company && <span>{data.job.company}</span>}
            <span>{data.created_at.slice(0, 16).replace('T', ' ')}</span>
            <span>{data.mode === 'gemini' ? 'Gemini 評分' : '離線規則評分'}</span>
          </p>
        </div>
        <div className="stamp" role="img" aria-label={`總分 ${overall} 分，${verdict(overall)}`}>
          <span className="stamp-score">{overall}</span>
          <span className="stamp-word">{verdict(overall)}</span>
        </div>
      </header>

      {data.summary?.degraded && (
        <p className="notice inline">這次 Gemini 沒有回應，改用離線規則評分。分數僅供參考。</p>
      )}

      <section className="dims" aria-label="四個面向平均">
        {DIMS.map(d => (
          <div className="dim" key={d}>
            <span className="dim-name">{DIMENSIONS[d]}</span>
            <span className="dim-bar"><span style={{ width: `${(avg(d) / 5) * 100}%` }} /></span>
            <span className="dim-val">{avg(d).toFixed(1)}</span>
          </div>
        ))}
      </section>

      <section className="remarks">
        <h2>面試官評語</h2>
        <p className="hand">{data.summary?.summary}</p>
        {!!data.summary?.next_steps.length && (
          <ul className="hand next">
            {data.summary.next_steps.map(s => <li key={s}><mark>{s}</mark></li>)}
          </ul>
        )}
      </section>

      <section aria-label="逐題評分">
        <h2 className="section-title">逐題回顧</h2>
        <ol className="review">
          {data.items.map((it, i) => {
            const ev = it.evaluation
            return (
              <li key={it.id}>
                <div className="review-q">
                  <span className="review-no">{i + 1}</span>
                  <div>
                    <p className="q-kind">{KIND_LABEL[it.kind]}</p>
                    <h3>{it.question}</h3>
                  </div>
                </div>

                <details className="said">
                  <summary>{it.answer ? (it.kind === 'coding' ? `你的程式碼（${it.language ?? ''}，測資通過 ${it.passed ?? 0}／${it.total ?? 0}）` : '你的回答') : '這題略過了'}</summary>
                  {it.answer && (it.kind === 'coding' ? <pre className="code-view">{it.answer}</pre> : <p>{it.answer}</p>)}
                  {it.followup_q && <><p className="said-follow">追問：{it.followup_q}</p><p>{it.followup_a || '（沒有回答）'}</p></>}
                </details>

                {ev && (
                  <div className="review-body">
                    <dl className="scores">
                      {DIMS.map(d => (
                        <div key={d}><dt>{DIMENSIONS[d]}</dt><dd><Ticks value={ev.scores[d]} label={DIMENSIONS[d]} /></dd></div>
                      ))}
                    </dl>
                    <div className="notes">
                      {ev.strengths.length > 0 && (
                        <ul className="good">{ev.strengths.map(s => <li key={s}>{s}</li>)}</ul>
                      )}
                      {ev.improve.length > 0 && (
                        <ul className="hand fix">{ev.improve.map(s => <li key={s}><mark>{s}</mark></li>)}</ul>
                      )}
                      {ev.better && <p className="better">{ev.better}</p>}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </section>

      <footer className="form-foot report-foot">
        <button className="btn quiet" type="button" onClick={() => window.print()}>列印或存成 PDF</button>
        <Link className="btn quiet" to="/">換一個職缺</Link>
        <button className="btn primary" type="button" onClick={retry} disabled={again}>{again ? '準備中…' : '同一個職缺再練一次'}</button>
      </footer>
    </article>
  )
}
