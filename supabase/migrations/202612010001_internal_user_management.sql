create table public.internal_contact_accounts (
  contact_id uuid primary key references public.activity_contacts(id) on delete restrict,
  user_id uuid not null references public.user_accounts(user_id) on delete restrict,
  created_at timestamptz not null default now()
);
create index internal_contact_accounts_user_idx on public.internal_contact_accounts(user_id);
create index if not exists activities_contact_h17_idx on public.activities(contact_id) where deleted_at is null;
alter table public.internal_contact_accounts enable row level security;
revoke all on public.internal_contact_accounts from public, anon, authenticated;

create function public.can_manage_activity(p_activity_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select public.is_administrator() or (
    public.current_user_role() = 'operator' and exists (
      select 1 from public.activities a
      join public.activity_contacts c on c.id = a.contact_id and c.is_active and c.deleted_at is null
      join public.internal_contact_accounts l on l.contact_id = c.id
      where a.id = p_activity_id and a.deleted_at is null and l.user_id = (select auth.uid())
    )
  ) is true;
$$;

create function public.internal_activity_contacts()
returns setof public.activity_contacts language sql stable security definer set search_path = ''
as $$
  select c.* from public.activity_contacts c
  where c.deleted_at is null and c.is_active and (
    public.is_administrator() or (
      public.current_user_role() = 'operator' and exists (
        select 1 from public.internal_contact_accounts l
        where l.contact_id = c.id and l.user_id = (select auth.uid())
      )
    )
  ) order by c.is_default desc, c.label;
$$;

create function public.bind_internal_contact(p_contact_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(1742017);
  if not exists (select 1 from public.user_accounts a join public.people p on p.id = a.person_id
    where a.user_id = p_user_id and a.role in ('administrator', 'operator') and a.deleted_at is null and p.deleted_at is null)
    or not exists (select 1 from public.activity_contacts where id = p_contact_id and is_active and deleted_at is null)
  then raise exception 'INVALID_INTERNAL_CONTACT'; end if;
  insert into public.internal_contact_accounts(contact_id, user_id) values (p_contact_id, p_user_id)
  on conflict do nothing;
  if not found then
    if exists (select 1 from public.internal_contact_accounts where contact_id = p_contact_id and user_id = p_user_id) then return; end if;
    raise exception 'CONTACT_ALREADY_LINKED';
  end if;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, new_data)
  values (auth.uid(), 'internal_contact.linked', 'activity_contact', p_contact_id, jsonb_build_object('user_id', p_user_id));
end;
$$;

create function public.match_internal_contacts(p_user_id uuid default null, p_actor_id uuid default null)
returns void language sql security definer set search_path = ''
as $$
  with matches as (
    select c.id, array_agg(a.user_id) as owners
    from public.activity_contacts c
    join auth.users u on lower(btrim(c.email)) = lower(btrim(u.email))
    join public.user_accounts a on a.user_id = u.id and a.is_active and a.deleted_at is null
      and a.role in ('operator', 'administrator')
    join public.people p on p.id = a.person_id and p.deleted_at is null
    where c.is_active and c.deleted_at is null
    group by c.id having count(*) = 1
  ), linked as (
    insert into public.internal_contact_accounts(contact_id, user_id)
    select id, owners[1] from matches where p_user_id is null or owners[1] = p_user_id
    on conflict do nothing returning contact_id, user_id
  )
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, new_data)
  select coalesce(p_actor_id, auth.uid()), 'internal_contact.matched', 'activity_contact', contact_id, jsonb_build_object('user_id', user_id)
  from linked;
$$;

create function public.create_contact_for_internal_account(p_user_id uuid, p_contact jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_contact uuid;
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  insert into public.activity_contacts(label, contact_name, whatsapp_phone, email)
  values (btrim(p_contact->>'label'), btrim(p_contact->>'contact_name'),
    btrim(p_contact->>'whatsapp_phone'), nullif(lower(btrim(p_contact->>'email')), ''))
  returning id into v_contact;
  perform public.bind_internal_contact(v_contact, p_user_id);
  return v_contact;
end;
$$;

create function public.find_internal_identity(p_document_type public.document_type, p_document_number text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  return (
    select jsonb_build_object('person_id', p.id, 'name', concat_ws(' ', p.first_names, p.last_names),
      'person_deleted', p.deleted_at is not null, 'user_id', a.user_id, 'role', a.role,
      'active', a.is_active, 'account_deleted', a.deleted_at is not null)
    from public.people p left join lateral (
      select * from public.user_accounts ua where ua.person_id = p.id
      order by (ua.deleted_at is null) desc, ua.created_at desc limit 1
    ) a on true
    where p.document_type = p_document_type and p.document_number = upper(btrim(p_document_number))
  );
end;
$$;

create function public.link_new_internal_account(p_actor_id uuid, p_user_id uuid, p_profile jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.user_role := (p_profile->>'role')::public.user_role;
  v_document_type public.document_type := (p_profile->>'document_type')::public.document_type;
  v_document text := upper(btrim(p_profile->>'document_number'));
  v_email text := lower(btrim(p_profile->>'email'));
  v_person_id uuid;
  v_deleted_at timestamptz;
begin
  perform pg_catalog.pg_advisory_xact_lock(1742017);
  if not exists (select 1 from public.user_accounts a join public.people p on p.id = a.person_id
    where a.user_id = p_actor_id and a.role = 'administrator' and a.is_active and a.deleted_at is null and p.deleted_at is null)
  then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if v_role is null or v_role not in ('operator', 'administrator') or v_document_type is null
    or v_document is null or (v_document_type = 'dni' and v_document !~ '^[0-9]{8}$')
    or (v_document_type = 'ce' and v_document !~ '^[A-Z0-9]{6,20}$')
    or not exists (select 1 from auth.users where id = p_user_id and lower(btrim(email)) = v_email)
  then raise exception 'INVALID_INTERNAL_IDENTITY'; end if;
  perform pg_catalog.pg_advisory_xact_lock(hashtextextended('campus-account:' || v_document_type::text || ':' || v_document, 0));
  select id, deleted_at into v_person_id, v_deleted_at from public.people
  where document_type = v_document_type and document_number = v_document for update;
  if v_deleted_at is not null or exists (select 1 from public.user_accounts where person_id = v_person_id or user_id = p_user_id)
    or exists (select 1 from public.people where lower(btrim(email)) = v_email and id is distinct from v_person_id and deleted_at is null)
  then raise exception 'INTERNAL_ACCOUNT_EXISTS'; end if;
  if v_person_id is null then
    insert into public.people(document_type, document_number, first_names, last_names, email, phone, job_title)
    values (v_document_type, v_document, btrim(p_profile->>'first_names'), btrim(p_profile->>'last_names'),
      v_email, btrim(p_profile->>'phone'), btrim(p_profile->>'job_title'))
    returning id into v_person_id;
  elsif (p_profile->>'confirmed_person_id')::uuid is distinct from v_person_id then
    raise exception 'CONFIRM_EXISTING_PERSON';
  end if;
  insert into public.user_accounts(user_id, person_id, role) values (p_user_id, v_person_id, v_role);
  perform public.match_internal_contacts(p_user_id, p_actor_id);
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, new_data)
  values (p_actor_id, 'internal_user.created', 'user_account', p_user_id, jsonb_build_object('role', v_role, 'person_id', v_person_id));
  return p_user_id;
end;
$$;

create function public.is_current_internal_activity(p_activity_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.activities a
    left join lateral (
      select max(coalesce(d.ends_at, ((d.starts_at at time zone 'America/Lima')::date + 1)::timestamp at time zone 'America/Lima')) as last_end
      from public.activity_dates d where d.activity_id = a.id and d.deleted_at is null
    ) dates on true
    where a.id = p_activity_id and a.deleted_at is null and a.status in ('draft', 'published')
      and (a.status = 'draft' or dates.last_end is null or dates.last_end > statement_timestamp())
  );
$$;

create function public.change_internal_account(p_user_id uuid, p_role public.user_role, p_active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_old public.user_accounts%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(1742017);
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  select a.* into v_old from public.user_accounts a join public.people p on p.id = a.person_id
  where a.user_id = p_user_id and a.role in ('administrator', 'operator') and a.deleted_at is null and p.deleted_at is null for update of a;
  if not found or p_active is null or p_role is null or p_role not in ('administrator','operator')
  then raise exception 'INVALID_INTERNAL_ACCOUNT'; end if;
  if p_user_id = auth.uid() and (not p_active or p_role <> 'administrator')
  then raise exception 'SELF_ACCESS_CHANGE'; end if;
  if v_old.is_active and v_old.role = 'administrator' and (not p_active or p_role <> 'administrator')
    and not exists (select 1 from public.user_accounts a join public.people p on p.id = a.person_id
      where a.user_id <> p_user_id and a.is_active and a.deleted_at is null and p.deleted_at is null and a.role = 'administrator')
  then raise exception 'LAST_ADMINISTRATOR'; end if;
  if v_old.is_active and not p_active and exists (
    select 1 from public.activities a join public.internal_contact_accounts l on l.contact_id = a.contact_id
    where l.user_id = p_user_id and public.is_current_internal_activity(a.id)
  ) then raise exception 'CURRENT_ACTIVITIES_ASSIGNED'; end if;
  if (v_old.role, v_old.is_active) is not distinct from (p_role, p_active) then return; end if;
  update public.user_accounts set role = p_role, is_active = p_active where user_id = p_user_id;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, old_data, new_data)
  values (auth.uid(), 'internal_user.access_changed', 'user_account', p_user_id,
    jsonb_build_object('role', v_old.role, 'is_active', v_old.is_active), jsonb_build_object('role', p_role, 'is_active', p_active));
end;
$$;

create function public.request_internal_password_change(p_user_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_operation uuid;
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  if not exists (select 1 from public.user_accounts a join public.people p on p.id = a.person_id
    where a.user_id = p_user_id and a.role in ('administrator', 'operator') and a.deleted_at is null and p.deleted_at is null)
  then raise exception 'INVALID_INTERNAL_ACCOUNT'; end if;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id)
  values (auth.uid(), 'internal_user.password_change_requested', 'user_account', p_user_id)
  returning id into v_operation;
  return v_operation;
end;
$$;

create function public.finish_internal_password_change(p_operation uuid, p_success boolean)
returns void language sql security definer set search_path = ''
as $$
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  select a.actor_user_id,
    case when p_success then 'internal_user.password_changed' else 'internal_user.password_change_failed' end,
    a.entity_type, a.entity_id, jsonb_build_object('request_id', a.id)
  from public.audit_logs a where a.id = p_operation and a.action = 'internal_user.password_change_requested';
$$;

create function public.list_internal_accounts(p_search text default '', p_role text default '', p_state text default '', p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  return (
    with accounts as (
      select a.user_id, a.role, a.is_active, p.first_names, p.last_names, p.document_number, p.job_title,
        u.email, p.phone
      from public.user_accounts a join auth.users u on u.id = a.user_id join public.people p on p.id = a.person_id
      where a.role in ('administrator', 'operator') and a.deleted_at is null and p.deleted_at is null
        and (p_role = '' or a.role::text = p_role)
        and (p_state = '' or a.is_active = (p_state = 'active'))
        and strpos(lower(concat_ws(' ', p.first_names, p.last_names, u.email, p.document_number)), lower(btrim(p_search))) > 0
    ), page as (
      select * from accounts order by last_names, first_names, user_id limit 25 offset greatest(p_offset, 0)
    )
    select jsonb_build_object('total', (select count(*) from accounts), 'accounts',
      coalesce((select jsonb_agg(to_jsonb(page) order by page.last_names, page.first_names, page.user_id) from page), '[]'::jsonb))
  );
end;
$$;

create function public.get_internal_account(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_administrator() then raise exception 'UNAUTHORIZED' using errcode = '42501'; end if;
  return (
    select jsonb_build_object('user_id', a.user_id, 'role', a.role, 'is_active', a.is_active, 'email', u.email,
      'first_names', p.first_names, 'last_names', p.last_names, 'document_number', p.document_number,
      'job_title', p.job_title, 'phone', p.phone,
      'contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label) order by c.label), '[]'::jsonb)
        from public.internal_contact_accounts l join public.activity_contacts c on c.id = l.contact_id
        where l.user_id = a.user_id),
      'available_contacts', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label) order by c.label), '[]'::jsonb)
        from public.activity_contacts c where c.is_active and c.deleted_at is null
        and not exists (select 1 from public.internal_contact_accounts l where l.contact_id = c.id)),
      'activities', (select coalesce(jsonb_agg(jsonb_build_object('id', ac.id, 'title', ac.title, 'type', ac.type, 'status', ac.status,
        'is_current', public.is_current_internal_activity(ac.id))
        order by ac.title), '[]'::jsonb)
        from public.internal_contact_accounts l join public.activities ac on ac.contact_id = l.contact_id
        where l.user_id = a.user_id and ac.deleted_at is null))
    from public.user_accounts a join auth.users u on u.id = a.user_id join public.people p on p.id = a.person_id
    where a.user_id = p_user_id and a.role in ('administrator', 'operator') and a.deleted_at is null and p.deleted_at is null
  );
end;
$$;

revoke all on function public.can_manage_activity(uuid), public.internal_activity_contacts(),
  public.bind_internal_contact(uuid, uuid), public.match_internal_contacts(uuid, uuid), public.is_current_internal_activity(uuid),
  public.create_contact_for_internal_account(uuid, jsonb),
  public.find_internal_identity(public.document_type, text), public.link_new_internal_account(uuid, uuid, jsonb),
  public.change_internal_account(uuid, public.user_role, boolean), public.request_internal_password_change(uuid),
  public.finish_internal_password_change(uuid, boolean), public.list_internal_accounts(text, text, text, integer),
  public.get_internal_account(uuid) from public, anon, authenticated;
grant execute on function public.can_manage_activity(uuid), public.internal_activity_contacts(),
  public.bind_internal_contact(uuid, uuid), public.find_internal_identity(public.document_type, text),
  public.create_contact_for_internal_account(uuid, jsonb),
  public.change_internal_account(uuid, public.user_role, boolean), public.request_internal_password_change(uuid),
  public.list_internal_accounts(text, text, text, integer), public.get_internal_account(uuid) to authenticated;
grant execute on function public.link_new_internal_account(uuid, uuid, jsonb),
  public.finish_internal_password_change(uuid, boolean) to service_role;

select public.match_internal_contacts();
