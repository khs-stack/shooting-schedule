-- 2026-12-22 운영 DB 적용. 파트너 앱 매뉴얼 (사진·영상·설명) + 관리자 편집용 입장권 + storage 버킷
create table if not exists public.manuals (
  id uuid primary key default gen_random_uuid(),
  part text not null default '공통' check (part in ('공통','시공','촬영')),
  title text not null check (length(title) between 1 and 200),
  body text not null default '',
  media jsonb not null default '[]'::jsonb,
  sort integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.manuals enable row level security;
revoke all on public.manuals from anon, authenticated;

create table if not exists public.admin_tickets (
  token text primary key default encode(extensions.gen_random_bytes(24), 'hex'),
  purpose text not null default 'manual',
  expires_at timestamptz not null default now() + interval '12 hours',
  created_at timestamptz not null default now()
);
alter table public.admin_tickets enable row level security;
revoke all on public.admin_tickets from anon, authenticated;

create or replace function public.partner_manuals(p_token text) returns json language plpgsql stable security definer set search_path = '' as $$
declare pid uuid := private.session_partner(p_token); ps text[];
begin
  if pid is null then return json_build_object('ok', false, 'error', 'auth'); end if;
  select parts into ps from public.partners where id = pid;
  return json_build_object('ok', true, 'items', coalesce((select json_agg(json_build_object(
      'id', m.id, 'part', m.part, 'title', m.title, 'body', m.body, 'media', m.media, 'updated_at', m.updated_at)
      order by m.sort, m.created_at)
    from public.manuals m where m.active and (m.part = '공통' or m.part = any(coalesce(ps, array[]::text[])))), '[]'::json));
end $$;
grant execute on function public.partner_manuals(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('manuals', 'manuals', true, 52428800, array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
