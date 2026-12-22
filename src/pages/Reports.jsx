// Committee → Issues & suggestions (executive only). Sent from /report; saved in public.site_reports.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { useLive } from './EditTable'

const STATUS = [['new', 'New'], ['in_progress', 'In progress'], ['done', 'Done']]
const LIVE = ['site_reports']
const when = (t) => new Date(t).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })

export default function Reports() {
  const { isExec } = useAuth()
  const [rows, setRows] = useState(null)
  const [show, setShow] = useState('open')
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('site_reports').select('*').order('created_at', { ascending: false })
    if (error) setErr(error.message); else setRows(data || [])
  }, [])
  useEffect(() => { if (isExec) load() }, [isExec, load])
  useLive(isExec ? LIVE : [], load)
  if (!isExec) return <div className="card"><p>Visible to the executive committee only.</p></div>

  async function save(id, patch) {
    setErr('')
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
    const { error } = await supabase.from('site_reports').update(patch).eq('id', id)
    if (error) { setErr(error.message); load() }
  }
  async function remove(r) {
    if (!confirm('Delete this for good?')) return
    const { error } = await supabase.from('site_reports').delete().eq('id', r.id)
    if (error) setErr(error.message); else load()
  }
  if (!rows) return err ? <p className="err">{err}</p> : <p className="muted">Loading…</p>
  const match = (s) => (r) => s === 'all' || (s === 'open' ? r.status !== 'done' : r.status === s)
  const shown = rows.filter(match(show))
  return (
    <div className="reports">
      <div className="tabs">{[['open', 'To do'], ...STATUS, ['all', 'All']].map(([k, l]) => <button key={k} className={show === k ? 'on' : ''} onClick={() => setShow(k)}>{l} ({rows.filter(match(k)).length})</button>)}</div>
      {err && <p className="err" role="alert">{err}</p>}
      {shown.length === 0 && <div className="card"><p style={{ margin: 0 }}>{rows.length ? 'Nothing here.' : 'Nothing has been reported yet.'}</p></div>}
      {shown.map((r) => <Item key={r.id} r={r} save={save} remove={remove} />)}
    </div>
  )
}

function Item({ r, save, remove }) {
  const [notes, setNotes] = useState(r.exec_notes || '')
  useEffect(() => setNotes(r.exec_notes || ''), [r.exec_notes])
  const c = r.contact || ''
  const href = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c) ? `mailto:${c}` : /^[+\d][\d\s()-]{7,}$/.test(c) ? `tel:${c.replace(/[^\d+]/g, '')}` : null
  return (
    <section className={'card report-item ' + r.status}>
      <div className="report-top">
        <span className={'pill ' + (r.kind === 'issue' ? 'wait' : 'good')}>{r.kind === 'issue' ? 'Issue' : 'Suggestion'}</span>
        <span className="small muted">{when(r.created_at)}</span>
        <div className="seg" role="group" aria-label="Status">{STATUS.map(([k, l]) => <button key={k} className={r.status === k ? 'on' : ''} aria-pressed={r.status === k} onClick={() => r.status !== k && save(r.id, { status: k })}>{l}</button>)}</div>
      </div>
      <p className="pre report-msg">{r.message}</p>
      <dl className="mini">
        <dt>From</dt><dd>{r.name || 'No name given'}{c && <> · {href ? <a href={href}>{c}</a> : c}</>}{!r.profile_id && <span className="muted"> · not signed in</span>}</dd>
        {r.page && <><dt>Page</dt><dd>{r.page}</dd></>}
        {r.device && <><dt>Device</dt><dd>{r.device}</dd></>}
      </dl>
      <label className="small">Executive notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (r.exec_notes || '') && save(r.id, { exec_notes: notes || null })} /></label>
      <div className="report-del"><button className="link danger" onClick={() => remove(r)}>Delete</button></div>
    </section>
  )
}
