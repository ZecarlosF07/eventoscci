"use client";

import { useEffect, useRef } from "react";

import { Button } from "@/components/atoms/Button";
import { Input } from "@/components/atoms/Input";
import { FormField } from "@/components/molecules/FormField";
import { createInternalContactAction } from "@/features/internal-users/mutations/internal-account.actions";
import type { InternalFormState } from "@/features/internal-users/types/internal-users.types";
import { usePersistentAction } from "@/hooks/use-persistent-action";

const INITIAL_STATE: InternalFormState = {};
const FIELDS = [
  { name: "label", label: "Nombre identificador", type: "text", required: true },
  { name: "contact_name", label: "Nombre público", type: "text", required: true },
  { name: "whatsapp_phone", label: "WhatsApp", type: "tel", required: true },
  { name: "email", label: "Correo público", type: "email", required: false },
] as const;

export function InternalContactCreateForm({ userId }: { userId: string }) {
  const { state, pending, onSubmit } = usePersistentAction(createInternalContactAction.bind(null, userId), INITIAL_STATE);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.success) form.current?.reset(); }, [state]);
  return <details className="rounded-xl border border-cci-200">
    <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-semibold">Crear y vincular un contacto</summary>
    <form className="space-y-4 border-t border-cci-100 p-4" method="post" onSubmit={onSubmit} ref={form}>
      <p className="text-sm text-slate-600">El nombre, WhatsApp y correo de atención se muestran en el portal cuando se usa este contacto.</p>
      {state.message ? <p className="text-sm" role={state.success ? "status" : "alert"}>{state.message}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map(({ name, label, type, required }) => {
          const id = `new-contact-${name}`;
          const error = state.errors?.[name]?.[0];
          return <FormField key={name} error={error} label={label} name={id} required={required}>
            <Input id={id} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} name={name} type={type} required={required} />
          </FormField>;
        })}
      </div>
      <Button disabled={pending} type="submit">{pending ? "Creando…" : "Crear contacto"}</Button>
    </form>
  </details>;
}
