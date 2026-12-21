import { NavLink, Outlet } from 'react-router-dom'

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
      <main id="main"><Outlet /></main>
    </>
  )
}
