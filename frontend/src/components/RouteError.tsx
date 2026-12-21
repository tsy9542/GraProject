import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom'
import { isChunkError } from '../lib/lazyReload'

/** 取代 React Router 預設的錯誤畫面：說明發生什麼事，以及使用者可以怎麼做。 */
export default function RouteError() {
  const error = useRouteError()
  const updated = isChunkError(error)
  const notFound = isRouteErrorResponse(error) && error.status === 404
  return (
    <main id="main">
      <section className="sheet narrow" role="alert">
        <h1>{updated ? '網站剛更新了' : notFound ? '找不到這個頁面' : '畫面發生錯誤'}</h1>
        <p className="lede">
          {updated
            ? '這個分頁還在用舊版的檔案。重新整理就會載入新版，你的作答進度和程式碼草稿都還在。'
            : notFound ? '網址可能打錯了，或這場面試已經被刪除。'
            : '重新整理通常就能解決。如果一直發生，請回到首頁重新開始。'}
        </p>
        <div className="form-foot">
          <Link className="btn quiet" to="/">回到首頁</Link>
          <button className="btn primary" type="button" onClick={() => window.location.reload()}>重新整理</button>
        </div>
      </section>
    </main>
  )
}
