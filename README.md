# ShipGate — Context-Aware Release Readiness & Scope Drift Sentinel

> **Codegeist 2026** · Category: **Apps for Software Teams** · Bonus Tracks: **Best app with Atlassian MCP** & **Best Agents (Rovo)** · **Runs on Atlassian** (zero external egress)

ShipGate helps engineering teams **build with context and ship with confidence** by auditing live Jira issues against Confluence specifications, detecting unresolved blockers and missing acceptance criteria, recording human-in-the-loop sign-offs in Forge KVS, and exposing 5 deterministic release-gate tools to both **Rovo Agents** and external coding agents via **Atlassian MCP (`rovo:mcp`)**.

---

## Live Screenshots (Verified on Atlassian Cloud)

### 1. ShipGate Release Command Center (`jira:globalPage`)
![ShipGate Release Command Center](./docs/01-command-center.png)

### 2. ShipGate Readiness Issue Panel (`jira:issuePanel`)
![ShipGate Issue Panel](./docs/02-issue-panel.png)

### 3. Auto-Published Confluence Release Brief (`POST /wiki/api/v2/pages`)
![Confluence Release Brief](./docs/03-confluence-brief.png)

### 4. ShipGate Sentinel Rovo Agent (`rovo:agent` + `rovo:mcp`)
![ShipGate Sentinel Rovo Agent](./docs/04-rovo-sentinel.png)

---

## Core Capabilities

1. **ShipGate Release Command Center (`jira:globalPage`)**
   - Audits live Jira projects via `/rest/api/3/search/jql` and computes a **Release Confidence Score (0–100%)** plus deterministic **`GO` / `HOLD` / `NO-GO`** verdict.
   - Cross-references Jira remote links and Confluence v2 pages (`/wiki/api/v2/pages`) to calculate **Confluence Spec Coverage** and flag undocumented ("context-blind") work.
   - Native Atlassian UI Kit v12 dashboard with `BarChart`, filterable `DynamicTable`, persistent **Gate Sign-Offs & Waivers** log (`@forge/kvs`), and 1-click **Publish Release Brief to Confluence**.

2. **ShipGate Issue Readiness Panel (`jira:issuePanel`)**
   - Embedded inside every Jira issue view, scoring 6 concrete engineering checks (100 pts):
     - **Acceptance Criteria (25 pts)** — ADF parsing for length, structure, and verification keywords
     - **Confluence Context (20 pts)** — Verified linked Confluence RFCs, specs, or runbooks
     - **Blocker Hygiene (20 pts)** — Unresolved inbound `is blocked by` links & stalled high-priority tickets
     - **Owner Assigned (15 pts)** — Clear single accountable engineer
     - **Execution Progress (10 pts)** — Subtask completion ratio and workflow state
     - **Scope Metadata (10 pts)** — Release labels and target dates
   - 1-click **Post Checklist Comment** (ADF comment directly on the Jira issue) and **Approve Gate / Place HOLD** overrides saved to Forge KVS.

3. **ShipGate Sentinel (`rovo:agent`) + ShipGate MCP (`rovo:mcp`) + Open-Source `SKILL.md`**
   - Exposes 5 real Forge `action` tools to Rovo Studio and external MCP-compatible coding agents (Claude Code, Cursor, Codex, Antigravity):
     - `scan-project-readiness`
     - `audit-issue-context`
     - `find-spec-gaps`
     - `publish-release-brief`
     - `record-gate-override`
   - Includes [SKILL.md](./SKILL.md) so third-party coding agents follow a structured pre-release gate workflow with mandatory human confirmation before overrides.

---

## Architecture & Security

- **100% Runs on Atlassian:** Zero external network egress, zero paid Forge LLM dependencies, and minimal read/write Jira, Confluence, and Forge KVS scopes.
- **Runtime:** Node.js `24.x` (`arm64`), `@forge/react` v12 native UI Kit, `@forge/api`, `@forge/kvs`.

```mermaid
flowchart LR
  U[Engineer / Release Lead] --> UI[Jira Global Page & Issue Panel]
  U --> R[Rovo Agent: ShipGate Sentinel]
  IDE[External Coding Agent + SKILL.md] --> MCP[Atlassian MCP: rovo:mcp]
  UI --> E[Readiness Engine]
  R --> E
  MCP --> E
  E --> J[(Jira Cloud REST v3)]
  E --> C[(Confluence Cloud API v2)]
  E --> K[(Forge KVS Audit Log)]
```
