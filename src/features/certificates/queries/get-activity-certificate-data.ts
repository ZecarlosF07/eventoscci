import "server-only";

import { getActivityAccess } from "@/features/auth/services/activity-scope";
import { templatesForRecipient } from "@/features/certificates/utils/certificate-template-audience";

import { CERTIFICATE_CANDIDATE_PAGE_SIZE } from "@/features/certificates/constants/certificate.constants";
import { countOutdatedActivityCertificateHours } from "@/features/certificates/queries/get-outdated-activity-certificate-hours";
import { getCertificateBatchStatus } from "@/features/certificates/queries/get-certificate-batch-status";
import { getCertificateTemplates } from "@/features/certificates/queries/get-certificate-templates";
import { getLegacyActivityCertificateCandidates } from "@/features/certificates/queries/get-legacy-activity-certificate-candidates";
import { getPendingActivityCertificateDesign } from "@/features/certificates/queries/get-pending-activity-certificate-design";
import type {
  ActivityCertificateData,
  CertificateCandidate,
  CertificateCandidateFilters,
} from "@/features/certificates/types/certificate.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { logSupabaseError } from "@/lib/supabase/supabase-error";

export async function getActivityCertificateData(
  activityId: string,
  filters: CertificateCandidateFilters,
): Promise<ActivityCertificateData | null> {
  if (!await getActivityAccess(activityId)) return null;
  const client = await createServerSupabaseClient();
  const [activityResult, candidateResult, readyResult, recoverableResult, batch, templates] = await Promise.all([
    client.from("activities").select("id, title, type, certificate_mode, academic_hours").eq("id", activityId).neq("status", "archived").is("deleted_at", null).maybeSingle(),
    client.rpc("get_activity_certificate_candidates_filtered", {
      p_activity_id: activityId,
      p_limit: CERTIFICATE_CANDIDATE_PAGE_SIZE,
      p_offset: (filters.page - 1) * CERTIFICATE_CANDIDATE_PAGE_SIZE,
      p_query: filters.query,
      p_emission_state: filters.emissionState ?? "all",
    }),
    client.rpc("get_activity_certificate_candidates_filtered", {
      p_activity_id: activityId,
      p_limit: 1,
      p_offset: 0,
      p_emission_state: "ready",
    }),
    client.rpc("count_recoverable_activity_certificates", { p_activity_id: activityId }),
    getCertificateBatchStatus(activityId),
    getCertificateTemplates(true),
  ]);
  const error = activityResult.error ?? candidateResult.error ?? readyResult.error ?? recoverableResult.error;
  if (error) throw new Error("No fue posible consultar los candidatos a certificado.", { cause: error });
  if (!activityResult.data) return null;
  const [outdatedHoursCount, pendingDesign] = await Promise.all([
    countOutdatedActivityCertificateHours(client, activityId, activityResult.data.academic_hours, activityResult.data.title),
    getPendingActivityCertificateDesign(client, activityId).catch((error) => {
      logSupabaseError("activity_certificate_design_count_failed", error, { activityId });
      return null;
    }),
  ]);
  const pendingDesignCount = pendingDesign?.pending_count ?? null;

  if (candidateResult.error?.code === "PGRST202") {
    if (filters.emissionState && filters.emissionState !== "all") throw new Error("Actualiza la base de datos para aplicar filtros de emisión.");
    return {
      activity: activityResult.data,
      batch,
      candidatePage: await getLegacyActivityCertificateCandidates(activityId, filters),
      readyCount: 0,
      pendingDesignCount,
      outdatedHoursCount,
      recoverableCount: recoverableResult.data ?? 0,
      templates: templatesForRecipient(templates, "participant"),
    };
  }

  const candidates: CertificateCandidate[] = (candidateResult.data ?? []).map((item) => {
    return {
      attendance: { status: item.attendance_status },
      certificate: item.certificate_id && item.certificate_code && item.certificate_status ? {
        certificate_code: item.certificate_code,
        file_path: item.file_path,
        id: item.certificate_id,
        status: item.certificate_status,
      } : null,
      certificateMode: item.certificate_mode_snapshot,
      certificatePaymentVerifiedAt: item.certificate_payment_verified_at,
      certificatePrice: item.certificate_price_snapshot,
      certificateRequestedAt: item.certificate_requested_at,
      company_snapshot: item.company_snapshot,
      id: item.registration_id,
      person: {
        document_number: item.document_number,
        email: item.email,
        first_names: item.first_names,
        id: item.person_id,
        last_names: item.last_names,
      },
      registration_code: item.registration_code,
      status: item.registration_status,
    };
  });
  const total = Number(candidateResult.data?.[0]?.total_count ?? 0);
  return {
    activity: activityResult.data,
    batch,
    candidatePage: {
      candidates,
      page: filters.page,
      pageCount: Math.max(1, Math.ceil(total / CERTIFICATE_CANDIDATE_PAGE_SIZE)),
      total,
    },
    readyCount: Number(readyResult.data?.[0]?.total_count ?? 0),
    pendingDesignCount,
    outdatedHoursCount,
    recoverableCount: recoverableResult.data ?? 0,
    templates: templatesForRecipient(templates, "participant"),
  };
}
