// Tiny translation layer. English text is the key; Spanish (Rioplatense, "vos") lives in es.ts.
// Missing translations fall back to English, so nothing ever shows a raw key.
import type { ComponentChildren } from 'preact'
import { setNumStyle } from './money'
import { ES } from './es'

export type Lang = 'en' | 'es'
export type LangPref = 'auto' | Lang

let lang: Lang = 'en'
export const getLang = () => lang
export const locale = () => (lang === 'es' ? 'es-AR' : 'en-US')

export function detectLang(): Lang {
  const prefs = (navigator.languages?.length ? navigator.languages : [navigator.language]) || []
  for (const p of prefs) {
    const base = (p || '').toLowerCase().split('-')[0]
    if (base === 'es') return 'es'
    if (base === 'en') return 'en'
  }
  return 'en'
}

export function applyLang(pref: LangPref | undefined) {
  lang = !pref || pref === 'auto' ? detectLang() : pref
  setNumStyle(lang)
  document.documentElement.lang = lang
}

const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s

/** Translate plain text. Use {name} placeholders for values. */
export function t(en: string, vars?: Record<string, string | number>): string {
  return fill(lang === 'es' ? ES[en] ?? en : en, vars)
}

/** Translate text whose placeholders are rich content (bold amounts, links...). */
export function tj(en: string, vars: Record<string, ComponentChildren>): ComponentChildren[] {
  const s = lang === 'es' ? ES[en] ?? en : en
  return s.split(/(\{\w+\})/g).map(part => {
    const m = part.match(/^\{(\w+)\}$/)
    return m && m[1] in vars ? vars[m[1]] : part
  })
}

/** "1 person" / "3 people" style plurals. */
export const plural = (n: number, one: string, many: string) => t(n === 1 ? one : many, { n })

/** Joins names: "Ana", "Ana and Bruno", "Ana, Bruno and Caro". */
export function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return names.slice(0, -1).join(', ') + t(' and ') + names[names.length - 1]
}
