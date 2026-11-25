-- PDFs tagged with the previous design become eligible again. Existing files and snapshots stay intact.
create or replace function public.is_pending_institutional_participant_pdf(
  p_certificate public.certificates, p_template public.certificate_templates
) returns boolean language sql stable set search_path = '' as $$
  select p_certificate.certificate_type = 'activity'
    and p_certificate.recipient_type = 'participant'
    and p_certificate.status = 'issued'
    and p_certificate.deleted_at is null
    and p_certificate.file_path like ('issued/' || p_certificate.id::text || '/%.pdf')
    and p_certificate.file_path not like ('issued/' || p_certificate.id::text || '/institucional-v2-%')
    and nullif(coalesce(p_certificate.template_snapshot, p_template.legacy_snapshot, to_jsonb(p_template))->>'background_path', '') is null;
$$;

create or replace function public.replace_activity_certificate_design(
  p_activity_id uuid, p_certificate_id uuid, p_expected_file_path text, p_new_file_path text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_certificate public.certificates%rowtype;
  v_template public.certificate_templates%rowtype;
begin
  if not public.is_active_admin() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if p_activity_id is null or p_certificate_id is null or p_expected_file_path is null or p_new_file_path is null
    or p_new_file_path !~ ('^issued/' || p_certificate_id::text || '/institucional-v2-[A-Za-z0-9-]+[.]pdf$')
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
    jsonb_build_object('file_path', p_new_file_path, 'design', 'institucional-v2'));
  return true;
end;
$$;

-- An issuance already started before the new application deploy can still finish with its original lease.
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
      v_directory || 'institucional-v1-' || p_lease_token::text || '.pdf',
      v_directory || 'institucional-v2-' || p_lease_token::text || '.pdf'
    )
  then raise exception 'CERTIFICATE_NOT_ELIGIBLE' using errcode = 'P0001'; end if;
  perform public.finalize_activity_certificate(p_certificate_id, p_file_path, p_public_base_url);
  update public.certificate_issue_batch_items set state = 'issued', lease_token = null, lease_until = null,
    updated_at = now() where id = p_item_id;
  return true;
end;
$$;
