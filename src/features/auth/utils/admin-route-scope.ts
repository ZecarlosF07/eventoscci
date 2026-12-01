import { ROUTES } from "@/constants/routes";

const ADMINISTRATOR_ROUTES = [
  ROUTES.adminUsers, ROUTES.adminParticipants, ROUTES.adminCatalogs,
  ROUTES.adminCourses, ROUTES.adminNotifications, ROUTES.adminCertificateTemplates,
  ROUTES.adminCertificateAccess, ROUTES.adminCertificateQueries, "/admin/asociados",
];

export function isAdministratorRoute(pathname: string): boolean {
  return ADMINISTRATOR_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}
