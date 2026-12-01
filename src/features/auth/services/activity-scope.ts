import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";

import { getAdminSession, requireAdmin } from "@/features/auth/services/admin-session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function getInternalActivityContacts() {
  await requireAdmin();
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("internal_activity_contacts");
  if (error) throw new Error("No se pudieron consultar los contactos autorizados.");
  return data;
}

export async function getActivityAccess(activityId: string) {
  if (!z.uuid().safeParse(activityId).success) return false;
  const account = await getAdminSession();
  if (!account) return false;
  if (account.role === "administrator") return true;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("can_manage_activity", { p_activity_id: activityId });
  if (error) throw new Error("No se pudo verificar el permiso de la actividad.");
  return data === true;
}

export async function requireActivityAccess(activityId: string) {
  if (!await getActivityAccess(activityId)) notFound();
}
