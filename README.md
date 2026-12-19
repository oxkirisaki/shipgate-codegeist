# ShipGate v3 — Context-Aware Release Readiness Sentinel & Atlassian MCP Server

[![ShipGate CI](https://github.com/oxkirisaki/shipgate-codegeist/actions/workflows/ci.yml/badge.svg)](https://github.com/oxkirisaki/shipgate-codegeist/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10B981.svg)](./LICENSE)
[![Runs on Atlassian](https://img.shields.io/badge/Runs%20on%20Atlassian-Zero%20Egress-0052CC.svg)](./manifest.yml)
[![Demo Video](https://img.shields.io/badge/Demo%20Video-YouTube-FF0000.svg)](https://youtu.be/lw9SZMc-_pI)

> **Built for Codegeist 2026: *Build with context. Ship with confidence.***
> Category: **Apps for Software Teams** · Bonus Tracks: **Best app with Atlassian MCP** (`rovo:mcp` + [`SKILL.md`](./SKILL.md)) & **Best Agents (Rovo)**

- **Devpost Submission:** https://devpost.com/software/shipgate-ugwh5p
- **Demo Video (YouTube):** https://youtu.be/lw9SZMc-_pI
- **Live Demo Site (Production Forge `v2.3.0`):** https://one-atlas-adfw.atlassian.net (Project `PAY` — *ShipPay Core v2.4.0*)

ShipGate is a 100% **Runs on Atlassian** Forge app that bridges **Jira Software**, **Confluence**, **Rovo Agents**, and **Atlassian MCP** to stop context-blind releases before they hit production.

Instead of relying on guesswork or external LLMs, ShipGate inspects **live Jira tickets + actual Confluence Storage HTML bodies and timestamps** inside Atlassian's own security boundary (zero external HTTP egress) to compute a deterministic **Release Confidence Score (0–100)**, flag real **Jira ↔ Confluence Spec Drift**, simulate a ranked **Path to GO**, and expose **6 deterministic tools** to both **Rovo Studio** and external AI coding agents via **Atlassian MCP**.

---

## Architecture

```mermaid
flowchart LR
  subgraph Atlassian["Runs on Atlassian Boundary (Zero External Egress)"]
    Jira["Jira REST API v3<br/>(Issues, Links, JQL, Comments)"]
    Conf["Confluence REST API v2<br/>(Storage HTML + Timestamps)"]
    Engine["readinessEngine.js<br/>(Deterministic 6-Dim Scorer<br/>+ Spec Drift + Path to GO)"]
    KVS["@forge/kvs<br/>(Immutable Overrides & Audit Log)"]
    Jira --> Engine
    Conf --> Engine
    KVS <--> Engine
    Engine --> UI["4 Native Forge UI Kit Surfaces<br/>Global Page · Project Sidebar<br/>Issue Panel · Confluence Macro"]
    Engine --> Rovo["Rovo Agent<br/>ShipGate Sentinel"]
    Engine --> MCP["Atlassian MCP Server<br/>6 Deterministic Tools"]
  end
  DevAgent["External AI Coding Agent<br/>(uses open-source SKILL.md)"] <-->|"rovo:mcp"| MCP
```

---

## Live Screenshots (`PAY` — *ShipPay Core v2.4.0*)

### 1. ShipGate Release Gate (`PAY` Command Center & Simulated Path to GO)
![ShipGate Release Gate — PAY](docs/01-command-center.png)

### 2. Per-Issue Readiness & Real Confluence Spec Drift (`PAY-3` / `RFC-209`)
![ShipGate Issue Panel — PAY-3](docs/02-issue-panel.png)

### 3. Confluence Live Release Hub Macro (`ShipGate Live Gate — ShipPay Core`)
![ShipGate Live Macro — Confluence](docs/03-confluence-brief.png)

### 4. Rovo Agent (`ShipGate Sentinel`) Auditing `PAY` Live Alongside Confluence
![ShipGate Rovo Sentinel — PAY](docs/04-rovo-sentinel.png)

### 5. Atlassian MCP (`rovo:mcp`) & Open-Source `SKILL.md` Architecture
![ShipGate MCP 6-Tool Architecture](docs/05-mcp-architecture.png)

---

## Key Capabilities (v3.0)

### 1. Real Jira ↔ Confluence Spec Drift Engine
ShipGate fetches linked Confluence specs (`body-format=storage` + `version.createdAt`) and cross-checks them against Jira issues to detect 3 high-impact failure modes:
- **`SPEC_DRIFT_STALE`** — A linked Confluence RFC/spec was modified `>60s` *after* the Jira ticket was updated (`HIGH` when already marked Done, `MEDIUM` otherwise).
- **`MISSING_ROLLBACK`** — The Confluence spec mandates rollback, migration, canary, feature flag, or security verification guardrails absent from the Jira ticket (`HIGH`).
- **`OPEN_SPEC_TASKS`** — The linked Confluence spec still contains unchecked `<ac:task-status>incomplete</ac:task-status>` action items (`MEDIUM`).

### 2. Deterministic 6-Dimension Readiness Scoring (0–100)
Every Jira issue is scored deterministically across:
1. **Acceptance Criteria (25 pts)** — Structured ADF checklists, headings, or explicit verification criteria.
2. **Confluence Context & Drift (20 pts)** — Linked spec coverage minus drift penalties.
3. **Blocker Hygiene (20 pts)** — Real Jira `Blocks / is blocked by` unresolved links + unstarted high-priority items.
4. **Owner Assigned (15 pts)** — Single accountable owner assigned.
5. **Execution Progress (10 pts)** — Subtask completion ratio + stale In-Progress detection (`>= 7d`).
6. **Release & Scope Metadata (10 pts)** — `fixVersions`, labels, and due-date hygiene.

### 3. Simulated "Path to GO" What-If Engine
Computes the top 5 ranked remediation steps (`BLOCKER` → `SPEC_DRIFT` → `MISSING_SPEC` → `OWNER` → `AC`) with projected **`+X%` confidence impact** to move releases from `NO-GO` / `HOLD` straight to `>= 80% GO`.

### 4. Four Native Atlassian Surfaces (100% Forge UI Kit)
- **Jira Global Page (`ShipGate Release Center`)** — Cross-project command center with fuzzy `fixVersion` scoping, KPI strip, Path-to-GO simulator, Spec Drift Alerts tab, Gate Distribution, and KVS sign-off audit log.
- **Jira Project Sidebar (`ShipGate Release Gate`)** — Embedded directly inside every Jira project sidebar, auto-scoped to the active project.
- **Jira Issue Panel (`ShipGate Readiness`)** — Per-ticket drift alerts, linked spec badges, 6-check breakdown, 1-click **Approve Gate / Place HOLD** (Forge KVS), and **Post Checklist Comment** (ADF).
- **Confluence Live Macro (`ShipGate Live Gate`)** — Embeddable live Jira release readiness & Path-to-GO widget directly inside Confluence release hubs.

### 5. Rovo Agent (`ShipGate Sentinel`) & Atlassian MCP (`shipgate-mcp-server`)
Exposes **6 deterministic Forge actions** to both `rovo:agent` and `rovo:mcp` (full schemas, examples, and guardrails in open-source [`SKILL.md`](./SKILL.md)):

| Tool Key | Verb | Purpose |
| :--- | :---: | :--- |
| `scan-project-readiness` | `GET` | Full project or `fixVersion` audit, verdict, top risks & Path to GO |
| `audit-issue-context` | `GET` | Deep single-issue audit across all 6 dimensions + drift findings |
| `find-spec-gaps` | `GET` | Lists context-blind Jira issues missing Confluence specs |
| `detect-spec-drift` | `GET` | Inspects Confluence Storage HTML bodies & timestamps for drift |
| `publish-release-brief` | `CREATE` | Publishes a formatted Confluence Release Readiness Brief |
| `record-gate-override` | `UPDATE` | Persists human-in-the-loop sign-offs (`APPROVED` / `WAIVED` / `HOLD`) in Forge KVS |

---

## Verification & Automated Tests

ShipGate's deterministic scoring, Confluence drift analyzer, Path-to-GO simulator, fuzzy release scoping, and XSS-safe Confluence HTML generator are covered by Node 24 unit tests executed automatically in GitHub Actions CI:

```bash
npm test              # Runs tests/readinessEngine.test.mjs
npm run test:coverage # Runs with Node 24 built-in coverage report
```

## Architecture & Zero-Egress Security
- **Runtime:** Forge `nodejs24.x` (`arm64`), **Runs on Atlassian** compliant (zero external HTTP egress, zero external API keys).
- **Storage:** `@forge/kvs` for immutable human-in-the-loop gate overrides and audit history.
- **APIs:** Jira REST API v3 (`/rest/api/3/search/jql`, `/remotelink`, `/comment`) + Confluence REST API v2 (`/wiki/api/v2/pages?body-format=storage`, `/wiki/api/v2/spaces`).

## Quick Install & Local Development
```bash
npm install
npm test
forge lint
forge deploy -e production
forge install --site <your-site>.atlassian.net --product jira -e production
forge install --site <your-site>.atlassian.net --product confluence -e production
```

## License
MIT License — see [`LICENSE`](./LICENSE).
