// In-memory stand-in for supabase-js, used only by the demo build.
import * as seed from './data'

const db = Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]))
const uid = () => Math.random().toString(36).slice(2, 10)

export const DEMO_ROLES = {
  visitor: { label: 'Visitor (not signed in)', user: null },
  parent: { label: 'Parent – Sam Parker', user: 'u-parent' },
  coach: { label: 'Coach – U9 Red (sample)', user: 'u-coach' },
  committee: { label: 'Committee – Secretary', user: 'u-committee' },
  treasurer: { label: 'Treasurer (sample)', user: 'u-treas' },
  admin: { label: 'Admin – Dan', user: 'u-admin' },
}
let current = 'visitor'
const listeners = new Set()
const session = () => (DEMO_ROLES[current].user ? { user: { id: DEMO_ROLES[current].user, email: db.profiles.find((p) => p.id === DEMO_ROLES[current].user)?.email } } : null)
export const getDemoRole = () => current
export function setDemoRole(r) { current = r; const s = session(); listeners.forEach((fn) => fn(r === 'visitor' ? 'SIGNED_OUT' : 'SIGNED_IN', s)) }

// --- permission emulation (mirrors the database's row-level security) ---
const me = () => DEMO_ROLES[current].user
const role = () => db.profiles.find((p) => p.id === me())?.role
const staff = () => ['committee', 'admin'].includes(role())
const exec = () => !!db.profiles.find((p) => p.id === me())?.is_executive
const myKids = () => db.player_guardians.filter((g) => g.profile_id === me()).map((g) => g.player_id)
const myTeams = () => db.team_coaches.filter((t) => t.profile_id === me()).map((t) => t.team_id)
const kidTeams = () => db.players.filter((p) => myKids().includes(p.id)).map((p) => p.team_id)
const canSee = (a, t) => ({ public: true, members: !!me(), team: staff() || myTeams().includes(t) || kidTeams().includes(t), coaches: staff() || myTeams().length > 0 || role() === 'coach', committee: staff() }[a])
const visible = {
  players: (r) => exec() || myKids().includes(r.id) || myTeams().includes(r.team_id),
  player_guardians: (r) => exec() || r.profile_id === me() || myTeams().includes(db.players.find((p) => p.id === r.player_id)?.team_id),
  gala_entries: (r) => exec() || myKids().includes(r.player_id) || myTeams().includes(db.players.find((p) => p.id === r.player_id)?.team_id),
  posts: (r) => canSee(r.audience, r.team_id),
  replies: (r) => { const p = db.posts.find((x) => x.id === r.post_id); return p && canSee(p.audience, p.team_id) },
  documents: (r) => canSee(r.audience, null),
  tasks: () => staff(),
  profiles: (r) => exec() || role() === 'admin' || r.id === me() || db.player_guardians.some((g) => g.profile_id === r.id && myTeams().includes(db.players.find((p) => p.id === g.player_id)?.team_id)),
  team_coaches: () => !!me(),
  wwcc: (r) => r.profile_id === me() || exec(),
  volunteer_roles: (r) => r.profile_id === me() || exec(),
  guardian_invites: (r) => exec() || r.invited_by === me() || myKids().includes(r.player_id),
  site_reports: () => exec(),
  player_private: () => exec(), audit_log: () => exec(),
  gala_jobs: () => !!me(), gala_job_signups: () => !!me(),
  kit: (r) => staff() || (r.player_id && myKids().includes(r.player_id)),
  funding: () => staff() || exec(), funding_sources: () => staff() || exec(), payments: () => exec(), gala_result_details: () => !!me(), season_awards: () => !!me(),
}
const writable = {
  players: (r) => exec() || myKids().includes(r.id),
  gala_entries: (r) => exec() || myKids().includes(r.player_id),
  posts: (r) => staff() || r.author_id === me() || (r.audience === 'members' && me()) || (r.audience === 'team' && (myTeams().includes(r.team_id) || kidTeams().includes(r.team_id))) || (r.audience === 'coaches' && (myTeams().length || role() === 'coach')),
  replies: () => !!me(),
  profiles: (r) => r.id === me() || role() === 'admin',
  wwcc: (r) => r.profile_id === me() || exec(),
  volunteer_roles: (r) => r.profile_id === me() || exec(),
  guardian_invites: (r) => exec() || myKids().includes(r.player_id),
  player_private: () => exec(), site_reports: () => exec(),
  gala_jobs: () => staff(),
  gala_job_signups: (r) => r.profile_id === me() && ['volunteer', 'coach', 'committee', 'admin'].includes(role()),
  kit: () => staff(),
  funding: () => exec(), funding_sources: () => exec(),
}
const canRead = (t, r) => (visible[t] ? visible[t](r) : true)
const canWrite = (t, r) => (writable[t] ? writable[t](r) : staff())

function embed(t, r, sel) {
  const out = { ...r }
  if (sel.includes('teams(') && 'team_id' in r) out.teams = db.teams.find((x) => x.id === r.team_id) || null
  if (sel.includes('profiles(') && r.profile_id) out.profiles = db.profiles.find((x) => x.id === r.profile_id) || null
  if (sel.includes('player_guardians(') && t === 'players') out.player_guardians = db.player_guardians.filter((g) => g.player_id === r.id)
  if (sel.includes('players(') && r.player_id && t !== 'players') { const p = db.players.find((x) => x.id === r.player_id); out.players = p ? { ...p, teams: db.teams.find((x) => x.id === p.team_id) || null } : null }
  return out
}

class Query {
  constructor(t) { this.t = t; this.filters = []; this.orders = []; this.op = 'select'; this.sel = '*' }
  select(s = '*', o = {}) { if (this.op === 'select') { this.sel = s; this.countOnly = o.head } return this }
  eq(k, v) { this.filters.push((r) => r[k] === v); return this }
  neq(k, v) { this.filters.push((r) => r[k] !== v); return this }
  gte(k, v) { this.filters.push((r) => r[k] >= v); return this }
  lt(k, v) { this.filters.push((r) => r[k] < v); return this }
  lte(k, v) { this.filters.push((r) => r[k] <= v); return this }
  gt(k, v) { this.filters.push((r) => r[k] > v); return this }
  in(k, a) { this.filters.push((r) => a.includes(r[k])); return this }
  is(k, v) { this.filters.push((r) => (r[k] ?? null) === v); return this }
  ilike(k, v) { this.filters.push((r) => String(r[k] || '').toLowerCase() === String(v).toLowerCase()); return this }
  order(k, o = {}) { this.orders.push([k, o.ascending !== false]); return this }
  or(expr) { const parts = expr.split(',').map((x) => x.split('.')); this.filters.push((r) => parts.some(([k, , v]) => (v === 'null' ? r[k] == null : String(r[k]) === v))); return this }
  not(k, op, v) { this.filters.push((r) => (op === 'is' && v === null ? r[k] != null : r[k] !== v)); return this }
  limit(n) { this.lim = n; return this }
  maybeSingle() { this._one = true; return this }
  single() { this._one = true; return this }
  contains() { return this }
  insert(row) { this.op = 'insert'; this.payload = row; return this }
  update(row) { this.op = 'update'; this.payload = row; return this }
  upsert(row) { this.op = 'upsert'; this.payload = row; return this }
  delete() { this.op = 'delete'; return this }
  then(res, rej) { return Promise.resolve().then(() => this.run()).then(res, rej) }
  rows() { return (db[this.t] || []).filter((r) => canRead(this.t, r) && this.filters.every((f) => f(r))) }
  run() {
    const t = this.t
    const denied = { data: null, error: { message: 'new row violates row-level security policy (demo)' } }
    if (this.op === 'insert') {
      const row = { id: uid(), created_at: new Date().toISOString(), ...this.payload }
      if (t === 'posts' || t === 'replies') { row.author_id = me(); row.author_name = row.as_club ? 'Mount Beauty FC' : db.profiles.find((p) => p.id === me())?.full_name }
      if (t === 'guardian_invites') row.approved = exec()
      if (t === 'gala_job_signups') { row.display_name = db.profiles.find((p) => p.id === me())?.full_name; const j = db.gala_jobs.find((x) => x.id === row.job_id); if (db.gala_job_signups.filter((x) => x.job_id === row.job_id).length >= j.slots) return { data: null, error: { message: 'That job is full' } } }
      if (Array.isArray(this.payload)) { const rows = this.payload.map((x) => ({ id: uid(), ...x })); db[t].push(...rows); return { data: rows, error: null } }
      if (!canWrite(t, row)) return denied
      db[t].push(row); return { data: [row], error: null }
    }
    if (this.op === 'upsert') {
      const row = this.payload
      if (!canWrite(t, row)) return denied
      const i = t === 'player_private' ? db[t].findIndex((r) => r.player_id === row.player_id) : db[t].findIndex((r) => r.gala_id === row.gala_id && r.player_id === row.player_id)
      if (i >= 0) db[t][i] = { ...db[t][i], ...row }; else db[t].push(row)
      return { data: [row], error: null }
    }
    if (this.op === 'update') {
      const rs = this.rows().filter((r) => canWrite(t, r))
      if (t === 'players' && 'release_check' in this.payload && !exec()) return denied
      if (t === 'players' && 'status' in this.payload && !exec()) return { data: null, error: { message: 'Only the executive committee can approve or withdraw a registration' } }
      if (t === 'players' && !staff() && ['team_id', 'fees_paid', 'fv_registered'].some((k) => k in this.payload)) return { data: null, error: { message: 'Only committee can change team or payment fields' } }
      if (t === 'wwcc' && !exec() && ['status_checked_at', 'wwc_connected_at'].some((k) => k in this.payload)) return { data: null, error: { message: 'Only the executive committee can verify a WWCC' } }
      if (t === 'wwcc' && !exec()) this.payload = { ...this.payload, status_checked_at: null, wwc_connected_at: null }
      if (t === 'profiles' && ('role' in this.payload || 'is_executive' in this.payload) && role() !== 'admin') return { data: null, error: { message: 'Only admins can change roles' } }
      rs.forEach((r) => Object.assign(r, this.payload)); return { data: rs, error: null }
    }
    if (this.op === 'delete') {
      const rs = this.rows().filter((r) => canWrite(t, r))
      db[t] = db[t].filter((r) => !rs.includes(r)); return { data: rs, error: null }
    }
    let rs = this.rows()
    if (this.countOnly) return { count: rs.length, data: null, error: null }
    for (const [k, asc] of [...this.orders].reverse()) rs = [...rs].sort((a, b) => ((a[k] ?? '') > (b[k] ?? '') ? 1 : (a[k] ?? '') < (b[k] ?? '') ? -1 : 0) * (asc ? 1 : -1))
    if (this.lim) rs = rs.slice(0, this.lim)
    rs = rs.map((r) => embed(t, r, this.sel))
    if (this._one) return { data: rs[0] || null, error: null }
    return { data: rs, error: null }
  }
}

export const mockSupabase = {
  from: (t) => new Query(t),
  rpc: async (fn, a) => {
    if (fn === 'is_moderator') return { data: exec(), error: null }
    if (fn === 'my_child_guardians') {
      const mine = db.player_guardians.filter((g) => g.profile_id === me()).map((g) => g.player_id)
      return { data: db.player_guardians.filter((g) => g.profile_id !== me() && mine.includes(g.player_id)).map((g) => ({ player_id: g.player_id, profile_id: g.profile_id, full_name: db.profiles.find((p) => p.id === g.profile_id)?.full_name || 'Linked parent/guardian' })), error: null }
    }
    if (fn === 'send_report') {
      const p = db.profiles.find((x) => x.id === me())
      db.site_reports.push({ id: uid(), created_at: new Date().toISOString(), kind: a.p_kind, message: a.p_message.trim(), page: a.p_page, name: p?.full_name || a.p_name || null, contact: p?.email || a.p_contact || null, device: a.p_device, profile_id: me(), status: 'new', exec_notes: null })
      return { data: null, error: null }
    }
    if (fn === 'contact_book') return { data: demoBook(exec()), error: null }
    if (fn === 'site_stats') return exec() ? { data: demoStats(a.p_days), error: null } : { error: { message: 'Executive only' } }
    if (fn === 'forum_unread') return { data: me() ? 2 : 0, error: null }
    if (fn === 'forum_mentions_unseen') return { data: db.forum_mentions.filter((m) => m.mentioned_id === me() && !m.seen_at).length, error: null }
    if (fn === 'forum_mentionable') return { data: db.profiles.filter((p) => p.full_name).map((p) => ({ id: p.id, full_name: p.full_name, role_label: p.is_executive ? 'President' : p.role === 'coach' ? 'Coach – Under 9 Red' : p.role === 'committee' ? 'Committee' : 'Parent' })), error: null }
    if (fn === 'child_maybe_registered') return { data: db.players.some((x) => x.season === a.p_season && x.first_name.toLowerCase() === a.p_first.toLowerCase() && x.last_name.toLowerCase() === a.p_last.toLowerCase()), error: null }
    if (fn === 'merge_players') {
      if (!exec()) return { error: { message: 'Executive only' } }
      for (const g of db.player_guardians.filter((x) => x.player_id === a.p_dup)) if (!db.player_guardians.some((x) => x.player_id === a.p_keep && x.profile_id === g.profile_id)) g.player_id = a.p_keep
      db.player_guardians = db.player_guardians.filter((x) => x.player_id !== a.p_dup)
      db.players = db.players.filter((x) => x.id !== a.p_dup)
      return { data: null, error: null }
    }
    if (fn === 'decide_volunteer') {
      if (!exec()) return { error: { message: 'Only the executive committee can sign off volunteers' } }
      const r = db.volunteer_roles.find((x) => x.id === a.p_id)
      const w = db.wwcc.find((x) => x.profile_id === r.profile_id)
      if (a.p_approve) {
        if (!w) return { error: { message: 'No WWCC on file' } }
        if (!w.status_checked_at) return { error: { message: 'WWCC status has not been checked yet' } }
        if (!w.wwc_connected_at) return { error: { message: 'Not yet connected to the club in WWC Connect' } }
      }
      const team = a.p_team || r.team_id
      Object.assign(r, { status: a.p_approve ? 'approved' : 'declined', decision_note: a.p_note, team_id: team })
      if (a.p_approve) {
        const p = db.profiles.find((x) => x.id === r.profile_id)
        if (r.kind === 'executive') p.role = 'admin'
        else if (!['admin', 'committee'].includes(p.role)) p.role = r.kind === 'committee' ? 'committee' : r.kind === 'coach' ? 'coach' : 'volunteer'
        if (r.kind === 'executive') p.is_executive = true
        if (r.kind === 'coach' && team) db.team_coaches.push({ team_id: team, profile_id: r.profile_id })
        if (a.p_committee_role) { const cr = db.committee_roles.find((x) => x.id === a.p_committee_role); if (cr) cr.person = cr.person ? cr.person + ', ' + p.full_name : p.full_name }
      }
      return { error: null }
    }
    if (fn === 'claim_invites') return { data: 0, error: null }
    if (fn === 'account_status') return { data: (a.p_ids || []).map((id) => ({ id, invited_at: '2026-11-26T03:30:00Z', confirmed_at: id === 'u-p2' ? '2026-11-26T04:00:00Z' : null, last_sign_in_at: null, has_mfa: id === 'u-p2' })), error: null }
    if (fn === 'gala_scorers') {
      if (!me()) return { data: [], error: null }
      const games = new Set(db.gala_games.filter((g) => g.gala_id === a.p_gala).map((g) => g.id))
      return { data: db.gala_goals.filter((x) => games.has(x.game_id)).map((x) => { const p = db.players.find((y) => y.id === x.player_id) || {}; return { game_id: x.game_id, scorer: p.first_name + ' ' + (p.last_name || '').slice(0, 1) + '.', goals: x.goals } }).sort((a, b) => b.goals - a.goals), error: null }
    }
    if (fn === 'exec_add_family') {
      if (!exec()) return { error: { message: 'Only the executive committee can add families' } }
      const id = uid()
      db.players.push({ id, season: a.p_season, first_name: a.p_first, last_name: a.p_last, dob: a.p_dob, gender: a.p_gender, medical_notes: a.p_medical, emergency_contact: a.p_emergency, photo_consent: a.p_photo, team_id: a.p_team, status: 'approved', fv_registered: false, fees_paid: false, committee_notes: 'Added by executive', created_at: new Date().toISOString() })
      for (const g of a.p_guardians || []) db.guardian_invites.push({ id: uid(), player_id: id, email: g.email, name: g.name, phone: g.phone, relationship: g.relationship, invited_by: me(), approved: true, created_at: new Date().toISOString() })
      return { data: id, error: null }
    }
    if (fn !== 'register_player' || !me()) return { error: { message: 'Not signed in' } }
    const id = uid()
    db.players.push({ id, season: a.p_season, first_name: a.p_first, last_name: a.p_last, dob: a.p_dob, gender: a.p_gender, medical_notes: a.p_medical, emergency_contact: a.p_emergency, photo_consent: a.p_photo, needs_uniform: !!a.p_needs_uniform, uniform_size: a.p_uniform_size, needs_boots: !!a.p_needs_boots, boot_size: a.p_boot_size, boots_status: a.p_needs_boots ? 'requested' : 'none', bond_paid: false, bond_refunded: false, status: 'pending', fv_registered: false, fees_paid: false, team_id: null, created_at: new Date().toISOString() })
    db.player_guardians.push({ player_id: id, profile_id: me() })
    return { data: id, error: null }
  },
  functions: { invoke: async () => ({ data: { error: 'This is the demo – real payments open Stripe checkout (Apple Pay, Google Pay or card).' }, error: null }) },
  storage: { from: () => ({
    remove: async () => ({ error: null }),
    upload: async (path) => ({ data: { path }, error: null }),
    createSignedUrl: async (path) => ({ data: { signedUrl: path.startsWith('data:') ? path : seedCard() }, error: null }),
  }) },
  auth: {
    updateUser: async () => ({ error: null }),
    mfa: {
      getAuthenticatorAssuranceLevel: async () => ({ data: !me() || tf() === 'none' ? { currentLevel: 'aal1', nextLevel: 'aal1' } : tf().startsWith('confirm') ? { currentLevel: 'aal1', nextLevel: 'aal2' } : { currentLevel: 'aal2', nextLevel: 'aal2' } }),
      listFactors: async () => { const t = me() && tf() !== 'none' && tf() !== 'confirm-key' ? [{ id: 'f1', status: 'verified', factor_type: 'totp', friendly_name: 'iPhone 2026-11-20' }] : []; return { data: { totp: t, all: t } } },
      enroll: async () => ({ data: { id: 'f2', totp: { qr_code: '', secret: 'DEMO-ONLY', uri: 'otpauth://totp/Mount%20Beauty%20FC:demo?secret=DEMO&issuer=Mount%20Beauty%20FC' } } }),
      challengeAndVerify: async () => ({ error: null }), unenroll: async () => ({ error: null }),
    },
    passkey: {
      list: async () => ({ data: me() && (tf() === 'on' || tf() === 'confirm-key') ? [{ id: 'k1', friendly_name: 'iPhone – 20/11/2026' }] : [] }),
      update: async () => ({ error: null }), delete: async () => ({ error: null }),
    },
    registerPasskey: async () => ({ data: { id: 'k2' }, error: null }),
    signInWithPasskey: async () => ({ error: null }),
    getSession: async () => ({ data: { session: session() } }),
    onAuthStateChange: (fn) => { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } } },
    signOut: async () => setDemoRole('visitor'),
    resetPasswordForEmail: async () => ({ error: null }),
    signInWithOtp: async () => { setTimeout(() => setDemoRole('parent'), 1500); return { error: null } },
    signInWithPassword: async () => { setDemoRole('parent'); return { error: null } },
    signUp: async () => { setTimeout(() => setDemoRole('parent'), 1500); return { error: null } },
  },
}

// Demo two-factor state: localStorage mbfc-demo-tf = on | none | confirm-key | confirm-code
function tf() { try { return localStorage.getItem('mbfc-demo-tf') || 'on' } catch { return 'on' } }

const seedCard = () => db.wwcc[0].file_path

// Sample numbers for Committee → Website stats in the demo.
function demoStats(days) {
  const n = days && days > 0 ? Math.min(days, 60) : 60
  const daily = Array.from({ length: n }, (_, i) => { const d = new Date(Date.now() - (n - 1 - i) * 864e5); const v = Math.round(8 + 14 * Math.abs(Math.sin(i / 3)) + (d.getDay() === 3 ? 20 : 0)); return { d: d.toISOString().slice(0, 10), views: v, visitors: Math.max(1, Math.round(v / 3)) } })
  const views = daily.reduce((t, x) => t + x.views, 0)
  return {
    since: daily[0].d, tracking_since: daily[0].d,
    totals: { views, visitors: 64, people: 9, sessions: 210, new_visitors: 41, returning: 23, signed_in_views: Math.round(views * 0.62), avg_pages: 3.4, avg_minutes: 2.6 },
    daily,
    pages: [['/', 210, 52], ['/galas', 120, 38], ['/committee/overview', 96, 3], ['/board', 80, 12], ['/family', 66, 14], ['/teams', 41, 22], ['/committee/players', 38, 2], ['/login', 33, 21], ['/coach', 21, 4], ['/board/7f1c2d3e-1111-2222-3333-444455556666', 12, 6]].map(([path, v, u]) => ({ path, views: v, visitors: u })),
    roles: [['public', 310, 40], ['family', 190, 15], ['executive', 160, 2], ['coach', 44, 4], ['committee', 20, 3]].map(([k, v, u]) => ({ k, views: v, visitors: u })),
    devices: [{ k: 'mobile', visitors: 44 }, { k: 'desktop', visitors: 16 }, { k: 'tablet', visitors: 4 }],
    browsers: [{ k: 'Safari', visitors: 33 }, { k: 'Chrome', visitors: 22 }, { k: 'Facebook/Instagram app', visitors: 6 }, { k: 'Edge', visitors: 3 }],
    os: [{ k: 'iOS', visitors: 35 }, { k: 'Android', visitors: 13 }, { k: 'Windows', visitors: 10 }, { k: 'Mac', visitors: 6 }],
    referrers: [{ k: 'Direct / typed / app', views: 520 }, { k: 'Facebook', views: 88 }, { k: 'Google', views: 61 }, { k: 'Club link (?role=coach)', views: 9 }],
    installed: 5,
    hours: Array.from({ length: 24 }, (_, h) => ({ h, views: h < 6 ? 0 : Math.round(10 + 30 * Math.exp(-((h - 19) ** 2) / 8) + 12 * Math.exp(-((h - 8) ** 2) / 3)) })),
    weekdays: [42, 38, 110, 51, 36, 70, 88].map((v, i) => ({ d: i + 1, views: v })),
    people: [['Dan Florisson', 'executive', 160, 21, '/committee/overview'], ['Sam Parker', 'family', 44, 9, '/family'], ['Alex Coach', 'coach', 30, 7, '/coach'], ['Amy Robertson', 'executive', 22, 5, '/committee/approvals']].map(([name, role, views, d, top]) => ({ name, role, views, days: d, last: new Date(Date.now() - views * 6e4).toISOString(), top })),
    recent: Array.from({ length: 12 }, (_, i) => ({ at: new Date(Date.now() - i * 7 * 6e4).toISOString(), path: ['/', '/galas', '/committee/stats', '/board', '/family'][i % 5], who: i % 3 ? 'Visitor ' + (1000 + i) : 'Dan Florisson', role: i % 3 ? 'public' : 'executive', device: i % 2 ? 'mobile' : 'desktop' })),
    accounts: { total: 12, new: 5, signed_in: 7, never: 3 },
    activity: { forum_posts: 6, emails_sent: 17, registrations: 22, changes: 228 },
  }
}

// Sample people for Committee → Contacts book in the demo.
function demoBook(ex) {
  const r = (name, email, phone, tag, kind, has_account = false) => ({ name, email, phone, tag, kind, has_account, src: 'demo' })
  const rows = [
    r('Dan Florisson', 'dan@example.com', '0400 000 001', 'Executive (site access)', 'committee', true), r('Dan Florisson', null, null, 'President 2027', 'role'),
    r('Amy Robertson', 'amy@example.com', '0400 000 002', 'Executive (site access)', 'committee', true), r('Amy Robertson', null, null, 'Secretary 2027', 'role'),
    r('Rachelle Potts', 'rachelle@example.com', '0400 000 003', 'Coach – Under 9 2026', 'coach'), r('Rachelle Potts', 'rachelle@example.com', null, 'General committee – coaches coordinator 2026', 'committee'),
    r('Erik Harvey', 'erik@example.com', '0400 000 004', 'Coach – Under 9 2026', 'coach'), r('Erik Harvey', 'erik@example.com', '0400 000 004', 'WWCC on file – Coach', 'wwcc'),
    r('Tanya Thurkettle', 'tanya@example.com', null, 'General committee – uniforms 2026', 'committee'),
    r('Alex Coach', 'alex@example.com', null, 'Coach – Under 9 2027 (applied)', 'coach', true),
  ]
  if (ex) rows.push(r('Sam Parker', 'sam@example.com', '0400 000 009', 'Parent of Mia Parker (U9) 2027', 'family', true), r('Erik Harvey', 'erik@example.com', null, 'Parent of Finn Harvey (U9) 2026', 'family'))
  return rows
}
