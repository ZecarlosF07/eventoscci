begin;
select plan(16);

insert into auth.users(id,email) values
 ('48000000-0000-4000-8000-000000000001','operator48@example.test'),
 ('48000000-0000-4000-8000-000000000002','student48@example.test');
insert into public.people(id,document_type,document_number,first_names,last_names,email,phone,job_title) values
 ('48000000-0000-4000-8000-000000000010','dni','48100010','Operador','Prueba','operator48@example.test','948000010','Operador'),
 ('48000000-0000-4000-8000-000000000011','dni','48100011','Alumno','Prueba','student48@example.test','948000011','Estudiante');
insert into public.user_accounts(user_id,person_id,role) values
 ('48000000-0000-4000-8000-000000000001','48000000-0000-4000-8000-000000000010','operator'),
 ('48000000-0000-4000-8000-000000000002','48000000-0000-4000-8000-000000000011','student');
insert into public.activities(id,type,title,slug,description,modality,is_free,status,certificate_mode) values
 ('48000000-0000-4000-8000-000000000020','training','Prueba de corrección','rol-48','Actividad de prueba','in_person',true,'draft','none'),
 ('48000000-0000-4000-8000-000000000021','event','Otra actividad','rol-48-otra','Actividad de prueba','in_person',true,'draft','none');
insert into public.activity_contacts(id,label,contact_name,whatsapp_phone) values ('48000000-0000-4000-8000-000000000099','Contacto operativo H17','Responsable de prueba','949000099');
insert into public.internal_contact_accounts(contact_id,user_id) values ('48000000-0000-4000-8000-000000000099','48000000-0000-4000-8000-000000000001');
update public.activities set contact_id='48000000-0000-4000-8000-000000000099' where id in ('48000000-0000-4000-8000-000000000020');
insert into public.speakers(id,first_names,last_names)
values ('48000000-0000-4000-8000-000000000030','Ana','Ejemplo');
insert into public.speaker_private_details(speaker_id,email)
values ('48000000-0000-4000-8000-000000000030','speaker48@example.test');
insert into public.speaker_identity_documents(speaker_id,document_number)
values ('48000000-0000-4000-8000-000000000030','04810030');
insert into public.activity_speakers(activity_id,speaker_id,role_label)
values ('48000000-0000-4000-8000-000000000020','48000000-0000-4000-8000-000000000030','Ponente');
insert into public.certificate_templates(id,name,scope)
values ('48000000-0000-4000-8000-000000000060','Plantilla de prueba 48','activity');
insert into public.certificates(
 id, activity_id, speaker_id, template_id, certificate_type, recipient_type, certificate_code, participant_name_snapshot,
 title_snapshot, file_path, access_token, issued_at, condition_snapshot, date_text_snapshot
) values (
 '48000000-0000-4000-8000-000000000040','48000000-0000-4000-8000-000000000020',
 '48000000-0000-4000-8000-000000000030','48000000-0000-4000-8000-000000000060','activity','speaker','CCI-PON-TEST-48',
 'Dra. Ana María Ejemplo','Título original','issued/48000000-0000-4000-8000-000000000040/original.pdf',
 '48000000-0000-4000-8000-000000000050','2026-09-01T12:00:00Z','Ponente','01/09/2026'
);
create temp table original48 as select * from public.certificates where certificate_code='CCI-PON-TEST-48';
grant select on original48 to authenticated;
create function pg_temp.role48(
  p_role text default '  Panelista invitada  ',
  p_old text default 'issued/48000000-0000-4000-8000-000000000040/original.pdf',
  p_new text default 'issued/48000000-0000-4000-8000-000000000040/nuevo.pdf',
  p_activity uuid default '48000000-0000-4000-8000-000000000020'
) returns boolean language sql as $$
  select public.replace_speaker_certificate_role(p_activity, '48000000-0000-4000-8000-000000000040', p_old, p_new, p_role);
$$;

select is(has_function_privilege('anon','public.replace_speaker_certificate_role(uuid,uuid,text,text,text)','EXECUTE'),
  false,'anonymous users cannot change roles');
set local role authenticated;
select set_config('request.jwt.claim.sub','48000000-0000-4000-8000-000000000002',true);
select throws_ok($$select pg_temp.role48()$$,'42501','UNAUTHORIZED','students cannot change roles');
select set_config('request.jwt.claim.sub','48000000-0000-4000-8000-000000000001',true);
select throws_ok($$select pg_temp.role48(p_role=>' ')$$,'22023','VALIDATION_ERROR','rejects a blank role');
select throws_ok($$select pg_temp.role48(p_role=>repeat('x',121))$$,'22023','VALIDATION_ERROR','rejects an overlong role');
select throws_ok($$select pg_temp.role48(p_new=>'issued/elsewhere/nuevo.pdf')$$,'22023','VALIDATION_ERROR','rejects a foreign PDF path');
select throws_ok($$select pg_temp.role48(p_activity=>'48000000-0000-4000-8000-000000000021')$$,
  '42501','UNAUTHORIZED','rejects changing a certificate from another activity');
select throws_ok($$select pg_temp.role48()$$,'P0001','CERTIFICATE_FILE_NOT_FOUND','requires a stored replacement PDF');
select is((select to_jsonb(c) from public.certificates c where certificate_code='CCI-PON-TEST-48'),
  (select to_jsonb(c) from original48 c),'failed replacements leave the entire certificate untouched');

reset role;
insert into storage.objects(bucket_id,name) values ('certificates','issued/48000000-0000-4000-8000-000000000040/nuevo.pdf');
set local role authenticated;
select set_config('request.jwt.claim.sub','48000000-0000-4000-8000-000000000001',true);
select is(pg_temp.role48(),true,'an operator updates the role and replaces its PDF');
select is(
 (select condition_snapshot || '|' || file_path from public.certificates where certificate_code='CCI-PON-TEST-48'),
 'Panelista invitada|issued/48000000-0000-4000-8000-000000000040/nuevo.pdf','the trimmed role and PDF are stored together'
);
select is(
 (select to_jsonb(c)-'condition_snapshot'-'file_path'-'updated_at' from public.certificates c where certificate_code='CCI-PON-TEST-48'),
 (select to_jsonb(c)-'condition_snapshot'-'file_path'-'updated_at' from original48 c),
 'public token, code, name, title, dates and template are preserved'
);
select is((select role_label::text from public.activity_speakers where activity_id='48000000-0000-4000-8000-000000000020'),
  'Ponente','updating the printed role leaves the assignment unchanged');
select throws_ok($$select pg_temp.role48()$$,'40001','CERTIFICATE_CHANGED','stale edits are rejected');

reset role;
select ok(
 (select count(*)=1 from public.audit_logs where entity_id='48000000-0000-4000-8000-000000000040'
   and action='speaker_certificate.role_corrected' and actor_user_id='48000000-0000-4000-8000-000000000001'
   and old_data->>'condition_snapshot'='Ponente' and new_data->>'condition_snapshot'='Panelista invitada')
 and not exists(select 1 from public.notification_outbox where related_entity_id='48000000-0000-4000-8000-000000000040'),
 'the change is audited once without sending an email'
);
update public.certificates set status='revoked',revoked_at=now() where certificate_code='CCI-PON-TEST-48';
set local role authenticated;
select throws_ok($$select pg_temp.role48()$$,'P0001','CERTIFICATE_NOT_AVAILABLE','revoked certificates cannot be edited');
reset role;
update public.activities set status='archived' where id='48000000-0000-4000-8000-000000000020';
set local role authenticated;
select throws_ok($$select pg_temp.role48()$$,'P0001','ACTIVITY_ARCHIVED','archived activities cannot be edited');
select * from finish(true);
rollback;
