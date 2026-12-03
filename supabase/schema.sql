-- 桃園市新屋區石磊里｜里民服務平台
-- 在全新的 Supabase 專案 SQL Editor 執行一次。
create extension if not exists pgcrypto;

do $$ begin
  create type public.report_status as enum (
    '待確認', '已受理', '處理中', '已轉交權責單位', '已完成', '暫無法處理'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.report_priority as enum ('一般', '急件');
exception when duplicate_object then null; end $$;

create sequence if not exists public.case_daily_seq;

create or replace function public.generate_case_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  today_key text := to_char(timezone('Asia/Taipei', now()), 'YYYYMMDD');
  seq_no bigint;
begin
  -- 每日序號使用全域 sequence，編號唯一；每日日期仍清楚可辨。
  seq_no := nextval('public.case_daily_seq');
  return 'SL' || today_key || '-' || lpad(seq_no::text, 4, '0');
end;
$$;

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null default '里長',
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  case_number text not null unique default public.generate_case_number(),
  category text not null check (char_length(category) between 1 and 40),
  location text not null check (char_length(location) between 2 and 200),
  latitude double precision,
  longitude double precision,
  description text not null check (char_length(description) between 5 and 3000),
  reporter_name text not null check (char_length(reporter_name) between 1 and 80),
  reporter_phone text not null check (char_length(reporter_phone) between 6 and 30),
  status public.report_status not null default '待確認',
  priority public.report_priority not null default '一般',
  assigned_agency text,
  expected_date date,
  completed_at timestamptz,
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reports_latitude_range check (latitude is null or latitude between -90 and 90),
  constraint reports_longitude_range check (longitude is null or longitude between -180 and 180),
  constraint reports_coordinates_pair check ((latitude is null and longitude is null) or (latitude is not null and longitude is not null))
);

create table if not exists public.report_updates (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  old_status public.report_status,
  new_status public.report_status not null,
  public_reply text not null default '',
  internal_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.report_photos (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  storage_path text not null,
  photo_type text not null default '通報' check (photo_type in ('通報','處理','完工')),
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.line_bindings (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.reports(id) on delete cascade,
  line_user_id text not null,
  is_active boolean not null default true,
  consented_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  report_id uuid references public.reports(id) on delete set null,
  notification_type text not null,
  message text,
  delivery_status text not null default 'pending',
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists reports_created_at_idx on public.reports(created_at desc);
create index if not exists reports_status_idx on public.reports(status);
create index if not exists reports_case_number_idx on public.reports(case_number);
create index if not exists reports_location_idx on public.reports(location);
create index if not exists report_updates_report_id_idx on public.report_updates(report_id, created_at);
create index if not exists report_photos_report_id_idx on public.report_photos(report_id);

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists reports_set_updated_at on public.reports;
create trigger reports_set_updated_at before update on public.reports
for each row execute function public.set_updated_at();

-- 管理員判斷函式：只依 auth.uid() 比對 admin_users。
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users au
    where au.auth_user_id = auth.uid()
  );
$$;

-- 公開 View 僅列出可公開欄位，不含姓名、電話、LINE ID、內部備註。
-- View 預設以建立者權限執行；因此匿名端只獲得此白名單欄位。
create or replace view public.public_reports
with (security_barrier = true)
as
select
  id, case_number, category, location, latitude, longitude, description,
  status, priority, assigned_agency, expected_date, completed_at,
  created_at, updated_at
from public.reports
where is_public = true;

create or replace view public.public_report_photos
with (security_barrier = true)
as
select rp.id, rp.report_id, rp.storage_path, rp.photo_type, rp.created_at
from public.report_photos rp
join public.reports r on r.id = rp.report_id
where r.is_public = true and rp.is_public = true;

create or replace view public.public_report_updates
with (security_barrier = true)
as
select
  ru.id, ru.report_id, r.case_number, ru.new_status, ru.public_reply, ru.created_at
from public.report_updates ru
join public.reports r on r.id = ru.report_id
where r.is_public = true;

-- RLS 開啟
alter table public.admin_users enable row level security;
alter table public.reports enable row level security;
alter table public.report_updates enable row level security;
alter table public.report_photos enable row level security;
alter table public.line_bindings enable row level security;
alter table public.notification_logs enable row level security;

-- 所有基礎表先撤銷 anon/authenticated 權限。
revoke all on public.admin_users, public.reports, public.report_updates,
  public.report_photos, public.line_bindings, public.notification_logs from anon, authenticated;

-- 只有管理員可讀取/修改管理資料；管理員透過 Auth 登入。
drop policy if exists admin_users_admin_select on public.admin_users;
create policy admin_users_admin_select on public.admin_users
for select to authenticated using (public.is_admin());

drop policy if exists reports_admin_all on public.reports;
create policy reports_admin_all on public.reports
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists updates_admin_all on public.report_updates;
create policy updates_admin_all on public.report_updates
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists photos_admin_all on public.report_photos;
create policy photos_admin_all on public.report_photos
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists bindings_admin_all on public.line_bindings;
create policy bindings_admin_all on public.line_bindings
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists logs_admin_all on public.notification_logs;
create policy logs_admin_all on public.notification_logs
for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.public_reports, public.public_report_photos, public.public_report_updates to anon, authenticated;

-- Storage：通報照片公開讀取；匿名使用者只可上傳到 incoming/ 路徑。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can view report photos" on storage.objects;
create policy "Public can view report photos" on storage.objects
for select to anon, authenticated using (bucket_id = 'report-photos');

drop policy if exists "Public can upload incoming report photos" on storage.objects;
create policy "Public can upload incoming report photos" on storage.objects
for insert to anon, authenticated
with check (
  bucket_id = 'report-photos'
  and (storage.foldername(name))[1] = 'incoming'
  and lower(storage.extension(name)) in ('jpg','jpeg','png','webp')
);

-- 不授予匿名使用者更新或刪除照片的權限。
