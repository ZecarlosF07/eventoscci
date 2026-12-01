import { ROUTES } from "@/constants/routes";
import type { NavigationItem } from "@/types/navigation.types";

export const PUBLIC_NAVIGATION: NavigationItem[] = [
  { href: ROUTES.home, label: "Inicio" },
  { href: ROUTES.events, label: "Eventos" },
  { href: ROUTES.trainings, label: "Capacitaciones" },
  { href: ROUTES.courses, label: "Cursos" },
  { href: ROUTES.certificates, label: "Mis certificados" },
];

export const ADMIN_NAVIGATION: NavigationItem[] = [
  { href: ROUTES.admin, label: "Resumen" },
  { href: ROUTES.adminEvents, label: "Eventos" },
  { href: ROUTES.adminTrainings, label: "Capacitaciones" },
  { href: ROUTES.adminCourses, label: "Cursos" },
  { href: ROUTES.adminCatalogs, label: "Catálogos" },
  { href: ROUTES.adminRegistrations, label: "Participación" },
  { href: ROUTES.adminParticipants, label: "Directorio" },
  { href: ROUTES.adminCertificates, label: "Certificados" },
  { href: ROUTES.adminNotifications, label: "Notificaciones" },
  { href: ROUTES.adminUsers, label: "Usuarios" },
];

const RESPONSIBLE_DESTINATIONS = new Set<string>([
  ROUTES.admin, ROUTES.adminEvents, ROUTES.adminTrainings, ROUTES.adminRegistrations, ROUTES.adminCertificates,
]);

export const RESPONSIBLE_NAVIGATION = ADMIN_NAVIGATION.filter(({ href }) => RESPONSIBLE_DESTINATIONS.has(href));

export const CAMPUS_NAVIGATION: NavigationItem[] = [
  { href: ROUTES.campus, label: "Inicio" },
  { href: ROUTES.campusCourses, label: "Mis cursos" },
  { href: ROUTES.campusCertificates, label: "Certificados" },
  { href: ROUTES.campusProfile, label: "Mi perfil" },
];
