-- Invitation links that last 7 days. Supabase's own email links stop at 24 hours at most, so the club
-- keeps its own link and swaps it for a fresh Supabase sign-in when the person presses Accept.
-- Only the hash of each link is stored. No policies: only the edge functions (service role) can touch this.
create table public.invite_links (
  token_hash text primary key,
  user_id uuid not null unique references auth.users(id) on delete cascade, -- one live link each: a resend replaces it
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table public.invite_links enable row level security;
revoke all on public.invite_links from anon, authenticated;

-- The email behind a link, or null if it is unknown, expired, or the person has already chosen a password.
create function public.invite_link_email(p_hash text) returns text
language sql stable security definer set search_path to '' as $$
  select u.email::text
  from public.invite_links l join auth.users u on u.id = l.user_id
  where l.token_hash = p_hash and l.expires_at > now() and coalesce(u.encrypted_password, '') = ''
$$;
revoke all on function public.invite_link_email(text) from public, anon, authenticated;
grant execute on function public.invite_link_email(text) to service_role;
