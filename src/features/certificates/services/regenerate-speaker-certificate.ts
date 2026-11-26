import "server-only";

import { getCertificateGenerationDataWithClient } from "@/features/certificates/queries/get-certificate-generation-data";
import { removeCertificateFile } from "@/features/certificates/services/remove-certificate-file";
import { storeCertificatePdf } from "@/features/certificates/services/store-certificate-pdf";
import type { SpeakerCertificateRoleChange, SpeakerCertificateRoleState } from "@/features/certificates/types/speaker-certificate.types";
import { getSiteUrl } from "@/lib/env/server-env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { logSupabaseError } from "@/lib/supabase/supabase-error";

export async function regenerateSpeakerCertificate(
  certificateId: string,
  change?: SpeakerCertificateRoleChange,
): Promise<SpeakerCertificateRoleState & { accessToken?: string }> {
  const client = await createServerSupabaseClient();
  try {
    const certificate = await getCertificateGenerationDataWithClient(client, certificateId, change?.activityId);
    if (!certificate || certificate.recipient_type !== "speaker" || certificate.status !== "issued" ||
      !certificate.file_path?.startsWith(`issued/${certificateId}/`)) {
      return { success: false, message: "El certificado no está disponible para regeneración." };
    }
    const oldPath = certificate.file_path;
    if (change && change.expectedFilePath !== oldPath) {
      return { success: false, message: "El certificado cambió. Cierra el formulario y actualiza la página antes de reintentar." };
    }
    if (change && certificate.condition_snapshot === change.role) {
      return { success: false, message: "Ingresa un rol distinto al actual." };
    }

    const pdfInput = change ? { ...certificate, condition_snapshot: change.role } : certificate;
    const path = await storeCertificatePdf(client, pdfInput, getSiteUrl(), `issued/${certificateId}/${crypto.randomUUID()}.pdf`);
    const paths = { p_certificate_id: certificateId, p_expected_file_path: oldPath, p_new_file_path: path };
    const result = change
      ? await client.rpc("replace_speaker_certificate_role", { ...paths, p_activity_id: change.activityId, p_new_role: change.role })
      : await client.rpc("replace_speaker_certificate_file", paths);
    if (result.error || !result.data) {
      // A request can lose its response after Postgres commits. Check the current path before deleting.
      const current = await client.from("certificates").select("file_path").eq("id", certificateId).maybeSingle();
      if (current.data?.file_path !== path) {
        if (!current.error) await removeCertificateFile(client, path);
        if (result.error) logSupabaseError("speaker_certificate_replacement_failed", result.error, { certificateId });
        return { success: false, message: result.error?.code === "40001"
          ? "El certificado cambió. Cierra el formulario y actualiza la página antes de reintentar."
          : "No se pudo confirmar el PDF nuevo. Actualiza la página y comprueba el estado." };
      }
    }

    const cleanedUp = await removeCertificateFile(client, oldPath);
    const success = change ? "Rol actualizado y PDF regenerado." : "PDF regenerado conservando sus datos originales.";
    return { success: true, accessToken: certificate.access_token,
      message: cleanedUp ? success : `${success} El archivo anterior requiere limpieza posterior.` };
  } catch (error) {
    logSupabaseError("speaker_certificate_regeneration_failed",
      error instanceof Error ? error : { message: "Unknown regeneration error" }, { certificateId });
    return { success: false, message: change
      ? "No se pudo generar el PDF con ese rol. Revisa el texto y vuelve a intentarlo."
      : "No se pudo regenerar el PDF. Puedes reintentar." };
  }
}
