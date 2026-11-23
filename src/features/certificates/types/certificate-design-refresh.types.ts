export interface CertificateDesignRefreshBatch {
  regeneratedCount: number;
  pendingCount: number;
  failedCodes: string[];
  cleanupWarnings: number;
  nextCursor: string | null;
}

export type CertificateDesignRefreshResult =
  | { ok: true; batch: CertificateDesignRefreshBatch }
  | { ok: false; message: string };

export interface CertificateDesignRefreshProps {
  activityId: string;
  pendingCount: number | null;
}
