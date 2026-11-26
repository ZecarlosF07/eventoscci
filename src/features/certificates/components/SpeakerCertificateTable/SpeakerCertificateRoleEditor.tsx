"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/atoms/Button";
import { Input } from "@/components/atoms/Input";
import { FormActionNotice } from "@/components/molecules/FormActionNotice";
import { SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH } from "@/features/certificates/constants/certificate.constants";
import { updateSpeakerCertificateRoleAction } from "@/features/certificates/mutations/speaker-certificate.actions";
import type { SpeakerCertificateRoleEditorProps } from "@/features/certificates/types/speaker-certificate.types";

export function SpeakerCertificateRoleEditor({ activityId, certificateId, disabled, filePath, role }: SpeakerCertificateRoleEditorProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [original, setOriginal] = useState<{ filePath: string; role: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();
  const editing = original !== null;

  useEffect(() => {
    if (!editing) return;
    const element = dialog.current;
    const button = trigger.current;
    element?.showModal();
    element?.querySelector("input")?.focus();
    return () => {
      element?.close();
      button?.focus();
    };
  }, [editing]);

  const editedRole = draft.trim();
  const canSave = original && editedRole.length >= 2 && editedRole !== original.role && !pending;

  return <div className="space-y-1">
    <p className="break-words">{role}</p>
    <button
      className="inline-flex min-h-11 items-center text-sm font-semibold text-cci-800 underline underline-offset-4 disabled:opacity-50"
      disabled={disabled}
      onClick={() => {
        setOriginal({ filePath, role });
        setDraft(role);
        setError("");
        setNotice("");
      }}
      ref={trigger}
      type="button"
    >Editar rol</button>
    <FormActionNotice compact message={notice} success />
    {original && createPortal(
      <dialog
        aria-describedby={`${id}-description`}
        aria-labelledby={`${id}-title`}
        className="fixed inset-0 m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-cci-200 bg-white p-5 text-cci-950 shadow-2xl backdrop:bg-cci-950/65 sm:p-6"
        onCancel={(event) => {
          event.preventDefault();
          if (!pending) setOriginal(null);
        }}
        ref={dialog}
      >
        <h2 className="text-lg font-bold" id={`${id}-title`}>Editar rol en el certificado</h2>
        <p className="mt-2 text-sm text-slate-600" id={`${id}-description`}>El nuevo rol se guardará en este certificado y se regenerará el PDF.</p>
        <form className="mt-4 space-y-4" onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!canSave) return;
          setError("");
          startTransition(async () => {
            try {
              const result = await updateSpeakerCertificateRoleAction(activityId, certificateId, original.filePath, editedRole);
              if (result.success) {
                setNotice(result.message);
                setOriginal(null);
              } else {
                setError(result.message);
              }
            } catch {
              setError("No se pudo guardar el rol. Actualiza la página y comprueba el estado.");
            }
          });
        }}>
          <div className="space-y-1">
            <label className="block text-sm font-semibold" htmlFor={`${id}-role`}>Rol en el certificado</label>
            <Input
              disabled={pending}
              aria-invalid={error ? true : undefined}
              id={`${id}-role`}
              maxLength={SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH}
              minLength={2}
              onChange={(event) => setDraft(event.target.value)}
              required
              value={draft}
            />
          </div>
          <FormActionNotice compact message={error} />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button disabled={pending} onClick={() => setOriginal(null)} type="button" variant="secondary">Cancelar</Button>
            <Button disabled={!canSave} type="submit">{pending ? "Regenerando PDF…" : "Guardar y regenerar PDF"}</Button>
          </div>
        </form>
      </dialog>,
      document.body,
    )}
  </div>;
}
