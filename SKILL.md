---
name: shipgate-release-gate
description: Pre-release context and readiness gate for coding agents connected to Atlassian MCP via ShipGate. Audits Jira issues, checks Confluence spec coverage, and publishes Release Readiness Briefs before shipping.
---

# ShipGate Release Gate Skill (Atlassian MCP)

Use this skill whenever a developer asks whether a Jira project, sprint, or ticket is ready to merge or release.

## Workflow
1. **Run Project Gate Scan:** Call MCP tool `scan-project-readiness` with the target `projectKey` to compute live Release Confidence Score (0–100), active blockers, and `GO` / `HOLD` / `NO-GO` verdict.
2. **Detect Confluence Spec Drift:** Call `find-spec-gaps` to surface high-priority Jira tickets that have no linked Confluence RFC, spec, or rollback runbook.
3. **Inspect Risky Tickets:** For any `NO-GO` or `HOLD` ticket, call `audit-issue-context` with `issueKey` and explain the exact failed readiness checks (Acceptance Criteria, Confluence Context, Blocker Hygiene, Owner Assigned, Execution Progress, Scope Metadata).
4. **Human-in-the-Loop Sign-Off:** Never silently override a `NO-GO` blocker. Ask the developer for explicit confirmation, then call `record-gate-override` with `APPROVED`, `WAIVED`, or `HOLD` plus their justification.
5. **Publish Release Artifact:** When ready to ship or present to stakeholders, call `publish-release-brief` to generate an audit-ready Release Readiness Report directly inside Confluence.
