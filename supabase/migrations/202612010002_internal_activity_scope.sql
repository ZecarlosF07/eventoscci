-- Legacy broad guards now protect global administration. Activity entry points opt into scope.
create or replace function public.is_internal_user()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_administrator(); $$;

create function public.has_internal_session()
returns boolean language sql stable security definer set search_path = ''
as $$ select public.is_administrator() or coalesce(public.current_user_role() = 'operator', false); $$;

create function public.can_save_internal_activity(p_input jsonb)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_activity uuid := nullif(p_input->>'id', '')::uuid;
  v_contact uuid := nullif(p_input->>'contact_id', '')::uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(1742017);
  if public.is_administrator() then
    if v_activity is not null and exists (select 1 from public.activities where id = v_activity and contact_id is distinct from v_contact)
      and v_contact is not null and exists (
        select 1 from public.internal_contact_accounts l join public.user_accounts ua on ua.user_id = l.user_id
        join public.people p on p.id = ua.person_id
        where l.contact_id = v_contact and (not ua.is_active or ua.deleted_at is not null or p.deleted_at is not null)
      )
    then raise exception 'INACTIVE_ACTIVITY_RESPONSIBLE'; end if;
    return true;
  end if;
  if public.current_user_role() is distinct from 'operator' then return false; end if;
  if v_activity is not null then
    return public.can_manage_activity(v_activity) and exists (
      select 1 from public.activities where id = v_activity and contact_id = v_contact);
  end if;
  return exists (select 1 from public.internal_activity_contacts() c where c.id = v_contact);
end;
$$;

create function public.lock_internal_activity_scope(p_activity_id uuid)
returns boolean language plpgsql volatile security definer set search_path = ''
as $$
begin
  -- Synchronize with account state and the contact changes made by save_activity.
  perform pg_catalog.pg_advisory_xact_lock(1742017);
  return public.can_manage_activity(p_activity_id);
end;
$$;

create function public.can_manage_owned_storage_path(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.has_internal_session() and case
    when split_part(p_path, '/', 1) = 'staging' then split_part(p_path, '/', 2) = auth.uid()::text
      and split_part(p_path, '/', 3) ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'
      and split_part(p_path, '/', 4) = ''
    when split_part(p_path, '/', 1) ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then public.can_manage_activity(split_part(p_path, '/', 1)::uuid)
    else false
  end;
$$;

create function public.can_manage_issued_storage_path(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select split_part(p_path, '/', 1) = 'issued' and exists (
    select 1 from public.certificates c where c.certificate_type = 'activity' and c.deleted_at is null
      and c.id::text = split_part(p_path, '/', 2) and public.can_manage_activity(coalesce(c.activity_id,
        (select r.activity_id from public.registrations r where r.id = c.registration_id)))
  );
$$;

create function public.update_internal_activity_media(p_activity_id uuid, p_banner text, p_program text[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.lock_internal_activity_scope(p_activity_id) then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if (p_banner is not null and p_banner not like p_activity_id::text || '/%')
    or exists (select 1 from unnest(p_program) entry
      where entry not like p_activity_id::text || '/program/%'
      and not exists (select 1 from public.activities a where a.id = p_activity_id and entry = any(a.program_image_paths)))
  then raise exception 'INVALID_ACTIVITY_MEDIA'; end if;
  update public.activities set banner_path = coalesce(p_banner, banner_path), program_image_paths = p_program
  where id = p_activity_id and deleted_at is null;
  if not found then raise exception 'ACTIVITY_NOT_FOUND'; end if;
end;
$$;

create function public.audit_activity_responsible_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if old.contact_id is distinct from new.contact_id then
    if auth.uid() is not null then
      perform pg_catalog.pg_advisory_xact_lock(1742017);
      if public.is_current_internal_activity(new.id)
        and exists(select 1 from public.internal_contact_accounts where contact_id = old.contact_id)
        and not exists (
          select 1 from public.internal_contact_accounts l
          join public.activity_contacts c on c.id = l.contact_id and c.is_active and c.deleted_at is null
          join public.user_accounts ua on ua.user_id = l.user_id and ua.is_active and ua.deleted_at is null
          join public.people p on p.id = ua.person_id and p.deleted_at is null
          where l.contact_id = new.contact_id
        )
      then raise exception 'INACTIVE_ACTIVITY_RESPONSIBLE'; end if;
    end if;
    insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, old_data, new_data)
    values (auth.uid(), 'activity.contact_reassigned', 'activity', new.id,
      jsonb_build_object('contact_id', old.contact_id, 'user_id', (select user_id from public.internal_contact_accounts where contact_id = old.contact_id)),
      jsonb_build_object('contact_id', new.contact_id, 'user_id', (select user_id from public.internal_contact_accounts where contact_id = new.contact_id)));
  end if;
  return new;
end;
$$;
create trigger audit_activity_responsible_change after update of contact_id on public.activities
for each row execute function public.audit_activity_responsible_change();

-- Preserve existing operation bodies and validations. Replace entry-point authorization
-- guards explicitly. Unrecognized legacy guards keep complete-administrator access only.
do $$
declare
  item record;
  fn record;
  source text;
  rewritten text;
  guard_pattern constant text := '(public\.(is_internal_user|is_active_admin)\(\))';
begin
  for item in
    select * from (values
      ('save_activity', 'public.can_save_internal_activity(p_activity)'),
      ('save_activity_without_presale', 'public.can_save_internal_activity(p_activity)'),
      ('save_activity_without_student_policy', 'public.can_save_internal_activity(p_activity)'),
      ('save_activity_without_passes', 'public.can_save_internal_activity(p_activity)'),
      ('save_activity_without_listing', 'public.can_save_internal_activity(p_activity)'),
      ('save_activity_with_legacy_virtual_url', 'public.can_save_internal_activity(p_activity)'),
      ('set_activity_status', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('set_activity_status_without_virtual_validation', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('soft_delete_activity', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('confirm_registration', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('confirm_registration_individual', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('cancel_registration', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('cancel_registration_without_pass_notice', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('reactivate_registration', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('verify_individual_registration_payment', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('register_activity_certificate_request_admin', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('verify_activity_certificate_payment', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('revert_activity_certificate_payment', 'public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_id))'),
      ('verify_member_group_payment', 'public.lock_internal_activity_scope((select activity_id from public.member_group_requests where id = p_request_id))'),
      ('correct_member_group_billing', 'public.lock_internal_activity_scope((select activity_id from public.member_group_requests where id = p_request_id))'),
      ('correct_member_group_billing_before_guard', 'public.lock_internal_activity_scope((select activity_id from public.member_group_requests where id = p_request_id))'),
      ('correct_participation_billing', 'public.lock_internal_activity_scope(case when p_kind = ''group'' then (select activity_id from public.member_group_requests where id = p_request_id) else (select activity_id from public.registrations where id = p_request_id) end)'),
      ('transfer_member_complimentary_pass', 'public.lock_internal_activity_scope((select activity_id from public.member_complimentary_passes where id = p_pass_id))'),
      ('get_participation_billing_companies', 'public.can_manage_activity(p_activity_id)'),
      ('list_member_group_requests_without_passes', '(public.is_administrator() or (p_activity_id is not null and public.can_manage_activity(p_activity_id)))'),
      ('get_activity_certificate_candidates', 'public.can_manage_activity(p_activity_id)'),
      ('get_activity_certificate_candidates_filtered', 'public.can_manage_activity(p_activity_id)'),
      ('get_activity_certificate_batch', 'public.can_manage_activity(p_activity_id)'),
      ('count_recoverable_activity_certificates', 'public.can_manage_activity(p_activity_id)'),
      ('get_pending_activity_certificate_design', 'public.can_manage_activity(p_activity_id)'),
      ('start_activity_certificate_batch', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('claim_activity_certificate_batch_item', 'public.lock_internal_activity_scope((select activity_id from public.certificate_issue_batches where id = p_batch_id))'),
      ('finish_activity_certificate_batch_item', 'public.lock_internal_activity_scope((select b.activity_id from public.certificate_issue_batch_items i join public.certificate_issue_batches b on b.id = i.batch_id where i.id = p_item_id))'),
      ('finalize_activity_certificate_batch_item', 'public.lock_internal_activity_scope((select b.activity_id from public.certificate_issue_batch_items i join public.certificate_issue_batches b on b.id = i.batch_id where i.id = p_item_id))'),
      ('get_speaker_certificate_candidates', 'public.can_manage_activity(p_activity_id)'),
      ('prepare_speaker_certificates', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('replace_speaker_certificate_role', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('replace_activity_certificate_hours', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('replace_activity_certificate_details', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('replace_activity_certificate_design', 'public.lock_internal_activity_scope(p_activity_id)'),
      ('claim_speaker_certificate', 'public.lock_internal_activity_scope((select activity_id from public.certificates where id = p_certificate_id))'),
      ('finalize_speaker_certificate', 'public.lock_internal_activity_scope((select activity_id from public.certificates where id = p_certificate_id))'),
      ('replace_speaker_certificate_file', 'public.lock_internal_activity_scope((select activity_id from public.certificates where id = p_certificate_id))'),
      ('finalize_activity_certificate', 'public.lock_internal_activity_scope((select coalesce(c.activity_id, r.activity_id) from public.certificates c left join public.registrations r on r.id = c.registration_id where c.id = p_certificate_id))'),
      ('abandon_unfinalized_certificate', 'public.lock_internal_activity_scope((select coalesce(c.activity_id, r.activity_id) from public.certificates c left join public.registrations r on r.id = c.registration_id where c.id = p_certificate_id))'),
      ('revoke_certificate', 'public.lock_internal_activity_scope((select coalesce(c.activity_id, r.activity_id) from public.certificates c left join public.registrations r on r.id = c.registration_id where c.id = p_certificate_id))'),
      ('replace_certificate_document', 'public.lock_internal_activity_scope((select coalesce(c.activity_id, r.activity_id) from public.certificates c left join public.registrations r on r.id = c.registration_id where c.id = p_certificate_id))'),
      ('set_attendance_status', '(public.is_administrator() or (public.lock_internal_activity_scope((select r.activity_id from public.attendance t join public.registrations r on r.id = t.registration_id where t.id = p_attendance_ids[1])) and not exists (select 1 from unnest(p_attendance_ids) item_id left join public.attendance t on t.id = item_id left join public.registrations r on r.id = t.registration_id where not public.can_manage_activity(r.activity_id))))'),
      ('prepare_activity_certificates', '(public.is_administrator() or (public.lock_internal_activity_scope((select activity_id from public.registrations where id = p_registration_ids[1])) and not exists (select 1 from unnest(p_registration_ids) item_id left join public.registrations r on r.id = item_id where not public.can_manage_activity(r.activity_id))))')
    ) definitions(name, condition)
    where exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = definitions.name)
  loop
    for fn in select p.oid, p.pronargs from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = item.name
    loop
      source := pg_catalog.pg_get_functiondef(fn.oid);
      if source !~ ('if not ' || guard_pattern || ' then') then
        continue; -- An overload may delegate to the protected entry point.
      end if;
      rewritten := regexp_replace(source, 'if not ' || guard_pattern || ' then', 'if not ' || item.condition || ' then');
      execute rewritten;
    end loop;
  end loop;
  for fn in select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('get_certificate_activity_summaries', 'get_speaker_certificate_activity_summaries')
      and p.pronargs = 4
  loop
    source := pg_catalog.pg_get_functiondef(fn.oid);
    rewritten := regexp_replace(source, 'if not ' || guard_pattern || ' then', 'if not public.has_internal_session() then');
    rewritten := replace(rewritten, 'where activity.deleted_at is null',
      'where activity.deleted_at is null and public.can_manage_activity(activity.id)');
    if source = rewritten or strpos(rewritten, 'public.can_manage_activity(activity.id)') = 0 then
      raise exception 'H17_CERTIFICATE_SUMMARY_BASELINE_CHANGED';
    end if;
    execute rewritten;
  end loop;
end;
$$;

create policy h17_activity_read on public.activities for select to authenticated using (public.can_manage_activity(id));
create policy h17_activity_dates_read on public.activity_dates for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_activity_speakers_read on public.activity_speakers for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_activity_private_read on public.activity_virtual_access for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_activity_reminders_read on public.activity_virtual_reminders for select to authenticated using (
  exists (select 1 from public.registrations r where r.id = registration_id and public.can_manage_activity(r.activity_id)));
create policy h17_registrations_read on public.registrations for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_attendance_read on public.attendance for select to authenticated using (
  exists (select 1 from public.registrations r where r.id = registration_id and public.can_manage_activity(r.activity_id)));
create policy h17_group_read on public.member_group_requests for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_group_payments_read on public.member_group_payments for select to authenticated using (
  exists (select 1 from public.member_group_requests g where g.id = request_id and public.can_manage_activity(g.activity_id)));
create policy h17_group_allocations_read on public.member_group_payment_allocations for select to authenticated using (
  exists (select 1 from public.registrations r where r.id = registration_id and public.can_manage_activity(r.activity_id)));
create policy h17_company_passes_read on public.member_complimentary_passes for select to authenticated using (public.can_manage_activity(activity_id));
create policy h17_individual_payments_read on public.individual_registration_payments for select to authenticated using (
  exists (select 1 from public.registrations r where r.id = registration_id and public.can_manage_activity(r.activity_id)));
create policy h17_billing_read on public.registration_billing_details for select to authenticated using (
  exists (select 1 from public.registrations r where r.id = registration_id and public.can_manage_activity(r.activity_id)));
create policy h17_certificate_read on public.certificates for select to authenticated using (
  certificate_type = 'activity' and public.can_manage_activity(coalesce(activity_id,
    (select r.activity_id from public.registrations r where r.id = registration_id))));
create policy h17_pass_audit_read on public.audit_logs for select to authenticated using (
  action in ('member_group.complimentary_pass_assigned', 'member_group.complimentary_pass_transferred')
  and exists (select 1 from public.member_complimentary_passes p where p.id = entity_id and public.can_manage_activity(p.activity_id)));
create policy h17_people_read on public.people for select to authenticated using (deleted_at is null and (
  exists (select 1 from public.registrations r where r.person_id = people.id and r.deleted_at is null and public.can_manage_activity(r.activity_id))
  or exists (select 1 from public.member_group_requests g where g.coordinator_person_id = people.id and public.can_manage_activity(g.activity_id))
));
create policy h17_venues_choices on public.venues for select to authenticated using (public.has_internal_session() and is_active and deleted_at is null);
create policy h17_speakers_choices on public.speakers for select to authenticated using (public.has_internal_session() and is_active and deleted_at is null);
create policy h17_contacts_choices on public.activity_contacts for select to authenticated using (
  exists (select 1 from public.internal_activity_contacts() c where c.id = activity_contacts.id));
create policy h17_activity_templates_read on public.certificate_templates for select to authenticated using (
  public.has_internal_session() and scope = 'activity' and deleted_at is null);
create policy h17_activity_signers_read on public.certificate_template_signers for select to authenticated using (
  public.has_internal_session() and exists (select 1 from public.certificate_templates t where t.id = template_id and t.scope = 'activity' and t.deleted_at is null));
create policy h17_category_create on public.categories for insert to authenticated with check (
  is_active and deleted_at is null and exists (select 1 from public.internal_activity_contacts()));
create policy h17_venue_create on public.venues for insert to authenticated with check (
  is_active and deleted_at is null and exists (select 1 from public.internal_activity_contacts()));

-- A speaker's document may be consulted within an assigned activity, with shared editing
-- left to the complete administrator.
do $$
declare source text;
begin
  source := pg_catalog.pg_get_functiondef('public.get_speaker_document_context(uuid[])'::regprocedure);
  source := replace(source, 'if not public.is_internal_user() then', 'if not public.has_internal_session() then');
  source := replace(source, 'd.document_number is null or not history.has_certificates or public.is_administrator()',
    'public.is_administrator()');
  source := replace(source, 'where s.id = any(p_speaker_ids)',
    'where s.id = any(p_speaker_ids) and (public.is_administrator() or exists (
       select 1 from public.activity_speakers l where l.speaker_id = s.id and l.deleted_at is null
       and public.can_manage_activity(l.activity_id)))');
  if strpos(source, 'public.can_manage_activity(l.activity_id)') = 0 then raise exception 'H17_SPEAKER_SCOPE_BASELINE_CHANGED'; end if;
  execute source;
end;
$$;

create function public.create_internal_catalog_speaker(p_profile jsonb, p_document text default '')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid; v_document text := nullif(btrim(p_document), '');
begin
  if not public.has_internal_session() or not exists (select 1 from public.internal_activity_contacts())
  then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_profile->>'first_names', ''))) < 2
    or length(btrim(coalesce(p_profile->>'last_names', ''))) < 2
    or (v_document is not null and v_document !~ '^[0-9]{8}$')
  then raise exception 'VALIDATION_ERROR'; end if;
  insert into public.speakers(first_names, last_names, is_active, bio, organization, professional_title, specialties)
  values (btrim(p_profile->>'first_names'), btrim(p_profile->>'last_names'), true,
    p_profile->>'bio', p_profile->>'organization', p_profile->>'professional_title',
    coalesce(array(select jsonb_array_elements_text(p_profile->'specialties')), '{}'::text[]))
  returning id into v_id;
  if v_document is not null then
    insert into public.speaker_identity_documents(speaker_id, document_number) values (v_id, v_document)
    on conflict (document_number) do nothing;
    if not found then raise exception 'SPEAKER_DOCUMENT_ALREADY_EXISTS'; end if;
  end if;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id)
  values (auth.uid(), 'speaker.quick_created', 'speaker', v_id);
  return v_id;
end;
$$;
revoke all on function public.create_internal_catalog_speaker(jsonb, text) from public, anon, authenticated;
grant execute on function public.create_internal_catalog_speaker(jsonb, text) to authenticated;

-- Restrict the administrative summary without changing portal activity visibility.
do $$
declare source text := pg_catalog.pg_get_viewdef('public.activity_participation_base'::regclass, false);
begin
  execute 'create or replace view public.activity_participation_base with (security_invoker = true) as select scoped.* from ('
    || rtrim(rtrim(source), ';') || ') scoped where public.can_manage_activity(scoped.activity_id)';
end;
$$;

create policy h17_activity_images_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'activity-images' and public.can_manage_owned_storage_path(name));
create policy h17_activity_images_update on storage.objects for update to authenticated using (
  bucket_id = 'activity-images' and public.can_manage_owned_storage_path(name)) with check (
  bucket_id = 'activity-images' and public.can_manage_owned_storage_path(name));
create policy h17_activity_images_delete on storage.objects for delete to authenticated using (
  bucket_id = 'activity-images' and public.can_manage_owned_storage_path(name));
create policy h17_certificate_files_read on storage.objects for select to authenticated using (
  bucket_id = 'certificates' and public.can_manage_issued_storage_path(name));
create policy h17_certificate_files_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'certificates' and public.can_manage_issued_storage_path(name));
create policy h17_certificate_files_update on storage.objects for update to authenticated using (
  bucket_id = 'certificates' and public.can_manage_issued_storage_path(name)) with check (
  bucket_id = 'certificates' and public.can_manage_issued_storage_path(name));
create policy h17_certificate_files_delete on storage.objects for delete to authenticated using (
  bucket_id = 'certificates' and public.can_manage_issued_storage_path(name));

revoke execute on function public.has_internal_session(), public.can_save_internal_activity(jsonb),
  public.lock_internal_activity_scope(uuid), public.can_manage_owned_storage_path(text),
  public.can_manage_issued_storage_path(text), public.update_internal_activity_media(uuid, text, text[]),
  public.audit_activity_responsible_change() from public, anon, authenticated;
grant execute on function public.has_internal_session(), public.can_manage_owned_storage_path(text),
  public.can_manage_issued_storage_path(text), public.update_internal_activity_media(uuid, text, text[]) to authenticated;
