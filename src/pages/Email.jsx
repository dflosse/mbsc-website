// Committee → Send email. Exec-only. Sends from noreply@mountbeautyfc.org.au (each person gets their own copy).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase, REG_SEASON, PREV_SEASON, fmtDate } from '../supabase'
import { useAuth } from '../auth'
import useSettings from '../useSettings'

const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

export default function Email() {
  const { isExec } = useAuth()
  const st = useSettings()
  const [d, setD] = useState(null)
  const [to, setTo] = useState(new Map()) // email -> { email, name, from }
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [replyTo, setReplyTo] = useState('club')
  const [q, setQ] = useState('')
  const [extra, setExtra] = useState('')
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [log, setLog] = useState([])

  const load = useCallback(async () => {
    const [p, v, pl, g, t, c, pc, fc, cc] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, is_executive'),
      supabase.from('volunteer_roles').select('profile_id, kind, team_id').eq('status', 'approved'),
      supabase.from('players').select('id, team_id').eq('season', REG_SEASON).neq('status', 'withdrawn'),
      supabase.from('player_guardians').select('player_id, profile_id'),
      supabase.from('teams').select('id, name, sort_order').eq('season', REG_SEASON).order('sort_order'),
      supabase.from('contacts').select('id, topic, name, organisation, email').order('sort'),
      supabase.from('coach_contacts').select('name, team, email').eq('season', PREV_SEASON).order('sort'),
      supabase.from('family_contacts').select('contact_name, email, players(first_name, last_name, teams(name, sort_order))').eq('season', PREV_SEASON),
      supabase.from('committee_contacts').select('name, role, email').eq('season', PREV_SEASON).order('sort'),
    ])
    setD({ profiles: p.data || [], vols: v.data || [], players: pl.data || [], guardians: g.data || [], teams: t.data || [], contacts: c.data || [], pastCoaches: pc.data || [], pastFamilies: fc.data || [], pastCommittee: cc.data || [] })
    const { data: l } = await supabase.from('email_log').select('id, sent_at, sent_by_name, subject, audience, sent_count, failed').order('sent_at', { ascending: false }).limit(20)
    setLog(l || [])
  }, [])
  useEffect(() => { if (isExec) load() }, [isExec, load])

  const people = useMemo(() => {
    if (!d) return null
    const byId = Object.fromEntries(d.profiles.filter((x) => x.email).map((x) => [x.id, { email: x.email, name: x.full_name || '' }]))
    const pick = (ids) => [...new Set(ids)].map((id) => byId[id]).filter(Boolean)
    const kind = (k) => pick(d.vols.filter((x) => x.kind === k).map((x) => x.profile_id))
    const parentsOf = (players) => pick(d.guardians.filter((g) => players.some((p) => p.id === g.player_id)).map((g) => g.profile_id))
    // Last season's families (exec-only table). One entry per email, even when a parent has several children.
    const famRows = d.pastFamilies.filter((x) => x.email && isEmail(x.email.trim()))
    const fam = (rows) => [...new Map(rows.map((x) => [x.email.trim().toLowerCase(), { email: x.email.trim(), name: x.contact_name || '', label: `${PREV_SEASON} parent of ${x.players ? x.players.first_name + ' ' + x.players.last_name : '?'}` }])).values()]
    const prevTeams = [...new Map(famRows.filter((x) => x.players?.teams).map((x) => [x.players.teams.name, x.players.teams.sort_order ?? 99])).entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n)
    return {
      groups: [
        ['Executive', pick(d.profiles.filter((x) => x.is_executive).map((x) => x.id))],
        ['Committee', kind('committee')],
        ['Coaches', kind('coach')],
        [`${PREV_SEASON} coaches`, d.pastCoaches.filter((x) => x.email && isEmail(x.email.trim())).map((x) => ({ email: x.email.trim(), name: x.name || '' }))],
        [`${PREV_SEASON} committee`, d.pastCommittee.filter((x) => x.email && isEmail(x.email.trim())).map((x) => ({ email: x.email.trim(), name: x.name || '', label: `${PREV_SEASON} committee – ${x.role || ''}` }))],
        [`${PREV_SEASON} families`, fam(famRows)],
        ['Volunteers', kind('volunteer')],
        [`All ${REG_SEASON} parents`, parentsOf(d.players)],
        ['Everyone with an account', Object.values(byId)],
      ],
      teams: d.teams.map((t) => [`${t.name} parents`, parentsOf(d.players.filter((p) => p.team_id === t.id)), [t.name + ' coaches', pick(d.vols.filter((x) => x.kind === 'coach' && x.team_id === t.id).map((x) => x.profile_id))]]),
      prevTeams: prevTeams.map((n) => [`${n} ${PREV_SEASON}`, fam(famRows.filter((x) => x.players?.teams?.name === n))]),
      pastFamilies: fam(famRows),
      contacts: d.contacts.filter((c) => c.email && isEmail(c.email.trim())).map((c) => ({ email: c.email.trim(), name: c.name || c.organisation || '', label: [c.name, c.organisation].filter(Boolean).join(' – '), topic: c.topic })),
      all: Object.values(byId),
    }
  }, [d])

  const add = (list, from) => setTo((m) => { const n = new Map(m); for (const r of list) if (!n.has(r.email.toLowerCase())) n.set(r.email.toLowerCase(), { ...r, from }); return n })
  const removeFrom = (list) => setTo((m) => { const n = new Map(m); for (const r of list) n.delete(r.email.toLowerCase()); return n })
  const allIn = (list) => list.length > 0 && list.every((r) => to.has(r.email.toLowerCase()))
  const toggle = (list, from) => (allIn(list) ? removeFrom(list) : add(list, from))

  function addTyped(e) {
    e.preventDefault()
    const found = extra.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)
    const bad = found.filter((x) => !isEmail(x))
    add(found.filter(isEmail).map((email) => ({ email, name: '' })), 'Typed')
    setExtra(bad.join(' '))
    if (bad.length) setMsg({ ok: false, text: `Not added – doesn't look like an email: ${bad.join(', ')}` })
  }

  async function send() {
    setMsg(null)
    const list = [...to.values()]
    if (!window.confirm(`Send "${subject}" to ${list.length} ${list.length === 1 ? 'person' : 'people'}? Each gets their own copy.`)) return
    setBusy(true)
    const audience = [...new Set(list.map((r) => r.from))].join(', ')
    const { data, error } = await supabase.functions.invoke('send-email', { body: { subject, body, recipients: list.map(({ email, name }) => ({ email, name })), reply_to: replyTo, audience } })
    let err = data?.error
    if (error && !err) { try { err = (await error.context.json()).error } catch { err = error.message } }
    setBusy(false)
    if (err) return setMsg({ ok: false, text: err })
    setMsg({ ok: true, text: `Sent to ${data.sent} ${data.sent === 1 ? 'person' : 'people'}.${data.failed?.length ? ` Not sent: ${data.failed.join(', ')}` : ''}` })
    setTo(new Map()); setSubject(''); setBody(''); setPreview(false); load()
  }

  if (!isExec) return <p className="muted">Sending club emails is for the executive committee.</p>
  if (!people) return <p className="muted">Loading…</p>
  const matches = q.trim().length < 2 ? [] : [...people.all, ...people.contacts, ...people.groups.find(([l]) => l === `${PREV_SEASON} coaches`)[1], ...people.groups.find(([l]) => l === `${PREV_SEASON} committee`)[1], ...people.pastFamilies].filter((r) => `${r.name} ${r.email} ${r.label || ''}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
  const list = [...to.values()]
  const first = list[0]?.name?.split(' ')[0] || 'there'

  return (
    <div className="mail">
      <div className="mail-head">
        <h2>Send an email</h2>
        <p className="muted">Sent from <b>noreply@mountbeautyfc.org.au</b>. Everyone gets their own copy, so no one sees anyone else's address. Replies go to the club Gmail unless you choose your own.</p>
      </div>

      <div className="mail-grid">
        <section className="card mail-pick">
          <h3>Who to send to</h3>
          <p className="small muted">Tap a group to add or remove everyone in it.</p>
          <div className="chips">
            {people.groups.map(([label, l]) => <button key={label} className={'chip' + (allIn(l) ? ' on' : '')} disabled={!l.length} onClick={() => toggle(l, label)}>{label}<span>{l.length}</span></button>)}
          </div>
          {people.teams.length > 0 && <>
            <h4>By team</h4>
            <div className="chips">
              {people.teams.map(([label, l, [cl, c]]) => <span key={label} className="chip-pair">
                <button className={'chip' + (allIn(l) ? ' on' : '')} disabled={!l.length} onClick={() => toggle(l, label)}>{label}<span>{l.length}</span></button>
                <button className={'chip' + (allIn(c) ? ' on' : '')} disabled={!c.length} onClick={() => toggle(c, cl)}>coaches<span>{c.length}</span></button>
              </span>)}
            </div>
          </>}
          {people.prevTeams.length > 0 && <>
            <h4>{PREV_SEASON} families by team</h4>
            <p className="small muted">Parents of last season's players. Edit them in Club admin → Contacts book → Edit {PREV_SEASON} lists.</p>
            <div className="chips">
              {people.prevTeams.map(([label, l]) => <button key={label} className={'chip' + (allIn(l) ? ' on' : '')} disabled={!l.length} onClick={() => toggle(l, label)}>{label.replace(` ${PREV_SEASON}`, '')}<span>{l.length}</span></button>)}
            </div>
          </>}
          <h4>Key contacts</h4>
          {people.contacts.length === 0 ? <p className="small muted">No key contacts with an email yet – add them under Contacts & handover.</p> : (
            <ul className="plain contact-pick">
              {people.contacts.map((c) => <li key={c.email}><label className="check"><input type="checkbox" checked={to.has(c.email.toLowerCase())} onChange={(e) => (e.target.checked ? add([c], 'Key contacts') : removeFrom([c]))} /> <span><b>{c.topic || c.label}</b>{c.label && c.topic ? <span className="muted small"> · {c.label}</span> : null}<br /><span className="small muted">{c.email}</span></span></label></li>)}
            </ul>
          )}
          <h4>Anyone else</h4>
          <input placeholder="Search people by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          {matches.length > 0 && <ul className="plain picks">{matches.map((r) => <li key={r.email}><span>{r.name || r.label || r.email}<br /><span className="small muted">{r.email}</span></span>{to.has(r.email.toLowerCase()) ? <span className="small muted">Added</span> : <button className="btn small" onClick={() => add([r], 'Chosen')}>Add</button>}</li>)}</ul>}
          <form onSubmit={addTyped} className="row add-typed"><input placeholder="Or type email addresses" value={extra} onChange={(e) => setExtra(e.target.value)} /><button className="btn small ghost">Add</button></form>
        </section>

        <section className="card form mail-compose">
          <div className="row between"><h3>To: {list.length} {list.length === 1 ? 'person' : 'people'}</h3>{list.length > 0 && <button className="link small" onClick={() => setTo(new Map())}>Clear all</button>}</div>
          {list.length > 0 && <div className="to-list">{list.slice(0, 60).map((r) => <span key={r.email} className="to-chip" title={r.email}>{r.name || r.email}<button aria-label={`Remove ${r.email}`} onClick={() => removeFrom([r])}>×</button></span>)}{list.length > 60 && <span className="small muted">+ {list.length - 60} more</span>}</div>}
          <label>Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="e.g. 2027 registrations are open" /></label>
          <label>Message<textarea rows={12} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'Hi {first_name},\n\n…'} /></label>
          <p className="small muted">Type <code>{'{first_name}'}</code> to greet each person by name. Leave a blank line between paragraphs. Web links become clickable.</p>
          <label>Replies go to<select value={replyTo} onChange={(e) => setReplyTo(e.target.value)}><option value="club">Club email ({st.club_email})</option><option value="me">My own email</option></select></label>
          {preview && body && (
            <div className="mail-preview">
              <p className="small muted">Preview for {list[0]?.name || 'the first person'}:</p>
              <b>{subject}</b>
              {body.replace(/\{first_name\}/g, first).split(/\n{2,}/).map((p, i) => <p key={i} style={{ whiteSpace: 'pre-line' }}>{p}</p>)}
              <p className="small muted">Mount Beauty Football Club · mountbeautyfc.org.au</p>
            </div>
          )}
          {msg && <p className={msg.ok ? 'ok' : 'err'}>{msg.text}</p>}
          <div className="row">
            <button className="btn" disabled={busy || !list.length || !subject.trim() || !body.trim()} onClick={send}>{busy ? 'Sending…' : `Send to ${list.length || ''} ${list.length === 1 ? 'person' : 'people'}`}</button>
            <button className="btn ghost" disabled={!body.trim()} onClick={() => setPreview(!preview)}>{preview ? 'Hide preview' : 'Preview'}</button>
          </div>
        </section>
      </div>

      <EmailLog clubLog={log} />
    </div>
  )
}

const STATUS = {
  delivered: ['good', 'Delivered ✓'], opened: ['good', 'Delivered ✓ · opened'], clicked: ['good', 'Delivered ✓ · link clicked'],
  sent: ['wait', 'Sent – delivery not confirmed yet'], queued: ['wait', 'Queued – not sent yet'], scheduled: ['wait', 'Scheduled'],
  delivery_delayed: ['wait', 'Delayed – still trying'], bounced: ['bad', 'Bounced – not delivered'], complained: ['bad', 'Delivered – marked as spam'],
  failed: ['bad', 'Failed – not sent'], canceled: ['bad', 'Cancelled – not sent'],
}
const statusOf = (e) => STATUS[e] || ['wait', e ? e.replace(/_/g, ' ') : 'Sent – delivery not confirmed yet']

// Every email the club has sent through Resend – club emails, approvals, invitations,
// sign-up confirmations and password resets – with whether delivery was confirmed.
function EmailLog({ clubLog }) {
  const [rows, setRows] = useState(null)
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [sync, setSync] = useState({ busy: false, msg: null })
  const load = useCallback(async () => {
    const { data } = await supabase.from('email_events').select('*').order('sent_at', { ascending: false }).limit(500)
    setRows(data || [])
  }, [])
  const refresh = useCallback(async () => {
    setSync({ busy: true, msg: null })
    const { data, error } = await supabase.functions.invoke('email-sync', { body: {} })
    let err = data?.error
    if (error && !err) { try { err = (await error.context.json()).error } catch { err = error.message } }
    setSync({ busy: false, msg: err ? { ok: false, text: /restricted|permission|401|403/i.test(err) ? 'Couldn\'t read the delivery list – the Resend key needs "Full access" (not "Sending access only"). ' + err : err } : { ok: true, text: `Updated ${new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` } })
    load()
  }, [load])
  useEffect(() => { load(); refresh() }, [load, refresh])
  const kinds = [...new Set((rows || []).map((r) => r.kind).filter(Boolean))].sort()
  const shown = (rows || []).filter((r) => (!kind || r.kind === kind) && (!q.trim() || `${r.to_addr} ${r.subject}`.toLowerCase().includes(q.trim().toLowerCase())))
  const unconfirmed = shown.filter((r) => statusOf(r.last_event)[0] !== 'good').length
  return (
    <section className="mail-log">
      <div className="row between"><h3>Email log – everything the club has sent</h3><button className="btn small ghost" disabled={sync.busy} onClick={refresh}>{sync.busy ? 'Checking…' : 'Check for updates'}</button></div>
      <p className="small muted">Club emails, approval emails, invitations, sign-up confirmations and password resets, with whether each one was delivered. "Delivery not confirmed yet" usually changes to Delivered within a minute or two.{sync.msg && <span className={sync.msg.ok ? '' : 'err'}> {sync.msg.text}</span>}</p>
      <div className="row log-tools">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type of email"><option value="">All types</option>{kinds.map((k) => <option key={k}>{k}</option>)}</select>
        <input placeholder="Search by email or subject" value={q} onChange={(e) => setQ(e.target.value)} />
        {rows && <span className="small muted">{shown.length} emails{unconfirmed ? ` · ${unconfirmed} not confirmed delivered` : ''}</span>}
      </div>
      {rows === null ? <p className="muted small">Loading…</p> : shown.length === 0 ? <p className="muted small">No emails yet.</p> : (
        <div className="table-wrap"><table className="stack auto-label"><thead><tr><th>Sent</th><th>To</th><th>Subject</th><th>Type</th><th>Delivery</th></tr></thead><tbody>
          {shown.map((r) => { const [c, l] = statusOf(r.last_event); return (
            <tr key={r.resend_id}><td className="nowrap">{r.sent_at ? new Date(r.sent_at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</td><td>{r.to_addr}</td><td>{r.subject}</td><td className="small">{r.kind}</td><td><span className={'pill ' + c}>{l}</span></td></tr>
          ) })}
        </tbody></table></div>
      )}
      {clubLog.length > 0 && (
        <details className="club-log"><summary>Club emails sent from this page – who sent them and to which groups ({clubLog.length})</summary>
          <div className="table-wrap"><table className="stack auto-label"><thead><tr><th>Sent</th><th>Subject</th><th>To</th><th>By</th></tr></thead><tbody>
            {clubLog.map((l) => <tr key={l.id}><td className="nowrap">{fmtDate(l.sent_at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}</td><td>{l.subject}</td><td>{l.sent_count} {l.audience ? <span className="small muted">({l.audience})</span> : null}{l.failed?.length ? <span className="pill bad">{l.failed.length} failed</span> : null}</td><td>{l.sent_by_name}</td></tr>)}
          </tbody></table></div>
        </details>
      )}
    </section>
  )
}
