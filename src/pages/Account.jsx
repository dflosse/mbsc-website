import PasswordInput from '../PasswordInput'
import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useAuth } from '../auth'
import { Link } from 'react-router-dom'

export default function Account() {
  const { profile, refresh, user, twoFactorOn } = useAuth()
  const [form, setForm] = useState({ full_name: '', phone: '', address: '' })
  const [msg, setMsg] = useState('')
  useEffect(() => { if (profile) setForm({ full_name: profile.full_name || '', phone: profile.phone || '', address: profile.address || '' }) }, [profile])
  async function save(e) {
    e.preventDefault()
    const { error } = await supabase.from('profiles').update(form).eq('id', user.id)
    setMsg(error ? error.message : 'Saved.'); refresh()
  }
  return (
    <div className="wrap narrow">
      <h1>My account</h1>
      <form className="card form" onSubmit={save}>
        <label>Name<input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></label>
        <label>Mobile<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" /></label>
        <label>Home address<input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
        <ChangePassword />
        {twoFactorOn && <p className="small"><Link to="/security">Two-factor sign-in settings</Link></p>}
        <p className="muted small">Username (email): {profile?.email} · Access: {profile?.role}{profile?.is_executive ? ' · executive committee' : ''}</p>
        <button className="btn">Save</button> {msg && <span className="ok">{msg}</span>}
      </form>
      <EmailSettings />
    </div>
  )
}

// What this person wants emailed to them. Each tick saves straight away (table notification_prefs).
const FORUM_OPTS = [
  ['forum_replies', 'Replies to my threads and replies', 'When someone replies in a forum thread you started or replied in.'],
  ['forum_mentions', 'When someone @mentions me', 'When someone tags you by name in the forum.'],
  ['forum_new_threads', 'Every new forum thread', 'A new thread in any channel you can see (Club news, General, your team, Coaches…).'],
  ['forum_all', 'Everything in the forum', 'Every new thread and every reply you can see. Busy – best for the committee.'],
]
const EXEC_OPTS = [
  ['exec_interest', 'New expressions of interest', 'Someone registers interest in coaching or joining the committee.'],
  ['exec_applications', 'New coach, committee and volunteer applications', 'Someone applies for a role (ready to start) and needs sign-off.'],
  ['exec_registrations', 'New player registrations', 'A family registers a child.'],
  ['exec_reports', 'New website issues and suggestions', 'Someone uses "Report an issue" on the website.'],
]
export function EmailSettings() {
  const { user, isExec, profile } = useAuth()
  const [p, setP] = useState(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!user) return
    supabase.from('notification_prefs').select('*').eq('profile_id', user.id).maybeSingle().then(({ data }) => setP(data || {}))
  }, [user])
  useEffect(() => { if (p && location.hash === '#email') document.getElementById('email')?.scrollIntoView({ behavior: 'smooth' }) }, [p])
  async function set(k, v) {
    const next = { ...p, [k]: v }
    setP(next); setMsg('')
    const row = { profile_id: user.id }
    for (const [key] of [...FORUM_OPTS, ...EXEC_OPTS]) row[key] = !!next[key]
    const { error } = await supabase.from('notification_prefs').upsert(row)
    setMsg(error ? error.message : 'Saved.')
  }
  if (!p) return null
  const box = ([k, l, d]) => <label key={k} className="check"><input type="checkbox" checked={!!p[k]} onChange={(e) => set(k, e.target.checked)} /><span><b>{l}</b><br /><span className="small muted">{d}</span></span></label>
  return (
    <section className="card form email-settings" id="email">
      <h2 style={{ marginTop: 0 }}>Email notifications</h2>
      <p className="small muted">Choose what the club emails you about. Emails come from noreply@mountbeautyfc.org.au to {profile?.email}. Everything is off until you tick it. Important club messages (approvals, invites, password resets) always come through.</p>
      <h3>Club forum</h3>
      {FORUM_OPTS.map(box)}
      {isExec && <><h3>Executive alerts</h3>{EXEC_OPTS.map(box)}</>}
      {msg && <p className={msg === 'Saved.' ? 'ok small' : 'err'}>{msg}</p>}
    </section>
  )
}

export const PW_RULE = 'At least 10 characters, with an uppercase letter, a lowercase letter and a number.'
export const strongPw = (p) => p.length >= 10 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p)

function ChangePassword() {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  async function save() {
    if (!strongPw(pw)) return setMsg(PW_RULE)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setMsg(error ? error.message : 'Password updated.'); setPw('')
  }
  return <label>New password (optional)<div className="row"><PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /><button type="button" className="btn small ghost" onClick={save}>Set password</button></div>{msg && <span className="small">{msg}</span>}</label>
}
