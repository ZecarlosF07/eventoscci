import "server-only";

import { requireAdministrator } from "@/features/auth/services/admin-session";
import { internalAccountDetailSchema, internalAccountListSchema, institutionalIdentitySchema } from "@/features/internal-users/schemas/internal-users.schema";
import type { InternalIdentityInput } from "@/features/internal-users/types/internal-users.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function listInternalAccounts(search: string, role: string, state: string, page: number) {
  await requireAdministrator();
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("list_internal_accounts", {
    p_search: search, p_role: role, p_state: state, p_offset: (page - 1) * 25,
  });
  if (error) throw new Error("No se pudieron consultar las cuentas internas.");
  return internalAccountListSchema.parse(data);
}

export async function getInternalAccount(userId: string) {
  await requireAdministrator();
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("get_internal_account", { p_user_id: userId });
  if (error) throw new Error("No se pudo consultar la cuenta interna.");
  return data === null ? null : internalAccountDetailSchema.parse(data);
}

export async function findInstitutionalIdentity(input: InternalIdentityInput) {
  await requireAdministrator();
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("find_internal_identity", {
    p_document_type: input.document_type, p_document_number: input.document_number,
  });
  if (error) throw new Error("No se pudo verificar el documento.");
  return data === null ? null : institutionalIdentitySchema.parse(data);
}
