import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { getAdminSession } from "@/features/auth/services/admin-session";
import { CERTIFICATE_BUCKET } from "@/features/certificates/constants/certificate.constants";
import type { CertificateDocumentSigner, CertificateGenerationData } from "@/features/certificates/types/certificate.types";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role";

async function downloadAsset(client: SupabaseClient<Database>, assetPath: string): Promise<Uint8Array> {
  const { data, error } = await client.storage.from(CERTIFICATE_BUCKET).download(assetPath);
  if (error) throw new Error("No fue posible descargar un recurso de la plantilla.", { cause: error });
  return new Uint8Array(await data.arrayBuffer());
}

export async function loadCertificateDocumentAssets(
  client: SupabaseClient<Database>,
  certificate: CertificateGenerationData,
): Promise<{ backgroundBytes?: Uint8Array; signers: CertificateDocumentSigner[] }> {
  let assetClient = client;
  if (certificate.certificate_type === "activity" && (await getAdminSession())?.role === "operator") {
    const { data, error } = await client.from("certificates").select("id").eq("id", certificate.id).is("deleted_at", null).maybeSingle();
    if (error || !data) throw new Error("No tienes acceso a los recursos de este certificado.");
    assetClient = createServiceRoleSupabaseClient();
  }
  const backgroundBytes = certificate.template.background_path
    ? await downloadAsset(assetClient, certificate.template.background_path)
    : undefined;
  const signers = await Promise.all(certificate.template.signers.map(async (signer) => ({
    signature_path: signer.signature_path,
    signer_name: signer.signer_name,
    signer_title: signer.signer_title,
    sort_order: signer.sort_order,
    signatureBytes: signer.signature_path ? await downloadAsset(assetClient, signer.signature_path) : undefined,
  })));
  return { backgroundBytes, signers };
}
