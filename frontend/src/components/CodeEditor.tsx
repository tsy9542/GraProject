import { useEffect, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { Compartment, EditorState } from '@codemirror/state'
import { indentWithTab } from '@codemirror/commands'
import { StreamLanguage } from '@codemirror/language'
import { python } from '@codemirror/lang-python'
import { javascript } from '@codemirror/lang-javascript'
import { java } from '@codemirror/lang-java'
import { cpp } from '@codemirror/lang-cpp'
import { csharp } from '@codemirror/legacy-modes/mode/clike'
import { go } from '@codemirror/legacy-modes/mode/go'
import type { Language } from '../lib/coding/runner'

const modes: Record<Language, () => ReturnType<typeof python> | ReturnType<typeof StreamLanguage.define>> = {
  python: () => python(),
  javascript: () => javascript(),
  java: () => java(),
  cpp: () => cpp(),
  csharp: () => StreamLanguage.define(csharp),
  go: () => StreamLanguage.define(go),
}

const theme = EditorView.theme({
  '&': { fontSize: '14px', border: '1px solid var(--rule)', borderRadius: '6px', background: '#FBFCFE' },
  '&.cm-focused': { outline: '3px solid rgba(47, 91, 234, .2)', borderColor: 'var(--pen)' },
  '.cm-content': { fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace', minHeight: '260px' },
  '.cm-gutters': { background: '#F1F4F8', border: 'none', color: '#98A2B6' },
  '.cm-scroller': { maxHeight: '460px' },
})

/** CodeMirror 6 編輯器：Tab 縮排、括號配對、語法上色、多語言切換。 */
export default function CodeEditor({ value, language, onChange, label }: {
  value: string; language: Language; onChange: (v: string) => void; label: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const lang = useRef(new Compartment())
  const latest = useRef(onChange)
  latest.current = onChange

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup, keymap.of([indentWithTab]), theme, lang.current.of(modes[language]()),
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of(u => { if (u.docChanged) latest.current(u.state.doc.toString()) }),
        ],
      }),
    })
    return () => view.current?.destroy()
    // 只在掛載時建立一次；語言與內容變化由下面兩個 effect 處理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    view.current?.dispatch({ effects: lang.current.reconfigure(modes[language]()) })
  }, [language])

  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  return <div ref={host} className="code-editor" />
}
