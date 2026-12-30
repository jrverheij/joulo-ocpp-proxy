# jrverheij/joulo-ocpp-proxy

A highly reliable, lightweight, and production-ready **OCPP WebSocket proxy** sitting between EV chargers and multiple CSMS backends.

This fork builds upon the original `joulo-nl/joulo-ocpp-proxy` and introduces enterprise-grade diagnostics, security, and stability:

*   **Apple-Inspired Diagnostics Dashboard (`/status`):** A clean, responsive UI crafted according to Apple Human Interface Guidelines: SF Pro typography, dynamic light/dark mode adaptation, translucent blur materials, tabular figures, and smooth animated telemetry charts for power (kW) and energy (kWh).
*   **Downstream OCPP Command Filtering (Stealth Rejection) & Permanent Audit Log:** Protect EV chargers against unwanted downstream modifications from the primary CSMS (such as CPO overrides on charge current, `DataTransfer` vendor commands, certificate changes, or unapproved firmware pushes). The proxy stealthily intercepts blocked calls and responds directly with OCPP 1.6-compliant rejection frames (e.g. `[3, id, { "status": "Rejected" }]` or `{ "status": "Failed" }`), while permanently recording every downstream CSMS `CALL` (both blocked and allowed, with full payload) to an append-only `<QUEUE_DIR>/csms-audit.jsonl` audit log. Fully configurable via `BLOCKED_CSMS_ACTIONS`.
*   **Version & SHA Hash Display:** Shows the deployed Git commit SHA directly on the dashboard header and via `/api/status` to easily track running software versions.
*   **Strict GDPR Data Privacy & Masking:** Dynamic masking of charge point IDs (e.g. `CP*****01`), query parameters and auth tokens (e.g. `auth=se*****99`), and full IP address anonymization (`198.51.x.x`) across all container logs and API endpoints.
*   **Visitor Hostname Masking:** An additional client-side protection layer on `/status` that obscures domain hostnames and strips out security query tokens (`wss://oc***p.ex***e.***/CP*****01?auth=***`) to prevent unauthorized dashboard visitors from obtaining network metadata, while preserving complete server logs for debugging.
*   **Disk-Persistent Bounded Queue:** When a secondary CSMS is offline, critical messages (`StartTransaction`, `StopTransaction`, `MeterValues`) are serialized to a disk-based persistent queue to ensure zero telemetry loss. Non-critical messages (like `Heartbeat`) are held in a bounded in-memory buffer.
*   **Resilient Session State & Lifetime Energy Tracker:** Throttles writes to disk to save active charging metrics, rolling chart histories, and cumulative transaction energy (kWh) to survive proxy container restarts.
*   **Stale Session Cleanup (PR #3):** Automatically destroys any existing stale sessions when a charger reconnects, cleanly terminating the zombie WebSocket connection to the upstream CSMS, preventing charger reconnect loops.
*   **Charge Point Allowlist (`ALLOWED_CHARGE_POINT_IDS`):** Optional comma-separated allowlist of permitted charge point IDs. When configured, unknown charge points are rejected immediately with WebSocket close `1008` before any session or queue state is created.
*   **Auto-Pong & Startup Buffer:** Buffers early op-code packets during handshakes to prevent packet drops; forwards pings transparently on the primary CSMS (`autoPong: false`) while automatically answering secondary CSMS keepalive pings (`autoPong: true`).
*   **Automated Dependency Updates & Registry Cleanup:** Weekly security scanning via Dependabot, alongside automated GitHub Actions cleanup to prune old intermediate `sha-*` package versions from GHCR.

---

## Architecture & How It Works

```mermaid
graph LR
    Charger["⚡ Charger"]
    Proxy["OCPP Proxy"]
    Primary["Primary CSMS (CPO)"]
    S1["Secondary CSMS 1"]
    S2["Secondary CSMS 2"]
    SN["Secondary CSMS N"]

    Charger <-->|"OCPP (WS)"| Proxy
    Proxy <-->|"full bidirectional"| Primary
    Proxy -->|"mirror"| S1
    Proxy -->|"mirror"| S2
    Proxy -.->|"mirror"| SN
```

| Direction | Primary CSMS | Secondary CSMS (×N) |
|---|---|---|
| Charger → CSMS | ✅ Forwarded | ✅ Mirrored (read-only copy) |
| CSMS → Charger | ✅ Forwarded | ❌ Ignored / Dropped |

The **primary CSMS** has full bidirectional control. Any number of **secondary backends** can be attached to receive read-only mirrored telemetry (such as meter values, start/stop transitions). Secondary failures and reconnect loops are completely isolated and never affect the primary charging loop.

---

## Advanced Features

### 1. Real-Time Diagnostics UI (`/status`)
Accessible directly at `/status` (e.g., `https://ocpp.example.com/status`), built with an Apple-inspired Cupertino aesthetic:
*   **Adaptive Light & Dark Modes:** Automatically reflects system appearance (`prefers-color-scheme`) with crisp San Francisco typography, subtle translucent material blurs (`backdrop-filter`), and accessible Apple system color accents.
*   **Rolling Telemetry Graphs:** High-fidelity animated Chart.js graphs mapping the last 100 MeterValues points for **Power Consumption (kW)** and **Energy Consumption (kWh)** with graceful empty-state transitions.
*   **Timezone-Aware:** Millisecond timestamps are mapped on the client-side, displaying graph coordinates in the visitor's local browser timezone with `tabular-nums` alignment.
*   **Message Type Breakdown:** Real-time pills showing a live count of processed OCPP commands (e.g. `Heartbeat`, `MeterValues`, `StatusNotification`, `TriggerMessage`, `BootNotification`).
*   **Accessibility First:** Honors user accessibility settings including `prefers-reduced-motion` and `prefers-reduced-transparency`.

### 2. GDPR-Compliant Data Security
*   **Logs:** System logs are stripped of raw credentials and IDs (logs use masked values like `CP*****01` and `auth=se*****99`).
*   **IP Anonymization:** Client IP addresses are dynamically anonymized (last two segments replaced by `x.x` for IPv4) in both container output logs and the public `/api/status` API.
*   **Domain & Path Masking:** Public visitors accessing the dashboard `/status` will see fully obscured upstream URL targets (`wss://***.ex***e.***/CP*****01`) to shield the network configuration.

### 3. Resiliency & Mirroring
*   **Auto-reconnect:** Proxy automatically attempts reconnecting to secondary CSMS backends every 10s.
*   **Disk-Persistent Queue:** If a secondary CSMS goes offline, critical transaction data (`StartTransaction`, `StopTransaction`, and `MeterValues`) is immediately persisted to disk. Re-established connections automatically flush the persistent queue chronologically before resuming live forwarding.
*   **Resilient Session State:** Retains session graphs, message type counters, and active session energy across restarts.
*   **Lifetime kWh Accumulator:** Accumulates and rounds total session energy to 3 decimal places (1 Wh precision), committing completed transaction totals to a persistent lifetime metric.
*   **WebSocket Keepalive:** Sends active WebSocket pings every 30s and forces reconnects if a pong is not received within 90s (mitigating silent TCP dead locks).

### 4. Downstream OCPP Command Filtering (Stealth Rejection)
Prevents external charge point operators (Primary CSMS) from executing unauthorized downstream modifications on the physical charger (e.g. limiting maximum charge amperage or flashing unvetted firmware).
*   **Stealth Responses:** The proxy intercepts blocked `CALL` frames (`[2, id, action, payload]`) from the CSMS and immediately replies with standard OCPP responses without forwarding anything to the charger:
    *   `ChangeConfiguration` $\rightarrow$ `[3, id, { "status": "Rejected" }]`
    *   `UpdateFirmware` $\rightarrow$ `[4, id, "NotSupported", "Firmware update is disabled by local policy", {}]`
    *   *Other blocked actions* $\rightarrow$ `[3, id, { "status": "Rejected" }]`
*   **Seamless to CPO:** The CSMS receives an RFC-compliant OCPP response as if the charge point hardware itself rejected the command.
*   **Explicit Policy:** Filtering defaults to empty (`[]`) so no commands are blocked unless explicitly configured in `BLOCKED_CSMS_ACTIONS`.

---

## Configuration

All configuration is managed via environment variables:

| Variable | Required | Default | Description |
|---|---|---|---|
| `PRIMARY_CSMS_URL` | **Yes** | — | WebSocket URL of your primary CSMS |
| `SECONDARY_CSMS_URLS` | No | — | Comma-separated list of secondary CSMS URLs |
| `PRIMARY_CSMS_APPEND_CHARGE_POINT_ID` | No | `true` | Automatically append charge point ID to primary CSMS URL |
| `SECONDARY_CSMS_APPEND_CHARGE_POINT_ID` | No | `true` | Automatically append charge point ID to secondary CSMS URLs |
| `BLOCKED_CSMS_ACTIONS` | No | `""` (empty) | Comma-separated list of downstream OCPP actions to block from primary CSMS (e.g. `ChangeConfiguration,UpdateFirmware`) |
| `ALLOWED_CHARGE_POINT_IDS` | No | `""` (empty = allow all) | Comma-separated allowlist of permitted charge point IDs; unknown IDs are rejected with WebSocket close `1008` |
| `PORT` | No | `9000` | Port the proxy server listens on |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn`, or `error` |
| `LOG_DEBUG_MESSAGE_MAX_LENGTH` | No | `120` | Max character length for OCPP payloads in debug logs |
| `QUEUE_DIR` | No | — | Path to disk directory for persistent queues and state |

---

## Quick Start

### Using Docker (Recommended)
Images are built and published automatically to the GitHub Container Registry.

```bash
docker run -d \
  -p 9000:9000 \
  -v /var/lib/ocpp-proxy:/app/queue \
  -e PRIMARY_CSMS_URL=wss://your-primary-csms.example.com/ocpp \
  -e SECONDARY_CSMS_URLS=wss://analytics.example.com/ocpp \
  -e QUEUE_DIR=/app/queue \
  ghcr.io/jrverheij/joulo-ocpp-proxy:main
```

### From Source
```bash
git clone https://github.com/jrverheij/joulo-ocpp-proxy.git
cd joulo-ocpp-proxy
npm install
npm run build
PRIMARY_CSMS_URL=wss://your-csms.example.com/ocpp QUEUE_DIR=./queue npm start
```

---

## Charger Configuration

Point your charger's backend URL to the proxy endpoint:
```
Before:  wss://your-csms.example.com/ocpp/CHARGER-001
After:   ws://proxy-host:9000/CHARGER-001
```

The proxy extracts the last path segment as the charge point ID and automatically appends it to all upstream CSMS urls (supporting paths and query-tokens correctly):
*   `wss://your-primary-csms.example.com/ocpp/CHARGER-001`
*   `wss://analytics.example.com/ocpp/CHARGER-001`

If the charger utilizes basic auth headers, they are forwarded upstream as-is.

---

## License

[MIT](LICENSE) — Maintain stable, secure, and vendor-lock-in free smart charging.
