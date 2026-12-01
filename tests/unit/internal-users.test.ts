import assert from "node:assert/strict";
import test from "node:test";

import { isAdministratorRoute } from "@/features/auth/utils/admin-route-scope";
import { internalPasswordSchema, internalProfileSchema } from "@/features/internal-users/schemas/internal-users.schema";

const profile = {
  document_type: "dni", document_number: "12345678", email: "  CUENTA@example.test ",
  first_names: "Persona", last_names: "Prueba", job_title: "Coordinación",
  phone: "999887766", role: "operator", confirmed_person_id: "",
};

test("normaliza el correo de acceso y conserva la validación de documento al crear una cuenta", () => {
  assert.equal(internalProfileSchema.parse(profile).email, "cuenta@example.test");
  assert.equal(internalProfileSchema.safeParse({ ...profile, document_number: "012ABC" }).success, false);
  assert.equal(internalProfileSchema.safeParse({ ...profile, role: "student" }).success, false);
});

test("rechaza la confirmación distinta y contraseñas que exceden 72 bytes", () => {
  assert.equal(internalPasswordSchema.safeParse({ password: "Prueba1234", confirm_password: "Prueba1235" }).success, false);
  const password = `Clave123${"á".repeat(33)}`;
  assert.equal(internalPasswordSchema.safeParse({ password, confirm_password: password }).success, false);
  assert.equal(internalPasswordSchema.safeParse({ password: "Prueba1234", confirm_password: "Prueba1234" }).success, true);
});

test("las rutas globales incluyen los detalles y conservan las rutas de certificados por actividad", () => {
  assert.equal(isAdministratorRoute("/admin/usuarios"), true);
  assert.equal(isAdministratorRoute("/admin/usuarios/nuevo"), true);
  assert.equal(isAdministratorRoute("/admin/certificados/plantillas/nueva"), true);
  assert.equal(isAdministratorRoute("/admin/certificados/actividades"), false);
  assert.equal(isAdministratorRoute("/admin/inscripciones/actividad/pagos"), false);
});
