// Records one page view per route change (Committee → Website stats reads them).
// Who the person is comes from their login on the server, never from here.
import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from './supabase'

const rid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36))
function store(kind, key, make) {
  try {
    const s = kind === 'local' ? localStorage : sessionStorage
    let v = s.getItem(key)
    if (!v) { v = make(); s.setItem(key, v) }
    return v
  } catch { return make() }
}
// A visit (session) ends after 30 minutes with no page views.
function sessionId() {
  try {
    const now = Date.now()
    const last = Number(sessionStorage.getItem('mbfc_seen') || 0)
    let id = sessionStorage.getItem('mbfc_session')
    if (!id || now - last > 30 * 60 * 1000) { id = rid(); sessionStorage.setItem('mbfc_session', id) }
    sessionStorage.setItem('mbfc_seen', String(now))
    return id
  } catch { return rid() }
}
function device() {
  const ua = navigator.userAgent || ''
  const w = window.innerWidth
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet'
  if (/Mobi|iPhone|Android/i.test(ua) || w < 600) return 'mobile'
  return 'desktop'
}
function browser() {
  const ua = navigator.userAgent || ''
  if (/Edg\//.test(ua)) return 'Edge'
  if (/CriOS|Chrome\//.test(ua) && !/OPR\//.test(ua)) return 'Chrome'
  if (/FxiOS|Firefox\//.test(ua)) return 'Firefox'
  if (/FBAN|FBAV|Instagram/.test(ua)) return 'Facebook/Instagram app'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Other'
}
function os() {
  const ua = navigator.userAgent || ''
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iOS'
  if (/Android/.test(ua)) return 'Android'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Mac OS X/.test(ua)) return 'Mac'
  if (/Linux/.test(ua)) return 'Linux'
  return 'Other'
}
// Where they came from: another site's name, or a tracked club link (e.g. ?role=coach in the coaching email).
function referrer(first, search) {
  const q = new URLSearchParams(search)
  if (q.get('role')) return `Club link (?role=${q.get('role')})`
  if (q.get('utm_source')) return `Link: ${q.get('utm_source')}`
  if (!first) return null
  try {
    const h = new URL(document.referrer).hostname.replace(/^www\./, '')
    if (!h || h === location.hostname.replace(/^www\./, '')) return null
    if (/google\./.test(h)) return 'Google'
    if (/facebook\.|fb\.|messenger/.test(h)) return 'Facebook'
    if (/mail\.|outlook|gmail/.test(h)) return 'Email'
    return h
  } catch { return null }
}

// Sent with "Report an issue", so a problem can be traced to the kind of device.
export const deviceSummary = () => `${os()} · ${browser()} · ${window.innerWidth} × ${window.innerHeight}`

let lastPath = null
let firstView = true
export function useTrackVisits() {
  const loc = useLocation()
  useEffect(() => {
    if (import.meta.env.VITE_DEMO || !/mountbeautyfc\.org\.au$/.test(location.hostname)) return
    if (loc.pathname === lastPath) return
    lastPath = loc.pathname
    const installed = (() => { try { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true } catch { return false } })()
    const args = {
      p_visitor: store('local', 'mbfc_visitor', rid), p_session: sessionId(), p_path: loc.pathname,
      p_referrer: referrer(firstView, loc.search), p_device: device(), p_browser: browser(), p_os: os(),
      p_screen: Math.round(window.screen?.width || window.innerWidth), p_installed: installed,
    }
    firstView = false
    supabase.rpc('track_visit', args).then(() => {}, () => {})
  }, [loc.pathname, loc.search])
}
