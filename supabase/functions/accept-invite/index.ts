// Deploy with JWT checking OFF (verify_jwt = false): the person isn't signed in yet.
// Public: swaps a club invitation link (lasts 7 days, see invite-member) for a one-off Supabase sign-in token.
// Called when the person presses Accept on /welcome, so email scanners that open the link don't use it up.
// The link stops working once they've chosen a password, when it expires, or when a newer invitation is sent.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Not allowed' }, 405)
  try {
    const token = String((await req.json().catch(() => null))?.token ?? '')
    if (!/^[0-9a-f]{64}$/.test(token)) return json({ expired: true })
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: email, error } = await db.rpc('invite_link_email', { p_hash: await sha256(token) })
    if (error) throw error
    if (!email) return json({ expired: true })
    const { data, error: le } = await db.auth.admin.generateLink({ type: 'magiclink', email })
    if (le) throw le
    return json({ token_hash: data.properties.hashed_token })
  } catch (e) {
    console.error(e)
    return json({ error: 'Something went wrong. Please try again in a minute.' }, 500)
  }
})
