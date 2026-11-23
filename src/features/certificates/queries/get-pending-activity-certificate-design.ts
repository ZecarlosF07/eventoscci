import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { Database } from "@/lib/supabase/database.types";

const pendingDesignSchema = z.object({
  pending_count: z.number().int().nonnegative(),
  batch: z.array(z.object({ id: z.uuid(), certificate_code: z.string() })),
});

export async function getPendingActivityCertificateDesign(
  client: SupabaseClient<Database>, activityId: string, limit = 0, cursor?: string,
) {
  const { data, error } = await client.rpc("get_pending_activity_certificate_design", {
    p_activity_id: activityId,
    p_after_id: cursor,
    p_limit: limit,
  });
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error("No fue posible consultar los certificados pendientes de diseño.", { cause: error });
  return pendingDesignSchema.parse(data);
}
