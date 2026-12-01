import Link from "next/link";
import { notFound } from "next/navigation";

import { SectionHeading } from "@/components/molecules/SectionHeading";
import { ROUTES } from "@/constants/routes";
import { requireAdministrator } from "@/features/auth/services/admin-session";
import { InternalContactCreateForm } from "@/features/internal-users/components/InternalContactCreateForm";
import { InternalAccessForm, InternalContactForm, InternalPasswordForm } from "@/features/internal-users/components/InternalUserForms";
import { getInternalAccount } from "@/features/internal-users/queries/internal-accounts";
import { userIdSchema } from "@/features/internal-users/schemas/internal-users.schema";

const PANEL = "space-y-4 rounded-2xl border border-cci-200 bg-white p-5 sm:p-6";

export default async function InternalUserDetailPage({ params }: PageProps<"/admin/usuarios/[userId]">) {
  const actor = await requireAdministrator();
  const { userId } = await params;
  if (!userIdSchema.safeParse(userId).success) notFound();
  const account = await getInternalAccount(userId);
  if (!account) notFound();
  return <div className="max-w-5xl space-y-5">
    <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={ROUTES.adminUsers}>Volver a Usuarios</Link>
    <SectionHeading title={`${account.first_names} ${account.last_names}`} description={account.email ?? "Cuenta interna"} />
    <div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-cci-200 bg-white p-4 text-sm">
      <span>{account.role === "administrator" ? "Administrador completo" : "Responsable de actividades"}</span>
      <span>{account.is_active ? "Cuenta activa" : "Cuenta desactivada"}</span>
      <span>Documento {account.document_number}</span>
      {account.job_title ? <span>{account.job_title}</span> : null}
    </div>
    <section aria-labelledby="password-heading" className={PANEL}>
      <h2 className="text-lg font-bold" id="password-heading">Restablecer contraseña</h2>
      <InternalPasswordForm userId={userId} />
    </section>
    {actor.userId !== userId ? <section aria-labelledby="access-heading" className={PANEL}>
      <h2 className="text-lg font-bold" id="access-heading">{account.is_active ? "Editar acceso" : "Reactivar cuenta"}</h2>
      <InternalAccessForm key={`${account.role}-${account.is_active}`} account={account} />
    </section> : null}
    <section aria-labelledby="contacts-heading" className={PANEL}>
      <h2 className="text-lg font-bold" id="contacts-heading">Contactos vinculados</h2>
      {account.contacts.length ? <ul className="list-disc space-y-1 pl-5 text-sm">{account.contacts.map((c) => <li key={c.id}>{c.label}</li>)}</ul>
        : <p className="text-sm text-slate-600">Esta cuenta todavía no tiene contactos vinculados.</p>}
      <InternalContactForm account={account} />
      <InternalContactCreateForm userId={userId} />
    </section>
    <section aria-labelledby="activities-heading" className={PANEL}>
      <h2 className="text-lg font-bold" id="activities-heading">Actividades a cargo</h2>
      {account.activities.length ? <ul className="divide-y divide-cci-100">{[...account.activities].sort((a, b) => Number(b.is_current) - Number(a.is_current)).map((activity) => <li className="flex flex-wrap items-center justify-between gap-x-4" key={activity.id}>
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={`${activity.type === "event" ? ROUTES.adminEvents : ROUTES.adminTrainings}/${activity.id}/editar#contact_id`}>{activity.title}</Link>
        <span className="text-sm text-slate-600">{activity.is_current ? "Vigente · requiere reasignación antes de desactivar" : "Histórica"}</span>
      </li>)}</ul> : <p className="text-sm text-slate-600">Esta cuenta no tiene actividades asignadas.</p>}
    </section>
  </div>;
}
