-- 石磊里里民服務平台｜第二階段：里長管理後台
-- 在既有 Supabase 專案的 SQL Editor 執行一次。
-- 先在 Authentication > Users 建立里長 Email 使用者，再執行下方「建立管理者」區塊。

-- 管理後台需要讀取案件個資及處理歷程；僅授權 authenticated，並由 RLS 限制為 admin_users 名單。
grant select on public.reports, public.report_updates, public.report_photos, public.admin_users to authenticated;
grant usage on schema public to authenticated;

-- 允許管理者上傳管理後台的處理／完工照片，路徑限定 admin/。
drop policy if exists "Admins can upload admin progress photos" on storage.objects;
create policy "Admins can upload admin progress photos" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'report-photos'
  and (storage.foldername(name))[1] = 'admin'
  and public.is_admin()
  and lower(storage.extension(name)) in ('jpg','jpeg','png','webp')
);

-- 管理者透過單一 RPC 更新案件、同步新增進度紀錄，避免前端分兩次寫入造成狀態與歷程不一致。
create or replace function public.admin_update_report(
  p_report_id uuid,
  p_new_status public.report_status,
  p_priority public.report_priority,
  p_assigned_agency text,
  p_expected_date date,
  p_public_reply text,
  p_internal_note text,
  p_photo_path text default null,
  p_photo_type text default '處理'
)
returns void
language plpgsql
security definer
set search_path = public, auth, storage
as $$
declare
  v_old_status public.report_status;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'unauthorized';
  end if;

  select status into v_old_status
  from public.reports
  where id = p_report_id
  for update;

  if not found then
    raise exception 'case_not_found';
  end if;

  if p_public_reply is not null and char_length(p_public_reply) > 2000 then
    raise exception 'public_reply_too_long';
  end if;
  if p_internal_note is not null and char_length(p_internal_note) > 3000 then
    raise exception 'internal_note_too_long';
  end if;
  if p_assigned_agency is not null and char_length(p_assigned_agency) > 120 then
    raise exception 'agency_too_long';
  end if;
  if p_photo_path is not null and (
    (storage.foldername(p_photo_path))[1] <> 'admin'
    or p_photo_path !~* '\.(jpg|jpeg|png|webp)$'
  ) then
    raise exception 'invalid_photo_path';
  end if;
  if p_photo_type not in ('處理','完工') then
    raise exception 'invalid_photo_type';
  end if;

  update public.reports
  set status = p_new_status,
      priority = p_priority,
      assigned_agency = nullif(trim(p_assigned_agency),''),
      expected_date = p_expected_date,
      completed_at = case when p_new_status = '已完成' then coalesce(completed_at, now()) else null end
  where id = p_report_id;

  insert into public.report_updates(report_id,old_status,new_status,public_reply,internal_note,created_by)
  values(p_report_id,v_old_status,p_new_status,coalesce(p_public_reply,''),nullif(trim(p_internal_note),''),auth.uid());

  if p_photo_path is not null then
    insert into public.report_photos(report_id,storage_path,photo_type,is_public)
    values(p_report_id,p_photo_path,p_photo_type,true);
  end if;
end;
$$;

revoke all on function public.admin_update_report(uuid,public.report_status,public.report_priority,text,date,text,text,text,text) from public, anon;
grant execute on function public.admin_update_report(uuid,public.report_status,public.report_priority,text,date,text,text,text,text) to authenticated;

-- ===== 建立唯一里長管理者（完成 Auth 使用者建立後才執行） =====
-- 1. Supabase Dashboard > Authentication > Users > Add user，輸入里長電子郵件並設定密碼。
-- 2. 複製該使用者的 User UID。
-- 3. 將下方的 AUTH_USER_UUID 換成真實 UID，再取消註解執行。
-- insert into public.admin_users(auth_user_id, display_name, role)
-- values ('AUTH_USER_UUID'::uuid, '石磊里長', 'admin');

-- 可用以下查詢確認授權名單（不要把 UID 或 Email 公開張貼）：
-- select display_name, role, created_at from public.admin_users;
 

-- ===== 誤報案件軟刪除／恢復功能（新增功能；在既有專案執行一次） =====
-- 不實體刪除案件，保留通報人資料、照片及處理歷程供管理追查。
alter table public.reports
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references auth.users(id) on delete set null,
  add column if not exists deletion_reason text;

-- 公開案件 View 排除已刪除案件；民眾列表、地圖及案件查詢皆不再顯示。
create or replace view public.public_reports
with (security_barrier = true)
as
select
  id, case_number, category, location, latitude, longitude, description,
  status, priority, assigned_agency, expected_date, completed_at,
  created_at, updated_at
from public.reports
where is_public = true and deleted_at is null;

create or replace view public.public_report_photos
with (security_barrier = true)
as
select rp.id, rp.report_id, rp.storage_path, rp.photo_type, rp.created_at
from public.report_photos rp
join public.reports r on r.id = rp.report_id
where r.is_public = true and r.deleted_at is null and rp.is_public = true;

create or replace view public.public_report_updates
with (security_barrier = true)
as
select
  ru.id, ru.report_id, r.case_number, ru.new_status, ru.public_reply, ru.created_at
from public.report_updates ru
join public.reports r on r.id = ru.report_id
where r.is_public = true and r.deleted_at is null;

-- 僅已授權管理者可執行軟刪除。
create or replace function public.admin_soft_delete_report(
  p_report_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'unauthorized';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 2 or char_length(trim(p_reason)) > 500 then
    raise exception 'deletion_reason_required';
  end if;

  update public.reports
  set deleted_at = now(),
      deleted_by = auth.uid(),
      deletion_reason = trim(p_reason),
      updated_at = now()
  where id = p_report_id and deleted_at is null;

  if not found then
    raise exception 'case_not_found_or_already_deleted';
  end if;
end;
$$;

-- 僅已授權管理者可恢復案件。
create or replace function public.admin_restore_report(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'unauthorized';
  end if;

  update public.reports
  set deleted_at = null,
      deleted_by = null,
      deletion_reason = null,
      updated_at = now()
  where id = p_report_id and deleted_at is not null;

  if not found then
    raise exception 'case_not_found_or_not_deleted';
  end if;
end;
$$;

revoke all on function public.admin_soft_delete_report(uuid,text) from public, anon;
revoke all on function public.admin_restore_report(uuid) from public, anon;
grant execute on function public.admin_soft_delete_report(uuid,text) to authenticated;
grant execute on function public.admin_restore_report(uuid) to authenticated;
