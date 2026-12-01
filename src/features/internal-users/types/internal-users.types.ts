import type { z } from "zod";

import type {
  internalAccountDetailSchema, internalIdentityInputSchema, internalProfileSchema,
  internalRoleSchema, institutionalIdentitySchema,
} from "@/features/internal-users/schemas/internal-users.schema";

export type InternalRole = z.infer<typeof internalRoleSchema>;
export type InternalAccountDetail = z.infer<typeof internalAccountDetailSchema>;
export type InternalIdentityInput = z.infer<typeof internalIdentityInputSchema>;
export type InternalProfile = z.infer<typeof internalProfileSchema>;
export type InstitutionalIdentity = z.infer<typeof institutionalIdentitySchema>;
export interface InternalFormState {
  message?: string;
  success?: boolean;
  identity?: InstitutionalIdentity;
  errors?: Record<string, string[] | undefined>;
}
