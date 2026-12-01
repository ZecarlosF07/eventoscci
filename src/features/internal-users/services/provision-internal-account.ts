import "server-only";

import type { InternalProfile } from "@/features/internal-users/types/internal-users.types";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role";

export async function provisionInternalAccount(actorId: string, profile: InternalProfile, password: string) {
  const client = createServiceRoleSupabaseClient();
  const { data, error } = await client.auth.admin.createUser({ email: profile.email, password, email_confirm: true });
  if (error || !data.user) return { message: "No se pudo crear el acceso. Comprueba que el correo esté disponible y la contraseña cumpla los requisitos." };
  const userId = data.user.id;
  const result = await client.rpc("link_new_internal_account", {
    p_actor_id: actorId, p_user_id: userId, p_profile: profile,
  });
  if (!result.error) return { userId };

  // A lost response does not prove that the database transaction failed.
  const status = await client.from("user_accounts").select("user_id").eq("user_id", userId).maybeSingle();
  if (!status.error && status.data) return { userId };
  if (!status.error) {
    const removed = await client.auth.admin.deleteUser(userId);
    if (!removed.error) return { message: "El alta no se completó. Revisa la identidad e inténtalo de nuevo." };
  }
  const recorded = await client.from("audit_logs").insert({
    actor_user_id: actorId, action: "internal_user.unlinked_auth_requires_review",
    entity_type: "auth_user", entity_id: userId,
  });
  return { message: recorded.error
    ? "No se pudo verificar el alta. Revisa la cuenta en Supabase Auth antes de reintentar."
    : "El usuario de Auth quedó pendiente de revisión. No tiene acceso al panel sin una cuenta interna vinculada." };
}
