import Link from "next/link";

import { Input } from "@/components/atoms/Input";
import { Select } from "@/components/atoms/Select";
import { Pagination } from "@/components/molecules/Pagination";
import { SectionHeading } from "@/components/molecules/SectionHeading";
import { ROUTES } from "@/constants/routes";
import { AutoFilterForm } from "@/features/admin-filters/components/AutoFilterForm";
import { listInternalAccounts } from "@/features/internal-users/queries/internal-accounts";

export default async function InternalUsersPage({ searchParams }: PageProps<"/admin/usuarios">) {
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 180) : "";
  const role = params.rol === "operator" || params.rol === "administrator" ? params.rol : "";
  const state = params.estado === "active" || params.estado === "inactive" ? params.estado : "";
  const page = Math.max(1, Math.min(Number(params.pagina) || 1, 100_000));
  const data = await listInternalAccounts(query, role, state, Math.floor(page));
  return <div className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <SectionHeading title="Usuarios" description="Gestiona el acceso al panel y los contactos responsables de actividades." />
      <Link className="inline-flex min-h-11 items-center rounded-xl bg-cci-950 px-4 text-sm font-semibold text-white" href={`${ROUTES.adminUsers}/nuevo`}>Crear usuario</Link>
    </div>
    <AutoFilterForm className="sm:grid-cols-[minmax(0,1fr)_12rem_10rem]" total={data.total}>
      <Input aria-label="Buscar por nombre, correo o documento" defaultValue={query} name="q" placeholder="Nombre, correo o documento" type="search" />
      <Select aria-label="Rol" defaultValue={role} name="rol">
        <option value="">Todos los roles</option><option value="administrator">Administrador completo</option><option value="operator">Responsable de actividades</option>
      </Select>
      <Select aria-label="Estado" defaultValue={state} name="estado">
        <option value="">Todos los estados</option><option value="active">Activas</option><option value="inactive">Desactivadas</option>
      </Select>
    </AutoFilterForm>
    {data.accounts.length ? <ul className="divide-y divide-cci-100 rounded-2xl border border-cci-200 bg-white">
      {data.accounts.map((account) => <li key={account.user_id}>
        <Link className="grid min-h-11 gap-2 p-4 hover:bg-cci-50 sm:grid-cols-[minmax(0,1fr)_13rem_8rem] sm:items-center" href={`${ROUTES.adminUsers}/${account.user_id}`}>
          <span className="min-w-0"><strong className="block">{account.first_names} {account.last_names}</strong><span className="block break-all text-sm text-slate-600">{account.email}</span></span>
          <span className="text-sm">{account.role === "administrator" ? "Administrador completo" : "Responsable de actividades"}</span>
          <span className="text-sm font-semibold">{account.is_active ? "Activa" : "Desactivada"}</span>
        </Link>
      </li>)}
    </ul> : <p className="rounded-2xl border border-cci-200 bg-white p-5 text-sm">No hay cuentas internas para estos filtros.</p>}
    <Pagination page={Math.floor(page)} pageCount={Math.max(1, Math.ceil(data.total / 25))} pathname={ROUTES.adminUsers} searchParams={{ q: query, rol: role, estado: state }} />
  </div>;
}
