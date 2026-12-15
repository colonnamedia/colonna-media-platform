create table public.billing_access (
  token_hash text primary key,
  email text not null,
  network_hash text not null,
  created_at timestamptz not null default now(),
  session_hash text unique
);
create index billing_access_email_time on public.billing_access(email,created_at);
create index billing_access_network_time on public.billing_access(network_hash,created_at);
alter table public.billing_access enable row level security;
revoke all on public.billing_access from public,anon,authenticated;
grant all on public.billing_access to service_role;

create function public.issue_billing_access(address text, network text, digest text)
returns boolean language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(827124);
  delete from billing_access where created_at < now() - interval '1 hour';
  if exists(select from billing_access where email=address and created_at > now()-interval '1 minute')
    or (select count(*) from billing_access where network_hash=network) >= 12
    or (select count(*) from billing_access where email=address) >= 5 then
    return false;
  end if;
  insert into billing_access(token_hash,email,network_hash) values(digest,address,network);
  return true;
end $$;
revoke all on function public.issue_billing_access(text,text,text) from public,anon,authenticated;
grant execute on function public.issue_billing_access(text,text,text) to service_role;
