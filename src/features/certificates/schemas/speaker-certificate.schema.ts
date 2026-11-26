import { z } from "zod";

import { CERTIFICATE_FULL_NAME_MAX_LENGTH, SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH } from "@/features/certificates/constants/certificate.constants";

export const speakerCertificateRoleSchema = z.string().trim().min(2, "Indica el rol del ponente.")
  .max(SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH, `El rol no puede superar ${SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH} caracteres.`)
  .refine((value) => !Array.from(value).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127),
    "Ingresa el rol en una sola línea.");

export const speakerCertificateRecipientSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresa el nombre completo para el certificado.")
    .max(CERTIFICATE_FULL_NAME_MAX_LENGTH, `El nombre no puede superar ${CERTIFICATE_FULL_NAME_MAX_LENGTH} caracteres.`).optional(),
  role: speakerCertificateRoleSchema,
  speakerId: z.uuid(),
});

const preparedSpeakerCertificateSchema = z.object({
  certificate_id: z.uuid(),
  speaker_id: z.uuid(),
});

export const prepareSpeakerCertificateResultSchema = z.object({
  existing: z.array(preparedSpeakerCertificateSchema.extend({ file_ready: z.boolean() })),
  prepared: z.array(preparedSpeakerCertificateSchema),
  rejected: z.array(z.object({ reason: z.string(), speaker_id: z.uuid() })),
});

export const finalizeSpeakerCertificateResultSchema = z.object({
  certificate_id: z.uuid(),
  changed: z.boolean(),
  notification_queued: z.boolean(),
});
