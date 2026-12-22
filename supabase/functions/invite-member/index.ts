// Executive-only: emails someone an invitation to join the club site.
// Being invited gives NO access – they still apply, upload a WWCC and get approved.
// The link is the club's own and lasts 7 days (Supabase's stop at 24 hours at most); accept-invite swaps it for a sign-in.
// Sends through Resend. Needs the RESEND_API_KEY secret.
import { createClient } from 'npm:@supabase/supabase-js@2'

// Club-wide switch (settings.require_2fa). 'off' = password only.
const twoFactorOff = async () => (await createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!).from('settings').select('value').eq('key', 'require_2fa').maybeSingle()).data?.value === 'off'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const KINDS = ['executive', 'committee', 'coach', 'volunteer', 'parent']
const SITE = 'https://mountbeautyfc.org.au'
const AS: Record<string, string> = { executive: 'a member of the executive committee', committee: 'a committee member', coach: 'a coach', volunteer: 'a volunteer', parent: 'a club family' }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const sha256 = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))

// Saves a new 7-day link for this person (replacing any earlier one) and emails it. Returns an error message, or null.
async function sendInvite(db: any, key: string, to: { id: string; email: string; name: string; kind: string; by: string }) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const now = Date.now()
  const { error } = await db.from('invite_links').upsert({ token_hash: await sha256(token), user_id: to.id, created_at: new Date(now).toISOString(), expires_at: new Date(now + 7 * 864e5).toISOString() }, { onConflict: 'user_id' })
  if (error) return error.message
  // After the # so the token never reaches web server logs.
  const link = `${SITE}/welcome?for=${to.kind}#invite=${token}`
  const next = to.kind === 'parent' ? 'Then you can see your family\'s details and register your children.' : 'Then add your mobile, address and Working With Children Check. The executive will check your card and approve your access.'
  const html = `<div style="font-family:Arial,sans-serif;color:#1e3b2f;max-width:520px"><h2>You're invited to join Mount Beauty Football Club</h2>
    <p>Hi ${esc(to.name || 'there')},</p><p>${esc(to.by)} has invited you to join the club website as ${AS[to.kind]}.</p>
    <p><a href="${link}" style="display:inline-block;background:#f08a3c;color:#1e3b2f;padding:12px 20px;border-radius:12px;text-decoration:none;font-weight:bold">Accept and choose a password</a></p>
    <p>${next}</p>
    <p style="color:#666;font-size:13px">This link lasts 7 days and stops working once you've chosen a password. It's just for you, so please don't forward it. If you weren't expecting this, you can ignore it.<br>Mount Beauty Football Club · mountbeautyfc.org.au</p></div>`
  const { data: ce } = await db.from('settings').select('value').eq('key', 'club_email').maybeSingle()
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Mount Beauty Football Club <noreply@mountbeautyfc.org.au>', to: [to.email], reply_to: ce?.value?.trim() || 'mtbeautysoccerclub@gmail.com', subject: "You're invited to join Mount Beauty Football Club", html }),
  })
  return r.ok ? null : 'Email could not be sent: ' + (await r.text()).slice(0, 200)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const authz = req.headers.get('Authorization') ?? ''
    const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authz } } })
    const { data: { user } } = await asUser.auth.getUser()
    if (!user) return json({ error: 'Please sign in again.' }, 401)
    const claims = JSON.parse(atob(authz.replace(/^Bearer\s+/i, '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    if (!(claims.aal === 'aal2' || (claims.amr ?? []).some((m: { method: string }) => ['passkey', 'webauthn', 'mfa/webauthn'].includes(m.method)) || (await twoFactorOff()))) return json({ error: 'Two-factor sign-in is needed to invite people.' }, 403)
    const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: me } = await db.from('profiles').select('is_executive, full_name').eq('id', user.id).single()
    if (!me?.is_executive) return json({ error: 'Only the executive can send invitations.' }, 403)

    const key = Deno.env.get('RESEND_API_KEY') ?? Deno.env.get('Resend_API_Key')
    if (!key) return json({ error: 'Email isn\'t set up yet.' }, 500)

    const body = await req.json()
    const email = String(body.email ?? '').trim().toLowerCase()
    const full_name = String(body.full_name ?? '').trim().slice(0, 120)
    const kind = KINDS.includes(body.kind) ? body.kind : 'volunteer'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'That email address doesn\'t look right.' }, 400)

    const { data: existing } = await db.from('profiles').select('id').ilike('email', email).maybeSingle()
    if (existing) {
      const { data: au } = await db.auth.admin.getUserById(existing.id)
      const pendingInvite = au?.user && !au.user.email_confirmed_at
      if (!body.resend || !pendingInvite) return json({ error: pendingInvite ? 'Already invited – use "Resend invitation" on Approve applications.' : 'That person already has an account. Ask them to sign in and apply on the Volunteer page.' }, 409)
      // Re-send: a fresh invite link to someone who hasn't accepted yet.
      const meta = au.user.user_metadata ?? {}
      const as = KINDS.includes(meta.invited_for) ? meta.invited_for : 'volunteer'
      // Refreshes the invited date and cancels any earlier Supabase link. Sends nothing itself.
      const { error: re } = await db.auth.admin.generateLink({ type: 'invite', email, options: { redirectTo: `${SITE}/welcome?for=${as}` } })
      if (re) return json({ error: re.message }, 400)
      const failed = await sendInvite(db, key, { id: existing.id, email, name: meta.full_name || full_name, kind: as, by: me.full_name || user.email! })
      if (failed) return json({ error: failed }, 502)
      return json({ ok: true, resent: true })
    }

    // Creates the account without sending Supabase's own email.
    const { data: made, error } = await db.auth.admin.generateLink({
      type: 'invite', email,
      options: {
        data: { full_name, invited_for: kind, invited_by: me.full_name || user.email, roles: kind === 'parent' ? [] : [kind] },
        redirectTo: `${SITE}/welcome?for=${kind}`,
      },
    })
    if (error) return json({ error: /already/i.test(error.message) ? 'That email already has an account or a pending invitation.' : error.message }, 400)
    const failed = await sendInvite(db, key, { id: made.user!.id, email, name: full_name, kind, by: me.full_name || user.email! })
    if (failed) {
      await db.auth.admin.deleteUser(made.user!.id) // made a moment ago, never used: lets the exec simply try again
      return json({ error: failed }, 502)
    }
    return json({ ok: true })
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500)
  }
})
