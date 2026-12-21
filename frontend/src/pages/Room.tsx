import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import Avatar from '../components/Avatar'
import type { Language } from '../lib/coding/runner'
import { lazyWithReload } from '../lib/lazyReload'
import { api, ApiError, KIND_LABEL, type Interview } from '../lib/api'
import { useDictation, useSpeaker } from '../lib/speech'

// 程式編輯器較大，只有輪到程式題時才載入
const CodingPanel = lazyWithReload(() => import('../components/CodingPanel'))

const VOICE_KEY = 'gp-voice'

function readVoicePref() {
  try { return localStorage.getItem(VOICE_KEY) !== 'off' } catch { return true }
}

// 還沒送出的回答先存在這個瀏覽器，重新整理或不小心關掉分頁都不會不見
const draftKey = (id: string, itemId: number, phase: string) => `gp-draft:${id}:${itemId}:${phase}`
function readDraft(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}
function writeDraft(key: string, value: string) {
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key) } catch { /* 無法儲存不影響作答 */ }
}

function clock(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function Room() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [interview, setInterview] = useState<Interview | null>(null)
  const [loadError, setLoadError] = useState('')
  // 網站更新而自動重新整理時，直接接續作答，不用再按一次開始
  const [started, setStarted] = useState(() => { try { return !!sessionStorage.getItem('gp-chunk-reload') } catch { return false } })
  const [answer, setAnswer] = useState('')
  const [sending, setSending] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [error, setError] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [voiceOn, setVoiceOn] = useState(readVoicePref)
  const [jdoodle, setJdoodle] = useState(false)
  const speaker = useSpeaker()
  const base = useRef('')
  const box = useRef<HTMLTextAreaElement>(null)
  const dictation = useDictation((text) => setAnswer((base.current ? base.current + ' ' : '') + text))

  useEffect(() => { api.meta().then(m => setJdoodle(!!m.jdoodle)).catch(() => {}) }, [])

  useEffect(() => {
    api.interview(id).then(data => {
      if (data.status === 'done') navigate(`/interviews/${id}/report`, { replace: true })
      else {
        setInterview(data)
        if (data.status === 'scoring') { setStarted(true); setFinishing(true) }
      }
    }).catch(err => setLoadError(err instanceof ApiError ? err.message : '載入失敗。'))
  }, [id, navigate])

  const index = interview ? interview.items.findIndex(it => !it.answered || it.followup) : -1
  const current = index >= 0 ? interview!.items[index] : null
  const coding = current?.kind === 'coding' && current.problem ? current.problem : null
  const prompt = current ? (coding ? `程式題：${coding.title}。請閱讀題目後寫出解法。` : current.followup ?? current.question) : ''
  const phase = current?.followup ? 'followup' : 'answer'
  const key = current ? draftKey(id, current.id, phase) : ''

  // 換題時載入這題的草稿
  useEffect(() => { if (key) setAnswer(readDraft(key)) }, [key])
  useEffect(() => { if (key) writeDraft(key, answer) }, [key, answer])

  // 評分中（例如另一個分頁已經交卷）：每兩秒確認一次是否完成
  useEffect(() => {
    if (!finishing || interview?.status !== 'scoring') return
    const t = window.setInterval(async () => {
      const data = await api.interview(id).catch(() => null)
      if (data?.status === 'done') navigate(`/interviews/${id}/report`)
      if (data?.status === 'active') { setFinishing(false); setInterview(data) }
    }, 2000)
    return () => window.clearInterval(t)
  }, [finishing, interview?.status, id, navigate])

  const finish = useCallback(async () => {
    speaker.stop()
    setFinishing(true)
    try {
      await api.finish(id)
      navigate(`/interviews/${id}/report`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        // 另一個請求正在評分，改成等待結果
        setInterview(i => (i ? { ...i, status: 'scoring' } : i))
        return
      }
      setError(err instanceof ApiError ? err.message : '評分失敗，請再按一次。')
    }
  }, [id, navigate, speaker])

  // 換題時：朗讀題目、計時歸零、游標移到作答區
  useEffect(() => {
    if (!started || !prompt) return
    setSeconds(0)
    if (voiceOn) speaker.speak(prompt)
    box.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, started])

  useEffect(() => {
    if (!started || !current || finishing) return
    const t = window.setInterval(() => setSeconds(s => s + 1), 1000)
    return () => window.clearInterval(t)
  }, [started, current, finishing])

  useEffect(() => {
    if (started && interview?.status === 'active' && index === -1 && !finishing && !error) finish()
  }, [started, interview, index, finishing, error, finish])

  function toggleVoice(on: boolean) {
    setVoiceOn(on)
    try { localStorage.setItem(VOICE_KEY, on ? 'on' : 'off') } catch { /* 無法儲存偏好不影響練習 */ }
    if (!on) speaker.stop()
  }

  function toggleMic() {
    if (dictation.listening) return dictation.stop()
    speaker.stop()
    base.current = answer.trim()
    dictation.start()
  }

  async function send(text: string, codingResult?: { language: Language; passed: number; total: number }) {
    if (!interview || !current) return
    dictation.stop()
    speaker.stop()
    setSending(true)
    setError('')
    try {
      const { followup } = await api.answer(id, current.id, text, phase, codingResult)
      writeDraft(key, '')
      const items = interview.items.map(it => it.id !== current.id ? it
        : phase === 'followup' ? { ...it, followup: null } : { ...it, answered: true, followup })
      setInterview({ ...interview, items })
      setAnswer('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '送出失敗，請再試一次。')
    } finally {
      setSending(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!answer.trim()) { setError('還沒有輸入回答。不想回答可以按「略過這題」。'); return }
    send(answer.trim())
  }

  if (loadError) return <section className="sheet narrow"><h1>{loadError}</h1><Link className="btn primary" to="/">回到首頁</Link></section>
  if (!interview) return <p className="loading">載入面試中…</p>

  const total = interview.items.length
  const job = interview.job

  return (
    <div className={`room${coding ? ' coding-mode' : ''}`}>
      <aside className="interviewer" aria-label="面試官">
        <Avatar mouth={speaker.mouth} listening={dictation.listening} />
        <p className="iv-name">面試官</p>
        <p className="iv-role">{job.title}{job.company && `｜${job.company}`}</p>
        <div className="voice-controls">
          <button className="btn small" type="button" onClick={() => speaker.speak(prompt)} disabled={!speaker.supported || !prompt}>再念一次</button>
          <label className="switch">
            <input type="checkbox" checked={voiceOn} onChange={e => toggleVoice(e.target.checked)} disabled={!speaker.supported} />
            朗讀題目
          </label>
        </div>
        {!speaker.supported && <p className="voice-note">這個瀏覽器不支援語音朗讀，題目會以文字顯示。</p>}
      </aside>

      <section className="stage">
        <ol className="progress" aria-label={`面試進度，第 ${Math.min(index + 1, total)} 題，共 ${total} 題`}>
          {interview.items.map((it, i) => (
            <li key={it.id} className={i < index || index === -1 ? 'done' : i === index ? 'now' : ''} aria-current={i === index ? 'step' : undefined}>
              <span className="sr-only">{KIND_LABEL[it.kind]} {i + 1}</span>
            </li>
          ))}
        </ol>

        {!started ? (
          <div className="ready">
            <h1>準備好就開始吧</h1>
            <p>共 {total} 題：依序是人資題、概念題、技術題，最後一題是手寫程式題。每題建議回答一到兩分鐘，回答太簡短時面試官會追問。</p>
            <p className="hint">按下開始後，面試官會念出題目。用說的回答需要允許瀏覽器使用麥克風。</p>
            <button className="btn primary" type="button" onClick={() => setStarted(true)}>開始面試</button>
          </div>
        ) : finishing || !current ? (
          <div className="finishing" role="status">
            <div className="pen" aria-hidden="true" />
            <p>面試官正在填寫評核表…</p>
            {error && <><p className="error" role="alert">{error}</p><button className="btn primary" onClick={() => { setError(''); finish() }}>重新評分</button></>}
          </div>
        ) : coding ? (
          <>
            <Suspense fallback={<p className="loading">載入程式編輯器…</p>}>
              <CodingPanel key={current.id} problem={coding} interviewId={id} itemId={current.id} jdoodle={jdoodle} sending={sending}
                onSubmit={(code, language, passed, total) => send(code, { language, passed, total })} />
            </Suspense>
            <div className="answer-bar">
              <span className="spacer" />
              <button className="btn quiet" type="button" disabled={sending} onClick={() => send('', { language: 'python', passed: 0, total: coding.tests.length })}>略過這題</button>
            </div>
            {error && <p className="error" role="alert">{error}</p>}
          </>
        ) : (
          <>
            <div className="bubble" aria-live="polite">
              <p className="q-kind">第 {index + 1} 題・{KIND_LABEL[current.kind]}{current.followup && '・追問'}</p>
              {current.followup ? (
                <>
                  <p className="q-prev">原題：{current.question}</p>
                  <p className="q-text">{current.followup}</p>
                </>
              ) : <p className="q-text">{current.question}</p>}
            </div>

            <form className="answer" onSubmit={submit}>
              <label htmlFor="answer-box" className="sr-only">你的回答</label>
              <textarea id="answer-box" ref={box} rows={7} maxLength={4000} value={answer}
                onChange={e => setAnswer(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e) }}
                placeholder={dictation.supported ? '在這裡輸入回答，或按下「用說的回答」。' : '在這裡輸入回答。'} />
              <div className="answer-bar">
                {dictation.supported && (
                  <button className={`btn mic${dictation.listening ? ' on' : ''}`} type="button" aria-pressed={dictation.listening} onClick={toggleMic}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                    <span>{dictation.listening ? '停止錄音' : '用說的回答'}</span>
                  </button>
                )}
                <span className={`timer${seconds > 150 ? ' over' : ''}`} aria-label={`已作答 ${clock(seconds)}`}>{clock(seconds)}</span>
                <span className="spacer" />
                <button className="btn quiet" type="button" disabled={sending} onClick={() => send('')}>略過這題</button>
                <button className="btn primary" type="submit" disabled={sending}>{sending ? '送出中…' : '送出回答'}</button>
              </div>
              {(error || dictation.error) && <p className="error" role="alert">{error || dictation.error}</p>}
            </form>
          </>
        )}
      </section>
    </div>
  )
}
