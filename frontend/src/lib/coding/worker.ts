/// <reference lib="webworker" />
// 在獨立的背景執行緒裡跑使用者的程式，不碰頁面的 DOM、cookie 或登入狀態。
// 主執行緒會在逾時後直接終止這個 worker，所以無窮迴圈不會卡住網頁。

type Request = { id: number; lang: 'python' | 'javascript'; code: string; stdin: string } | { id: number; init: 'python' }
type PyodideLike = {
  globals: { set(name: string, value: unknown): void }
  runPythonAsync(code: string): Promise<unknown>
}

declare const self: DedicatedWorkerGlobalScope
const PYODIDE_URL: string = import.meta.env.VITE_PYODIDE_URL ?? 'https://cdn.jsdelivr.net/npm/pyodide@314.0.8/'
let pyodide: Promise<PyodideLike> | null = null

function loadPython() {
  pyodide ??= import(/* @vite-ignore */ `${PYODIDE_URL}pyodide.mjs`).then(m => m.loadPyodide({ indexURL: PYODIDE_URL }))
  return pyodide
}

// 執行包裝：替換標準輸入輸出，錯誤只回傳最後幾行 traceback
const PY_RUNNER = `
import sys, io, traceback
_in, _out = sys.stdin, sys.stdout
sys.stdin, sys.stdout = io.StringIO(__stdin), io.StringIO()
try:
    exec(compile(__code, "solution.py", "exec"), {"__name__": "__main__"})
    __result = (sys.stdout.getvalue(), "")
except SystemExit:
    __result = (sys.stdout.getvalue(), "")
except BaseException:
    lines = traceback.format_exc().splitlines()
    __result = (sys.stdout.getvalue(), "\\n".join(lines[-4:]))
finally:
    sys.stdin, sys.stdout = _in, _out
__result
`

async function runPython(code: string, stdin: string) {
  const py = await loadPython()
  py.globals.set('__code', code)
  py.globals.set('__stdin', stdin)
  const result = await py.runPythonAsync(PY_RUNNER) as { toJs(): [string, string]; destroy(): void }
  const [stdout, stderr] = result.toJs()
  result.destroy()
  return { stdout, stderr }
}

function runJavaScript(code: string, stdin: string) {
  const out: string[] = []
  const fmt = (args: unknown[]) => args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
  const sandboxConsole = { log: (...a: unknown[]) => out.push(fmt(a)), error: (...a: unknown[]) => out.push(fmt(a)) }
  const inputLines = stdin.replace(/\r\n/g, '\n').split('\n')
  let cursor = 0
  const readLines = () => inputLines.slice()
  const readLine = () => inputLines[cursor++] ?? ''
  try {
    // 只把 readLines、readLine、console 交給使用者程式
    new Function('readLines', 'readLine', 'console', `"use strict";\n${code}`)(readLines, readLine, sandboxConsole)
    return { stdout: out.join('\n'), stderr: '' }
  } catch (err) {
    return { stdout: out.join('\n'), stderr: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }
  }
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const msg = e.data
  try {
    if ('init' in msg) {
      await loadPython()
      self.postMessage({ id: msg.id, ready: true })
      return
    }
    const result = msg.lang === 'python' ? await runPython(msg.code, msg.stdin) : runJavaScript(msg.code, msg.stdin)
    self.postMessage({ id: msg.id, ...result })
  } catch (err) {
    self.postMessage({ id: msg.id, stdout: '', stderr: `執行環境錯誤：${err instanceof Error ? err.message : String(err)}` })
  }
}
