begin;
select no_plan();

insert into auth.users(id,email) values
 ('49000000-0000-4000-8000-000000000001','admin49@example.test'),
 ('49000000-0000-4000-8000-000000000002','responsable49@example.test'),
 ('49000000-0000-4000-8000-000000000003','second49@example.test'),
 ('49000000-0000-4000-8000-000000000004','student49@example.test'),
 ('49000000-0000-4000-8000-000000000005','new49@example.test');
insert into public.people(id,document_type,document_number,first_names,last_names,email,phone,job_title)
select replace(id::text,'00000000000','00000000001')::uuid, 'dni', '4900000'||right(id::text,1),
  'Persona '||right(id::text,1), 'Prueba', 'profile-'||email, '949000001', 'Pruebas'
from auth.users where id::text like '49000000-%' and right(id::text,1) <> '5';
insert into public.user_accounts(user_id,person_id,role) values
 ('49000000-0000-4000-8000-000000000001','49000000-0000-4000-8000-000000000011','administrator'),
 ('49000000-0000-4000-8000-000000000002','49000000-0000-4000-8000-000000000012','operator'),
 ('49000000-0000-4000-8000-000000000003','49000000-0000-4000-8000-000000000013','operator'),
 ('49000000-0000-4000-8000-000000000004','49000000-0000-4000-8000-000000000014','student');
insert into public.activity_contacts(id,label,contact_name,whatsapp_phone,email) values
 ('49000000-0000-4000-8000-000000000021','H17 Contacto A','Responsable A','949000021','RESPONSABLE49@example.test'),
 ('49000000-0000-4000-8000-000000000022','H17 Contacto B','Responsable B','949000022',null);
select public.match_internal_contacts();
select is((select user_id from public.internal_contact_accounts where contact_id='49000000-0000-4000-8000-000000000021'),
 '49000000-0000-4000-8000-000000000002'::uuid,'matching uses Auth email, not the contact email of people');
insert into public.activities (id,type,title,slug,description,modality,is_free,status,contact_id)
values
 ('49000000-0000-4000-8000-000000000031','event','H17 A Vigente','h17-a-vigente','Prueba','virtual',true,'draft','49000000-0000-4000-8000-000000000021'),
 ('49000000-0000-4000-8000-000000000032','training','H17 B Vigente','h17-b-vigente','Prueba','virtual',true,'draft','49000000-0000-4000-8000-000000000022'),
 ('49000000-0000-4000-8000-000000000033','event','H17 A Histórico','h17-a-historico','Prueba','virtual',true,'finished','49000000-0000-4000-8000-000000000021');
insert into public.registrations(id,activity_id,person_id,registration_code,job_title_snapshot) values
 ('49000000-0000-4000-8000-000000000041','49000000-0000-4000-8000-000000000031','49000000-0000-4000-8000-000000000014','CCI-H17-A','Prueba'),
 ('49000000-0000-4000-8000-000000000042','49000000-0000-4000-8000-000000000032','49000000-0000-4000-8000-000000000014','CCI-H17-B','Prueba');

set local role authenticated;
select set_config('request.jwt.claim.sub','49000000-0000-4000-8000-000000000001',true);
select public.bind_internal_contact('49000000-0000-4000-8000-000000000022','49000000-0000-4000-8000-000000000003');
select throws_ok($$select public.bind_internal_contact('49000000-0000-4000-8000-000000000021','49000000-0000-4000-8000-000000000003')$$, 'P0001','CONTACT_ALREADY_LINKED','stable contact link');
select throws_ok($$select public.change_internal_account('49000000-0000-4000-8000-000000000001','operator',true)$$, 'P0001','SELF_ACCESS_CHANGE','cannot demote self');
select throws_ok($$select public.change_internal_account('49000000-0000-4000-8000-000000000002','operator',false)$$, 'P0001','CURRENT_ACTIVITIES_ASSIGNED','assigned draft prevents deactivation');
select throws_ok($$select public.request_internal_password_change('49000000-0000-4000-8000-000000000004')$$, 'P0001','INVALID_INTERNAL_ACCOUNT','student password reset excluded');
select ok(public.request_internal_password_change('49000000-0000-4000-8000-000000000002') is not null, 'administrator can authorize reset');
select ok(public.create_contact_for_internal_account('49000000-0000-4000-8000-000000000003',
 '{"label":"H17 Contacto nuevo","contact_name":"Contacto Nuevo","whatsapp_phone":"949000023","email":""}') is not null,
 'administrator creates and links a contact in one operation');

select set_config('request.jwt.claim.sub','49000000-0000-4000-8000-000000000002',true);
select ok(public.can_manage_activity('49000000-0000-4000-8000-000000000031'), 'operator sees assigned activity');
select ok(not public.can_manage_activity('49000000-0000-4000-8000-000000000032'), 'operator does not manage another activity');
select is((select count(*) from public.internal_activity_contacts()),1::bigint,'contact picker is scoped');
select is((select count(*) from public.registrations where registration_code in ('CCI-H17-A','CCI-H17-B')),1::bigint,'shared person does not expose registrations elsewhere');
select is((select count(*) from public.activity_participation_summary where activity_id='49000000-0000-4000-8000-000000000032'),0::bigint,'participation view is scoped');
select is((select count(*) from public.user_accounts where user_id in ('49000000-0000-4000-8000-000000000001','49000000-0000-4000-8000-000000000002')),1::bigint,'cannot list another account');
select throws_ok($$select public.list_internal_accounts()$$, '42501','UNAUTHORIZED','operator cannot invoke directory RPC');
select throws_ok($$select public.request_internal_password_change('49000000-0000-4000-8000-000000000002')$$, '42501','UNAUTHORIZED','operator cannot authorize reset');
select throws_ok($$select public.cancel_registration('49000000-0000-4000-8000-000000000042','prueba')$$, '42501','UNAUTHORIZED','cancel denied outside scope');
select throws_ok($$select public.verify_individual_registration_payment('49000000-0000-4000-8000-000000000042',100,'ref',null,gen_random_uuid())$$,
 '42501','UNAUTHORIZED','payment denied outside scope');
select throws_ok($$select public.correct_participation_billing('individual','49000000-0000-4000-8000-000000000042','{}','prueba')$$,
 '42501','UNAUTHORIZED','billing correction denied outside scope');
select throws_ok($$select public.update_internal_activity_media('49000000-0000-4000-8000-000000000032',null,'{}')$$,
 '42501','UNAUTHORIZED','media association denied outside scope');
select throws_ok($$select public.set_activity_status('49000000-0000-4000-8000-000000000032','archived')$$, '42501','No autorizado para cambiar el estado.','status denied outside scope');
select throws_ok($$select public.save_activity('{"id":"49000000-0000-4000-8000-000000000031","contact_id":"49000000-0000-4000-8000-000000000022"}','[]','[]')$$, '42501','UNAUTHORIZED','operator cannot reassign own activity');
select throws_ok($$select public.get_activity_certificate_candidates_filtered('49000000-0000-4000-8000-000000000032')$$, '42501','UNAUTHORIZED','certificate candidates denied outside scope');
select ok(public.can_manage_owned_storage_path('49000000-0000-4000-8000-000000000031/foto.png'),'own activity image path');
select ok(not public.can_manage_owned_storage_path('49000000-0000-4000-8000-000000000032/foto.png'),'foreign activity image path denied');
select ok(not public.can_manage_owned_storage_path('staging/49000000-0000-4000-8000-000000000003/00000000-0000-4000-8000-000000000010.png'),'foreign staging path denied');
select ok(public.can_manage_owned_storage_path('staging/49000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000010.png'),'own staging path allowed');
select lives_ok($$insert into public.categories(name,slug) values('H17 Categoría','h17-nueva-categoria')$$, 'operator can create a category');
select ok(public.create_internal_catalog_speaker('{"first_names":"Nuevo","last_names":"Ponente"}','') is not null, 'operator can quickly create a speaker');
select lives_ok($$select public.save_activity(
 '{"type":"event","title":"H17 Evento propio","slug":"h17-evento-propio","description":"Prueba","modality":"virtual","is_free":true,"status":"draft","contact_id":"49000000-0000-4000-8000-000000000021"}',
 jsonb_build_array(jsonb_build_object('starts_at', now()+interval '2 days','sort_order',0)),'[]')$$,
 'operator creates event with own contact through the current RPC');
select lives_ok($$select public.set_activity_status((select id from public.activities where slug='h17-evento-propio'),'archived')$$,
 'operator can archive own activity');
select lives_ok($$select public.save_activity(
 '{"type":"training","title":"H17 Capacitación propia","slug":"h17-capacitacion-propia","description":"Prueba","modality":"virtual","is_free":true,"status":"draft","contact_id":"49000000-0000-4000-8000-000000000021"}',
 jsonb_build_array(jsonb_build_object('starts_at', now()+interval '2 days','sort_order',0)),'[]')$$,
 'operator creates training with own contact through the current RPC');
select lives_ok($$select public.set_activity_status((select id from public.activities where slug='h17-capacitacion-propia'),'archived')$$,
 'operator archives own training');

select set_config('request.jwt.claim.sub','49000000-0000-4000-8000-000000000001',true);
update public.activities set contact_id='49000000-0000-4000-8000-000000000022' where id='49000000-0000-4000-8000-000000000031';
select ok(public.change_internal_account('49000000-0000-4000-8000-000000000002','operator',false) is not null, 'historical activity does not block deactivation');
select ok(public.change_internal_account('49000000-0000-4000-8000-000000000002','operator',true) is not null, 'reactivates the original account');
select set_config('request.jwt.claim.sub','49000000-0000-4000-8000-000000000002',true);
select ok(not public.can_manage_activity('49000000-0000-4000-8000-000000000031'), 'reactivation does not regain reassigned activity');
select ok(public.can_manage_activity('49000000-0000-4000-8000-000000000033'), 'historical contact retained');
select set_config('request.jwt.claim.sub','49000000-0000-4000-8000-000000000003',true);
select ok(public.can_manage_activity('49000000-0000-4000-8000-000000000031'), 'new responsible can manage immediately');
reset role;

select is((select count(*) from public.audit_logs where entity_id='49000000-0000-4000-8000-000000000031' and action='activity.contact_reassigned'),1::bigint,'reassignment is audited');
select ok(not has_function_privilege('authenticated','public.link_new_internal_account(uuid,uuid,jsonb)','EXECUTE'), 'public users cannot link arbitrary Auth accounts');
set local role service_role;
select is(public.link_new_internal_account(
 '49000000-0000-4000-8000-000000000001','49000000-0000-4000-8000-000000000005',
 '{"document_type":"dni","document_number":"49000005","first_names":"Nueva","last_names":"Cuenta","email":"new49@example.test","phone":"949000005","job_title":"Operador","role":"operator"}'
),'49000000-0000-4000-8000-000000000005'::uuid,'server links a new Auth user');
select ok((select is_active from public.user_accounts where user_id='49000000-0000-4000-8000-000000000005'),'new responsible can be active without a contact');
select public.finish_internal_password_change((
  select id from public.audit_logs where entity_id='49000000-0000-4000-8000-000000000002'
  and action='internal_user.password_change_requested' order by created_at desc limit 1
),true);
select is((select count(*) from public.audit_logs where entity_id='49000000-0000-4000-8000-000000000002'
  and action='internal_user.password_changed' and old_data is null and new_data is null),1::bigint,'password audit stores the action and never includes password fields');
reset role;
select finish();
rollback;
