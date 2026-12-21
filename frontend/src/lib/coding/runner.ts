// 程式題執行器：Python / JavaScript 在瀏覽器的 Web Worker 裡跑；其他語言交給後端的 JDoodle。
import { api, ApiError } from '../api'

export type Language = 'python' | 'javascript' | 'java' | 'cpp' | 'csharp' | 'go'
export const LANGUAGES: Record<Language, string> = {
  python: 'Python', javascript: 'JavaScript', java: 'Java', cpp: 'C++', csharp: 'C#', go: 'Go',
}
export const BROWSER_LANGUAGES: Language[] = ['python', 'javascript']

export interface TestCase { input: string; output: string }
export interface TestResult { passed: boolean; output: string; error?: string; timedOut?: boolean }

const TIMEOUT_MS = 6000
const LOAD_TIMEOUT_MS = 60000

export function normalize(text: string) {
  return text.replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '').split('\n').map(l => l.trimEnd()).join('\n')
}

type Pending = { resolve: (v: { stdout: string; stderr: string; ready?: boolean }) => void }

class BrowserRunner {
  private worker: Worker | null = null
  private seq = 0
  private pending = new Map<number, Pending>()

  private spawn() {
    if (this.worker) return this.worker
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    // worker 檔案載入失敗（例如網站剛更新、舊檔名已不存在）時，不要讓測資一直等到逾時
    w.onerror = () => {
      this.worker = null
      this.pending.forEach(p => p.resolve({ stdout: '', stderr: '執行環境載入失敗。網站可能剛更新，請重新整理頁面後再試。' }))
      this.pending.clear()
    }
    w.onmessage = e => {
      const p = this.pending.get(e.data.id)
      if (p) { this.pending.delete(e.data.id); p.resolve(e.data) }
    }
    this.worker = w
    return w
  }

  /** 逾時就終止 worker：Python 的無窮迴圈無法從裡面中斷，只能整個重建。 */
  private kill() {
    this.worker?.terminate()
    this.worker = null
    this.pending.forEach(p => p.resolve({ stdout: '', stderr: '執行逾時' }))
    this.pending.clear()
  }

  private call(message: object, timeout: number) {
    const worker = this.spawn()
    const id = ++this.seq
    return new Promise<{ stdout: string; stderr: string; timedOut?: boolean }>(resolve => {
      const timer = window.setTimeout(() => { this.kill(); resolve({ stdout: '', stderr: '', timedOut: true }) }, timeout)
      this.pending.set(id, { resolve: v => { window.clearTimeout(timer); resolve(v) } })
      worker.postMessage({ id, ...message })
    })
  }

  /** Python 第一次執行要下載約 10 MB 的 Pyodide，先載入再開始計時。 */
  async prepare(lang: Language) {
    if (lang !== 'python') return
    const r = await this.call({ init: 'python' }, LOAD_TIMEOUT_MS)
    if (r.timedOut || r.stderr) throw new ApiError('Python 執行環境載入失敗，請檢查網路後再試一次。')
  }

  async run(lang: Language, code: string, stdin: string) {
    return this.call({ lang, code, stdin }, TIMEOUT_MS)
  }
}

const browser = new BrowserRunner()

export async function runTests(
  lang: Language, code: string, tests: TestCase[], problemId: string, onProgress?: (done: number) => void,
): Promise<TestResult[]> {
  if (!BROWSER_LANGUAGES.includes(lang)) {
    const { results } = await api.run(problemId, lang, code)
    return results.map(r => ({ passed: r.passed, output: r.output }))
  }
  await browser.prepare(lang)
  const results: TestResult[] = []
  for (const t of tests) {
    const r = await browser.run(lang, code, t.input)
    results.push(r.timedOut
      ? { passed: false, output: '', timedOut: true, error: `超過 ${TIMEOUT_MS / 1000} 秒，可能有無窮迴圈或解法太慢。` }
      : { passed: !r.stderr && normalize(r.stdout) === normalize(t.output), output: r.stdout, error: r.stderr || undefined })
    onProgress?.(results.length)
  }
  return results
}
