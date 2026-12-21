// 瀏覽器內建的語音功能：朗讀題目（SpeechSynthesis）與語音作答（SpeechRecognition）。
// 兩者都不需要金鑰；不支援的瀏覽器會自動退回純文字。
import { useCallback, useEffect, useRef, useState } from 'react'

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices()
  return voices.find(v => v.lang === 'zh-TW') ?? voices.find(v => v.lang.startsWith('zh'))
}

export function useSpeaker() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const [speaking, setSpeaking] = useState(false)
  const [mouth, setMouth] = useState(0)
  const timer = useRef<number | undefined>(undefined)

  const stop = useCallback(() => {
    if (!supported) return
    window.speechSynthesis.cancel()
    window.clearInterval(timer.current)
    setSpeaking(false)
    setMouth(0)
  }, [supported])

  const speak = useCallback((text: string) => {
    if (!supported || !text) return
    stop()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'zh-TW'
    u.rate = 1.02
    const voice = pickVoice()
    if (voice) u.voice = voice
    u.onstart = () => {
      setSpeaking(true)
      // 嘴型隨機開合；有字詞邊界事件時會再開大一點
      timer.current = window.setInterval(() => setMouth(m => (m > 0.4 ? 0.15 : 0.55 + Math.random() * 0.4)), 120)
    }
    u.onboundary = () => setMouth(1)
    u.onend = u.onerror = () => {
      window.clearInterval(timer.current)
      setSpeaking(false)
      setMouth(0)
    }
    window.speechSynthesis.speak(u)
  }, [stop, supported])

  useEffect(() => stop, [stop])
  return { supported, speaking, mouth, speak, stop }
}

interface Recognition extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null
  onerror: ((e: { error: string }) => void) | null
}

type RecognitionCtor = new () => Recognition

function recognitionCtor(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

/** 語音轉文字。onText 收到的是「這次錄音到目前為止」的完整文字。 */
export function useDictation(onText: (text: string, final: boolean) => void) {
  const supported = typeof window !== 'undefined' && !!recognitionCtor()
  const [listening, setListening] = useState(false)
  const [error, setError] = useState('')
  const rec = useRef<Recognition | null>(null)
  const callback = useRef(onText)
  callback.current = onText

  const stop = useCallback(() => rec.current?.stop(), [])

  const start = useCallback(() => {
    const Ctor = recognitionCtor()
    if (!Ctor) return
    setError('')
    const r = new Ctor()
    r.lang = 'zh-TW'
    r.continuous = true
    r.interimResults = true
    let finalText = ''
    r.onresult = e => {
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript
        if (e.results[i].isFinal) finalText += piece
        else interim += piece
      }
      callback.current(finalText + interim, !interim)
    }
    r.onerror = e => {
      if (e.error === 'not-allowed') setError('瀏覽器沒有麥克風權限。請在網址列左邊允許麥克風後再試一次。')
      else if (e.error !== 'aborted' && e.error !== 'no-speech') setError('語音辨識中斷了，可以再按一次繼續說。')
    }
    r.onend = () => setListening(false)
    rec.current = r
    r.start()
    setListening(true)
  }, [])

  useEffect(() => () => rec.current?.stop(), [])
  return { supported, listening, error, start, stop }
}
