import type { Result } from "../../../lib/ipc/result";
import type { AuditEntry, AuditFilter } from "./models";

export interface AuditRepository {
  /** Newest first. `before` pages backwards from a timestamp. */
  list(filter: AuditFilter, options?: { before?: Date | null; limit?: number }): Promise<Result<AuditEntry[]>>;
}
