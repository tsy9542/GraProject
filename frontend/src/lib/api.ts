import { demoApi } from './demo'
// 與 FastAPI 溝通的型別與函式。所有錯誤都轉成可以直接顯示的中文訊息。

export type Mode = 'gemini' | 'offline'
export type Kind = 'hr' | 'concept' | 'tech' | 'coding'
export const KIND_LABEL: Record<Kind, string> = { hr: '人資題', concept: '概念題', tech: '技術題', coding: '程式題' }
export type Dimension = 'structure' | 'relevance' | 'specificity' | 'communication'

export interface Role { id: string; title: string; tags: string[]; summary: string }
export interface Meta { mode: Mode; roles: Role[]; dimensions: Record<Dimension, string>; jdoodle?: boolean }

export interface Problem {
  id: string
  title: string
  difficulty: string
  tags: string[]
  description: string
  input_format: string
  output_format: string
  examples: { input: string; output: string }[]
  tests: { input: string; output: string }[]
  starters: Record<string, string>
}

export interface Job {
  title: string
  company: string
  description: string
  categories: string[]
  tags: string[]
  source: '104' | 'greenhouse' | 'lever' | 'ashby' | 'jsonld' | 'manual' | 'role'
  url: string
}

export interface Evaluation {
  scores: Record<Dimension, number>
  strengths: string[]
  improve: string[]
  better: string
}

export interface Item {
  id: number
  kind: Kind
  question: string
  answered: boolean
  followup: string | null
  keypoints?: string[]
  answer?: string | null
  followup_q?: string | null
  followup_a?: string | null
  evaluation?: Evaluation | null
  problem?: Problem | null
  language?: string | null
  passed?: number | null
  total?: number | null
}

export interface Interview {
  id: string
  created_at: string
  status: 'active' | 'scoring' | 'done'
  mode: Mode
  job: Job
  items: Item[]
  overall?: number
  summary?: { summary: string; next_steps: string[]; degraded: boolean }
}

export interface HistoryRow {
  id: string
  created_at: string
  status: 'active' | 'scoring' | 'done'
  overall: number | null
  mode: Mode
  job: Job
}

export type ParseRequest =
  | { source: 'url'; url: string }
  | { source: 'text'; text: string; title: string; company?: string; url?: string }
  | { source: 'role'; role: string }

export interface BoardJob { title: string; url: string; location: string }
export type Phase = 'answer' | 'followup'

export class ApiError extends Error {
  status: number
  constructor(message: string, status = 0) { super(message); this.status = status }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: init.body ? { 'Content-Type': 'application/json', ...init.headers } : init.headers,
    })
  } catch {
    throw new ApiError('連不到伺服器，請確認後端服務有啟動。')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const message = typeof data?.message === 'string' ? data.message
      : Array.isArray(data?.detail) ? '輸入的資料格式不正確，請檢查後再試一次。'
      : `伺服器發生錯誤（${res.status}），請稍後再試。`
    throw new ApiError(message, res.status)
  }
  return data as T
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', body: JSON.stringify(body) })

const realApi = {
  meta: () => request<Meta>('/meta'),
  parseJob: (body: ParseRequest) => post<Job>('/jobs/parse', body),
  createInterview: (job: Job) => post<{ id: string }>('/interviews', { job }),
  interview: (id: string) => request<Interview>(`/interviews/${encodeURIComponent(id)}`),
  board: (url: string) => post<{ jobs: BoardJob[] }>('/boards', { url }),
  answer: (id: string, itemId: number, answer: string, phase: Phase, coding?: { language: string; passed: number; total: number }) =>
    post<{ followup: string | null }>(`/interviews/${encodeURIComponent(id)}/answers`, { item_id: itemId, answer, phase, ...coding }),
  run: (problemId: string, language: string, code: string) =>
    post<{ results: { passed: boolean; output: string }[] }>('/run', { problem_id: problemId, language, code }),
  finish: (id: string) => post<{ id: string; status: string }>(`/interviews/${encodeURIComponent(id)}/finish`, {}),
  history: () => request<HistoryRow[]>('/interviews'),
  remove: (id: string) =>
    request<void>(`/interviews/${encodeURIComponent(id)}`, {
      method: 'DELETE', body: '{}',
    }),
}

export const DEMO = import.meta.env.VITE_DEMO === '1'
// GitHub Pages 沒有後端，展示版改用瀏覽器內的 demoApi
export const api: typeof realApi = DEMO ? demoApi : realApi

export const DIMENSIONS: Record<Dimension, string> = {
  structure: '回答結構',
  relevance: '切中重點',
  specificity: '具體程度',
  communication: '表達清楚',
}
