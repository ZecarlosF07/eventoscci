import type { Json } from "@/lib/supabase/database.types";

export const CERTIFICATE_HEADING_LIMIT = 180;
export const CERTIFICATE_RECOGNITION_LIMIT = 600;
export const CERTIFICATE_SIGNER_LIMIT = 4;

export function isCertificateRecognitionValid(text: string): boolean {
  return !text || (text.includes("{{condicion}}")
    && !/[{}]/.test(text.replaceAll("{{condicion}}", "").replaceAll("{{titulo}}", "")));
}

export function getCertificateDesignText(config: Json) {
  const source = config && typeof config === "object" && !Array.isArray(config) ? config : {};
  return {
    heading: typeof source.heading === "string" ? source.heading : "",
    recognition: typeof source.recognition === "string" ? source.recognition : "",
    layoutVersion: source.layout_version === 2 ? 2 : 1,
  };
}

export function resolveCertificateRecognition(text: string, condition: string, title: string): string {
  return text.replace(/\{\{(condicion|titulo)\}\}/g, (_, key) => key === "condicion" ? condition : title);
}

const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
  "septiembre", "octubre", "noviembre", "diciembre"];

export function formatInstitutionalCertificateDate(value: string): string {
  const date = value.trim().replace(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g, (match, day, month, year) => {
    const monthName = MONTH_NAMES[Number(month) - 1];
    return monthName ? `${Number(day)} de ${monthName} del ${year}` : match;
  }).replace(/\s+-\s+/g, " al ").replace(/\bde (\d{4})\b/g, "del $1");
  return `Ica, ${date.replace(/\.+$/, "")}.`;
}
