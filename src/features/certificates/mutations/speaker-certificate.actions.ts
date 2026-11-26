"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ROUTES } from "@/constants/routes";
import { requireAdmin } from "@/features/auth/services/admin-session";
import { speakerCertificateRecipientSchema, speakerCertificateRoleSchema } from "@/features/certificates/schemas/speaker-certificate.schema";
import { issueSpeakerCertificates } from "@/features/certificates/services/issue-speaker-certificates";
import { regenerateSpeakerCertificate } from "@/features/certificates/services/regenerate-speaker-certificate";
import type { SpeakerCertificateIssueState, SpeakerCertificateRoleState } from "@/features/certificates/types/speaker-certificate.types";
import { hasValidSpeakerCertificateEmail } from "@/features/certificates/utils/speaker-certificate-eligibility";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function issueSpeakerCertificatesAction(
  activityId: string,
  _previousState: SpeakerCertificateIssueState,
  formData: FormData,
): Promise<SpeakerCertificateIssueState> {
  await requireAdmin();
  if (!z.uuid().safeParse(activityId).success) return { message: "La actividad no es válida." };
  const templateId = formData.get("template_id");
  const speakerIds = [...new Set(formData.getAll("speaker_ids").map(String))];
  if (typeof templateId !== "string" || (templateId !== "" && !z.uuid().safeParse(templateId).success) || !speakerIds.length || speakerIds.length > 100) {
    return { message: "Selecciona hasta 100 ponentes y una plantilla válida." };
  }
  const recipients = speakerIds.map((speakerId) => speakerCertificateRecipientSchema.safeParse({
    fullName: formData.get(`full_name_${speakerId}`) ?? undefined,
    role: formData.get(`role_${speakerId}`),
    speakerId,
  }));
  const invalid = recipients.find((result) => !result.success);
  if (invalid && !invalid.success) return { message: invalid.error.issues[0]?.message ?? "Revisa los roles seleccionados." };
  const parsedRecipients = recipients.flatMap((result) => result.success ? [result.data] : []);

  const client = await createServerSupabaseClient();
  const scope = await client.from("activity_speakers").select("speaker_id")
    .eq("activity_id", activityId).in("speaker_id", speakerIds).is("deleted_at", null);
  if (scope.error || scope.data.length !== speakerIds.length) {
    return { message: "La selección contiene ponentes que ya no pertenecen a esta actividad." };
  }
  const contacts = await client.from("speaker_private_details").select("speaker_id, email").in("speaker_id", speakerIds);
  if (contacts.error) return { message: "No fue posible verificar los correos de los ponentes." };
  const emails = new Map(contacts.data.map((contact) => [contact.speaker_id, contact.email]));
  if (speakerIds.some((id) => !hasValidSpeakerCertificateEmail(emails.get(id)))) {
    return { message: "Completa un correo electrónico válido para cada ponente antes de emitir." };
  }
  const result = await issueSpeakerCertificates(activityId, templateId, parsedRecipients);
  revalidatePath(`${ROUTES.adminCertificatesSpeakers}/${activityId}`);
  revalidatePath(ROUTES.adminCertificatesSpeakers);
  revalidatePath(ROUTES.adminCertificates);
  return result;
}

export async function regenerateSpeakerCertificateAction(certificateId: string): Promise<string> {
  await requireAdmin();
  if (!z.uuid().safeParse(certificateId).success) return "Certificado inválido.";
  const result = await regenerateSpeakerCertificate(certificateId);
  if (result.success && result.accessToken) {
    revalidatePath(ROUTES.adminCertificatesSpeakers, "layout");
    revalidatePath(`/certificados/${result.accessToken}`);
  }
  return result.message;
}

export async function updateSpeakerCertificateRoleAction(
  activityId: string, certificateId: string, expectedFilePath: string, roleInput: string,
): Promise<SpeakerCertificateRoleState> {
  await requireAdmin();
  if (!z.uuid().safeParse(activityId).success || !z.uuid().safeParse(certificateId).success
    || !z.string().min(1).max(512).safeParse(expectedFilePath).success) {
    return { success: false, message: "El certificado no es válido." };
  }
  const role = speakerCertificateRoleSchema.safeParse(roleInput);
  if (!role.success) return { success: false, message: role.error.issues[0]?.message ?? "Revisa el rol del ponente." };
  const { accessToken, ...result } = await regenerateSpeakerCertificate(certificateId, { activityId, expectedFilePath, role: role.data });
  if (result.success && accessToken) {
    revalidatePath(`${ROUTES.adminCertificatesSpeakers}/${activityId}`);
    revalidatePath(`/certificados/${accessToken}`);
    revalidatePath(ROUTES.campusCertificates);
  }
  return result;
}
