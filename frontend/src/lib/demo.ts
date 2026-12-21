// GitHub Pages 展示版：沒有後端時，在瀏覽器裡跑完整的面試流程。
// 題庫與離線評分規則和 api/app 的 Python 版一致；紀錄存在這個瀏覽器的 localStorage。
// 讀取職缺網址需要 Rust 爬蟲，展示版會提示改用貼上或書籤帶入。
import bank from '../../../api/app/data/questions.json'
import coding from '../../../api/app/data/coding.json'
import type { BoardJob, Dimension, Evaluation, HistoryRow, Interview, Item, Job, Meta, ParseRequest, Phase } from './api'
import { ApiError, DIMENSIONS } from './api'

const STORE = 'gp-demo-interviews'
type StoredItem = Item & { keypoints: string[]; problem_id?: string }
type Stored = Omit<Interview, 'items'> & { items: StoredItem[] }

function load(): Record<string, Stored> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') } catch { return {} }
}
function save(all: Record<string, Stored>) {
  try { localStorage.setItem(STORE, JSON.stringify(all)) } catch { throw new ApiError('瀏覽器無法儲存練習紀錄，請確認沒有封鎖網站資料。') }
}
const wait = () => new Promise(r => setTimeout(r, 250))
const shuffle = <T,>(a: T[]) => a.map(v => [Math.random(), v] as const).sort((x, y) => x[0] - y[0]).map(x => x[1])

// ---------------------------------------------------------------- 技能標籤（對應 jobs.py）

const aliases = bank.aliases as Record<string, string>
const vocab = new Set([...bank.tech.flatMap(q => q.tags), ...bank.concept.flatMap(q => q.tags), ...bank.roles.flatMap(r => r.tags)].filter(t => t !== '通用'))
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function normalizeTags(values: string[]) {
  const out: string[] = []
  for (const v of values) for (const part of v.split(/[,，、/；;\n]+/)) {
    const t0 = part.replace(/\s+/g, ' ').trim().toLowerCase()
    const t = aliases[t0] ?? t0
    if (t && t.length <= 40 && !out.includes(t)) out.push(t)
  }
  return out.slice(0, 30)
}

function extractTags(text: string) {
  const lower = text.toLowerCase()
  const found: string[] = []
  for (const term of [...vocab, ...Object.keys(aliases)].sort((a, b) => b.length - a.length)) {
    // eslint-disable-next-line no-control-regex
    const hit = /^[\x00-\x7f]+$/.test(term)
      ? new RegExp(`(?<![a-z0-9+#.])${escapeRe(term)}(?![a-z0-9+#])`).test(lower)
      : lower.includes(term)
    if (hit) found.push(aliases[term] ?? term)
  }
  return normalizeTags(found)
}

// ---------------------------------------------------------------- 離線評分（對應 ai.py OfflineInterviewer）

const STAR: Record<string, string[]> = {
  situation: ['當時', '那時', '那次', '之前在', '在一次', '專案中', '實習時', '情境', '背景'],
  action: ['我負責', '我先', '我決定', '我主動', '我做', '接著', '然後', '於是', '我用', '我寫'],
  result: ['結果', '最後', '最終', '因此', '成功', '提升', '減少', '降低', '縮短', '學到', '成效'],
}
const EXAMPLES = ['例如', '比如', '舉例', '像是', '實際上', '曾經']
const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n)))
const bigrams = (s: string) => { const t = s.replace(/\s+/g, '').toLowerCase(); const g = new Set<string>(); for (let i = 0; i < t.length - 1; i++) g.add(t.slice(i, i + 2)); return g }

function followUp(answer: string): string | null {
  const t = answer.trim()
  if (t.length < 30) return '可以再多說一點嗎？請舉一個你實際遇過的例子。'
  if (!EXAMPLES.some(m => t.includes(m)) && !/\d/.test(t) && t.length < 120) return '這個回答有點抽象。能不能分享一次具體的經驗，當時你做了什麼、結果如何？'
  return null
}

function evaluateCoding(item: StoredItem): Evaluation {
  const code = item.answer ?? '', total = item.total ?? 0, passed = item.passed ?? 0, ratio = total ? passed / total : 0
  const lines = code.split('\n').filter(l => l.trim())
  const comments = lines.filter(l => /^\s*(#|\/\/|\/\*|\*)/.test(l)).length
  const defines = /\b(def|function|class|public|static|func)\b|=>/.test(code)
  const scores = (lines.length === 0 ? { structure: 1, relevance: 1, specificity: 1, communication: 1 } : {
    structure: 2 + (defines ? 1 : 0) + (lines.length >= 3 && lines.length <= 80 ? 1 : 0) + (comments ? 1 : 0),
    relevance: 1 + Math.round(4 * ratio),
    specificity: total && passed === total ? 5 : 1 + Math.round(3 * ratio),
    communication: 3 + (comments ? 1 : 0) + (defines ? 1 : 0),
  }) as Record<Dimension, number>
  for (const d of Object.keys(scores) as Dimension[]) scores[d] = clamp(scores[d])
  const strengths: string[] = [], improve: string[] = []
  if (total && passed === total) strengths.push(`通過全部 ${total} 筆測資，包含邊界情況。`)
  else if (passed) strengths.push(`通過 ${passed}／${total} 筆測資，主要邏輯方向正確。`)
  if (defines) strengths.push('有把邏輯拆成函式，結構清楚。')
  if (total && passed < total) improve.push('還有測資沒通過，檢查空輸入、只有一個元素、負數等邊界情況。')
  if (!comments && lines.length) improve.push('關鍵步驟加一兩行註解，面試時也要能口頭說明思路。')
  improve.push('說明你的解法時間與空間複雜度，並想想是否有更好的做法。')
  if (!strengths.length) strengths.push('有嘗試寫出解法，這是好的開始。')
  return { scores, strengths: strengths.slice(0, 3), improve: improve.slice(0, 3), better: item.keypoints.length ? `解題重點：${item.keypoints.join('、')}` : '' }
}

function evaluateOne(item: StoredItem): Evaluation {
  if (item.kind === 'coding') return evaluateCoding(item)
  const answer = [item.answer, item.followup_a].filter(Boolean).join(' ').trim()
  const len = answer.replace(/\s+/g, '').length
  const star = Object.keys(STAR).filter(k => STAR[k].some(w => answer.includes(w)))
  const grams = bigrams(answer)
  const hits = item.keypoints.filter(p => { const g = bigrams(p); let n = 0; g.forEach(x => { if (grams.has(x)) n++ }); return g.size > 0 && n / g.size >= 0.5 })
  const nums = /\d/.test(answer), example = EXAMPLES.some(m => answer.includes(m))
  const scores = (len === 0 ? { structure: 1, relevance: 1, specificity: 1, communication: 1 } : {
    structure: 1 + star.length + (len >= 120 ? 1 : 0),
    relevance: item.keypoints.length ? 1 + Math.round(4 * hits.length / item.keypoints.length) : 3,
    specificity: 1 + (nums ? 2 : 0) + (example ? 1 : 0) + (len >= 200 ? 1 : 0),
    communication: len < 40 ? 2 : len <= 700 && len >= 80 ? 5 : len > 700 ? 4 : 3,
  }) as Record<Dimension, number>
  for (const d of Object.keys(scores) as Dimension[]) scores[d] = clamp(scores[d])
  const strengths: string[] = [], improve: string[] = []
  if (hits.length) strengths.push(`有提到「${hits.slice(0, 3).join('」「')}」這些重點。`)
  if (star.length >= 2) strengths.push('回答有交代情境、你的行動和結果，脈絡清楚。')
  if (nums) strengths.push('用了數字佐證，可信度更高。')
  const missed = item.keypoints.filter(p => !hits.includes(p))
  if (missed.length) improve.push(`可以補充：${missed.slice(0, 3).join('、')}。`)
  if (!star.includes('result') && item.kind === 'hr') improve.push('最後記得講結果，以及你從這件事學到什麼。')
  if (!nums && !example) improve.push('加入一個具體例子或數字，例如花了多久、改善了多少。')
  if (len < 40) improve.push('回答太短，面試官很難判斷你的程度，建議講到一分鐘左右。')
  if (!strengths.length) strengths.push('有試著回答，這是好的開始。')
  return { scores, strengths: strengths.slice(0, 3), improve: improve.slice(0, 3), better: item.keypoints.length ? `建議架構：${item.keypoints.join(' → ')}` : '' }
}

// ---------------------------------------------------------------- 對外介面（與 api 相同）

function problemFor(id?: string) {
  const p = coding.problems.find(x => x.id === id)
  return p ? { ...p, starters: coding.starters as Record<string, string> } : null
}

function publicView(iv: Stored): Interview {
  const done = iv.status === 'done'
  return {
    ...iv,
    items: iv.items.map(it => ({
      id: it.id, kind: it.kind, question: it.question, answered: it.answer != null,
      followup: it.followup_q && it.followup_a == null ? it.followup_q : null,
      ...(it.kind === 'coding' ? { problem: problemFor(it.problem_id) } : {}),
      ...(done ? { keypoints: it.keypoints, answer: it.answer, followup_q: it.followup_q, followup_a: it.followup_a, evaluation: it.evaluation,
        language: it.language, passed: it.passed, total: it.total } : {}),
    })),
  }
}

function get(id: string) {
  const iv = load()[id]
  if (!iv) throw new ApiError('找不到這場面試。', 404)
  return iv
}

export const demoApi = {
  async meta(): Promise<Meta> {
    return { mode: 'offline', roles: bank.roles, dimensions: DIMENSIONS }
  },
  async parseJob(body: ParseRequest): Promise<Job> {
    await wait()
    if (body.source === 'url') throw new ApiError('展示版沒有連接爬蟲服務，無法讀取網址。請改用「貼上職缺內容」或書籤小工具帶入。')
    if (body.source === 'role') {
      const r = bank.roles.find(x => x.id === body.role)
      if (!r) throw new ApiError('找不到這個職位範本，請重新選擇。')
      return { title: r.title, company: '', description: r.summary, categories: [], tags: [...r.tags], source: 'role', url: '' }
    }
    const text = body.text.trim().slice(0, 6000)
    if (text.length < 20 && !body.title) throw new ApiError('職缺內容太短了。請貼上完整的工作內容與條件，或改選一個職位範本。')
    return { title: body.title.trim().slice(0, 80) || '自訂職缺', company: (body.company ?? '').trim().slice(0, 80), description: text,
      categories: [], tags: extractTags(`${body.title}\n${text}`), source: 'manual', url: /^https?:\/\//.test(body.url ?? '') ? body.url! : '' }
  },
  async board(): Promise<{ jobs: BoardJob[] }> {
    throw new ApiError('展示版沒有連接爬蟲服務，無法列出公司職缺。請下載完整版或改用貼上職缺內容。')
  },
  async createInterview(job: Job): Promise<{ id: string }> {
    await wait()
    const hr = shuffle(bank.hr).slice(0, 3).map(q => ({ kind: 'hr' as const, question: q.q, keypoints: q.keypoints }))
    if (job.company && hr.length) hr[2] = { kind: 'hr', question: `你為什麼想加入${job.company}？你對我們有哪些了解？`, keypoints: ['對公司產品的認識', '與自身經歷的連結', '想貢獻的地方'] }
    const wanted = new Set(normalizeTags(job.tags))
    const taken = new Set(hr.map(q => q.question))
    const pick = (pool: { q: string; tags: string[]; keypoints: string[] }[], n: number) => {
      const matched = shuffle(pool).map(q => [q.tags.filter(t => wanted.has(t)).length, q] as const)
        .filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).map(x => x[1])
      const out = []
      for (const q of [...matched, ...shuffle(pool.filter(q => q.tags.includes('通用'))), ...shuffle(pool)]) {
        if (out.length >= n) break
        if (!taken.has(q.q)) { taken.add(q.q); out.push({ question: q.q, keypoints: q.keypoints }) }
      }
      return out
    }
    const concept = pick(bank.concept, 2).map(q => ({ kind: 'concept' as const, ...q }))
    const tech = pick(bank.tech, 2).map(q => ({ kind: 'tech' as const, ...q }))
    const problem = coding.problems[Math.floor(Math.random() * coding.problems.length)]
    const code = [{ kind: 'coding' as const, question: problem.title, keypoints: problem.keypoints, problem_id: problem.id }]
    const id = crypto.randomUUID().slice(0, 12)
    const all = load()
    all[id] = { id, created_at: new Date().toLocaleString('sv-SE').slice(0, 16), status: 'active', mode: 'offline', job: { ...job, tags: [...wanted] },
      items: [...hr, ...concept, ...tech, ...code].map((q, i) => ({ id: i + 1, ...q, answered: false, followup: null, answer: null, followup_q: null, followup_a: null, evaluation: null })) }
    save(all)
    return { id }
  },
  async interview(id: string): Promise<Interview> {
    return publicView(get(id))
  },
  async run(): Promise<{ results: { passed: boolean; output: string }[] }> {
    throw new ApiError('展示版只能在瀏覽器執行 Python 和 JavaScript。其他語言需要完整版並設定 JDoodle。')
  },
  async answer(id: string, itemId: number, answer: string, phase: Phase, result?: { language: string; passed: number; total: number }): Promise<{ followup: string | null }> {
    await wait()
    const all = load(), iv = all[id]
    if (!iv) throw new ApiError('找不到這場面試。', 404)
    if (iv.status !== 'active') throw new ApiError('這場面試已經交卷了。', 409)
    const it = iv.items.find(x => x.id === itemId)
    if (!it) throw new ApiError('找不到這一題。', 404)
    if (it.kind === 'coding') {
      if (it.answer == null) {
        const max = problemFor(it.problem_id)?.tests.length ?? 0
        it.answer = answer.slice(0, 20000)
        it.language = result?.language ?? null
        it.total = Math.min(result?.total ?? 0, max)
        it.passed = Math.min(result?.passed ?? 0, it.total)
        save(all)
      }
      return { followup: null }
    }
    const text = answer.trim().slice(0, 4000)
    if (phase === 'answer' && it.answer == null) {
      it.answer = text
      it.followup_q = text ? followUp(text) : null
    } else if (phase === 'followup' && it.followup_q && it.followup_a == null) {
      it.followup_a = text
    }
    save(all)
    return { followup: phase === 'answer' && it.followup_a == null ? it.followup_q ?? null : null }
  },
  async finish(id: string): Promise<{ id: string; status: string }> {
    await wait()
    const all = load(), iv = all[id]
    if (!iv) throw new ApiError('找不到這場面試。', 404)
    if (iv.status !== 'done') {
      iv.items.forEach(it => { it.evaluation = evaluateOne(it) })
      const scores = iv.items.flatMap(it => Object.values(it.evaluation!.scores))
      iv.overall = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length * 20)
      const dims = Object.keys(DIMENSIONS) as Dimension[]
      const weakest = dims.reduce((w, d) => (iv.items.reduce((s, it) => s + it.evaluation!.scores[d], 0) < iv.items.reduce((s, it) => s + it.evaluation!.scores[w], 0) ? d : w), dims[0])
      const tips: Record<Dimension, string> = {
        structure: '練習用 STAR（情境、任務、行動、結果）的順序回答行為題。',
        relevance: '回答前先想清楚題目在考什麼，把關鍵概念講在前面。',
        specificity: '每個回答至少準備一個真實案例，最好帶上數字。',
        communication: '控制在一到兩分鐘，先講結論再補細節。',
      }
      iv.summary = { summary: `整體表現 ${iv.overall} 分。最需要加強的是「${DIMENSIONS[weakest]}」。`, next_steps: [tips[weakest]], degraded: false }
      iv.status = 'done'
      save(all)
    }
    return { id, status: 'done' }
  },
  async history(): Promise<HistoryRow[]> {
    return Object.values(load()).sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(({ id, created_at, status, overall, mode, job }) => ({ id, created_at, status, overall: overall ?? null, mode, job }))
  },
  async remove(id: string): Promise<void> {
    const all = load()
    delete all[id]
    save(all)
  },
}
