"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAdmin } from "@/features/auth/services/admin-session";
import { refreshActivityCertificateDesign } from "@/features/certificates/services/refresh-activity-certificate-design";
import type { CertificateDesignRefreshResult } from "@/features/certificates/types/certificate-design-refresh.types";

export async function refreshActivityCertificateDesignAction(activityId: string, cursor?: string): Promise<CertificateDesignRefreshResult> {
  await requireAdmin();
  if (!z.uuid().safeParse(activityId).success || (cursor !== undefined && !z.uuid().safeParse(cursor).success)) {
    return { ok: false, message: "La actividad o el lote no son válidos." };
  }
  const result = await refreshActivityCertificateDesign(activityId, cursor);
  if (result.ok && result.batch.regeneratedCount) revalidatePath("/certificados/[token]", "page");
  return result;
}
