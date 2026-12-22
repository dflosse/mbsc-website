import PasswordInput from '../PasswordInput'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { PW_RULE, strongPw } from './Account'

const FOR = { executive: 'the executive committee', committee: 'the committee', coach: 'a coach', volunteer: 'a volunteer', parent: 'a club family' }

// The club's own invitation token (lasts 7 days). Sits after the # so it never reaches server logs.
const inviteToken = () => new URLSearchParams(window.location.hash.slice(1)).get('invite')

// Landing page for the invitation email: pressing Accept signs the person in so they can choose a password.
// It waits for the press so that email scanners opening the link don't use it up.
export default function Welcome() {
  const { user, profile, loading, refresh } = useAuth()
  const [sp] = useSearchParams()
  const kind = FOR[sp.get('for')] ? sp.get('for') : 'volunteer'
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [token, setToken] = useState(inviteToken)
  const [expired, setExpired] = useState(false)

  async function accept() {
    setMsg(null); setBusy(true)
    const { data, error } = await supabase.functions.invoke('accept-invite', { body: { token } })
    if (data?.expired) { setBusy(false); setExpired(true); return }
    const { error: ve } = data?.token_hash ? await supabase.auth.verifyOtp({ token_hash: data.token_hash, type: 'magiclink' }) : { error: error || true }
    setBusy(false)
    if (ve) return setMsg({ ok: false, text: 'That didn\'t work. Check your internet connection and try again in a minute.' })
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    setToken(null)
  }

  if (loading) return <div className="wrap narrow"><h1>Welcome</h1><p className="muted">Checking your invitation…</p></div>
  if (token && !expired) return (
    <div className="wrap narrow">
      <h1>Welcome</h1>
      <p className="lead">You've been invited to join Mount Beauty Football Club's website as {FOR[kind]}.</p>
      <div className="card"><p>Accept your invitation, then choose a password.</p>
        {msg && <p className="err">{msg.text}</p>}
        <button className="btn" disabled={busy} onClick={accept}>{busy ? 'One moment…' : 'Accept invitation'}</button></div>
    </div>
  )
  if (!user || expired) return (
    <div className="wrap narrow">
      <h1>Welcome</h1>
      <div className="card"><p>This invitation link has expired, has already been used, or was replaced by a newer one. Invitation links last 7 days and stop working once you've chosen a password.</p>
        <p>If you already set a password, just sign in. Otherwise use "Forgot password?" on the sign-in page with the email your invitation went to, or ask the club to send a new invitation.</p>
        <Link className="btn" to="/login">Sign in</Link></div>
    </div>
  )

  async function submit(e) {
    e.preventDefault(); setMsg(null)
    if (!strongPw(pw)) return setMsg({ ok: false, text: PW_RULE })
    if (pw !== pw2) return setMsg({ ok: false, text: "The two passwords don't match." })
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) return setMsg({ ok: false, text: error.message })
    await refresh?.()
    nav(kind === 'parent' ? '/family' : '/volunteer', { replace: true })
  }

  const first = (profile?.full_name || '').split(' ')[0]
  return (
    <div className="wrap narrow">
      <h1>Welcome{first ? ', ' + first : ''}</h1>
      <p className="lead">You've been invited to join Mount Beauty Football Club's website as {FOR[kind]}.</p>
      {kind !== 'parent' && <div className="card callout"><p style={{ margin: 0 }}><b>What happens next:</b> choose a password, then add your mobile, address and Working With Children Check. The executive checks your card and connects you to the club in WWC Connect. Your access switches on once they've approved you.</p></div>}
      <form className="card" onSubmit={submit}>
        <p className="small muted">Signed in as <b>{user.email}</b></p>
        <label>Choose a password<PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
        <label>Type it again<PasswordInput autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} required /></label>
        <p className="small muted">{PW_RULE}</p>
        {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save password and continue'}</button>
      </form>
    </div>
  )
}
