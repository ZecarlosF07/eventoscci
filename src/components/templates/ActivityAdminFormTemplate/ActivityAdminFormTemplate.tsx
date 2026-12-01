import { Badge } from "@/components/atoms/Badge";
import { SectionHeading } from "@/components/molecules/SectionHeading";
import type { ActivityAdminFormTemplateProps } from "@/components/templates/ActivityAdminFormTemplate/types/activity-admin-form-template.types";
import { ActivityForm } from "@/features/activities/components/ActivityForm";
import { ACTIVITY_TYPE_LABELS } from "@/features/activities/constants/activity.constants";

export function ActivityAdminFormTemplate({ activity, canReassignContact, categories, contacts, saved, speakers, type, venues }: ActivityAdminFormTemplateProps) {
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4"><SectionHeading description="La información, fechas y expositores se guardan en una sola transacción." eyebrow={ACTIVITY_TYPE_LABELS[type]} title={activity ? `Editar ${activity.title}` : `Nueva ${ACTIVITY_TYPE_LABELS[type].toLowerCase()}`} />{saved ? <Badge variant="success">Cambios guardados</Badge> : null}</div>
      {!canReassignContact && !contacts.length
        ? <p className="rounded-2xl border border-cci-200 bg-white p-5">Pide a un administrador completo que vincule un contacto de atención activo a tu cuenta.</p>
        : <ActivityForm activity={activity} canReassignContact={canReassignContact} categories={categories} contacts={contacts} speakers={speakers} type={type} venues={venues} />}
    </div>
  );
}
