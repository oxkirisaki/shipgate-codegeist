---
name: shipgate-release-gate
description: Pre-release context verification, Confluence storage-body spec drift detection, Path-to-GO simulation, and human-in-the-loop gate overrides for coding agents connected to Atlassian MCP via ShipGate v3.
license: MIT
compatibility: Requires Atlassian Forge ShipGate v3 (`rovo:mcp` server `shipgate-mcp-server`) installed on the target Jira + Confluence site.
---

# ShipGate Release Gate Skill (Atlassian MCP)

Use this skill whenever a developer or coding agent asks whether a Jira project, `fixVersion` release, or single ticket is ready to merge/ship — or when verifying that Jira implementation tickets have not drifted from Confluence RFCs, PRDs, and runbooks.

> **Security boundary:** ShipGate runs 100% inside **Runs on Atlassian** (`nodejs24.x`, `arm64`) with **zero external HTTP egress**. All scores and drift alerts are computed deterministically from live Jira REST v3 + Confluence REST v2 responses.

---

## Tool Reference (`shipgate-mcp-server`)

| Tool Key | Verb | Required Inputs | Optional Inputs | Primary Purpose |
| :--- | :---: | :--- | :--- | :--- |
| `scan-project-readiness` | `GET` | `projectKey` (`string`) | `releaseFilter` (`string`, default `"ALL"`), `maxIssues` (`integer`, default `25`, max `50`) | Full project or `fixVersion` readiness audit, `GO`/`HOLD`/`NO-GO` verdict, top risks, drift summary & Path to GO |
| `detect-spec-drift` | `GET` | `projectKey` (`string`) | `releaseFilter` (`string`, default `"ALL"`) | Inspects Confluence Storage HTML bodies & timestamps to flag `SPEC_DRIFT_STALE`, `MISSING_ROLLBACK`, and `OPEN_SPEC_TASKS` |
| `find-spec-gaps` | `GET` | `projectKey` (`string`) | — | Lists context-blind Jira issues with zero linked Confluence specs/RFCs/runbooks |
| `audit-issue-context` | `GET` | `issueKey` (`string`) | — | Single-issue breakdown across all 6 scoring dimensions (100 pts), blockers, specs, and drift alerts |
| `record-gate-override` | `UPDATE` | `issueKey`, `decision` (`APPROVED` \| `WAIVED` \| `HOLD`), `reason` | — | Persists human-in-the-loop sign-off or hold inside Forge `@forge/kvs` |
| `publish-release-brief` | `CREATE` | `projectKey` (`string`) | `spaceId` (`string`), `releaseName` (`string`) | Publishes a formatted Confluence Release Readiness Brief with Status Macro, Drift Alerts & Path to GO |

---

## Standard Agent Workflow

1. **Gate Scan First:** Call `scan-project-readiness` with `projectKey` (and `releaseFilter` when checking a specific `fixVersion` like `"v2.4.0"`). Report the exact `gateVerdict` (`GO` / `HOLD` / `NO-GO`), `averageScore`, `blockedCount`, `driftCount`, and `specCoveragePct`.
2. **Deep Drift Check:** Call `detect-spec-drift` to surface every:
   - `SPEC_DRIFT_STALE` — Confluence spec updated **>60s after** Jira issue (`HIGH` if Jira ticket is already Done, `MEDIUM` otherwise).
   - `MISSING_ROLLBACK` — Confluence mandates rollback, migration, canary, feature flag, or security review absent from Jira (`HIGH`).
   - `OPEN_SPEC_TASKS` — Unchecked `<ac:task-status>incomplete</ac:task-status>` tasks remaining in the linked Confluence spec (`MEDIUM`).
3. **Locate Context Gaps:** Call `find-spec-gaps` when `specCoveragePct < 80%` to list undocumented tickets before cutting a release branch.
4. **Inspect Risky Tickets:** Call `audit-issue-context` for any `NO-GO`/`HOLD` ticket and summarize the exact failing checks among the 6 dimensions:
   - Acceptance Criteria (`25 pts`)
   - Confluence Context & Drift (`20 pts`)
   - Blocker Hygiene (`20 pts`)
   - Owner Assigned (`15 pts`)
   - Execution Progress (`10 pts`)
   - Release & Scope Metadata (`10 pts`)
5. **Follow Human-in-the-Loop Policy:** **NEVER** call `record-gate-override` silently to bypass a `NO-GO`, blocker, or `HIGH` spec drift. Present the risk, ask the user for explicit confirmation and justification, then record `APPROVED`, `WAIVED`, or `HOLD` in Forge KVS.
6. **Publish Audit Artifact:** When requested, call `publish-release-brief` and return the created Confluence page link, `gateVerdict`, `averageScore`, and `driftCount`.

---

## Example Tool Call & Response Shape

### Call: `scan-project-readiness`
```json
{
  "projectKey": "PAY",
  "releaseFilter": "v2.4.0",
  "maxIssues": 25
}
```

### Expected Response
```json
{
  "ok": true,
  "projectKey": "PAY",
  "releaseFilter": "v2.4.0",
  "gateVerdict": "HOLD",
  "verdictReason": "0 NO-GO issue(s), 1 Confluence spec drift alert(s), and 0 context-blind issue(s) require review.",
  "averageScore": 78,
  "totalIssues": 5,
  "readyCount": 3,
  "holdCount": 2,
  "noGoCount": 0,
  "blockedCount": 0,
  "driftCount": 1,
  "specCoveragePct": 100,
  "pathToGo": {
    "currentScore": 78,
    "projectedScore": 84,
    "steps": [
      {
        "issueKey": "PAY-12",
        "category": "SPEC_DRIFT",
        "action": "Reconcile Confluence spec drift on PAY-12 (\"ShipPay v2.4 Rollout RFC\")",
        "projectScoreImpact": "+2%",
        "projectedScoreAfter": 80
      }
    ]
  },
  "driftAlerts": [
    {
      "issueKey": "PAY-12",
      "type": "MISSING_ROLLBACK",
      "severity": "HIGH",
      "specTitle": "ShipPay v2.4 Rollout RFC"
    }
  ],
  "topRisks": []
}
```

---

## Error Handling & Guardrails
- If any tool returns `{ "ok": false, "error": "..." }`, surface the exact error and do **not** fabricate scores, issue keys, or Confluence URLs.
- Never extrapolate a `GO` verdict from partial data; if `totalIssues === 0`, treat the release filter as empty (`HOLD`) and check `availableReleases`.
- `record-gate-override` requires both `issueKey` and a non-empty `reason`; passing `HOLD` caps the issue score at `45` (`NO-GO`).
