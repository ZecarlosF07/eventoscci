"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";

import { Button } from "@/components/atoms/Button";
import { Input } from "@/components/atoms/Input";
import { Select } from "@/components/atoms/Select";
import { FormField } from "@/components/molecules/FormField";
import { ROUTES } from "@/constants/routes";
import { bindInternalContactAction, changeInternalAccessAction, createInternalAccountAction, resetInternalPasswordAction } from "@/features/internal-users/mutations/internal-account.actions";
import type { InternalAccountDetail, InternalFormState } from "@/features/internal-users/types/internal-users.types";
import { usePersistentAction } from "@/hooks/use-persistent-action";

const INITIAL_STATE: InternalFormState = {};
const PROFILE_FIELDS = [
  { key: "document_number", label: "Número de documento", maxLength: 20, autoComplete: "off" },
  { key: "first_names", label: "Nombres", maxLength: 120, autoComplete: "given-name" },
  { key: "last_names", label: "Apellidos", maxLength: 120, autoComplete: "family-name" },
  { key: "email", label: "Correo de acceso", maxLength: 320, autoComplete: "email" },
  { key: "phone", label: "Celular", maxLength: 15, autoComplete: "tel" },
  { key: "job_title", label: "Cargo", maxLength: 160, autoComplete: "organization-title" },
] as const;

function FormResult({ message, success, errors }: InternalFormState) {
  const ref = useRef<HTMLParagraphElement>(null);
  const hasErrors = Object.values(errors ?? {}).some((messages) => messages?.length);
  useEffect(() => {
    if (!success && (message || hasErrors)) ref.current?.focus();
  }, [message, hasErrors, success]);
  if (!message && !hasErrors) return null;
  return <p className={success ? "rounded-xl bg-cci-100 px-4 py-3 text-sm text-cci-950" : "rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800"}
    ref={ref} role={success ? "status" : "alert"} tabIndex={-1}>
    {message ?? "Revisa los campos señalados."}
  </p>;
}

function PasswordFields({ errors }: Pick<InternalFormState, "errors">) {
  const id = useId();
  return <div className="grid gap-4 sm:grid-cols-2">
    <FormField error={errors?.password?.[0]} label="Nueva contraseña" name={`${id}-password`} required>
      <Input aria-invalid={Boolean(errors?.password?.[0])} autoComplete="new-password" id={`${id}-password`} name="password" minLength={8} required type="password" />
    </FormField>
    <FormField error={errors?.confirm_password?.[0]} label="Confirmar contraseña" name={`${id}-confirm`} required>
      <Input aria-invalid={Boolean(errors?.confirm_password?.[0])} autoComplete="new-password" id={`${id}-confirm`} name="confirm_password" minLength={8} required type="password" />
    </FormField>
  </div>;
}

function RoleOptions() {
  return <><option value="operator">Responsable de actividades</option><option value="administrator">Administrador completo</option></>;
}

export function InternalUserCreateForm() {
  const { state, pending, onSubmit } = usePersistentAction(createInternalAccountAction, INITIAL_STATE);
  return <form className="space-y-5 rounded-2xl border border-cci-200 bg-white p-5 sm:p-6" method="post" onSubmit={onSubmit}>
    <FormResult {...state} />
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label="Tipo de documento" name="document_type" required>
        <Select id="document_type" name="document_type"><option value="dni">DNI</option><option value="ce">Carné de extranjería</option></Select>
      </FormField>
      {PROFILE_FIELDS.map(({ key, label, ...props }) => <FormField key={key} error={state.errors?.[key]?.[0]} label={label} name={key} required>
        <Input {...props} aria-invalid={Boolean(state.errors?.[key]?.[0])} id={key} name={key} required type={key === "email" ? "email" : "text"} />
      </FormField>)}
      <FormField label="Rol interno" name="new-role" required>
        <Select id="new-role" name="role"><RoleOptions /></Select>
      </FormField>
    </div>
    {state.identity ? <label className="flex min-h-11 items-center gap-3 rounded-xl bg-cci-50 p-3 text-sm">
      <input name="confirmed_person_id" type="checkbox" value={state.identity.person_id} required />
      Confirmo que la ficha existente corresponde a {state.identity.name}.
    </label> : null}
    {!state.identity ? <input type="hidden" name="confirmed_person_id" value="" /> : null}
    <PasswordFields errors={state.errors} />
    <p className="text-sm text-slate-600">Usa al menos ocho caracteres, con mayúscula, minúscula y número. Comparte la contraseña por un canal seguro.</p>
    <Button disabled={pending} type="submit">{pending ? "Creando cuenta…" : "Crear cuenta interna"}</Button>
  </form>;
}

export function InternalPasswordForm({ userId }: { userId: string }) {
  const { state, pending, onSubmit } = usePersistentAction(resetInternalPasswordAction.bind(null, userId), INITIAL_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state]);
  return <form className="space-y-4" method="post" onSubmit={onSubmit} ref={formRef}>
    <FormResult {...state} />
    <p className="text-sm text-slate-600">La nueva contraseña se aplica al guardar. Comparte la clave por un canal seguro.</p>
    <PasswordFields errors={state.errors} />
    <Button disabled={pending} type="submit">{pending ? "Guardando…" : "Guardar nueva contraseña"}</Button>
  </form>;
}

export function InternalAccessForm({ account }: { account: InternalAccountDetail }) {
  const { state, pending, onSubmit } = usePersistentAction(changeInternalAccessAction.bind(null, account.user_id), INITIAL_STATE);
  return <form className="space-y-4" method="post" onSubmit={onSubmit}>
    <FormResult {...state} />
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField label="Rol interno" name="access-role">
        <Select defaultValue={account.role} id="access-role" name="role"><RoleOptions /></Select>
      </FormField>
      <FormField label="Estado de acceso" name="access-state">
        <Select defaultValue={account.is_active ? "active" : "inactive"} id="access-state" name="state">
          <option value="active">Activa</option><option value="inactive">Desactivada</option>
        </Select>
      </FormField>
    </div>
    <label className="flex min-h-11 items-center gap-3 text-sm"><input required name="confirm" type="checkbox" value="yes" /> Confirmo el cambio de acceso a esta cuenta.</label>
    <Button disabled={pending} type="submit">{pending ? "Guardando…" : "Guardar acceso"}</Button>
  </form>;
}

export function InternalContactForm({ account }: { account: InternalAccountDetail }) {
  const { state, pending, onSubmit } = usePersistentAction(bindInternalContactAction.bind(null, account.user_id), INITIAL_STATE);
  return <form className="space-y-4" method="post" onSubmit={onSubmit}>
    <FormResult {...state} />
    <p className="text-sm text-slate-600">Al vincular un contacto, la cuenta podrá gestionar las actividades asociadas si está activa.</p>
    {account.available_contacts.length ? <>
      <FormField label="Contacto disponible" name="account-contact">
        <Select defaultValue="" id="account-contact" name="contact_id" required>
          <option value="" disabled>Selecciona un contacto</option>
          {account.available_contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.label}</option>)}
        </Select>
      </FormField>
      <label className="flex min-h-11 items-center gap-3 text-sm"><input required name="confirm" type="checkbox" value="yes" /> Confirmo este vínculo.</label>
      <Button disabled={pending} type="submit">{pending ? "Vinculando…" : "Vincular contacto"}</Button>
    </> : <p className="text-sm text-slate-600">Todos los contactos disponibles ya tienen una cuenta vinculada.</p>}
    <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={`${ROUTES.adminCatalogs}/contactos`}>Administrar contactos</Link>
  </form>;
}
