"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

import { Button } from "@/components/atoms/Button";
import { CertificateHoursProgressBar } from "@/features/certificates/components/CertificateHoursRegeneration/CertificateHoursProgressBar";
import { refreshActivityCertificateDesignAction } from "@/features/certificates/mutations/certificate-design-refresh.actions";
import type { CertificateDesignRefreshProps } from "@/features/certificates/types/certificate-design-refresh.types";
import type { CertificateHoursProgress } from "@/features/certificates/types/certificate-hours.types";
import { certificateHoursProgress } from "@/features/certificates/utils/certificate-hours-progress";

export function CertificateDesignRefresh({ activityId, pendingCount }: CertificateDesignRefreshProps) {
  const router = useRouter();
  const confirmationId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, startTransition] = useTransition();
  const [progress, setProgress] = useState<CertificateHoursProgress | null>(null);
  const [message, setMessage] = useState("");

  if (pendingCount === null) return null;
  const total = pendingCount;

  function run() {
    if (busy || !total || !confirmed) return;
    setConfirmed(false);
    setMessage("");
    setProgress(certificateHoursProgress(0, total));
    startTransition(async () => {
      let cursor: string | undefined;
      let updated = 0;
      let warnings = 0;
      let failure = "";
      const failed: string[] = [];
      try {
        do {
          const result = await refreshActivityCertificateDesignAction(activityId, cursor);
          if (!result.ok) {
            failure = result.message;
            break;
          }
          const { batch } = result;
          updated += batch.regeneratedCount;
          warnings += batch.cleanupWarnings;
          failed.push(...batch.failedCodes);
          setProgress(certificateHoursProgress(updated, updated + batch.pendingCount));
          cursor = batch.pendingCount ? batch.nextCursor ?? undefined : undefined;
        } while (cursor);
      } catch {
        failure = "La conexión se interrumpió. Puedes reanudar desde los pendientes.";
      } finally {
        const failedMessage = failed.length ? ` Quedaron pendientes: ${failed.join(", ")}. Puedes reintentarlos.` : "";
        const warningMessage = warnings ? ` ${warnings} archivos anteriores requieren limpieza posterior.` : "";
        setMessage(`${updated} ${updated === 1 ? "PDF actualizado" : "PDF actualizados"}.${failedMessage}${warningMessage} ${failure}`.trim());
        router.refresh();
      }
    });
  }

  return (
    <section aria-label="Actualizar el diseño de certificados emitidos" className="space-y-3 rounded-2xl border border-cci-100 p-5">
      <h2 className="font-bold text-cci-950">Aplicar nuevo diseño</h2>
      <p className="text-sm text-slate-600">Actualiza los PDF emitidos con plantilla institucional. Conserva los datos, firmas, códigos y enlaces. No se envían correos.</p>
      {!busy ? <p className="text-sm font-medium text-cci-950">
        {total === 1 ? "1 certificado pendiente de actualizar." : total
          ? `${total} certificados pendientes de actualizar.` : "No hay certificados pendientes de diseño."}
      </p> : null}
      <div className="flex flex-wrap gap-2">
        <Button aria-controls={confirmationId} aria-expanded={confirmed} disabled={busy || !total}
          onClick={() => setConfirmed(!confirmed)} ref={trigger} variant="secondary">
          {busy ? "Actualizando PDF…" : "Aplicar nuevo diseño"}
        </Button>
        <div className={confirmed ? "flex flex-wrap gap-2" : "hidden"} id={confirmationId}>
          <Button disabled={busy || !total} onClick={run}>Confirmar actualización ({total})</Button>
          <Button onClick={() => { setConfirmed(false); trigger.current?.focus(); }} variant="subtle">Cancelar</Button>
        </div>
      </div>
      {progress ? <CertificateHoursProgressBar {...progress} completedLabel="actualizados" /> : null}
      <p aria-live="polite" className="text-sm text-slate-700" role="status">{busy ? "Procesando por lotes. Puedes reanudar si cierras esta página." : message}</p>
    </section>
  );
}
