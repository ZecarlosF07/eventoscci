"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { requireAdministrator } from "@/features/auth/services/admin-session";
import { contactSchema } from "@/features/catalogs/schemas/catalog.schema";
import { findInstitutionalIdentity } from "@/features/internal-users/queries/internal-accounts";
import { internalPasswordSchema, internalProfileSchema, internalRoleSchema, userIdSchema } from "@/features/internal-users/schemas/internal-users.schema";
import { provisionInternalAccount } from "@/features/internal-users/services/provision-internal-account";
import type { InternalFormState } from "@/features/internal-users/types/internal-users.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role";

const PASSWORD_FIELDS = ["password", "confirm_password"] as const;
const ACCOUNT_ERRORS: Record<string, string> = {
  CONTACT_ALREADY_LINKED: "El contacto ya está vinculado a otra cuenta.",
  CURRENT_ACTIVITIES_ASSIGNED: "Reasigna las actividades vigentes de esta cuenta antes de desactivarla.",
  LAST_ADMINISTRATOR: "Debe quedar al menos un administrador completo activo.",
  SELF_ACCESS_CHANGE: "No puedes desactivar tu cuenta ni reducir tu propio rol.",
};

function passwordInput(form: FormData) {
  return internalPasswordSchema.safeParse(Object.fromEntries(PASSWORD_FIELDS.map((key) => [key, form.get(key)])));
}

export async function createInternalAccountAction(_previous: InternalFormState, form: FormData): Promise<InternalFormState> {
  const actor = await requireAdministrator();
  const profile = internalProfileSchema.safeParse(Object.fromEntries(form));
  if (!profile.success) return { errors: profile.error.flatten().fieldErrors };
  const identity = await findInstitutionalIdentity(profile.data);
  if (identity?.role === "student" || identity?.person_deleted || identity?.account_deleted) {
    return { message: "El documento pertenece a una cuenta del Campus o a una identidad eliminada." };
  }
  if (identity?.user_id) redirect(`${ROUTES.adminUsers}/${identity.user_id}`);
  if (identity && identity.person_id !== profile.data.confirmed_person_id) {
    return { identity, message: "Confirma que corresponde a la misma persona. Su ficha institucional se conservará." };
  }
  const password = passwordInput(form);
  if (!password.success) return { errors: password.error.flatten().fieldErrors, identity: identity ?? undefined };
  const result = await provisionInternalAccount(actor.userId, profile.data, password.data.password);
  if (!result.userId) return { message: result.message, identity: identity ?? undefined };
  revalidatePath(ROUTES.adminUsers);
  redirect(`${ROUTES.adminUsers}/${result.userId}`);
}

export async function resetInternalPasswordAction(userId: string, _previous: InternalFormState, form: FormData): Promise<InternalFormState> {
  await requireAdministrator();
  if (!userIdSchema.safeParse(userId).success) return { message: "La cuenta no está disponible." };
  const password = passwordInput(form);
  if (!password.success) return { errors: password.error.flatten().fieldErrors };
  const client = await createServerSupabaseClient();
  const request = await client.rpc("request_internal_password_change", { p_user_id: userId });
  if (request.error || !request.data) return { message: "No se pudo autorizar el cambio de contraseña." };
  const service = createServiceRoleSupabaseClient();
  const update = await service.auth.admin.updateUserById(userId, { password: password.data.password });
  const outcome = await service.rpc("finish_internal_password_change", { p_operation: request.data, p_success: !update.error });
  if (update.error) return { message: "Supabase no confirmó el cambio. Revisa los requisitos e inténtalo de nuevo." };
  return { message: outcome.error
    ? "Contraseña actualizada. Quedó registrado el inicio del cambio, pendiente de completar el registro del resultado."
    : "Contraseña actualizada. La cuenta puede usar la nueva clave para ingresar.", success: true };
}

export async function changeInternalAccessAction(userId: string, _previous: InternalFormState, form: FormData): Promise<InternalFormState> {
  await requireAdministrator();
  const role = internalRoleSchema.safeParse(form.get("role"));
  const active = form.get("state");
  if (!userIdSchema.safeParse(userId).success || !role.success || (active !== "active" && active !== "inactive") || form.get("confirm") !== "yes") {
    return { message: "Confirma el rol y el estado de acceso." };
  }
  const client = await createServerSupabaseClient();
  const result = await client.rpc("change_internal_account", { p_user_id: userId, p_role: role.data, p_active: active === "active" });
  if (result.error) return { message: ACCOUNT_ERRORS[result.error.message] ?? "No se pudo actualizar el acceso." };
  revalidatePath(ROUTES.adminUsers);
  return { message: "Acceso actualizado.", success: true };
}

export async function bindInternalContactAction(userId: string, _previous: InternalFormState, form: FormData): Promise<InternalFormState> {
  await requireAdministrator();
  const contactId = userIdSchema.safeParse(form.get("contact_id"));
  if (!contactId.success || !userIdSchema.safeParse(userId).success || form.get("confirm") !== "yes") {
    return { message: "Selecciona un contacto y confirma la vinculación." };
  }
  const client = await createServerSupabaseClient();
  const result = await client.rpc("bind_internal_contact", { p_contact_id: contactId.data, p_user_id: userId });
  if (result.error) return { message: ACCOUNT_ERRORS[result.error.message] ?? "No se pudo vincular el contacto." };
  revalidatePath(`${ROUTES.adminUsers}/${userId}`);
  return { message: "Contacto vinculado.", success: true };
}

export async function createInternalContactAction(userId: string, _previous: InternalFormState, form: FormData): Promise<InternalFormState> {
  await requireAdministrator();
  if (!userIdSchema.safeParse(userId).success) return { message: "La cuenta no está disponible." };
  const parsed = contactSchema.safeParse({ ...Object.fromEntries(form), id: "", is_active: true, is_default: false });
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const client = await createServerSupabaseClient();
  const result = await client.rpc("create_contact_for_internal_account", { p_user_id: userId, p_contact: parsed.data });
  if (result.error) return { message: result.error.code === "23505"
    ? "Ya existe un contacto con ese nombre. Usa la lista de contactos o cambia el nombre."
    : "No se pudo crear el contacto. Revisa los datos e inténtalo de nuevo." };
  revalidatePath(`${ROUTES.adminUsers}/${userId}`);
  return { message: "Contacto creado y vinculado.", success: true };
}
