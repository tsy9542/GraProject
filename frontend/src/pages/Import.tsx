import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, ApiError } from '../lib/api'
import { parseImport } from '../lib/bookmarklet'

// 書籤小工具開啟的頁面：把帶過來的職缺文字整理好，交給確認頁。
export default function Import() {
  const navigate = useNavigate()
  const [error, setError] = useState('')

  useEffect(() => {
    const data = parseImport(window.location.hash)
    history.replaceState(null, '', '/import') // 不把職缺內容留在網址列和瀏覽紀錄
    if (!data) {
      setError('沒有收到職缺內容。請在職缺頁上點書籤小工具，或改用貼上的方式。')
      return
    }
    api.parseJob({ source: 'text', text: data.text, title: data.title, company: data.company, url: data.url })
      .then(job => navigate('/confirm', { state: { job }, replace: true }))
      .catch(err => setError(err instanceof ApiError ? err.message : '整理職缺時發生錯誤，請再試一次。'))
  }, [navigate])

  if (!error) return <p className="loading">正在整理帶入的職缺…</p>
  return (
    <section className="sheet narrow">
      <h1>無法帶入這個職缺</h1>
      <p className="lede">{error}</p>
      <Link className="btn primary" to="/?tab=text">改用貼上職缺內容</Link>
    </section>
  )
}
