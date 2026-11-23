import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { CERTIFICATE_BUCKET, INSTITUTIONAL_ACTIVITY_PDF_PREFIX } from "@/features/certificates/constants/certificate.constants";
import { loadCertificateDocumentAssets } from "@/features/certificates/services/certificate-assets";
import { generateCertificatePdf } from "@/features/certificates/services/generate-certificate-pdf";
import type { CertificateDocumentAssets, CertificateGenerationData } from "@/features/certificates/types/certificate.types";
import { certificateTemplateShowsDate } from "@/features/certificates/utils/certificate-template-config";
import { getCertificateDesignText } from "@/features/certificates/utils/certificate-design-text";
import type { Database } from "@/lib/supabase/database.types";

export async function storeCertificatePdf(
  client: SupabaseClient<Database>,
  certificate: CertificateGenerationData,
  siteUrl: string,
  targetPath?: string,
  documentAssets?: CertificateDocumentAssets,
): Promise<string> {
  const assets = documentAssets ?? await loadCertificateDocumentAssets(client, certificate);
  const pdf = await generateCertificatePdf({
    ...getCertificateDesignText(certificate.template.template_config),
    academicHours: certificate.academic_hours_snapshot,
    accessUrl: `${siteUrl}/certificados/${certificate.access_token}`,
    backgroundBytes: assets.backgroundBytes,
    certificateCode: certificate.certificate_code,
    certificateType: certificate.certificate_type,
    condition: certificate.condition_snapshot,
    dateText: certificate.certificate_type === "course" || !certificateTemplateShowsDate(certificate.template.template_config)
      ? null
      : certificate.date_text_snapshot,
    participantName: certificate.participant_name_snapshot,
    recipientType: certificate.recipient_type,
    signers: assets.signers,
    title: certificate.title_snapshot,
  });
  const directory = `issued/${certificate.id}/`;
  const requestedPath = targetPath ?? `${directory}${certificate.certificate_code}.pdf`;
  const institutionalParticipant = certificate.certificate_type === "activity" &&
    certificate.recipient_type === "participant" && !assets.backgroundBytes;
  const filename = requestedPath.slice(directory.length);
  const filePath = institutionalParticipant && requestedPath.startsWith(directory) && !filename.startsWith(INSTITUTIONAL_ACTIVITY_PDF_PREFIX)
    ? `${directory}${INSTITUTIONAL_ACTIVITY_PDF_PREFIX}${filename}` : requestedPath;
  const upload = await client.storage.from(CERTIFICATE_BUCKET).upload(filePath, pdf, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (upload.error) throw new Error("CERTIFICATE_UPLOAD_FAILED", { cause: upload.error });
  return filePath;
}
