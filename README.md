# ShipGate v3 — Context-Aware Release Readiness Sentinel & Spec Drift Engine

> **Built for Codegeist 2026: *Build with context. Ship with confidence.***
> Category: **Apps for Software Teams** · Bonus Tracks: **Best app with Atlassian MCP** & **Best Agents (Rovo)**

ShipGate is a 100% **Runs on Atlassian** Forge app that bridges Jira Software, Confluence, Rovo Agents, and Atlassian MCP to stop context-blind releases before they hit production.

Instead of relying on guesswork or external LLMs, ShipGate inspects **live Jira tickets + actual Confluence Storage HTML bodies and timestamps** inside Atlassian's own security boundary (zero external egress) to compute a deterministic **Release Confidence Score (0–100)**, flag real **Jira ↔ Confluence Spec Drift**, simulate a ranked **Path to GO**, and expose **6 deterministic tools** to both **Rovo Studio** and external AI coding agents via **Atlassian MCP**.

---

## Key Capabilities (v3.0)

### 1. Real Jira ↔ Confluence Spec Drift Engine
ShipGate fetches linked Confluence specs (`body-format=storage` + `version.createdAt`) and cross-checks them against Jira issues to detect 3 high-impact failure modes:
- **`SPEC_DRIFT_STALE`** — A linked Confluence RFC/spec was modified *after* the Jira ticket was updated (critical when a Jira ticket is already marked Done).
- **`MISSING_ROLLBACK`** — The Confluence spec mandates rollback, migration, canary, or security verification guardrails that are completely absent from the Jira ticket.
- **`OPEN_SPEC_TASKS`** — The linked Confluence spec still contains unchecked `<ac:task-status>incomplete</ac:task-status>` action items.

### 2. Deterministic 6-Dimension Readiness Scoring (0–100)
Every Jira issue is scored deterministically across:
1. **Acceptance Criteria (25 pts)** — Structured ADF checklists, headings, or explicit verification criteria.
2. **Confluence Context & Drift (20 pts)** — Linked spec coverage minus drift penalties.
3. **Blocker Hygiene (20 pts)** — Real Jira `Blocks / is blocked by` unresolved links + unstarted high-priority items.
4. **Owner Assigned (15 pts)** — Single accountable owner assigned.
5. **Execution Progress (10 pts)** — Subtask completion ratio + stale In-Progress detection (`>= 7d`).
6. **Release & Scope Metadata (10 pts)** — `fixVersions`, labels, and due-date hygiene.

### 3. Simulated "Path to GO" What-If Engine
Computes the exact ranked remediation steps (`BLOCKER` → `SPEC_DRIFT` → `MISSING_SPEC` → `OWNER` → `AC`) with projected **`+X%` confidence impact** to guide teams from `NO-GO` / `HOLD` straight to `>= 80% GO`.

### 4. Four Native Atlassian Surfaces (100% Forge UI Kit)
- **Jira Global Page (`ShipGate Release Center`)** — Cross-project command center with Release (`fixVersion`) scoping, KPI strip, Path-to-GO simulator, Spec Drift Alerts tab, Gate Distribution chart, and KVS sign-off audit log.
- **Jira Project Sidebar (`ShipGate Release Gate`)** — Embedded directly inside every Jira project sidebar, auto-scoped to the active project.
- **Jira Issue Panel (`ShipGate Readiness`)** — Per-ticket drift alerts, linked spec badges, 6-check breakdown, 1-click **Approve Gate / Place HOLD** (Forge KVS), and **Post Checklist Comment** (ADF).
- **Confluence Live Macro (`ShipGate Live Gate`)** — Embeddable live Jira release readiness & Path-to-GO widget directly inside Confluence release hubs.

### 5. Rovo Agent (`ShipGate Sentinel`) & Atlassian MCP (`ShipGate MCP`)
Exposes **6 deterministic Forge actions** to both `rovo:agent` and `rovo:mcp` (documented in open-source [`SKILL.md`](./SKILL.md)):
1. `scan-project-readiness` — Full project or `fixVersion` audit + Path to GO.
2. `audit-issue-context` — Deep single-issue audit with drift details.
3. `find-spec-gaps` — Finds context-blind Jira issues missing Confluence specs.
4. `detect-spec-drift` — Inspects Confluence storage bodies & timestamps for drift.
5. `publish-release-brief` — Auto-publishes a Confluence Release Readiness Brief with Drift Alerts & Path to GO.
6. `record-gate-override` — Persists human-in-the-loop sign-offs (`APPROVED` / `WAIVED` / `HOLD`) in Forge KVS.

---

## Architecture & Zero-Egress Security
- **Runtime:** Forge `nodejs24.x` (`arm64`), **Runs on Atlassian** compliant (zero external HTTP egress, zero external API keys).
- **Storage:** `@forge/kvs` for immutable human-in-the-loop gate overrides and audit history.
- **APIs:** Jira REST API v3 (`/rest/api/3/search/jql`, `/remotelink`, `/comment`) + Confluence REST API v2 (`/wiki/api/v2/pages?body-format=storage`, `/wiki/api/v2/spaces`).

## Quick Install & Local Development
```bash
npm install
forge lint
forge deploy -e production
forge install --site <your-site>.atlassian.net --product jira -e production
forge install --site <your-site>.atlassian.net --product confluence -e production
```
