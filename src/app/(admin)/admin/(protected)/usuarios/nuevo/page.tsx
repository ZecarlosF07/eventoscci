import Link from "next/link";

import { SectionHeading } from "@/components/molecules/SectionHeading";
import { ROUTES } from "@/constants/routes";
import { requireAdministrator } from "@/features/auth/services/admin-session";
import { InternalUserCreateForm } from "@/features/internal-users/components/InternalUserForms";

export default async function NewInternalUserPage() {
  await requireAdministrator();
  return <div className="max-w-3xl space-y-5">
    <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={ROUTES.adminUsers}>Volver a Usuarios</Link>
    <SectionHeading title="Crear usuario interno" description="Completa la identidad y el acceso al panel. Si ya existe una cuenta interna, podrás gestionarla desde su ficha." />
    <InternalUserCreateForm />
  </div>;
}
