import "server-only";

import type {
  ActivityContactSummary,
  VenueSummary,
} from "@/features/catalogs/types/catalog.types";
import { getInternalActivityContacts } from "@/features/auth/services/activity-scope";
import { requireAdmin } from "@/features/auth/services/admin-session";
import { getActiveCategories } from "@/features/categories/queries/get-active-categories";
import { getActiveSpeakers } from "@/features/speakers/queries/get-active-speakers";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function getCatalogOptions() {
  const account = await requireAdmin();
  const client = await createServerSupabaseClient();
  const [categories, speakers, venueResult, contacts] = await Promise.all([
    getActiveCategories(client),
    getActiveSpeakers(client),
    client.from("venues").select("id, name, address, reference, maps_embed_url, is_active")
      .eq("is_active", true).is("deleted_at", null).order("name"),
    getInternalActivityContacts(),
  ]);

  if (venueResult.error) throw new Error("No fue posible consultar los lugares.", { cause: venueResult.error });

  return {
    categories,
    contacts: contacts as ActivityContactSummary[],
    canReassignContact: account.role === "administrator",
    speakers,
    venues: venueResult.data as VenueSummary[],
  };
}
