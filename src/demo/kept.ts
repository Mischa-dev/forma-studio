import { useEffect, useState } from 'react'

// When this tab last said that work lives only here, or saved a copy elsewhere.
// A reminder that never returns is forgotten, and one that never leaves is ignored.
const key = 'forma:demo:quiet'
const minutes = 60000
const until = () => {
  try {
    return Number(sessionStorage.getItem(key)) || 0
  } catch {
    return 0
  }
}
function quiet(time: number) {
  try {
    sessionStorage.setItem(key, String(Date.now() + time))
  } catch {}
  window.dispatchEvent(new Event(key))
}
export const understood = () => quiet(20 * minutes)
export const copySaved = () => quiet(60 * minutes)

export function useReminder() {
  const [due, set] = useState(() => until() <= Date.now())
  useEffect(() => {
    let timer = 0
    const check = () => {
      clearTimeout(timer)
      const left = until() - Date.now()
      set(left <= 0)
      if (left > 0) timer = window.setTimeout(check, left + 50)
    }
    check()
    window.addEventListener(key, check)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(key, check)
    }
  }, [])
  return due
}
