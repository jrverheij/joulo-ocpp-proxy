import { describe, expect, it, afterAll } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import {
  appendCsmsAuditEntry,
  CSMS_AUDIT_FILENAME,
  extractOcppCallPayload,
} from "../../src/utils/csms-audit";

describe("csms-audit", () => {
  const tempDir = path.join(os.tmpdir(), `ocpp-audit-test-${Date.now()}`);

  afterAll(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it("appends JSONL entries to csms-audit.jsonl", async () => {
    await appendCsmsAuditEntry(tempDir, {
      timestamp: "2026-12-30T14:00:00.000Z",
      chargePointId: "CP*****01",
      action: "DataTransfer",
      uniqueId: "msg-1",
      payload: { vendorId: "TestVendor", messageId: "SetConfig" },
      blocked: true,
      response: JSON.stringify([3, "msg-1", { status: "Rejected" }]),
    });

    await appendCsmsAuditEntry(tempDir, {
      timestamp: "2026-12-30T14:01:00.000Z",
      chargePointId: "CP*****01",
      action: "GetConfiguration",
      uniqueId: "msg-2",
      payload: { key: ["HeartbeatInterval"] },
      blocked: false,
    });

    const content = await fs.readFile(path.join(tempDir, CSMS_AUDIT_FILENAME), "utf8");
    const lines = content.trim().split("\n").map((line) => JSON.parse(line));

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      action: "DataTransfer",
      blocked: true,
      payload: { vendorId: "TestVendor", messageId: "SetConfig" },
    });
    expect(lines[1]).toMatchObject({
      action: "GetConfiguration",
      blocked: false,
    });
    expect(lines[1].response).toBeUndefined();
  });

  it("extracts OCPP call payload safely", () => {
    expect(extractOcppCallPayload('[2,"1","Reset",{"type":"Soft"}]')).toEqual({
      type: "Soft",
    });
    expect(extractOcppCallPayload("not-json")).toBeNull();
  });
});
