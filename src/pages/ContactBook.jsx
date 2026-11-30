// Committee → Contacts book. One place to find anyone the club deals with.
// People come from public.contact_book() (accounts, applications, committee roles, last season's coaches,
// committee and families, the WWCC register) and are merged so each person shows once with all their roles.
// Club contacts (Shire, FV, suppliers) are the `contacts` table. The executive also edits last season's lists here.
import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase, REG_SEASON, PREV_SEASON } from '../supabase'
import { useAuth } from '../auth'
import EditTable from './EditTable'

const norm = (s) => (s || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
const KIND_LABEL = { committee: 'Committee', coach: 'Coaches', volunteer: 'Volunteers', family: 'Families', club: 'Club contacts' }
const telHref = (p) => 'tel:' + (p || '').replace(/[^\d+]/g, '')

// Merge rows for the same person: same email, or same name (ignoring case, spaces and bracketed nicknames).
function merge(rows) {
  const people = []
  const byEmail = new Map(), byName = new Map()
  for (const r of rows) {
    const e = (r.email || '').trim().toLowerCase(), n = norm(r.name)
    if (!e && !n) continue
    let p = (e && byEmail.get(e)) || (n && byName.get(n))
    if (!p) { p = { name: r.name, emails: [], phones: [], tags: [], kinds: new Set(), account: false }; people.push(p) }
    if (r.has_account && r.name) p.name = r.name
    if (e && !p.emails.some((x) => x.toLowerCase() === e)) p.emails.push(r.email.trim())
    const ph = (r.phone || '').replace(/\s+/g, ' ').trim()
    if (ph && !p.phones.some((x) => x.replace(/\D/g, '') === ph.replace(/\D/g, ''))) p.phones.push(ph)
    if (r.tag && !p.tags.includes(r.tag)) p.tags.push(r.tag)
    if (r.kind === 'wwcc') p.wwcc = true
    else if (r.kind === 'role') p.kinds.add('committee')
    else if (r.kind) p.kinds.add(r.kind)
    if (r.has_account) p.account = true
    if (e) byEmail.set(e, p)
    if (n) byName.set(n, p)
  }
  // A person only seen on the WWCC register still belongs somewhere.
  for (const p of people) if (!p.kinds.size) p.kinds.add(p.tags.some((t) => /coach/i.test(t)) ? 'coach' : 'committee')
  return people.sort((a, b) => a.name.localeCompare(b.name))
}

export default function ContactBook() {
  const { isExec } = useAuth()
  // The open tab is kept in the address (#people, #club, #lists) so links can point straight at it.
  const fromHash = () => { const h = location.hash.replace(/^#/, ''); return ['people', 'club', 'lists'].includes(h) ? h : 'people' }
  const [tab, setTab] = useState(fromHash)
  useEffect(() => { const f = () => setTab(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const go = (t) => { if (!location.hash.startsWith('#/')) history.replaceState(null, '', '#' + t); setTab(t) }
  const tabs = [['people', 'People'], ['club', 'Club contacts'], ...(isExec ? [['lists', `Edit ${PREV_SEASON} lists`]] : [])]
  return (
    <div className="book">
      <div className="tabs book-tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => go(k)}>{l}</button>)}</div>
      {tab === 'club' ? <ClubContacts /> : tab === 'lists' && isExec ? <Lists /> : <People />}
    </div>
  )
}

function People() {
  const { isExec } = useAuth()
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [copied, setCopied] = useState('')
  useEffect(() => {
    supabase.rpc('contact_book', { p_season: REG_SEASON }).then(({ data, error }) => { if (error) setErr(error.message); else setRows(data || []) })
  }, [])
  const people = useMemo(() => (rows ? merge(rows) : []), [rows])
  const kinds = ['committee', 'coach', 'volunteer', ...(isExec ? ['family'] : [])].filter((k) => people.some((p) => p.kinds.has(k)))
  const shown = people.filter((p) => (kind === 'all' || p.kinds.has(kind)) && (!q || [p.name, ...p.emails, ...p.phones, ...p.tags].join(' ').toLowerCase().includes(q.toLowerCase())))
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setCopied('Copy failed – select and copy instead') }
    setTimeout(() => setCopied(''), 2500)
  }
  if (err) return <p className="err">{err}</p>
  if (!rows) return <p className="muted">Loading…</p>
  const emails = [...new Set(shown.flatMap((p) => p.emails.slice(0, 1)))]
  return (
    <>
      <p className="muted small">Everyone who helps run the club, in one list – each person once, with all their roles. {isExec ? 'As executive you also see families and WWCC status.' : 'Families are only shown to the executive.'} Details come from accounts, applications, Committee roles, the WWCC register and last season's lists; change a detail in one place and it updates everywhere.</p>
      <div className="book-tools">
        <input className="search" type="search" placeholder="Search names, roles, teams, emails, phones" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search contacts" />
        <div className="chips" role="group" aria-label="Show">
          <button className={'chip' + (kind === 'all' ? ' on' : '')} onClick={() => setKind('all')}>Everyone<span>{people.length}</span></button>
          {kinds.map((k) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{KIND_LABEL[k]}<span>{people.filter((p) => p.kinds.has(k)).length}</span></button>)}
        </div>
      </div>
      <div className="book-bar small">
        <span className="muted">{shown.length} {shown.length === 1 ? 'person' : 'people'}</span>
        {emails.length > 0 && <button className="btn small ghost" onClick={() => copy(emails.join(', '), `${emails.length} emails copied`)}>Copy {emails.length} email{emails.length === 1 ? '' : 's'}</button>}
        {copied && <span className="ok">{copied}</span>}
      </div>
      {shown.length === 0 ? <p className="muted">No one matches.</p> : (
        <ul className="book-list">
          {shown.map((p) => (
            <li key={p.name + p.emails[0]} className="book-card">
              <div className="book-head">
                <b>{p.name}</b>
                <span className="book-badges">{p.account && <span className="tag">Account</span>}{isExec && p.wwcc && <span className="tag">WWCC</span>}</span>
              </div>
              <div className="book-tags">{p.tags.map((t) => <span key={t} className="pill">{t}</span>)}</div>
              <div className="book-contact">
                {p.emails.map((e) => <a key={e} href={'mailto:' + e}>{e}</a>)}
                {p.phones.map((ph) => <a key={ph} href={telHref(ph)}>{ph}</a>)}
                {!p.emails.length && !p.phones.length && <span className="muted">No contact details yet</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function ClubContacts() {
  return (
    <>
      <p className="muted small">Bookings, the Shire, Football Victoria, suppliers and sponsors. Anyone on the committee can add or change these. Account passwords never go here – keep them in a password manager.</p>
      <EditTable table="contacts" order={[['sort'], ['topic']]} search={['topic', 'name', 'organisation', 'notes']} defaults={{ topic: 'New contact' }}
        cols={[{ key: 'topic', label: 'For', width: 140 }, { key: 'name', label: 'Name', width: 120 }, { key: 'organisation', label: 'Organisation', width: 170 }, { key: 'phone', label: 'Phone', width: 110 }, { key: 'email', label: 'Email', width: 190 }, { key: 'notes', label: 'Notes', type: 'textarea', width: 240 }, { key: 'sort', label: 'Order', type: 'number', width: 50 }]} />
    </>
  )
}

// Last season's coaches, committee and families – the lists behind the "People" view and Send email groups.
const PREV_ORDER = [['sort'], ['name']]
const FAM_ORDER = [['sort'], ['contact_name']]
const prevFilter = (q) => q.eq('season', PREV_SEASON)
function Lists() {
  const [players, setPlayers] = useState(null)
  useEffect(() => { supabase.from('players').select('id, first_name, last_name, teams(name, sort_order)').eq('season', PREV_SEASON).then(({ data }) => setPlayers(data || [])) }, [])
  const opts = useMemo(() => (players || []).slice().sort((a, b) => ((a.teams?.sort_order ?? 99) - (b.teams?.sort_order ?? 99)) || a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name))
    .map((p) => [p.id, `${p.first_name} ${p.last_name}${p.teams?.name ? ` (${p.teams.name.replace('Under ', 'U')})` : ''}`]), [players])
  const rank = useMemo(() => Object.fromEntries(opts.map(([id], i) => [id, i])), [opts])
  const sortFam = useCallback((rs) => rs.slice().sort((a, b) => (rank[a.player_id] ?? 9999) - (rank[b.player_id] ?? 9999)), [rank])
  return (
    <>
      <p className="muted small">Last season's lists. Type to change – it saves straight away and the same person's details update everywhere else on the site. Executive only.</p>
      <h3>{PREV_SEASON} coaches</h3>
      <EditTable table="coach_contacts" filter={prevFilter} order={PREV_ORDER} search={['name', 'team', 'email']} defaults={{ season: PREV_SEASON, name: 'New coach' }}
        cols={[{ key: 'team', label: 'Team', width: 110 }, { key: 'name', label: 'Coach', width: 150 }, { key: 'email', label: 'Email', width: 220 }, { key: 'phone', label: 'Phone', width: 120 }, { key: 'notes', label: 'Notes', width: 160 }]} />
      <h3>{PREV_SEASON} committee</h3>
      <EditTable table="committee_contacts" filter={prevFilter} order={PREV_ORDER} search={['name', 'role', 'email']} defaults={{ season: PREV_SEASON, name: 'New member' }}
        cols={[{ key: 'role', label: 'Role', width: 170 }, { key: 'name', label: 'Name', width: 150 }, { key: 'email', label: 'Email', width: 220 }, { key: 'phone', label: 'Phone', width: 120 }, { key: 'notes', label: 'Notes', width: 160 }]} />
      <h3>{PREV_SEASON} families</h3>
      {!players ? <p className="muted">Loading…</p> : (
        <EditTable table="family_contacts" filter={prevFilter} order={FAM_ORDER} sortRows={sortFam} search={['contact_name', 'email', 'phone', 'notes']} defaults={{ season: PREV_SEASON, relationship: 'Parent / guardian', source: 'Typed in' }}
          cols={[{ key: 'player_id', label: 'Child', type: 'select', options: opts, width: 190 }, { key: 'contact_name', label: 'Parent / guardian', width: 150 }, { key: 'email', label: 'Email', width: 210 }, { key: 'phone', label: 'Phone', width: 120 }, { key: 'notes', label: 'Notes', width: 170 }, { key: 'source', label: 'Where from', width: 150 }]} />
      )}
    </>
  )
}
