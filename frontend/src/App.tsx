import { createBrowserRouter, Link, RouterProvider } from 'react-router-dom'
import Layout from './components/Layout'
import RouteError from './components/RouteError'
import Confirm from './pages/Confirm'
import History from './pages/History'
import Import from './pages/Import'
import Home from './pages/Home'
import Report from './pages/Report'
import Room from './pages/Room'

function NotFound() {
  return (
    <section className="sheet narrow">
      <h1>找不到這個頁面</h1>
      <p className="lede">網址可能打錯了，或這場面試已經被刪除。</p>
      <Link className="btn primary" to="/">回到首頁</Link>
    </section>
  )
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/confirm', element: <Confirm /> },
      { path: '/import', element: <Import /> },
      { path: '/interviews/:id', element: <Room /> },
      { path: '/interviews/:id/report', element: <Report /> },
      { path: '/history', element: <History /> },
      { path: '*', element: <NotFound /> },
    ],
  },
], { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' })

export default function App() {
  return <RouterProvider router={router} />
}
