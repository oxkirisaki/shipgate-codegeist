/**
 * ShipGate v3.0 — Deterministic Release Readiness, Confluence Content Drift,
 * and What-If "Path to GO" Engine.
 *
 * Evaluates live Jira issues alongside actual Confluence Storage HTML content &
 * timestamps across 6 concrete engineering dimensions (100 points total), detects
 * Jira <-> Confluence spec drift, and computes exact remediation steps to reach GO.
 */

export function extractAdfText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractAdfText).filter(Boolean).join(' ');
  }
  if (typeof node === 'object') {
    const parts = [];
    if (typeof node.text === 'string') parts.push(node.text);
    if (Array.isArray(node.content)) {
      parts.push(extractAdfText(node.content));
    }
    return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

export function hasStructuredAdfElements(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasStructuredAdfElements);
  const structuredTypes = new Set(['bulletList', 'orderedList', 'taskList', 'heading', 'codeBlock', 'table']);
  if (structuredTypes.has(node.type)) return true;
  if (Array.isArray(node.content)) return hasStructuredAdfElements(node.content);
  return false;
}

export function stripStorageHtml(html) {
  return String(html || '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractActiveBlockers(issueLinks = []) {
  const blockers = [];
  for (const link of issueLinks || []) {
    const inwardDesc = String(link?.type?.inward || '').toLowerCase();
    const inwardIssue = link?.inwardIssue;
    if (inwardIssue && inwardDesc.includes('block')) {
      const cat = String(inwardIssue?.fields?.status?.statusCategory?.key || '').toLowerCase();
      if (cat !== 'done') {
        blockers.push({
          key: inwardIssue.key,
          summary: inwardIssue?.fields?.summary || 'Linked blocker',
          status: inwardIssue?.fields?.status?.name || 'Open',
        });
      }
    }
  }
  return blockers;
}

export function extractConfluenceLinks(remoteLinks = [], matchedPages = []) {
  const specs = [];
  const seenKeys = new Set();

  for (const page of matchedPages || []) {
    const key = page.id || page.url || page.title;
    if (key && !seenKeys.has(key)) {
      seenKeys.add(key);
      specs.push({
        id: page.id || null,
        title: page.title || 'Confluence Page',
        url: page.url || '',
        updatedAt: page.updatedAt || null,
        bodyStorage: page.bodyStorage || '',
        source: page.source || 'Confluence Spec',
      });
    }
  }

  for (const rl of remoteLinks || []) {
    const url = rl?.object?.url || '';
    const title = rl?.object?.title || 'Linked Specification';
    const isConfluence =
      url.includes('/wiki/') ||
      String(rl?.application?.type || '').toLowerCase().includes('confluence') ||
      String(rl?.relationship || '').toLowerCase().includes('wiki');

    if (url && (isConfluence || /spec|rfc|prd|runbook|doc|design/i.test(title))) {
      const dedupeKey = specs.some((s) => s.url && url.includes(s.url)) ? null : url;
      if (dedupeKey && !seenKeys.has(dedupeKey)) {
        seenKeys.add(dedupeKey);
        specs.push({
          id: null,
          title,
          url,
          updatedAt: null,
          bodyStorage: '',
          source: isConfluence ? 'Confluence Remote Link' : 'Linked Spec',
        });
      }
    }
  }

  return specs;
}

/**
 * Inspects actual Confluence storage content & timestamps vs. Jira issue content
 * to detect real Jira <-> Confluence Context & Spec Drift.
 */
export function analyzeConfluenceSpecDrift(issue, descText, statusCategory, specLinks = []) {
  const driftFindings = [];
  const issueUpdatedMs = issue?.fields?.updated ? Date.parse(issue.fields.updated) : 0;

  for (const spec of specLinks) {
    const storageHtml = spec.bodyStorage || '';
    const plainBody = stripStorageHtml(storageHtml);
    const specUpdatedMs = spec.updatedAt ? Date.parse(spec.updatedAt) : 0;

    // 1. Stale Spec Drift: Confluence spec modified AFTER the Jira issue was updated
    if (specUpdatedMs > 0 && issueUpdatedMs > 0 && specUpdatedMs - issueUpdatedMs > 60 * 1000) {
      const minsBehind = Math.max(1, Math.round((specUpdatedMs - issueUpdatedMs) / 60000));
      const lagLabel =
        minsBehind >= 1440
          ? `${Math.round(minsBehind / 1440)}d`
          : minsBehind >= 60
          ? `${Math.round(minsBehind / 60)}h`
          : `${minsBehind}m`;

      driftFindings.push({
        type: 'SPEC_DRIFT_STALE',
        severity: statusCategory === 'done' ? 'HIGH' : 'MEDIUM',
        specTitle: spec.title,
        detail: `Confluence spec "${spec.title}" was updated ${lagLabel} AFTER this Jira issue (${statusCategory === 'done' ? 'already marked Done!' : 'sync required'}).`,
      });
    }

    // 2. Rollback / Security Guardrail Drift: Spec mandates rollback/migration/security checks absent in Jira
    const specMandatesRollback = /rollback|migration|feature\s+flag|security\s+review|canary|zero[- ]downtime/i.test(plainBody);
    const jiraMentionsGuardrail = /rollback|migration|feature\s+flag|security|canary|verify|test\s+plan/i.test(descText);
    if (specMandatesRollback && !jiraMentionsGuardrail) {
      driftFindings.push({
        type: 'MISSING_ROLLBACK',
        severity: 'HIGH',
        specTitle: spec.title,
        detail: `Spec "${spec.title}" requires rollback/migration or security guardrails, but this Jira ticket omits verification steps.`,
      });
    }

    // 3. Unchecked Confluence Action Items inside linked spec
    const incompleteMatches = storageHtml.match(/<ac:task-status>\s*incomplete\s*<\/ac:task-status>/gi);
    const openTasks = incompleteMatches ? incompleteMatches.length : 0;
    if (openTasks > 0) {
      driftFindings.push({
        type: 'OPEN_SPEC_TASKS',
        severity: 'MEDIUM',
        specTitle: spec.title,
        detail: `Spec "${spec.title}" still has ${openTasks} unchecked Confluence action item(s).`,
      });
    }
  }

  return driftFindings;
}

/**
 * Scores a single Jira issue (0-100) across 6 deterministic engineering checks
 * plus real Confluence Spec Drift analysis.
 */
export function evaluateIssueReadiness(issue, remoteLinks = [], matchedPages = [], waiver = null) {
  const fields = issue?.fields || {};
  const issueKey = issue?.key || 'UNKNOWN';
  const summary = fields.summary || '(Untitled issue)';
  const statusName = fields.status?.name || 'Unknown';
  const statusCategory = String(fields.status?.statusCategory?.key || 'new').toLowerCase();
  const priorityName = fields.priority?.name || 'Medium';
  const issueType = fields.issuetype?.name || 'Task';
  const assigneeName = fields.assignee?.displayName || null;
  const labels = Array.isArray(fields.labels) ? fields.labels : [];
  const subtasks = Array.isArray(fields.subtasks) ? fields.subtasks : [];
  const fixVersions = Array.isArray(fields.fixVersions)
    ? fields.fixVersions.map((v) => v?.name).filter(Boolean)
    : [];

  const descText = extractAdfText(fields.description);
  const structuredDesc = hasStructuredAdfElements(fields.description);
  const activeBlockers = extractActiveBlockers(fields.issuelinks);
  const specLinks = extractConfluenceLinks(remoteLinks, matchedPages);
  const driftFindings = analyzeConfluenceSpecDrift(issue, descText, statusCategory, specLinks);

  // Stale In-Progress detection (>7 days without update)
  const updatedMs = fields.updated ? Date.parse(fields.updated) : 0;
  const daysSinceUpdate = updatedMs ? Math.floor((Date.now() - updatedMs) / (1000 * 60 * 60 * 24)) : 0;
  const isStaleInProgress = statusCategory === 'indeterminate' && daysSinceUpdate >= 7;

  // 1. Specification & Acceptance Criteria (25 pts)
  const hasCriteriaKeywords =
    /acceptance|criteria|given\s+.+when|expected|verify|checklist|test\s+case|rollback|requirement/i.test(descText);
  let specScore = 0;
  let specDetail = 'No description provided';
  if (descText.length >= 80 && (hasCriteriaKeywords || structuredDesc)) {
    specScore = 25;
    specDetail = 'Detailed description with structured acceptance context';
  } else if (descText.length >= 40) {
    specScore = 15;
    specDetail = 'Description present, but lacks explicit acceptance criteria or checklist';
  } else if (descText.length > 0) {
    specScore = 8;
    specDetail = 'Very brief description (<40 chars) — high ambiguity risk';
  }

  // 2. Context & Confluence Coverage + Drift Penalty (20 pts)
  const hasConfluenceSpec = specLinks.length > 0;
  let contextScore = 0;
  let contextDetail = 'Context-blind: no linked Confluence spec, RFC, or runbook';
  if (hasConfluenceSpec) {
    if (driftFindings.length === 0) {
      contextScore = 20;
      contextDetail = `${specLinks.length} linked Confluence spec(s) verified in sync`;
    } else {
      contextScore = 10;
      contextDetail = `Spec drift detected on "${driftFindings[0].specTitle}" (${driftFindings.length} alert${driftFindings.length > 1 ? 's' : ''})`;
    }
  }

  // 3. Blocker & Dependency Hygiene (20 pts)
  const isHighPriorityTodo = /highest|high|critical|blocker/i.test(priorityName) && statusCategory === 'new';
  let blockerScore = 20;
  let blockerDetail = 'No active blocking dependencies';
  if (activeBlockers.length > 0) {
    blockerScore = 0;
    blockerDetail = `Blocked by ${activeBlockers.map((b) => b.key).join(', ')}`;
  } else if (isHighPriorityTodo) {
    blockerScore = 10;
    blockerDetail = `${priorityName} priority item still in "${statusName}"`;
  }

  // 4. Ownership & Accountability (15 pts)
  const ownerScore = assigneeName ? 15 : 0;
  const ownerDetail = assigneeName ? `Assigned to ${assigneeName}` : 'Unassigned — no single accountable owner';

  // 5. Execution & Subtask Progress (10 pts)
  let progressScore = 5;
  let progressDetail = `Status: ${statusName}`;
  if (subtasks.length > 0) {
    const doneCount = subtasks.filter(
      (st) => String(st?.fields?.status?.statusCategory?.key || '').toLowerCase() === 'done'
    ).length;
    progressScore = Math.round((doneCount / subtasks.length) * 10);
    progressDetail = `${doneCount}/${subtasks.length} subtasks completed`;
  } else if (statusCategory === 'done') {
    progressScore = 10;
    progressDetail = `Completed (${statusName})`;
  } else if (isStaleInProgress) {
    progressScore = 3;
    progressDetail = `Stale in progress (${daysSinceUpdate}d without update)`;
  } else if (statusCategory === 'indeterminate') {
    progressScore = 7;
    progressDetail = `Active in progress (${statusName})`;
  } else {
    progressScore = 3;
    progressDetail = `Not started (${statusName})`;
  }

  // 6. Scope & Release Metadata (10 pts)
  const hasLabels = labels.length > 0;
  const hasReleaseTag = fixVersions.length > 0 || Boolean(fields.duedate);
  const metaScore = (hasLabels ? 5 : 0) + (hasReleaseTag || statusCategory === 'done' ? 5 : 0);
  const metaParts = [];
  if (fixVersions.length > 0) metaParts.push(`Release ${fixVersions.join(', ')}`);
  if (hasLabels) metaParts.push(`Labels: ${labels.slice(0, 3).join(', ')}`);
  if (fields.duedate) metaParts.push(`Due ${fields.duedate}`);
  const metaDetail =
    metaParts.length > 0 ? metaParts.join(' · ') : 'Missing fixVersion, labels, or due date for scope tracking';

  let totalScore = specScore + contextScore + blockerScore + ownerScore + progressScore + metaScore;
  if (waiver?.decision === 'APPROVED') {
    totalScore = Math.max(totalScore, 90);
  } else if (waiver?.decision === 'WAIVED') {
    totalScore = Math.max(totalScore, 80);
  } else if (waiver?.decision === 'HOLD') {
    totalScore = Math.min(totalScore, 45);
  }

  const checks = [
    { id: 'spec', label: 'Acceptance Criteria', score: specScore, max: 25, passed: specScore >= 20, detail: specDetail },
    {
      id: 'context',
      label: 'Confluence Context & Drift',
      score: contextScore,
      max: 20,
      passed: hasConfluenceSpec && driftFindings.length === 0,
      detail: contextDetail,
    },
    { id: 'blockers', label: 'Blocker Hygiene', score: blockerScore, max: 20, passed: activeBlockers.length === 0, detail: blockerDetail },
    { id: 'owner', label: 'Owner Assigned', score: ownerScore, max: 15, passed: Boolean(assigneeName), detail: ownerDetail },
    { id: 'progress', label: 'Execution Progress', score: progressScore, max: 10, passed: progressScore >= 7, detail: progressDetail },
    { id: 'metadata', label: 'Release & Scope Metadata', score: metaScore, max: 10, passed: metaScore >= 5, detail: metaDetail },
  ];

  const riskFlags = [];
  if (activeBlockers.length > 0) riskFlags.push('BLOCKED');
  if (driftFindings.length > 0) riskFlags.push('SPEC_DRIFT');
  if (!hasConfluenceSpec) riskFlags.push('MISSING_SPEC');
  if (!assigneeName) riskFlags.push('UNASSIGNED');
  if (specScore < 15) riskFlags.push('WEAK_AC');
  if (isHighPriorityTodo) riskFlags.push('HIGH_PRIO_TODO');
  if (isStaleInProgress) riskFlags.push('STALE');
  if (waiver?.decision === 'HOLD') riskFlags.push('MANUAL_HOLD');

  let gateStatus = 'GO';
  if (waiver?.decision === 'HOLD' || activeBlockers.length > 0 || totalScore < 55) {
    gateStatus = 'NO-GO';
  } else if (
    totalScore < 80 ||
    driftFindings.some((d) => d.severity === 'HIGH') ||
    (!hasConfluenceSpec && /highest|high|critical/i.test(priorityName))
  ) {
    gateStatus = 'HOLD';
  }

  return {
    key: issueKey,
    summary,
    issueType,
    status: statusName,
    statusCategory,
    priority: priorityName,
    assignee: assigneeName || 'Unassigned',
    labels,
    fixVersions,
    score: totalScore,
    gateStatus,
    riskFlags,
    activeBlockers,
    specLinks: specLinks.map(({ id, title, url, updatedAt, source }) => ({ id, title, url, updatedAt, source })),
    driftFindings,
    checks,
    waiver: waiver || null,
    updated: fields.updated || null,
  };
}

/**
 * Deterministic "Path to GO" What-If Simulator:
 * Computes the highest-leverage actions needed to raise project Release Confidence to >= 80% GO.
 */
export function computePathToGo(issueAudits = []) {
  const total = issueAudits.length;
  if (total === 0) {
    return { currentScore: 0, projectedScore: 0, steps: [] };
  }

  const currentSum = issueAudits.reduce((acc, i) => acc + i.score, 0);
  const currentScore = Math.round(currentSum / total);

  const candidateActions = [];
  for (const item of issueAudits) {
    if (item.activeBlockers.length > 0) {
      candidateActions.push({
        issueKey: item.key,
        action: `Unblock ${item.key} (blocked by ${item.activeBlockers.map((b) => b.key).join(', ')})`,
        category: 'BLOCKER',
        rawGain: 20,
      });
    }
    if (item.driftFindings.length > 0) {
      candidateActions.push({
        issueKey: item.key,
        action: `Reconcile Confluence spec drift on ${item.key} ("${item.driftFindings[0].specTitle}")`,
        category: 'SPEC_DRIFT',
        rawGain: 10,
      });
    } else if (item.specLinks.length === 0) {
      candidateActions.push({
        issueKey: item.key,
        action: `Link Confluence spec or runbook to ${item.key}`,
        category: 'MISSING_SPEC',
        rawGain: 20,
      });
    }
    if (item.assignee === 'Unassigned') {
      candidateActions.push({
        issueKey: item.key,
        action: `Assign an accountable owner to ${item.key}`,
        category: 'OWNER',
        rawGain: 15,
      });
    }
    const specCheck = item.checks.find((c) => c.id === 'spec');
    if (specCheck && specCheck.score < 20) {
      candidateActions.push({
        issueKey: item.key,
        action: `Add structured acceptance criteria to ${item.key}`,
        category: 'AC',
        rawGain: 25 - specCheck.score,
      });
    }
  }

  // Sort blockers and spec drift first, then highest score gain
  const priorityRank = { BLOCKER: 1, SPEC_DRIFT: 2, MISSING_SPEC: 3, OWNER: 4, AC: 5 };
  candidateActions.sort((a, b) => {
    const pDiff = (priorityRank[a.category] || 9) - (priorityRank[b.category] || 9);
    return pDiff !== 0 ? pDiff : b.rawGain - a.rawGain;
  });

  let simulatedSum = currentSum;
  const steps = [];
  for (const act of candidateActions.slice(0, 5)) {
    simulatedSum = Math.min(total * 100, simulatedSum + act.rawGain);
    const deltaPts = Math.max(1, Math.round(act.rawGain / total));
    steps.push({
      issueKey: act.issueKey,
      category: act.category,
      action: act.action,
      projectScoreImpact: `+${deltaPts}%`,
      projectedScoreAfter: Math.round(simulatedSum / total),
    });
  }

  return {
    currentScore,
    projectedScore: Math.round(simulatedSum / total),
    steps,
  };
}

/**
 * Aggregates individual issue audits into a project-level Release Readiness summary.
 */
export function aggregateProjectReadiness(
  projectKey,
  projectName,
  issueAudits = [],
  confluencePagesCount = 0,
  releaseFilter = 'ALL'
) {
  const allVersions = Array.from(
    new Set(issueAudits.flatMap((i) => i.fixVersions || []))
  ).sort();

  let resolvedReleaseFilter = releaseFilter || 'ALL';
  let scopedIssues = issueAudits;
  if (resolvedReleaseFilter && resolvedReleaseFilter !== 'ALL') {
    if (resolvedReleaseFilter === 'UNSCHEDULED') {
      scopedIssues = issueAudits.filter((i) => (i.fixVersions || []).length === 0);
    } else {
      const rfLower = resolvedReleaseFilter.toLowerCase();
      const matchedVersion =
        allVersions.find((v) => v.toLowerCase() === rfLower) ||
        allVersions.find((v) => rfLower.includes(v.toLowerCase()) || v.toLowerCase().includes(rfLower));
      if (matchedVersion) {
        resolvedReleaseFilter = matchedVersion;
        scopedIssues = issueAudits.filter((i) => (i.fixVersions || []).includes(matchedVersion));
      } else {
        scopedIssues = issueAudits.filter((i) => (i.fixVersions || []).includes(resolvedReleaseFilter));
      }
    }
  }

  const totalIssues = scopedIssues.length;
  if (totalIssues === 0) {
    return {
      projectKey,
      projectName: projectName || projectKey,
      releaseFilter,
      availableReleases: allVersions,
      totalIssues: 0,
      averageScore: 0,
      gateVerdict: 'HOLD',
      verdictReason: 'No Jira issues match this project/release filter.',
      readyCount: 0,
      holdCount: 0,
      noGoCount: 0,
      blockedCount: 0,
      driftCount: 0,
      missingSpecCount: 0,
      unassignedCount: 0,
      specCoveragePct: 0,
      confluencePagesCount,
      pathToGo: { currentScore: 0, projectedScore: 0, steps: [] },
      driftAlerts: [],
      issues: [],
    };
  }

  const sumScore = scopedIssues.reduce((acc, item) => acc + item.score, 0);
  const averageScore = Math.round(sumScore / totalIssues);
  const readyCount = scopedIssues.filter((i) => i.gateStatus === 'GO').length;
  const holdCount = scopedIssues.filter((i) => i.gateStatus === 'HOLD').length;
  const noGoCount = scopedIssues.filter((i) => i.gateStatus === 'NO-GO').length;
  const blockedCount = scopedIssues.filter((i) => i.activeBlockers.length > 0 || i.waiver?.decision === 'HOLD').length;
  const missingSpecCount = scopedIssues.filter((i) => i.specLinks.length === 0).length;
  const unassignedCount = scopedIssues.filter((i) => i.assignee === 'Unassigned').length;
  const specCoveragePct = Math.round(((totalIssues - missingSpecCount) / totalIssues) * 100);

  const driftAlerts = scopedIssues.flatMap((item) =>
    (item.driftFindings || []).map((d) => ({
      issueKey: item.key,
      issueSummary: item.summary,
      ...d,
    }))
  );
  const driftCount = driftAlerts.length;
  const pathToGo = computePathToGo(scopedIssues);

  let gateVerdict = 'GO';
  let verdictReason = `Release meets confidence bar (${averageScore}/100) with zero active blockers and zero high-severity spec drift.`;
  if (blockedCount > 0 || averageScore < 55) {
    gateVerdict = 'NO-GO';
    verdictReason =
      blockedCount > 0
        ? `${blockedCount} issue(s) have unresolved blockers or manual HOLD gates.`
        : `Overall readiness score (${averageScore}/100) is below the 55-point minimum ship floor.`;
  } else if (averageScore < 80 || noGoCount > 0 || driftCount > 0 || specCoveragePct < 50) {
    gateVerdict = 'HOLD';
    verdictReason = `${noGoCount} NO-GO issue(s), ${driftCount} Confluence spec drift alert(s), and ${missingSpecCount} context-blind issue(s) require review.`;
  }

  return {
    projectKey,
    projectName: projectName || projectKey,
    releaseFilter,
    availableReleases: allVersions,
    totalIssues,
    averageScore,
    gateVerdict,
    verdictReason,
    readyCount,
    holdCount,
    noGoCount,
    blockedCount,
    driftCount,
    missingSpecCount,
    unassignedCount,
    specCoveragePct,
    confluencePagesCount,
    pathToGo,
    driftAlerts,
    issues: scopedIssues.sort((a, b) => a.score - b.score),
  };
}

/**
 * Generates clean Confluence Storage Format HTML for an automated Release Readiness Brief.
 */
export function buildConfluenceReleaseBriefHtml(report, releaseName) {
  const safeRelease = escapeHtml(releaseName || `${report.projectKey} Release Readiness Brief`);
  const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const verdictColor =
    report.gateVerdict === 'GO' ? 'Green' : report.gateVerdict === 'HOLD' ? 'Yellow' : 'Red';

  const rowsHtml = report.issues
    .slice(0, 25)
    .map((item) => {
      const flags = item.riskFlags.length > 0 ? item.riskFlags.join(', ') : 'CLEAN';
      const specs = item.specLinks.length > 0 ? item.specLinks.map((s) => s.title).join('; ') : 'None';
      return (
        `<tr>` +
        `<td><strong>${escapeHtml(item.key)}</strong></td>` +
        `<td>${escapeHtml(item.summary)}</td>` +
        `<td>${escapeHtml(item.assignee)}</td>` +
        `<td>${escapeHtml(specs)}</td>` +
        `<td><strong>${item.score}/100</strong> (${escapeHtml(item.gateStatus)})</td>` +
        `<td>${escapeHtml(flags)}</td>` +
        `</tr>`
      );
    })
    .join('');

  const driftHtml =
    report.driftAlerts.length > 0
      ? `<h3>Jira &lt;-&gt; Confluence Spec Drift Alerts</h3><ul>` +
        report.driftAlerts
          .map(
            (d) =>
              `<li><strong>[${escapeHtml(d.severity)}] ${escapeHtml(d.issueKey)}</strong> — ${escapeHtml(d.detail)}</li>`
          )
          .join('') +
        `</ul>`
      : '';

  const pathHtml =
    report.pathToGo?.steps?.length > 0
      ? `<h3>Simulated Path to GO (${report.pathToGo.currentScore}% -&gt; ${report.pathToGo.projectedScore}%)</h3><ol>` +
        report.pathToGo.steps
          .map(
            (s) =>
              `<li><strong>${escapeHtml(s.projectScoreImpact)}</strong> — ${escapeHtml(s.action)} (Projected: ${s.projectedScoreAfter}%)</li>`
          )
          .join('') +
        `</ol>`
      : '';

  return (
    `<h2>${safeRelease}</h2>` +
    `<p><strong>Generated by ShipGate Sentinel v3</strong> · ${escapeHtml(timestamp)} · Project: <strong>${escapeHtml(report.projectKey)}</strong></p>` +
    `<ac:structured-macro ac:name="info"><ac:rich-text-body>` +
    `<p><strong>Gate Verdict:</strong> <ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${verdictColor}</ac:parameter><ac:parameter ac:name="title">${escapeHtml(report.gateVerdict)}</ac:parameter></ac:structured-macro> — ${escapeHtml(report.verdictReason)}</p>` +
    `</ac:rich-text-body></ac:structured-macro>` +
    `<h3>Executive Readiness Metrics</h3>` +
    `<ul>` +
    `<li><strong>Release Confidence Score:</strong> ${report.averageScore}/100 across ${report.totalIssues} audited Jira issues</li>` +
    `<li><strong>Gate Breakdown:</strong> ${report.readyCount} GO · ${report.holdCount} HOLD · ${report.noGoCount} NO-GO</li>` +
    `<li><strong>Confluence Context Coverage:</strong> ${report.specCoveragePct}% (${report.totalIssues - report.missingSpecCount}/${report.totalIssues} linked) · <strong>${report.driftCount} Spec Drift Alert(s)</strong></li>` +
    `<li><strong>Active Blockers / Unassigned:</strong> ${report.blockedCount} blockers · ${report.unassignedCount} unassigned</li>` +
    `</ul>` +
    driftHtml +
    pathHtml +
    `<h3>Issue Readiness Matrix (Lowest Score First)</h3>` +
    `<table data-layout="wide"><colgroup><col style="width:90px"/><col style="width:260px"/><col style="width:130px"/><col style="width:170px"/><col style="width:130px"/><col style="width:150px"/></colgroup><thead><tr><th>Key</th><th>Summary</th><th>Owner</th><th>Linked Spec</th><th>Score</th><th>Flags</th></tr></thead>` +
    `<tbody>${rowsHtml}</tbody></table>` +
    `<p><em>Published automatically via ShipGate Forge v3 &amp; Atlassian MCP.</em></p>`
  );
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
