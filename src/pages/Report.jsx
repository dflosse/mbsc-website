import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import useSettings from '../useSettings'
import { deviceSummary } from '../track'
import { pageName } from './Stats'

// Strip under the header on every page except the form itself. Remembers the page it was pressed on.
// Kept away from the bottom corners: Netlify puts its own badge there on the live site.
export function ReportStrip() {
  const { pathname } = useLocation()
  if (pathname === '/report') return null
  return (
    <Link to="/report" state={{ from: pathname }} className="report-strip">
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3h14v10.5H9L5 17v-3.5H3z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><path d="M10 5.6v3.2M10 10.4v1.2" stroke="currentColor" strokeWidth="2" /></svg>
      <span><span className="rs-more">Something not working, or got an idea? </span><b>Report an issue or suggestion</b></span>
    </Link>
  )
}

// Works signed in or not: someone who can't sign in is the person most likely to need it.
export default function Report() {
  const { user, profile } = useAuth()
  const st = useSettings()
  const from = useLocation().state?.from
  const blank = { kind: 'issue', message: '', page: from ? pageName(from) : '', name: '', contact: '', website: '' }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const done = useRef(null)
  useEffect(() => { window.scrollTo(0, 0) }, [sent])
  useEffect(() => { if (sent) done.current?.focus() }, [sent])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const issue = f.kind === 'issue'

  async function submit(e) {
    e.preventDefault(); setErr('')
    if (f.message.trim().length < 3) return setErr('Please tell us a bit more.')
    setBusy(true)
    const { error } = await supabase.rpc('send_report', {
      p_kind: f.kind, p_message: f.message, p_page: f.page, p_name: f.name, p_contact: f.contact, p_device: deviceSummary(), p_website: f.website,
    })
    setBusy(false)
    // P0001 = a message written for the person (see send_report); anything else is a fault or no connection.
    if (error) return setErr(error.code === 'P0001' ? error.message : 'That didn\'t send. Check your internet connection and try again.')
    setSent(true)
  }

  if (sent) return (
    <div className="wrap narrow">
      <h1 ref={done} tabIndex={-1} className="report-done">Thanks, we've got it</h1>
      <div className="card">
        <p>Your {issue ? 'report' : 'suggestion'} has gone to the club's executive.{user || f.contact.trim() ? ' We\'ll get in touch if we need to know more.' : ''}</p>
        <div className="row">
          <Link className="btn" to={from || '/'}>{from ? 'Back to where I was' : 'Back home'}</Link>
          <button className="btn ghost" onClick={() => { setF(blank); setSent(false) }}>Send another</button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="wrap narrow">
      <h1>Report an issue or suggestion</h1>
      <p className="lead">Something not working, or got an idea for the website? Tell us here, no matter how small.</p>
      <form className="card form report-form" onSubmit={submit}>
        <fieldset className="report-kind">
          <legend>What is it?</legend>
          {[['issue', 'An issue', 'Something\'s broken or confusing'], ['suggestion', 'A suggestion', 'An idea to make it better']].map(([k, l, d]) => (
            <label key={k} className={f.kind === k ? 'on' : ''}><input type="radio" name="kind" value={k} checked={f.kind === k} onChange={set('kind')} /><span><b>{l}</b><span className="small">{d}</span></span></label>
          ))}
        </fieldset>
        <label>{issue ? 'What happened?' : 'What\'s your idea?'}
          <textarea rows={5} maxLength={4000} required value={f.message} onChange={set('message')} placeholder={issue ? 'What you pressed, and what you saw' : ''} /></label>
        <label>Which page? <span className="muted">(optional)</span><input value={f.page} maxLength={200} onChange={set('page')} /></label>
        {user
          ? <p className="small muted">Sending as {profile?.full_name || user.email}.</p>
          : <div className="report-who">
              <label>Your name <span className="muted">(optional)</span><input value={f.name} maxLength={120} onChange={set('name')} autoComplete="name" /></label>
              <label>Email or mobile <span className="muted">(optional)</span><input value={f.contact} maxLength={200} onChange={set('contact')} autoComplete="email" /></label>
            </div>}
        <label className="report-trap" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label>
        <p className="small muted">Only the executive can read this. Please leave out children's names and medical details. We also note the type of phone or computer you're using.</p>
        {err && <p className="err" role="alert">{err} You can also email <a href={`mailto:${st.club_email}`}>{st.club_email}</a>.</p>}
        <button className="btn" disabled={busy}>{busy ? 'Sending…' : issue ? 'Send report' : 'Send suggestion'}</button>
      </form>
      <p className="small muted">This form is for the website. For a child safety concern, contact an executive committee member or Football Victoria straight away. If a child is in immediate danger, call 000.</p>
    </div>
  )
}
