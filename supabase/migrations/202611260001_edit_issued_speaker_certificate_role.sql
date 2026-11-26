create function public.replace_speaker_certificate_role(
  p_activity_id uuid, p_certificate_id uuid, p_expected_file_path text, p_new_file_path text, p_new_role text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_certificate public.certificates%rowtype;
  v_role text := btrim(p_new_role);
begin
  if not public.is_active_admin() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if p_activity_id is null or p_certificate_id is null or v_role is null
    or length(v_role) not between 2 and 120 or v_role ~ '[[:cntrl:]]'
    or p_expected_file_path is null or p_new_file_path is null
    or p_expected_file_path not like ('issued/' || p_certificate_id::text || '/%.pdf')
    or p_new_file_path !~ ('^issued/' || p_certificate_id::text || '/[A-Za-z0-9-]+[.]pdf$')
    or p_new_file_path = p_expected_file_path
  then raise exception 'VALIDATION_ERROR' using errcode = '22023'; end if;

  perform 1 from public.activities where id = p_activity_id and status <> 'archived' and deleted_at is null for share;
  if not found then raise exception 'ACTIVITY_ARCHIVED' using errcode = 'P0001'; end if;

  select * into v_certificate from public.certificates
  where id = p_certificate_id and activity_id = p_activity_id and certificate_type = 'activity'
    and recipient_type = 'speaker' and status = 'issued' and deleted_at is null and file_path is not null
  for update;
  if not found then raise exception 'CERTIFICATE_NOT_AVAILABLE' using errcode = 'P0001'; end if;
  if v_certificate.file_path is distinct from p_expected_file_path
  then raise exception 'CERTIFICATE_CHANGED' using errcode = '40001'; end if;
  if v_certificate.condition_snapshot is not distinct from v_role
  then raise exception 'ROLE_UNCHANGED' using errcode = '22023'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'certificates' and name = p_new_file_path)
  then raise exception 'CERTIFICATE_FILE_NOT_FOUND' using errcode = 'P0001'; end if;

  update public.certificates set condition_snapshot = v_role, file_path = p_new_file_path
  where id = p_certificate_id;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, old_data, new_data)
  values (auth.uid(), 'speaker_certificate.role_corrected', 'certificate', p_certificate_id,
    jsonb_build_object('condition_snapshot', v_certificate.condition_snapshot, 'file_path', p_expected_file_path),
    jsonb_build_object('condition_snapshot', v_role, 'file_path', p_new_file_path));
  return true;
end;
$$;

revoke all on function public.replace_speaker_certificate_role(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.replace_speaker_certificate_role(uuid, uuid, text, text, text) to authenticated, service_role;
