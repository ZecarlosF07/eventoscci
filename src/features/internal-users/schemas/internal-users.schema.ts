import { z } from "zod";

import { resetPasswordSchema } from "@/features/auth/schemas/password.schema";

export const internalRoleSchema = z.enum(["operator", "administrator"]);
export const userIdSchema = z.uuid();
export const internalIdentityInputSchema = z.object({
  document_type: z.enum(["dni", "ce"]),
  document_number: z.string().trim().toUpperCase(),
}).refine(({ document_type, document_number }) => document_type === "dni"
  ? /^[0-9]{8}$/.test(document_number)
  : /^[A-Z0-9]{6,20}$/.test(document_number), {
  message: "Revisa el tipo y número de documento.", path: ["document_number"],
});

export const internalPasswordSchema = resetPasswordSchema.refine(
  ({ password }) => new TextEncoder().encode(password).length <= 72,
  { message: "La contraseña no puede superar 72 bytes.", path: ["password"] },
);

export const internalProfileSchema = internalIdentityInputSchema.safeExtend({
  email: z.string().trim().toLowerCase().max(320).pipe(z.email("Ingresa un correo válido.")),
  first_names: z.string().trim().min(2).max(120),
  last_names: z.string().trim().min(2).max(120),
  job_title: z.string().trim().min(2).max(160),
  phone: z.string().trim().regex(/^[0-9]{9,15}$/, "Ingresa un número de 9 a 15 dígitos."),
  role: internalRoleSchema,
  confirmed_person_id: z.union([userIdSchema, z.literal("")]).transform((value) => value || null),
});

export const internalAccountSchema = z.object({
  user_id: userIdSchema, role: internalRoleSchema, is_active: z.boolean(), email: z.string().nullable(),
  first_names: z.string(), last_names: z.string(), document_number: z.string(),
  job_title: z.string().nullable(), phone: z.string(),
});
const contactSchema = z.object({ id: userIdSchema, label: z.string() });

export const internalAccountDetailSchema = internalAccountSchema.extend({
  contacts: z.array(contactSchema),
  available_contacts: z.array(contactSchema),
  activities: z.array(z.object({ id: userIdSchema, title: z.string(), type: z.enum(["event", "training"]), status: z.string(), is_current: z.boolean() })),
});
export const internalAccountListSchema = z.object({
  total: z.number().int().nonnegative(), accounts: z.array(internalAccountSchema),
});
export const institutionalIdentitySchema = z.object({
  person_id: userIdSchema, name: z.string(), person_deleted: z.boolean(),
  user_id: userIdSchema.nullable(), role: z.enum(["student", "operator", "administrator"]).nullable(),
  active: z.boolean().nullable(), account_deleted: z.boolean(),
});
