-- The version is part of the stored PDF path, not the immutable template snapshot.
create function public.is_pending_institutional_participant_pdf(
  p_certificate public.certificates, p_template public.certificate_templates
) returns boolean language sql stable set search_path = '' as $$
  select p_certificate.certificate_type = 'activity'
    and p_certificate.recipient_type = 'participant'
    and p_certificate.status = 'issued'
    and p_certificate.deleted_at is null
    and p_certificate.file_path like ('issued/' || p_certificate.id::text || '/%.pdf')
    and p_certificate.file_path not like ('issued/' || p_certificate.id::text || '/institucional-v1-%')
    and nullif(coalesce(p_certificate.template_snapshot, p_template.legacy_snapshot, to_jsonb(p_template))->>'background_path', '') is null;
$$;
revoke all on function public.is_pending_institutional_participant_pdf(public.certificates, public.certificate_templates)
  from public, anon, authenticated;

create function public.get_pending_activity_certificate_design(
  p_activity_id uuid, p_after_id uuid default null, p_limit integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active_admin() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if p_activity_id is null or p_limit is null or p_limit not between 0 and 10
  then raise exception 'VALIDATION_ERROR' using errcode = '22023'; end if;
  if not exists (select 1 from public.activities where id = p_activity_id and deleted_at is null and status <> 'archived')
  then raise exception 'ACTIVITY_NOT_AVAILABLE' using errcode = 'P0001'; end if;

  return (
    with pending as materialized (
      select c.id, c.certificate_code
      from public.registrations r
      join public.certificates c on c.registration_id = r.id
      join public.certificate_templates t on t.id = c.template_id
      where r.activity_id = p_activity_id and r.deleted_at is null
        and public.is_pending_institutional_participant_pdf(c, t)
    ), batch as (
      select * from pending where p_after_id is null or id > p_after_id order by id limit p_limit
    )
    select jsonb_build_object(
      'pending_count', (select count(*) from pending),
      'batch', coalesce((select jsonb_agg(to_jsonb(batch) order by id) from batch), '[]'::jsonb)
    )
  );
end;
$$;

create function public.replace_activity_certificate_design(
  p_activity_id uuid, p_certificate_id uuid, p_expected_file_path text, p_new_file_path text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_certificate public.certificates%rowtype;
  v_template public.certificate_templates%rowtype;
begin
  if not public.is_active_admin() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if p_activity_id is null or p_certificate_id is null or p_expected_file_path is null or p_new_file_path is null
    or p_new_file_path !~ ('^issued/' || p_certificate_id::text || '/institucional-v1-[A-Za-z0-9-]+[.]pdf$')
    or p_expected_file_path = p_new_file_path
  then raise exception 'VALIDATION_ERROR' using errcode = '22023'; end if;
  perform 1 from public.activities where id = p_activity_id and deleted_at is null and status <> 'archived' for share;
  if not found then raise exception 'ACTIVITY_NOT_AVAILABLE' using errcode = 'P0001'; end if;

  select * into v_certificate from public.certificates where id = p_certificate_id for update;
  if not found or not exists (select 1 from public.registrations where id = v_certificate.registration_id
    and activity_id = p_activity_id and deleted_at is null)
  then raise exception 'CERTIFICATE_ACTIVITY_MISMATCH' using errcode = 'P0001'; end if;
  if v_certificate.file_path is distinct from p_expected_file_path
  then raise exception 'CERTIFICATE_CHANGED' using errcode = '40001'; end if;
  select * into v_template from public.certificate_templates where id = v_certificate.template_id for share;
  if not found or not coalesce(public.is_pending_institutional_participant_pdf(v_certificate, v_template), false)
  then raise exception 'CERTIFICATE_DESIGN_NOT_PENDING' using errcode = 'P0001'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'certificates' and name = p_new_file_path)
  then raise exception 'CERTIFICATE_FILE_NOT_FOUND' using errcode = 'P0001'; end if;

  update public.certificates set file_path = p_new_file_path where id = v_certificate.id;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, old_data, new_data)
  values (auth.uid(), 'certificate.institutional_design_applied', 'certificate', v_certificate.id,
    jsonb_build_object('file_path', p_expected_file_path),
    jsonb_build_object('file_path', p_new_file_path, 'design', 'institucional-v1'));
  return true;
end;
$$;

revoke all on function public.get_pending_activity_certificate_design(uuid, uuid, integer) from public, anon;
revoke all on function public.replace_activity_certificate_design(uuid, uuid, text, text) from public, anon;
grant execute on function public.get_pending_activity_certificate_design(uuid, uuid, integer) to authenticated, service_role;
grant execute on function public.replace_activity_certificate_design(uuid, uuid, text, text) to authenticated, service_role;

-- Accept both forms during deployment. A new file must still match the active lease.
create or replace function public.finalize_activity_certificate_batch_item(
  p_item_id uuid, p_lease_token uuid, p_certificate_id uuid, p_file_path text, p_public_base_url text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_item public.certificate_issue_batch_items%rowtype;
  v_directory text := 'issued/' || p_certificate_id::text || '/';
begin
  if not public.is_active_admin() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  select * into v_item from public.certificate_issue_batch_items where id = p_item_id for update;
  if not found or v_item.state <> 'processing' or v_item.lease_token is distinct from p_lease_token
    or v_item.lease_until <= now() then return false; end if;
  if not public.activity_certificate_batch_eligible(v_item.registration_id)
    or not exists (select 1 from public.certificates c where c.id = p_certificate_id
      and c.registration_id = v_item.registration_id and c.certificate_type = 'activity'
      and c.status = 'issued' and c.deleted_at is null)
    or p_file_path is null or p_file_path not in (
      v_directory || p_lease_token::text || '.pdf',
      v_directory || 'institucional-v1-' || p_lease_token::text || '.pdf'
    )
  then raise exception 'CERTIFICATE_NOT_ELIGIBLE' using errcode = 'P0001'; end if;
  perform public.finalize_activity_certificate(p_certificate_id, p_file_path, p_public_base_url);
  update public.certificate_issue_batch_items set state = 'issued', lease_token = null, lease_until = null,
    updated_at = now() where id = p_item_id;
  return true;
end;
$$;
