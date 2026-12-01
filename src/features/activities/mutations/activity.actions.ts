"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { activityFormSchema } from "@/features/activities/schemas/activity.schema";
import {
  getActivityMediaInput,
  syncActivityMedia,
  validateActivityMedia,
} from "@/features/activities/services/activity-media.service";
import type { ActivityFormState } from "@/features/activities/types/activity-form.types";
import type { ActivityStatus, ActivityType } from "@/features/activities/types/activity.types";
import { normalizeActivityCommercialFields } from "@/features/activities/utils/activity-commercial-fields";
import { toDatabaseTimestamp } from "@/features/activities/utils/activity-formatters";
import { parseActivityFormData } from "@/features/activities/utils/form-data";
import { createContentSlug, slugify } from "@/features/activities/utils/slugify";
import { requireAdmin } from "@/features/auth/services/admin-session";
import { invalidatePublicActivityContent } from "@/features/seo/services/invalidate-public-content";
import type { Json } from "@/lib/supabase/database.types";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getSupabaseErrorMessage, logSupabaseError, matchesSupabaseError } from "@/lib/supabase/supabase-error";

function adminListRoute(type: ActivityType): string {
  return type === "event" ? ROUTES.adminEvents : ROUTES.adminTrainings;
}

function revalidateActivityPages(type: ActivityType): void {
  invalidatePublicActivityContent();
  revalidatePath(adminListRoute(type));
  revalidatePath(ROUTES.adminPendingPayments);
}

export async function saveActivityAction(
  previousState: ActivityFormState,
  formData: FormData,
): Promise<ActivityFormState> {
  await requireAdmin();
  const input = parseActivityFormData(formData);
  const savedId = input.id || previousState.savedId;
  const parsed = activityFormSchema.safeParse(input);
  const mediaInput = getActivityMediaInput(formData);
  const mediaErrors = validateActivityMedia(mediaInput);

  if (!parsed.success) {
    return { errors: parsed.error.flatten().fieldErrors, savedId };
  }
  if (Object.keys(mediaErrors).length) return { errors: mediaErrors, savedId };

  const { dates, speakers, ...activityInput } = parsed.data;
  const activity = {
    ...activityInput,
    ...normalizeActivityCommercialFields(parsed.data),
    registration_close_at: toDatabaseTimestamp(activityInput.registration_close_at),
    registration_open_at: toDatabaseTimestamp(activityInput.registration_open_at),
    slug: activityInput.slug ? slugify(activityInput.slug) : createContentSlug(activityInput.title),
  };
  const normalizedDates = dates.map((date) => ({
    ...date,
    ends_at: toDatabaseTimestamp(date.ends_at),
    starts_at: toDatabaseTimestamp(date.starts_at),
  }));
  const client = await createServerSupabaseClient();
  const { data: activityId, error } = await client.rpc("save_activity", {
    p_activity: activity as Json,
    p_dates: normalizedDates as Json,
    p_speakers: speakers as Json,
  });

  if (error) {
    logSupabaseError("activity_save_failed", error, { activityType: parsed.data.type });
    if (matchesSupabaseError(error, "INVALID_ACTIVITY_PRESALE") || matchesSupabaseError(error, "activities_presale_amounts_valid")) {
      return { errors: { presale_ends_at: ["Revisa la fecha y los precios de preventa: deben ser positivos y menores que los precios regulares."] }, savedId };
    }
    if (matchesSupabaseError(error, "INVALID_STUDENT_REGISTRATION_POLICY")) {
      return { errors: { allows_student_registration: ["Indica si la actividad permite inscripciones de estudiantes."] }, savedId };
    }
    if (matchesSupabaseError(error, "ACADEMIC_HOURS_REQUIRED")) {
      return { errors: { academic_hours: ["Indica horas académicas mayores que cero para entregar certificados."] }, savedId };
    }
    if (matchesSupabaseError(error, "MEMBER_FREE_PASSES_LOCKED")) {
      return { errors: { member_free_passes_per_company: ["Ya existen inscripciones. Puedes aumentar los pases, pero no reducirlos ni cambiar la exclusividad o gratuidad del evento."] }, savedId };
    }
    if (matchesSupabaseError(error, "INVALID_MEMBER_FREE_PASSES")
      || matchesSupabaseError(error, "activities_member_free_passes_valid")) {
      return { errors: { member_free_passes_per_company: ["Indica un número válido de pases para un evento exclusivo pagado."] }, savedId };
    }
    if (matchesSupabaseError(error, "activities_event_reserved_slug")) {
      return { errors: { slug: ["Este slug está reservado para el historial de eventos. Elige otro."] }, savedId };
    }
    if (error.code === "23505" && matchesSupabaseError(error, "slug")) {
      return { errors: { slug: ["Este slug ya pertenece a otra actividad. Modifícalo o déjalo vacío para generarlo nuevamente."] }, savedId };
    }
    if (error.code === "23505" && matchesSupabaseError(error, "speaker")) {
      return { errors: { speakers: ["Un expositor está seleccionado más de una vez."] }, savedId };
    }
    return {
      message: getSupabaseErrorMessage(error, {
        fallback: "No se pudo guardar la actividad. Actualiza la página e inténtalo nuevamente.",
        messages: {
          "22001": "Uno de los textos supera el límite permitido. Revisa el título, slug y duración.",
          "activity_speakers_speaker_id_fkey": "Uno de los expositores ya no está disponible. Actualiza la página y vuelve a seleccionarlo.",
          "activities_category_id_fkey": "La categoría seleccionada ya no está disponible. Actualiza la página y vuelve a seleccionarla.",
          "activities_contact_id_fkey": "El contacto seleccionado ya no está disponible. Actualiza la página y vuelve a seleccionarlo.",
          "INACTIVE_ACTIVITY_RESPONSIBLE": "Selecciona un contacto vinculado a una cuenta interna activa para reasignar esta actividad.",
          "activities_venue_id_fkey": "El lugar seleccionado ya no está disponible. Actualiza la página y vuelve a seleccionarlo.",
          "activities_maps_embed_url_valid": "La URL del mapa no corresponde a una inserción válida de Google Maps.",
          "activities_published_venue_required": "Selecciona un lugar activo antes de publicar una actividad presencial o híbrida.",
          "activities_published_contact_required": "Selecciona un contacto activo antes de publicar.",
          "activities_published_virtual_access_required": "Indica el enlace virtual antes de publicar.",
          "activities_published_payment_note_required": "Indica cómo realizar el pago antes de publicar.",
          "activities_published_paid_prices_positive": "Indica precios mayores que cero para los públicos habilitados antes de publicar.",
        "INVALID_ACTIVITY_PRESALE": "Completa la fecha y los precios de preventa antes de publicar.",
          "activities_exclusive_general_price_zero": "Una actividad exclusiva no puede tener un precio general.",
          "activity_virtual_access_url_valid": "Ingresa un enlace virtual HTTPS válido.",
          "La actividad requiere al menos una fecha": "Agrega al menos una fecha y horario para guardar la actividad.",
        },
      }),
      savedId,
    };
  }
  if (!activityId) {
    return { message: "La actividad no pudo confirmarse después de guardarla. Actualiza la lista antes de volver a intentarlo.", savedId };
  }

  const hasMediaToSync = Boolean(
    savedId ||
    mediaInput.bannerStagedPath ||
    mediaInput.programStagedPaths.length ||
    mediaInput.retainedProgramPaths.length,
  );
  try {
    if (hasMediaToSync) await syncActivityMedia(mediaInput, activityId);
  } catch (uploadError) {
    revalidateActivityPages(parsed.data.type);
    return {
      message: uploadError instanceof Error ? uploadError.message : "La actividad se guardó sin completar sus imágenes.",
      savedId: activityId,
      success: true,
      warning: true,
    };
  }

  revalidateActivityPages(parsed.data.type);
  redirect(`${adminListRoute(parsed.data.type)}/${activityId}/editar?guardado=1`);
}

export async function changeActivityStatusAction(
  activityId: string,
  type: ActivityType,
  status: ActivityStatus,
): Promise<void> {
  await requireAdmin();
  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("set_activity_status", {
    p_activity_id: activityId,
    p_status: status,
  });
  if (error) {
    throw new Error(getSupabaseErrorMessage(error, {
      fallback: "No fue posible cambiar el estado.",
      messages: {
        "activities_published_venue_required": "Selecciona un lugar activo antes de publicar una actividad presencial o híbrida.",
        "activities_published_contact_required": "Selecciona un contacto activo antes de publicar.",
        "activities_published_virtual_access_required": "Indica el enlace virtual antes de publicar.",
        "activities_published_payment_note_required": "Indica cómo realizar el pago antes de publicar.",
        "activities_published_paid_prices_positive": "Indica precios mayores que cero para los públicos habilitados antes de publicar.",
        "INVALID_ACTIVITY_PRESALE": "Completa la fecha y los precios de preventa antes de publicar.",
      },
    }), { cause: error });
  }

  revalidateActivityPages(type);
}

export async function deleteActivityAction(
  activityId: string,
  type: ActivityType,
): Promise<void> {
  await requireAdmin();
  const client = await createServerSupabaseClient();
  const { error } = await client.rpc("soft_delete_activity", {
    p_activity_id: activityId,
  });
  if (error) throw new Error("No fue posible eliminar la actividad.", { cause: error });

  invalidatePublicActivityContent();
  redirect(adminListRoute(type));
}
