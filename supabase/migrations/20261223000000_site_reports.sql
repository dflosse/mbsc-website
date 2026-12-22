-- Report an issue or suggestion. Anyone can send one, signed in or not, but only through send_report();
-- only the executive can read, update or delete them.
create table public.site_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  kind text not null check (kind in ('issue', 'suggestion')),
  message text not null check (length(message) between 1 and 4000),
  page text,
  name text,
  contact text,
  device text,
  profile_id uuid references public.profiles(id) on delete set null,
  status text not null default 'new' check (status in ('new', 'in_progress', 'done')),
  exec_notes text
);
create index site_reports_created on public.site_reports (created_at desc);
create index site_reports_profile on public.site_reports (profile_id);
alter table public.site_reports enable row level security;
revoke all on public.site_reports from anon, authenticated;
grant select, delete on public.site_reports to authenticated;
grant update (status, exec_notes) on public.site_reports to authenticated;
create policy "site_reports exec read" on public.site_reports for select to authenticated using (app.is_exec());
create policy "site_reports exec update" on public.site_reports for update to authenticated using (app.is_exec()) with check (app.is_exec());
create policy "site_reports exec delete" on public.site_reports for delete to authenticated using (app.is_exec());

create trigger site_reports_touch before update on public.site_reports for each row execute function app.touch_updated();
create trigger audit_site_reports after update or delete on public.site_reports for each row execute function app.audit();
alter publication supabase_realtime add table public.site_reports;

-- Executive alert: on for the people who tick it (Account → Email notifications).
alter table public.notification_prefs add column exec_reports boolean not null default false;

-- Emails stop at 10 an hour, so a spam run can't flood inboxes; every report is still in the list.
create function app.alert_site_report() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if (select count(*) from site_reports where created_at > now() - interval '1 hour') <= 10 then
    perform app.send_alert('report', new.id);
  end if;
  return null;
end $$;
create trigger site_reports_alert after insert on public.site_reports for each row execute function app.alert_site_report();

-- p_website is a hidden box people never see: if it's filled in, it was a spam bot, so nothing is saved.
create function public.send_report(p_kind text, p_message text, p_page text default null, p_name text default null,
  p_contact text default null, p_device text default null, p_website text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); nm text := nullif(trim(p_name), ''); ct text := nullif(trim(p_contact), '');
  most int := case when uid is null then 30 else 20 end;
begin
  if coalesce(p_website, '') <> '' then return; end if;
  if p_kind is null or p_kind not in ('issue', 'suggestion') then raise exception 'Choose an issue or a suggestion.'; end if;
  if length(trim(coalesce(p_message, ''))) < 3 then raise exception 'Please tell us a bit more.'; end if;
  if length(p_message) > 4000 then raise exception 'That''s a bit long. Please keep it under 4,000 characters.'; end if;
  -- Separate limits, so a spam run from outside can't lock out people who are signed in.
  if (select count(*) from site_reports where created_at > now() - interval '1 hour'
        and profile_id is not distinct from uid) >= most then
    raise exception 'We''ve had a lot of reports in the last hour. Please try again later, or email the club.';
  end if;
  if uid is not null then
    select coalesce(nullif(p.full_name, ''), p.email), p.email into nm, ct from profiles p where p.id = uid;
  end if;
  insert into site_reports (kind, message, page, name, contact, device, profile_id)
  values (p_kind, trim(p_message), left(nullif(trim(p_page), ''), 200), left(nm, 120), left(ct, 200), left(nullif(p_device, ''), 120), uid);
end $$;
revoke all on function public.send_report(text, text, text, text, text, text, text) from public;
grant execute on function public.send_report(text, text, text, text, text, text, text) to anon, authenticated;
