begin;
select no_plan();

select is(has_function_privilege('anon', 'public.get_pending_activity_certificate_design(uuid,uuid,integer)', 'EXECUTE'),
  false, 'anonymous users cannot list pending designs');
select is(has_function_privilege('anon', 'public.replace_activity_certificate_design(uuid,uuid,text,text)', 'EXECUTE'),
  false, 'anonymous users cannot replace designs');

insert into auth.users(id,email) values
 ('47000000-0000-4000-8000-000000000001','admin47@example.test'),
 ('47000000-0000-4000-8000-000000000002','student47@example.test'),
 ('47000000-0000-4000-8000-000000000003','operator47@example.test');
insert into public.people(id,document_type,document_number,first_names,last_names,email,phone,job_title) values
 ('47000000-0000-4000-8000-000000000010','dni','47100010','Admin','Prueba','admin47@example.test','947000010','Administración'),
 ('47000000-0000-4000-8000-000000000011','dni','47100011','Alumno','Prueba','student47@example.test','947000011','Estudiante'),
 ('47000000-0000-4000-8000-000000000012','dni','47100012','Operador','Prueba','operator47@example.test','947000012','Operador'),
 ('47000000-0000-4000-8000-000000000013','dni','47100013','Asistente','Prueba','participant47@example.test','947000013','Asistente');
insert into public.user_accounts(user_id,person_id,role) values
 ('47000000-0000-4000-8000-000000000001','47000000-0000-4000-8000-000000000010','administrator'),
 ('47000000-0000-4000-8000-000000000002','47000000-0000-4000-8000-000000000011','student'),
 ('47000000-0000-4000-8000-000000000003','47000000-0000-4000-8000-000000000012','operator');
insert into public.activities(id,type,title,slug,description,modality,is_free,status,certificate_mode,academic_hours) values
 ('47000000-0000-4000-8000-000000000020','training','Título actual','diseno-47','Prueba de diseño','in_person',true,'draft','included',125),
 ('47000000-0000-4000-8000-000000000021','event','Otra actividad','diseno-47-otra','Otra actividad','in_person',true,'draft','included',125);
insert into public.activity_contacts(id,label,contact_name,whatsapp_phone) values ('47000000-0000-4000-8000-000000000099','Contacto operativo H17','Responsable de prueba','949000099');
insert into public.internal_contact_accounts(contact_id,user_id) values ('47000000-0000-4000-8000-000000000099','47000000-0000-4000-8000-000000000003');
update public.activities set contact_id='47000000-0000-4000-8000-000000000099' where id in ('47000000-0000-4000-8000-000000000020');
insert into public.registrations(id,activity_id,person_id,registration_code,status,confirmed_at,certificate_mode_snapshot,job_title_snapshot) values
 ('47000000-0000-4000-8000-000000000030','47000000-0000-4000-8000-000000000020','47000000-0000-4000-8000-000000000010','CCI-REG-470','confirmed',now(),'included','Participante'),
 ('47000000-0000-4000-8000-000000000031','47000000-0000-4000-8000-000000000020','47000000-0000-4000-8000-000000000011','CCI-REG-471','confirmed',now(),'included','Participante'),
 ('47000000-0000-4000-8000-000000000032','47000000-0000-4000-8000-000000000020','47000000-0000-4000-8000-000000000012','CCI-REG-472','confirmed',now(),'included','Participante'),
 ('47000000-0000-4000-8000-000000000033','47000000-0000-4000-8000-000000000020','47000000-0000-4000-8000-000000000013','CCI-REG-473','confirmed',now(),'included','Participante');
insert into public.certificate_templates(id,name,scope,background_path) values
 ('47000000-0000-4000-8000-000000000060','Institucional de prueba','activity',null),
 ('47000000-0000-4000-8000-000000000061','Personalizado de prueba','activity','templates/47000000-0000-4000-8000-000000000061/fondo.png');
insert into public.certificates(
 id,person_id,template_id,registration_id,certificate_type,certificate_code,participant_name_snapshot,
 title_snapshot,academic_hours_snapshot,file_path,access_token,issued_at,condition_snapshot,date_text_snapshot
) select
 ('47000000-0000-4000-8000-00000000004' || n)::uuid, r.person_id,
 case when n = 2 then '47000000-0000-4000-8000-000000000061'::uuid else '47000000-0000-4000-8000-000000000060'::uuid end,
 r.id, 'activity', 'CCI-CERT-47' || n, 'Nombre original ' || n,
 'Título original', 100, 'issued/47000000-0000-4000-8000-00000000004' || n || '/'
 || case n when 1 then 'institucional-v2-emitido.pdf' when 3 then 'institucional-v1-emitido.pdf' else 'original.pdf' end,
 ('47000000-0000-4000-8000-00000000005' || n)::uuid, '2026-09-01T12:00:00Z', 'Participó', '01/09/2026'
from generate_series(0,3) as n
join public.registrations r on r.id = ('47000000-0000-4000-8000-00000000003' || n)::uuid;

create temp table original47 as select * from public.certificates where certificate_code='CCI-CERT-470';
grant select on original47 to authenticated;
create function pg_temp.list47(p_after uuid default null, p_limit integer default 0) returns jsonb language sql as $$
  select public.get_pending_activity_certificate_design('47000000-0000-4000-8000-000000000020', p_after, p_limit);
$$;
create function pg_temp.replace47(
  p_old text default 'issued/47000000-0000-4000-8000-000000000040/original.pdf',
  p_new text default 'issued/47000000-0000-4000-8000-000000000040/institucional-v2-nuevo.pdf',
  p_activity uuid default '47000000-0000-4000-8000-000000000020'
) returns boolean language sql as $$
  select public.replace_activity_certificate_design(p_activity, '47000000-0000-4000-8000-000000000040', p_old, p_new);
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','47000000-0000-4000-8000-000000000002',true);
select throws_ok($$select pg_temp.list47()$$, '42501', 'UNAUTHORIZED', 'students cannot list pending PDFs');
select throws_ok($$select pg_temp.replace47()$$, '42501', 'UNAUTHORIZED', 'students cannot update PDFs');
select set_config('request.jwt.claim.sub','47000000-0000-4000-8000-000000000003',true);
select is((pg_temp.list47()->>'pending_count')::int, 2, 'counts only outdated institutional participant PDFs');
select is(pg_temp.list47(p_limit=>1)->'batch'->0->>'certificate_code', 'CCI-CERT-470', 'first batch is limited and ordered');
select is(pg_temp.list47('47000000-0000-4000-8000-000000000040',1)->'batch'->0->>'certificate_code',
  'CCI-CERT-473', 'cursor includes the previous institutional design');
select throws_ok($$select pg_temp.replace47(p_new=>'issued/other/archivo.pdf')$$, '22023', 'VALIDATION_ERROR', 'rejects invalid PDF path');
select throws_ok($$select pg_temp.replace47(p_new=>'issued/47000000-0000-4000-8000-000000000040/institucional-v1-nuevo.pdf')$$,
  '22023', 'VALIDATION_ERROR', 'cannot regenerate with the previous design version');
select throws_ok($$select pg_temp.replace47(p_activity=>'47000000-0000-4000-8000-000000000021')$$,
  '42501', 'UNAUTHORIZED', 'operator cannot target another activity');
select throws_ok($$select pg_temp.replace47()$$, 'P0001', 'CERTIFICATE_FILE_NOT_FOUND', 'cannot replace a PDF before upload');
reset role;
insert into storage.objects(bucket_id, name) values
 ('certificates','issued/47000000-0000-4000-8000-000000000040/institucional-v2-nuevo.pdf');
set local role authenticated;
select set_config('request.jwt.claim.sub','47000000-0000-4000-8000-000000000003',true);
select is(pg_temp.replace47(), true, 'operator applies new design');
select is((pg_temp.list47()->>'pending_count')::int, 1, 'refresh removes PDF from the pending list');
select is(
 (select to_jsonb(c)-'file_path'-'updated_at' from public.certificates c where certificate_code='CCI-CERT-470'),
 (select to_jsonb(c)-'file_path'-'updated_at' from original47 c),
 'all certificate data, identity and original template remain intact'
);
select throws_ok($$select pg_temp.replace47()$$, '40001', 'CERTIFICATE_CHANGED', 'stale update cannot overwrite a successful regeneration');
select throws_ok($$select public.replace_activity_certificate_design(
  '47000000-0000-4000-8000-000000000020', '47000000-0000-4000-8000-000000000042',
  'issued/47000000-0000-4000-8000-000000000042/original.pdf',
  'issued/47000000-0000-4000-8000-000000000042/institucional-v2-nuevo.pdf')$$,
  'P0001', 'CERTIFICATE_DESIGN_NOT_PENDING', 'a custom background is excluded on direct replacement');
select is((select count(*) from public.notification_outbox where related_entity_id='47000000-0000-4000-8000-000000000040'),
  0::bigint, 'regeneration does not notify');
reset role;
select is((select count(*) from public.audit_logs where action='certificate.institutional_design_applied'
  and entity_id='47000000-0000-4000-8000-000000000040'
  and actor_user_id='47000000-0000-4000-8000-000000000003' and new_data->>'design'='institucional-v2'), 1::bigint,
  'replacement and target version are audited once');
update public.activities set status='archived' where id='47000000-0000-4000-8000-000000000020';
set local role authenticated;
select set_config('request.jwt.claim.sub','47000000-0000-4000-8000-000000000001',true);
select throws_ok($$select pg_temp.list47()$$, 'P0001', 'ACTIVITY_NOT_AVAILABLE', 'archived activities have no design action');
reset role;
select * from finish(true);
rollback;
