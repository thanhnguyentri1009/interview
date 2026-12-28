import { useCallback, useSyncExternalStore } from 'react'

export type LangMode = 'vi' | 'en' | 'both'

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  const onStorage = () => l()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

function useStored<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const get = () => (localStorage.getItem(key) as T) ?? fallback
  const value = useSyncExternalStore(subscribe, get, get)
  const set = useCallback(
    (v: T) => {
      localStorage.setItem(key, v)
      emit()
    },
    [key],
  )
  return [value, set]
}

export const useLangMode = () => useStored<LangMode>('lang-mode', 'both')

/** UI chrome language: in "both" mode the interface stays Vietnamese. */
export const useUiLang = (): 'vi' | 'en' => (useLangMode()[0] === 'en' ? 'en' : 'vi')

const DONE_KEY = 'done-topics'

export function useDone(): [Set<string>, (key: string) => void] {
  const get = () => localStorage.getItem(DONE_KEY) ?? '[]'
  const raw = useSyncExternalStore(subscribe, get, get)
  const set = new Set<string>(JSON.parse(raw))
  const toggle = (key: string) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    localStorage.setItem(DONE_KEY, JSON.stringify([...next]))
    emit()
  }
  return [set, toggle]
}
