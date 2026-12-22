// Committee → Website stats (executive only). Everything comes from public.site_stats(), which reads
// public.site_visits – one row per page view, recorded by src/track.js.
import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase, fmtDate } from '../supabase'
import { useAuth } from '../auth'

// Validated chart colours (dataviz validator, light surface): views and visitors.
const C_VIEWS = '#1f8a5b'
const C_VISITORS = '#d9711f'
const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, '12 months'], [0, 'All time']]
const ROLE = { public: 'Not signed in', family: 'Family', parent: 'Family', coach: 'Coach', volunteer: 'Volunteer', committee: 'Committee', executive: 'Executive', admin: 'Executive' }
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const PAGE_NAMES = { '/': 'Home', '/committee': 'Committee home', '/coach': 'Coaches', '/family': 'My family', '/board': 'Forum', '/galas': 'Gala days', '/teams': 'Teams', '/about': 'About us', '/login': 'Sign in / register', '/start': 'Getting started', '/volunteer': 'Apply to volunteer', '/account': 'Account', '/privacy': 'Privacy', '/football-victoria': 'Football Victoria', '/welcome': 'Welcome (invite)', '/report': 'Report an issue', '/security': 'Two-factor sign-in', '/reset-password': 'Reset password' }
export const pageName = (p) => PAGE_NAMES[p] || (p.startsWith('/committee/') ? 'Committee → ' + p.split('/')[2] : p.startsWith('/board/') ? 'Forum thread' : p)
const n = (x) => (x ?? 0).toLocaleString('en-AU')
const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago` }

export default function Stats() {
  const { isExec, user } = useAuth()
  const [days, setDays] = useState(30)
  const [noMe, setNoMe] = useState(false)
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    setErr('')
    const { data, error } = await supabase.rpc('site_stats', { p_days: days, p_exclude: noMe ? user?.id : null })
    if (error) setErr(error.message); else setD(data)
  }, [days, noMe, user])
  useEffect(() => { if (isExec) load() }, [isExec, load])
  if (!isExec) return <p className="muted">Website stats are for the executive committee.</p>
  if (err) return <p className="err">{err}</p>
  if (!d) return <p className="muted">Loading…</p>
  const t = d.totals || {}
  return (
    <div className="site-stats">
      <div className="ss-filters">
        <div className="ss-range" role="group" aria-label="Date range">{RANGES.map(([v, l]) => <button key={v} className={days === v ? 'on' : ''} onClick={() => setDays(v)}>{l}</button>)}</div>
        <div className="ss-opts">
          <label className="ss-check"><input type="checkbox" checked={noMe} onChange={(e) => setNoMe(e.target.checked)} /><span>Leave me out</span></label>
          <button className="btn small ghost" onClick={load}>Refresh</button>
        </div>
      </div>
      <p className="muted small ss-note">Counting since {d.tracking_since ? fmtDate(d.tracking_since.slice(0, 10)) : 'today'} – the site only started recording visits on 30 Nov 2026. A <b>visitor</b> is one browser on one device; a <b>visit</b> is a run of pages with no gap longer than 30 minutes. "Leave me out" hides your account and every browser you've signed in on.</p>

      <div className="stat-tiles">
        <Tile l="Page views" v={n(t.views)} />
        <Tile l="Unique visitors" v={n(t.visitors)} s={`${n(t.new_visitors)} new · ${n(t.returning)} came back on another day`} />
        <Tile l="Visits" v={n(t.sessions)} s={`${t.avg_pages ?? 0} pages per visit${t.avg_minutes ? ` · ${t.avg_minutes} min` : ''}`} />
        <Tile l="Signed-in people" v={n(t.people)} s={`${n(t.signed_in_views)} of ${n(t.views)} views signed in`} />
      </div>

      <section className="card"><h3>Views and visitors per day</h3><Daily rows={d.daily || []} /></section>

      <div className="stats-grid">
        <section className="card"><h3>Most-viewed pages</h3><Bars rows={(d.pages || []).map((p) => ({ k: pageName(p.path), v: p.views, sub: `${p.visitors} visitor${p.visitors === 1 ? '' : 's'}`, title: p.path }))} empty="No page views yet." /></section>
        <section className="card"><h3>Who's using it</h3><Bars rows={(d.roles || []).map((r) => ({ k: ROLE[r.k] || r.k, v: r.views, sub: `${r.visitors} visitor${r.visitors === 1 ? '' : 's'}` }))} unit="views" empty="No visits yet." />
          <h4>Accounts</h4><p className="small">{n(d.accounts?.total)} site accounts · {n(d.accounts?.new)} new in this period · {n(d.accounts?.signed_in)} signed in during it · {n(d.accounts?.never)} invited but never signed in</p></section>
        <section className="card"><h3>Time of day</h3><Columns rows={(d.hours || []).map((h) => ({ k: h.h, label: h.h % 6 === 0 ? (h.h === 0 ? '12am' : h.h === 12 ? '12pm' : h.h < 12 ? `${h.h}am` : `${h.h - 12}pm`) : '', tip: `${h.h}:00–${h.h}:59`, v: h.views }))} /></section>
        <section className="card"><h3>Day of the week</h3><Columns rows={(d.weekdays || []).map((w) => ({ k: w.d, label: DAYS[w.d - 1], tip: DAYS[w.d - 1], v: w.views }))} /></section>
        <section className="card"><h3>Devices</h3><Bars rows={(d.devices || []).map((r) => ({ k: r.k[0].toUpperCase() + r.k.slice(1), v: r.visitors }))} unit="visitors" />
          <p className="small muted">{n(d.installed)} visitor{d.installed === 1 ? '' : 's'} using the site added to their home screen.</p></section>
        <section className="card"><h3>Phone / computer system</h3><Bars rows={(d.os || []).map((r) => ({ k: r.k, v: r.visitors }))} unit="visitors" />
          <h4>Browser</h4><Bars rows={(d.browsers || []).map((r) => ({ k: r.k, v: r.visitors }))} unit="visitors" /></section>
        <section className="card"><h3>How people arrive</h3><Bars rows={(d.referrers || []).map((r) => ({ k: r.k, v: r.views }))} unit="views" empty="No visits yet." />
          <p className="small muted">"Direct" means they typed the address, used a bookmark or home-screen icon, or tapped a link in an app that hides where it came from (most email and WhatsApp links).</p></section>
        <section className="card"><h3>Other activity in this period</h3>
          <dl className="stat-list"><dt>Forum posts</dt><dd>{n(d.activity?.forum_posts)}</dd><dt>Club emails sent (people)</dt><dd>{n(d.activity?.emails_sent)}</dd><dt>Player registrations</dt><dd>{n(d.activity?.registrations)}</dd><dt>Changes in the Change log</dt><dd>{n(d.activity?.changes)}</dd></dl></section>
      </div>

      <section className="card"><h3>Signed-in people</h3>
        {(d.people || []).length === 0 ? <p className="small muted">No signed-in visits in this period.</p> : (
          <>
            <div className="table-wrap ss-wide"><table><thead><tr><th>Person</th><th>Access</th><th className="num">Page views</th><th className="num">Days used</th><th>Most-used page</th><th>Last seen</th></tr></thead>
              <tbody>{d.people.map((p) => <tr key={p.name + p.last}><td>{p.name}</td><td>{ROLE[p.role] || p.role}</td><td className="num">{n(p.views)}</td><td className="num">{p.days}</td><td>{pageName(p.top)}</td><td className="nowrap">{ago(p.last)}</td></tr>)}</tbody></table></div>
            <ul className="ss-list ss-narrow">{d.people.map((p) => <li key={p.name + p.last}><div className="ss-li-top"><b>{p.name}</b><span className="muted small">{ago(p.last)}</span></div><div className="small muted">{ROLE[p.role] || p.role} · {n(p.views)} views · {p.days} day{p.days === 1 ? '' : 's'} · mostly {pageName(p.top)}</div></li>)}</ul>
          </>
        )}
      </section>

      <section className="card"><h3>Latest page views</h3>
        {(d.recent || []).length === 0 ? <p className="small muted">Nothing yet – views appear here within seconds.</p> : (
          <>
            <div className="table-wrap ss-wide"><table><thead><tr><th>When</th><th>Who</th><th>Page</th><th>Device</th></tr></thead>
              <tbody>{d.recent.map((r, i) => <tr key={i}><td className="nowrap">{ago(r.at)}</td><td>{r.who}{r.role && r.role !== 'public' ? <span className="muted small"> · {ROLE[r.role] || r.role}</span> : null}</td><td title={r.path}>{pageName(r.path)}</td><td>{r.device}</td></tr>)}</tbody></table></div>
            <ul className="ss-list ss-narrow">{d.recent.map((r, i) => <li key={i}><div className="ss-li-top"><b>{pageName(r.path)}</b><span className="muted small">{ago(r.at)}</span></div><div className="small muted">{r.who}{r.role && r.role !== 'public' ? ` · ${ROLE[r.role] || r.role}` : ''} · {r.device}</div></li>)}</ul>
          </>
        )}
      </section>
      <p className="small muted">Visit records are kept for 13 months, then deleted. Only the executive can see this page.</p>
    </div>
  )
}

function Tile({ l, v, s }) {
  return <div className="stat-tile"><div className="small muted">{l}</div><div className="stat-num">{v}</div>{s && <div className="small muted">{s}</div>}</div>
}

// Horizontal bars: one hue, value labels in text colour.
function Bars({ rows, unit = 'views', empty = 'Nothing yet.' }) {
  if (!rows.length) return <p className="small muted">{empty}</p>
  const max = Math.max(1, ...rows.map((r) => r.v))
  return (
    <ul className="hbars">{rows.map((r) => (
      <li key={r.k} title={`${r.title || r.k}: ${n(r.v)} ${unit}${r.sub ? ` · ${r.sub}` : ''}`}>
        <span className="hb-label">{r.k}</span>
        <span className="hb-track"><span className="hb-bar" style={{ width: `${(r.v / max) * 100}%`, background: C_VIEWS }} /></span>
        <span className="hb-val">{n(r.v)}{r.sub ? <span className="muted"> · {r.sub}</span> : null}</span>
      </li>))}
    </ul>
  )
}

// Vertical columns (hour of day, weekday) with a hover read-out.
function Columns({ rows }) {
  const [hov, setHov] = useState(null)
  const max = Math.max(1, ...rows.map((r) => r.v))
  const h = hov != null ? rows.find((r) => r.k === hov) : null
  return (
    <div>
      <div className="cols" onMouseLeave={() => setHov(null)}>
        {rows.map((r) => (
          <button type="button" key={r.k} className={'col' + (hov === r.k ? ' on' : '')} onMouseEnter={() => setHov(r.k)} onFocus={() => setHov(r.k)} onClick={() => setHov(r.k)} aria-label={`${r.tip}: ${r.v} views`}>
            <span className="col-bar" style={{ height: `${(r.v / max) * 100}%`, background: C_VIEWS }} />
            <span className="col-lab">{r.label}</span>
          </button>
        ))}
      </div>
      <p className="small muted readout">{h ? `${h.tip}: ${n(h.v)} views` : 'Hover or tap a column for the number.'}</p>
    </div>
  )
}

// Daily chart: columns = page views, line = unique visitors, one shared count axis.
function Daily({ rows }) {
  const [hov, setHov] = useState(null)
  const box = useRef(null)
  const [W, setW] = useState(720)
  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.round(e.contentRect.width))))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  if (!rows.length) return <p className="small muted">No visits yet.</p>
  const H = W < 500 ? 190 : 230, L = 30, B = 22, T = 10
  const max = Math.max(4, ...rows.map((r) => r.views))
  const step = Math.pow(10, Math.floor(Math.log10(max)))
  const top = Math.ceil(max / step) * step
  const ticks = [0, top / 2, top]
  const cw = (W - L) / rows.length
  const x = (i) => L + i * cw + cw / 2
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const bw = Math.max(2, Math.min(18, cw - 2))
  const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r.visitors)}`).join(' ')
  const every = Math.ceil(rows.length / (W < 500 ? 4 : 8))
  const hr = hov != null ? rows[hov] : null
  return (
    <div ref={box}>
      <div className="legend small"><span><i style={{ background: C_VIEWS }} /> Page views</span><span><i className="ln" style={{ background: C_VISITORS }} /> Unique visitors</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="daily" role="img" aria-label="Page views and unique visitors per day" onMouseLeave={() => setHov(null)}>
        {ticks.map((tk) => <g key={tk}><line x1={L} x2={W} y1={y(tk)} y2={y(tk)} className="grid" /><text x={L - 6} y={y(tk) + 4} textAnchor="end" className="axis">{tk}</text></g>)}
        {rows.map((r, i) => <rect key={r.d} x={x(i) - bw / 2} y={y(r.views)} width={bw} height={Math.max(0, y(0) - y(r.views))} rx={Math.min(4, bw / 2)} fill={C_VIEWS} opacity={hov == null || hov === i ? 1 : 0.45} />)}
        <path d={line} fill="none" stroke={C_VISITORS} strokeWidth="2" />
        {rows.map((r, i) => (rows.length <= 45 || hov === i) && <circle key={r.d} cx={x(i)} cy={y(r.visitors)} r={hov === i ? 5 : 3} fill={C_VISITORS} stroke="#fff" strokeWidth="2" />)}
        {rows.map((r, i) => i % every === 0 && <text key={r.d} x={x(i)} y={H - 6} textAnchor="middle" className="axis">{fmtDate(r.d, { day: 'numeric', month: 'short' })}</text>)}
        {hov != null && <line x1={x(hov)} x2={x(hov)} y1={T} y2={y(0)} className="cross" />}
        {rows.map((r, i) => <rect key={'h' + r.d} x={L + i * cw} y={0} width={cw} height={H} fill="transparent" onMouseEnter={() => setHov(i)} onClick={() => setHov(i)} />)}
      </svg>
      <p className="small muted readout">{hr ? `${fmtDate(hr.d)}: ${n(hr.views)} page views · ${n(hr.visitors)} unique visitors` : 'Hover or tap a day for its numbers.'}</p>
      <details className="small"><summary>Show as a table</summary>
        <div className="table-wrap"><table><thead><tr><th>Day</th><th className="num">Page views</th><th className="num">Unique visitors</th></tr></thead>
          <tbody>{rows.slice().reverse().map((r) => <tr key={r.d}><td>{fmtDate(r.d)}</td><td className="num">{r.views}</td><td className="num">{r.visitors}</td></tr>)}</tbody></table></div>
      </details>
    </div>
  )
}
