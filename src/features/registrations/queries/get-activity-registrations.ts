import "server-only";

import { requireAdmin } from "@/features/auth/services/admin-session";
import { getInternalActivityContacts, requireActivityAccess } from "@/features/auth/services/activity-scope";

import { REGISTRATION_PAGE_SIZE } from "@/features/registrations/constants/registration.constants";
import { applyRegistrationFilters } from "@/features/registrations/queries/apply-registration-filters";
import { registrationAdminItemSchema } from "@/features/registrations/schemas/registration.schema";
import type {
  RegistrationActivityOption,
  RegistrationAdminFilters,
  RegistrationAdminItem,
  RegistrationAdminPage,
} from "@/features/registrations/types/registration.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const REGISTRATION_ADMIN_SELECT = `
  id,
  member_group_request_id,
  is_complimentary,
  registration_code,
  registration_type,
  participant_profile,
  status,
  confirmed_at,
  confirmed_by,
  cancelled_at,
  cancellation_reason,
  certificate_mode_snapshot,
  certificate_payment_verified_at,
  certificate_payment_verified_by,
  certificate_price_snapshot,
  certificate_requested_at,
  certificate_requested_by,
  company_snapshot,
  ruc_snapshot,
  job_title_snapshot,
  academic_institution_snapshot,
  career_snapshot,
  future_topics_suggestion,
  province_snapshot,
  price_snapshot,
  created_at,
  activity:activities!inner(id, title, slug, type, status, certificate_mode),
  attendance:attendance!inner(id, status),
  certificate:certificates(id, status),
  person:people!inner(
    id,
    document_type,
    document_number,
    first_names,
    last_names,
    email,
    phone,
    job_title
  )
`;

function parseAdminItems(data: unknown[]): Omit<RegistrationAdminItem, "certificatePaymentVerifiedByName" | "certificateRequestedByName">[] {
  return data.map((item) => {
    const parsed = registrationAdminItemSchema.safeParse(item);
    if (!parsed.success) {
      throw new Error("La respuesta de inscripciones no tiene el formato esperado.");
    }
    return parsed.data;
  });
}

async function attachCertificateActorNames(
  client: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  items: ReturnType<typeof parseAdminItems>,
): Promise<RegistrationAdminItem[]> {
  const actorIds = [...new Set(items.flatMap((item) => [
    item.certificate_requested_by,
    item.certificate_payment_verified_by,
  ]).filter((id): id is string => Boolean(id)))];
  if (!actorIds.length) {
    return items.map((item) => ({
      ...item,
      certificatePaymentVerifiedByName: null,
      certificateRequestedByName: null,
    }));
  }

  const { data, error } = await client
    .from("user_accounts")
    .select("user_id, person:people!inner(first_names, last_names)")
    .in("user_id", actorIds)
    .is("deleted_at", null)
    .is("person.deleted_at", null);
  if (error) throw new Error("No fue posible identificar a los responsables del certificado.", { cause: error });

  const actorNames = new Map((data ?? []).map((account) => [
    account.user_id,
    `${account.person.first_names} ${account.person.last_names}`,
  ]));
  return items.map((item) => ({
    ...item,
    certificatePaymentVerifiedByName: item.certificate_payment_verified_by
      ? actorNames.get(item.certificate_payment_verified_by) ?? "Personal CCI"
      : null,
    certificateRequestedByName: item.certificate_requested_by
      ? actorNames.get(item.certificate_requested_by) ?? "Personal CCI"
      : null,
  }));
}

export async function getActivityRegistrations(
  filters: RegistrationAdminFilters,
  excludeGroupRegistrations = false,
): Promise<RegistrationAdminPage> {
  await requireAdmin();
  if (filters.activityId) await requireActivityAccess(filters.activityId);
  const client = await createServerSupabaseClient();
  const from = (filters.page - 1) * REGISTRATION_PAGE_SIZE;
  const to = from + REGISTRATION_PAGE_SIZE - 1;
  let query = client
    .from("admin_registration_records")
    .select(REGISTRATION_ADMIN_SELECT, { count: "exact" })
    .is("deleted_at", null)
    .is("attendance.deleted_at", null)
    .is("certificate.deleted_at", null)
    .is("person.deleted_at", null)
    .neq("activity.status", "archived")
    .order(
      filters.certificateRequest === "payment_pending" ? "certificate_requested_at" : "created_at",
      { ascending: filters.certificateRequest === "payment_pending" },
    );

  query = applyRegistrationFilters(query, filters, excludeGroupRegistrations);

  const { count, data, error } = await query.range(from, to);
  if (error) {
    throw new Error("No fue posible consultar las inscripciones.", { cause: error });
  }

  const total = count ?? 0;
  return {
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(total / REGISTRATION_PAGE_SIZE)),
    registrations: await attachCertificateActorNames(client, parseAdminItems(data ?? [])),
    total,
  };
}

export async function getRegistrationActivityOptions(): Promise<RegistrationActivityOption[]> {
  const account = await requireAdmin();
  const contactIds = account.role === "operator" ? (await getInternalActivityContacts()).map(({ id }) => id) : null;
  if (contactIds?.length === 0) return [];
  const client = await createServerSupabaseClient();
  const query = client
    .from("activities")
    .select("id, title, type")
    .is("deleted_at", null)
    .neq("status", "archived")
    .order("title")
    .limit(500);
  if (contactIds) query.in("contact_id", contactIds);
  const { data, error } = await query;
  if (error) throw new Error("No fue posible consultar las actividades.", { cause: error });
  return data ?? [];
}

export async function getRegistrationsForExport(
  filters: Omit<RegistrationAdminFilters, "page">,
): Promise<RegistrationAdminItem[]> {
  const client = await createServerSupabaseClient();
  let query = client
    .from("admin_registration_records")
    .select(REGISTRATION_ADMIN_SELECT)
    .is("deleted_at", null)
    .is("attendance.deleted_at", null)
    .is("certificate.deleted_at", null)
    .is("person.deleted_at", null)
    .neq("activity.status", "archived")
    .order("created_at", { ascending: false })
    .limit(5000);

  query = applyRegistrationFilters(query, filters);
  const { data, error } = await query;
  if (error) throw new Error("No fue posible preparar la exportación.", { cause: error });
  return attachCertificateActorNames(client, parseAdminItems(data ?? []));
}

export function getPendingRegistrations(
  filters: Omit<RegistrationAdminFilters, "status">,
): Promise<RegistrationAdminPage> {
  return getActivityRegistrations({ ...filters, status: "pending" }, true);
}

export async function getRegistrationByCode(
  registrationCode: string,
): Promise<RegistrationAdminItem | null> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client
    .from("admin_registration_records")
    .select(REGISTRATION_ADMIN_SELECT)
    .eq("registration_code", registrationCode.toUpperCase().trim())
    .is("deleted_at", null)
    .is("attendance.deleted_at", null)
    .is("certificate.deleted_at", null)
    .is("person.deleted_at", null)
    .neq("activity.status", "archived")
    .maybeSingle();

  if (error) {
    throw new Error("No fue posible consultar la inscripción.", { cause: error });
  }
  if (!data) return null;

  const parsed = registrationAdminItemSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("La respuesta de inscripción no tiene el formato esperado.");
  }
  return (await attachCertificateActorNames(client, [parsed.data]))[0] ?? null;
}
