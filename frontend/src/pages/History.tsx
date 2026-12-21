import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, DEMO, type HistoryRow } from '../lib/api'

export default function History() {
  const [rows, setRows] = useState<HistoryRow[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api.history().then(setRows).catch(err => setError(err instanceof ApiError ? err.message : '載入失敗。'))
  }, [])

  async function remove(row: HistoryRow) {
    if (!window.confirm(`刪除「${row.job.title}」這筆練習紀錄？刪除後無法復原。`)) return
    try {
      await api.remove(row.id)
      setRows(r => r?.filter(x => x.id !== row.id) ?? null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '刪除失敗。')
    }
  }

  return (
    <section className="sheet history">
      <div className="sheet-head">
        <h1>練習紀錄</h1>
        <p className="lede">{DEMO
          ? '紀錄存在這個瀏覽器的本機儲存。換瀏覽器或清除網站資料後會看不到。'
          : '紀錄只有這個瀏覽器看得到。換瀏覽器或清除 Cookie 後會看不到。'}</p>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {rows === null && !error && <p className="loading">載入中…</p>}
      {rows?.length === 0 && (
        <div className="empty">
          <p>還沒有練習紀錄。挑一個職缺，完成第一場模擬面試吧。</p>
          <Link className="btn primary" to="/">開始練習</Link>
        </div>
      )}
      {!!rows?.length && (
        <table className="records">
          <thead>
            <tr><th scope="col">日期</th><th scope="col">職缺</th><th scope="col">分數</th><th scope="col"><span className="sr-only">動作</span></th></tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id}>
                <td className="date">{r.created_at.slice(0, 16)}</td>
                <td>
                  <Link to={r.status === 'done' ? `/interviews/${r.id}/report` : `/interviews/${r.id}`}>{r.job.title}</Link>
                  {r.job.company && <span className="company">{r.job.company}</span>}
                </td>
                <td className="score">{r.status === 'done' ? r.overall : <span className="pending">未完成</span>}</td>
                <td className="actions"><button className="btn small quiet" type="button" onClick={() => remove(r)}>刪除</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
