export const CERTIFICATE_HOURS_REGENERATION_BATCH_SIZE = 20;
export const CERTIFICATE_DESIGN_REFRESH_BATCH_SIZE = 5;
export const INSTITUTIONAL_ACTIVITY_PDF_PREFIX = "institucional-v2-";
export const CERTIFICATE_BUCKET = "certificates";
export const CERTIFICATE_ACTIVITY_PAGE_SIZE = 12;
export const CERTIFICATE_CANDIDATE_PAGE_SIZE = 20;
export const CERTIFICATE_AUTO_ISSUE_BATCH_SIZE = 20;
export const CERTIFICATE_ACCESS_LOG_PAGE_SIZE = 30;
export const CERTIFICATE_QUERY_LOG_PAGE_SIZE = 30;
export const CERTIFICATE_BACKGROUND_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const CERTIFICATE_SIGNATURE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_CERTIFICATE_ASSET_SIZE = 5 * 1024 * 1024;
export const CERTIFICATE_FULL_NAME_MAX_LENGTH = 241;
export const SPEAKER_CERTIFICATE_ROLE_MAX_LENGTH = 120;

export const CERTIFICATE_STATUS_LABELS = {
  issued: "Emitido",
  revoked: "Revocado",
} as const;
