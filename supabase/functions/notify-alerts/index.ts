// Emails executive members who asked for it (Account → Email notifications → Executive alerts) when:
//  - interest:     someone registers interest in coaching or joining the committee   (exec_interest)
//  - application:  someone applies for a coach / committee / volunteer role          (exec_applications)
//  - registration: a family registers a child                                        (exec_registrations)
//  - report:       someone reports a website issue or sends a suggestion             (exec_reports)
// Called only by database triggers (app.send_alert) with a shared secret kept in the Vault.
// Deployed with verify_jwt = false; the secret header is the check.
import { createClient } from 'npm:@supabase/supabase-js@2'

const SITE = 'https://mountbeautyfc.org.au'
const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
const KIND: Record<string, string> = { coach: 'coach', committee: 'committee member', executive: 'executive committee member', volunteer: 'volunteer' }
const PREF: Record<string, string> = { interest: 'exec_interest', application: 'exec_applications', registration: 'exec_registrations', report: 'exec_reports' }

Deno.serve(async (req) => {
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: secret } = await db.rpc('notify_alerts_secret')
    if (!secret || req.headers.get('x-notify-secret') !== secret) return json({ error: 'Not allowed' }, 403)
    const key = Deno.env.get('RESEND_API_KEY') ?? Deno.env.get('Resend_API_Key')
    if (!key) return json({ skipped: 'Email not set up' })
    const { kind, id } = await req.json()
    const pref = PREF[kind]
    if (!pref || !id) return json({ error: 'Bad request' }, 400)

    let subject = '', lead = '', details: [string, string][] = [], link = `${SITE}/committee/approvals`, cta = 'Open Approve applications'
    if (kind === 'registration') {
      const { data: p } = await db.from('players').select('first_name, last_name, dob, season, teams(name), player_guardians(profiles(full_name, email, phone))').eq('id', id).maybeSingle()
      if (!p) return json({ error: 'Not found' }, 404)
      const g = ((p as any).player_guardians || []).map((x: any) => x.profiles).filter(Boolean)
      subject = `New registration: ${p.first_name} ${p.last_name} (${p.season})`
      lead = `A family has registered a child for ${p.season}. It's waiting for approval.`
      details = [['Child', `${p.first_name} ${p.last_name}`], ['Born', p.dob || '—'], ['Team', (p as any).teams?.name || 'Not placed yet'], ['Parent', g.map((x: any) => [x.full_name, x.email, x.phone].filter(Boolean).map(esc).join(' · ')).join('<br>') || '—']]
    } else if (kind === 'report') {
      const { data: s } = await db.from('site_reports').select('kind, message, page, name, contact, device').eq('id', id).maybeSingle()
      if (!s) return json({ error: 'Not found' }, 404)
      const issue = s.kind === 'issue'
      subject = `Website ${issue ? 'issue' : 'suggestion'}${s.name ? ` from ${s.name}` : ''}`
      lead = `Someone has sent ${issue ? 'an issue' : 'a suggestion'} through the website.`
      details = [[issue ? 'Issue' : 'Suggestion', s.message], ['From', s.name || 'No name given'], ['Contact', s.contact || '—'], ['Page', s.page || '—'], ['Device', s.device || '—']]
      link = `${SITE}/committee/reports`; cta = 'Open Issues & suggestions'
    } else {
      const { data: a } = await db.from('volunteer_roles').select('kind, season, detail, eoi, teams(name), profiles(full_name, email, phone)').eq('id', id).maybeSingle()
      if (!a) return json({ error: 'Not found' }, 404)
      const pr = (a as any).profiles || {}
      const who = pr.full_name || pr.email || 'Someone'
      const role = KIND[a.kind] || a.kind
      if (kind === 'interest') {
        subject = `Expression of interest: ${who} – ${a.kind === 'coach' ? 'coaching' : role}`
        lead = `${esc(who)} has registered interest in ${a.kind === 'coach' ? 'coaching' : `being a ${role}`}. Say yes (they then add their WWCC) or no thanks under Expressions of interest.`
      } else {
        subject = `New application: ${who} – ${role}`
        lead = `${esc(who)} has applied to be a ${role}. Once their Working With Children Check is in, check it, connect them in WWC Connect and approve.`
      }
      details = [['Name', who], ['Email', pr.email || '—'], ['Mobile', pr.phone || '—'], ['Role', role + ((a as any).teams?.name ? ` – ${(a as any).teams.name}` : '')], ['Season', String(a.season)]]
      if (a.detail && !/^Ticked at sign-up$/.test(a.detail)) details.push(['Note', a.detail])
    }

    // Executive members who ticked this alert.
    const { data: wants } = await db.from('notification_prefs').select('profile_id').eq(pref, true)
    const ids = (wants || []).map((w) => w.profile_id)
    if (!ids.length) return json({ ok: true, sent: 0 })
    const { data: execs } = await db.from('profiles').select('email, full_name').in('id', ids).eq('is_executive', true)
    const to = (execs || []).filter((e) => e.email)
    if (!to.length) return json({ ok: true, sent: 0 })

    const rows = details.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#586e62;vertical-align:top">${esc(k)}</td><td style="padding:4px 0;white-space:pre-line">${k === 'Parent' ? v : esc(v)}</td></tr>`).join('')
    const html = (first: string) => `<div style="font-family:Arial,sans-serif;color:#1e3b2f;max-width:560px;font-size:15px;line-height:1.5">
      <p>Hi ${esc(first || 'there')},</p><p>${lead}</p>
      <table style="border-collapse:collapse;margin:0 0 16px">${rows}</table>
      <p><a href="${link}" style="display:inline-block;background:#f08a3c;color:#1e3b2f;padding:11px 18px;border-radius:10px;text-decoration:none;font-weight:bold">${cta}</a></p>
      <p style="color:#666;font-size:13px;border-top:1px solid #ddd;padding-top:10px">You get this because you ticked it under <a href="${SITE}/account#email" style="color:#1e3b2f">My account → Email notifications</a>.<br>Mount Beauty Football Club · mountbeautyfc.org.au</p></div>`
    const r = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(to.map((e) => ({ from: 'Mount Beauty Football Club <noreply@mountbeautyfc.org.au>', to: [e.email], subject, html: html((e.full_name || '').split(' ')[0]) }))),
    })
    if (!r.ok) return json({ error: 'Email failed: ' + (await r.text()).slice(0, 200) }, 502)
    return json({ ok: true, sent: to.length })
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500)
  }
})
