import { NavLink, Outlet } from 'react-router-dom'
import { DEMO } from '../lib/api'

export default function Layout() {
  return (
    <>
      <a className="skip" href="#main">跳到主要內容</a>
      <header className="topbar">
        <NavLink className="brand" to="/">
          <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" /><path d="M9 11h14M9 16h14M9 21h8" /></svg>
          <span>面試練習室</span>
        </NavLink>
        <nav aria-label="主要導覽">
          <NavLink to="/" end>開始練習</NavLink>
          <NavLink to="/history">練習紀錄</NavLink>
        </nav>
      </header>
      {DEMO && (
        <p className="demo-bar">
          這是 GitHub Pages 上的展示版：在瀏覽器裡用內建題庫與規則評分，紀錄只存在這台裝置。讀取職缺網址與 Gemini 評分需要
          <a href="https://github.com/tsy9542/GraProject#本機開發" target="_blank" rel="noopener noreferrer">完整版</a>。
        </p>
      )}
      <main id="main"><Outlet /></main>
    </>
  )
}
