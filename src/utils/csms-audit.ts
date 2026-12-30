import fs from "fs/promises";
import path from "path";

export interface CsmsAuditEntry {
  timestamp: string;
  chargePointId: string;
  action: string;
  uniqueId: string;
  payload: unknown;
  blocked: boolean;
  response?: string;
}

export const CSMS_AUDIT_FILENAME = "csms-audit.jsonl";

export async function appendCsmsAuditEntry(
  queueDir: string,
  entry: CsmsAuditEntry
): Promise<void> {
  const filePath = path.resolve(queueDir, CSMS_AUDIT_FILENAME);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, `${JSON.stringify(entry)}\n`, "utf8");
}

export function extractOcppCallPayload(raw: string): unknown {
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length >= 4) {
      return parsed[3];
    }
  } catch {
    // ignore malformed frames
  }
  return null;
}
