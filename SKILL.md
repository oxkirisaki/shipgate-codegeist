---
name: shipgate-release-gate
description: Pre-release context, Confluence spec drift detection, and Path-to-GO readiness gate for coding agents connected to Atlassian MCP via ShipGate v3.
---

# ShipGate Release Gate Skill (Atlassian MCP)

Use this skill whenever a developer asks whether a Jira project, fixVersion release, or ticket is ready to merge or ship — or when verifying that Jira implementation tickets have not drifted from Confluence RFCs and runbooks.

## Workflow
1. **Run Project / Release Gate Scan:** Call MCP tool `scan-project-readiness` with `projectKey` (and optional `releaseFilter`, e.g. `v2.4.0`) to retrieve live Release Confidence Score (0–100), `GO` / `HOLD` / `NO-GO` verdict, active blockers, spec drift count, and the simulated **Path to GO** remediation sequence.
2. **Detect Confluence Spec Drift:** Call `detect-spec-drift` to inspect actual Confluence Storage HTML bodies and timestamps against Jira tickets. Report exact `SPEC_DRIFT_STALE`, `MISSING_ROLLBACK`, and `OPEN_SPEC_TASKS` alerts before allowing a merge or deploy.
3. **Find Context-Blind Tickets:** Call `find-spec-gaps` to list Jira issues that have zero linked Confluence specs, RFCs, or runbooks.
4. **Inspect Risky Tickets:** For any `NO-GO` or `HOLD` ticket, call `audit-issue-context` with `issueKey` and list the exact failed checks across the 6 deterministic dimensions (Acceptance Criteria, Confluence Context & Drift, Blocker Hygiene, Owner Assigned, Execution Progress, Release & Scope Metadata).
5. **Human-in-the-Loop Sign-Off:** Never silently override a `NO-GO` blocker or high-severity spec drift. Ask the developer for explicit confirmation, then call `record-gate-override` with `APPROVED`, `WAIVED`, or `HOLD` plus their engineering justification.
6. **Publish Release Artifact:** When ready to ship or brief stakeholders, call `publish-release-brief` to generate an audit-ready Confluence Release Brief containing Executive Metrics, Spec Drift Alerts, and Simulated Path to GO.
