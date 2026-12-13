import {
  auditProjectReadiness,
  auditSingleIssue,
  fetchJiraProjects,
  publishConfluenceReleaseBrief,
  saveWaiver,
} from './services/atlassianClient';

async function resolveProjectKey(inputKey) {
  const cleaned = String(inputKey || '').trim().toUpperCase();
  if (cleaned) return cleaned;
  const projects = await fetchJiraProjects();
  if (projects.length === 0) return '';
  return projects[0].key;
}

/**
 * Rovo Action & Atlassian MCP Tool 1: scan-project-readiness
 */
export async function scanProjectReadinessAction(payload) {
  const projectKey = await resolveProjectKey(payload?.projectKey);
  if (!projectKey) {
    return { ok: false, error: 'No Jira projects available on this site.' };
  }
  const maxIssues = Number(payload?.maxIssues) || 25;
  const releaseFilter = String(payload?.releaseFilter || 'ALL').trim() || 'ALL';

  const report = await auditProjectReadiness(projectKey, maxIssues, releaseFilter);
  return {
    ok: true,
    projectKey: report.projectKey,
    projectName: report.projectName,
    releaseFilter: report.releaseFilter,
    availableReleases: report.availableReleases,
    gateVerdict: report.gateVerdict,
    verdictReason: report.verdictReason,
    averageScore: report.averageScore,
    totalIssues: report.totalIssues,
    readyCount: report.readyCount,
    holdCount: report.holdCount,
    noGoCount: report.noGoCount,
    blockedCount: report.blockedCount,
    driftCount: report.driftCount,
    specCoveragePct: report.specCoveragePct,
    pathToGo: report.pathToGo,
    driftAlerts: report.driftAlerts.slice(0, 10),
    topRisks: report.issues.slice(0, 8).map((i) => ({
      key: i.key,
      summary: i.summary,
      score: i.score,
      gateStatus: i.gateStatus,
      assignee: i.assignee,
      fixVersions: i.fixVersions,
      riskFlags: i.riskFlags,
    })),
  };
}

/**
 * Rovo Action & Atlassian MCP Tool 2: audit-issue-context
 */
export async function auditIssueContextAction(payload) {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  if (!issueKey) {
    return { ok: false, error: 'issueKey is required (e.g. PAY-1).' };
  }
  const audit = await auditSingleIssue(issueKey);
  return {
    ok: true,
    ...audit,
  };
}

/**
 * Rovo Action & Atlassian MCP Tool 3: find-spec-gaps
 */
export async function findSpecGapsAction(payload) {
  const projectKey = await resolveProjectKey(payload?.projectKey);
  if (!projectKey) {
    return { ok: false, error: 'No Jira projects available on this site.' };
  }

  const report = await auditProjectReadiness(projectKey, 30);
  const undocumented = report.issues.filter((i) => i.specLinks.length === 0);
  return {
    ok: true,
    projectKey: report.projectKey,
    totalAudited: report.totalIssues,
    confluencePagesScanned: report.confluencePagesCount,
    specCoveragePct: report.specCoveragePct,
    undocumentedCount: undocumented.length,
    undocumentedIssues: undocumented.slice(0, 15).map((i) => ({
      key: i.key,
      summary: i.summary,
      priority: i.priority,
      status: i.status,
      assignee: i.assignee,
      score: i.score,
    })),
  };
}

/**
 * Rovo Action & Atlassian MCP Tool 4: detect-spec-drift
 * Inspects actual Confluence storage bodies & timestamps vs Jira tickets to flag real drift.
 */
export async function detectSpecDriftAction(payload) {
  const projectKey = await resolveProjectKey(payload?.projectKey);
  if (!projectKey) {
    return { ok: false, error: 'No Jira projects available on this site.' };
  }
  const releaseFilter = String(payload?.releaseFilter || 'ALL').trim() || 'ALL';
  const report = await auditProjectReadiness(projectKey, 30, releaseFilter);

  return {
    ok: true,
    projectKey: report.projectKey,
    projectName: report.projectName,
    releaseFilter: report.releaseFilter,
    gateVerdict: report.gateVerdict,
    averageScore: report.averageScore,
    confluencePagesInspected: report.confluencePagesCount,
    specCoveragePct: report.specCoveragePct,
    driftCount: report.driftCount,
    driftAlerts: report.driftAlerts,
    pathToGo: report.pathToGo,
  };
}

/**
 * Rovo Action & Atlassian MCP Tool 5: publish-release-brief
 */
export async function publishReleaseBriefAction(payload) {
  const projectKey = await resolveProjectKey(payload?.projectKey);
  if (!projectKey) {
    return { ok: false, error: 'No Jira projects available on this site.' };
  }

  const result = await publishConfluenceReleaseBrief({
    projectKey,
    spaceId: payload?.spaceId || undefined,
    releaseName: payload?.releaseName || undefined,
  });

  return {
    ok: true,
    message: `Published Confluence Release Brief "${result.title}" (Verdict: ${result.gateVerdict}, Confidence: ${result.averageScore}/100, Spec Drift Alerts: ${result.driftCount}).`,
    ...result,
  };
}

/**
 * Rovo Action & Atlassian MCP Tool 6: record-gate-override
 */
export async function recordGateOverrideAction(payload) {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  const decision = String(payload?.decision || 'APPROVED').trim().toUpperCase();
  const reason = String(payload?.reason || '').trim();

  if (!issueKey || !reason) {
    return { ok: false, error: 'Both issueKey and reason are required to record a gate decision.' };
  }

  const record = await saveWaiver({
    issueKey,
    decision,
    reason,
    actor: 'Rovo / MCP Reviewer',
  });

  return {
    ok: true,
    message: `Recorded ${record.decision} gate override for ${record.issueKey}.`,
    record,
  };
}
