import { useEffect, useState } from 'react'
import type { Problem } from '../lib/api'
import { ApiError } from '../lib/api'
import { BROWSER_LANGUAGES, LANGUAGES, runTests, type Language, type TestResult } from '../lib/coding/runner'
import CodeEditor from './CodeEditor'

const draftKey = (interview: string, item: number) => `gp-code:${interview}:${item}`
type Draft = { language: Language; code: Record<string, string> }

function readDraft(key: string): Draft | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') } catch { return null }
}

/** 程式題作答區：題目、編輯器、執行範例與全部測資，送出時附上通過數。 */
export default function CodingPanel({ problem, interviewId, itemId, jdoodle, sending, onSubmit }: {
  problem: Problem; interviewId: string; itemId: number; jdoodle: boolean; sending: boolean
  onSubmit: (code: string, language: Language, passed: number, total: number) => void
}) {
  const key = draftKey(interviewId, itemId)
  const languages = (Object.keys(LANGUAGES) as Language[]).filter(l => BROWSER_LANGUAGES.includes(l) || jdoodle)
  const [draft, setDraft] = useState<Draft>(() => readDraft(key) ?? { language: 'python', code: {} })
  const code = draft.code[draft.language] ?? problem.starters[draft.language] ?? ''
  const [results, setResults] = useState<TestResult[] | null>(null)
  const [scope, setScope] = useState<'examples' | 'all'>('examples')
  const [running, setRunning] = useState('')
  const [error, setError] = useState('')
  const [ranCode, setRanCode] = useState('')

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(draft)) } catch { /* 無法儲存草稿不影響作答 */ }
  }, [key, draft])

  const setCode = (v: string) => setDraft(d => ({ ...d, code: { ...d.code, [d.language]: v } }))

  async function run(which: 'examples' | 'all') {
    const tests = which === 'examples' ? problem.examples : problem.tests
    setScope(which)
    setError('')
    setResults(null)
    setRunning(draft.language === 'python' ? '準備 Python 執行環境…' : '執行中…')
    try {
      const r = await runTests(draft.language, code, tests, problem.id, done => setRunning(`執行中… ${done}/${tests.length}`))
      setResults(r)
      if (which === 'all') setRanCode(code)
      return r
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '執行失敗，請再試一次。')
      return null
    } finally {
      setRunning('')
    }
  }

  async function submit() {
    // 送出前一定用最新的程式碼跑一次全部測資
    const r = ranCode === code && scope === 'all' && results ? results : await run('all')
    if (!r) return
    onSubmit(code, draft.language, r.filter(x => x.passed).length, r.length)
    try { localStorage.removeItem(key) } catch { /* 忽略 */ }
  }

  const shown = scope === 'examples' ? problem.examples : problem.tests
  const passed = results?.filter(r => r.passed).length ?? 0

  return (
    <div className="coding">
      <section className="problem" aria-labelledby="problem-title">
        <p className="q-kind">程式題・{problem.difficulty}・{problem.tags.join('、')}</p>
        <h2 id="problem-title" className="q-text">{problem.title}</h2>
        <p className="problem-desc">{problem.description}</p>
        <dl className="io">
          <dt>輸入</dt><dd>{problem.input_format}</dd>
          <dt>輸出</dt><dd>{problem.output_format}</dd>
        </dl>
        {problem.examples.map((ex, i) => (
          <div className="example" key={i}>
            <p className="example-title">範例 {i + 1}</p>
            <div className="example-io">
              <pre aria-label="輸入">{ex.input || '（空白）'}</pre>
              <pre aria-label="輸出">{ex.output || '（空白）'}</pre>
            </div>
          </div>
        ))}
      </section>

      <section className="ide" aria-label="程式編輯器">
        <div className="ide-bar">
          <label>
            <span className="sr-only">程式語言</span>
            <select value={draft.language} onChange={e => { setDraft(d => ({ ...d, language: e.target.value as Language })); setResults(null) }}>
              {languages.map(l => <option key={l} value={l}>{LANGUAGES[l]}</option>)}
            </select>
          </label>
          <span className="ide-hint">
            {BROWSER_LANGUAGES.includes(draft.language) ? '在你的瀏覽器裡執行' : '由 JDoodle 雲端執行'}
          </span>
          <span className="spacer" />
          <button type="button" className="btn small" onClick={() => setCode(problem.starters[draft.language] ?? '')}>重設程式碼</button>
        </div>
        <CodeEditor value={code} language={draft.language} onChange={setCode} label={`${LANGUAGES[draft.language]} 程式碼`} />
        <div className="answer-bar">
          <button type="button" className="btn quiet" disabled={!!running || sending} onClick={() => run('examples')}>執行範例</button>
          <button type="button" className="btn quiet" disabled={!!running || sending} onClick={() => run('all')}>執行全部測資</button>
          <span className="spacer" />
          <button type="button" className="btn primary" disabled={!!running || sending} onClick={submit}>
            {sending ? '送出中…' : '送出程式碼'}
          </button>
        </div>
        {running && <p className="hint" role="status">{running}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {results && (
          <div className="results" role="status">
            <p className={`results-sum ${passed === results.length ? 'ok' : 'bad'}`}>
              {scope === 'examples' ? '範例' : '全部測資'}：通過 {passed}／{results.length}
            </p>
            <ol>
              {results.map((r, i) => (
                <li key={i} className={r.passed ? 'ok' : 'bad'}>
                  <span className="mark">{r.passed ? '通過' : '未通過'}</span>
                  {!r.passed && (
                    <div className="diff">
                      {(scope === 'examples' || i < problem.examples.length) ? (
                        <>
                          <pre aria-label="輸入">{shown[i].input || '（空白）'}</pre>
                          <pre aria-label="預期輸出">{shown[i].output}</pre>
                          <pre aria-label="你的輸出">{r.output || '（沒有輸出）'}</pre>
                        </>
                      ) : <p className="hint">隱藏測資，不顯示內容。</p>}
                      {r.error && <pre className="err">{r.error}</pre>}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  )
}
