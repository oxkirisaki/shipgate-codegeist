/**
 * ShipGate Deterministic Release Readiness & Context Scoring Engine
 *
 * Evaluates live Jira issues + linked Confluence specifications across 6 concrete
 * engineering readiness dimensions (100 points total) with zero fabricated data.
 */

/**
 * Recursively extracts plain text from an Atlassian Document Format (ADF) node
 * or returns raw string descriptions safely.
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

/**
 * Checks whether an ADF description contains structured lists or task lists.
 */
export function hasStructuredAdfElements(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasStructuredAdfElements);
  const structuredTypes = new Set(['bulletList', 'orderedList', 'taskList', 'heading', 'codeBlock', 'table']);
  if (structuredTypes.has(node.type)) return true;
  if (Array.isArray(node.content)) return hasStructuredAdfElements(node.content);
  return false;
}

/**
 * Identifies unresolved inbound "is blocked by" links on a Jira issue.
 */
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

/**
 * Extracts Confluence or external specification links from Jira remote links.
 */
export function extractConfluenceLinks(remoteLinks = [], matchedPages = []) {
  const specs = [];
  const seenUrls = new Set();

  for (const rl of remoteLinks || []) {
    const url = rl?.object?.url || '';
    const title = rl?.object?.title || 'Linked Specification';
    const isConfluence =
      url.includes('/wiki/') ||
      String(rl?.application?.type || '').toLowerCase().includes('confluence') ||
      String(rl?.relationship || '').toLowerCase().includes('wiki');

    if (url && (isConfluence || /spec|rfc|prd|runbook|doc|design/i.test(title))) {
      if (!seenUrls.has(url)) {
        seenUrls.add(url);
        specs.push({
          title,
          url,
          source: isConfluence ? 'Confluence Remote Link' : 'Linked Spec',
        });
      }
    }
  }

  for (const page of matchedPages || []) {
    const url = page.url || '';
    if (url && !seenUrls.has(url)) {
      seenUrls.add(url);
      specs.push({
        title: page.title || 'Confluence Page',
        url,
        source: 'Confluence Match',
      });
    }
  }

  return specs;
}

/**
 * Scores a single Jira issue (0-100) across 6 deterministic engineering checks.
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

  const descText = extractAdfText(fields.description);
  const structuredDesc = hasStructuredAdfElements(fields.description);
  const activeBlockers = extractActiveBlockers(fields.issuelinks);
  const specLinks = extractConfluenceLinks(remoteLinks, matchedPages);

  // 1. Specification & Acceptance Criteria (25 pts)
  const hasCriteriaKeywords = /acceptance|criteria|given\s+.+when|expected|verify|checklist|test\s+case|rollback|requirement/i.test(descText);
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

  // 2. Context & Confluence Coverage (20 pts)
  const hasConfluenceSpec = specLinks.length > 0;
  const contextScore = hasConfluenceSpec ? 20 : 0;
  const contextDetail = hasConfluenceSpec
    ? `${specLinks.length} linked spec/Confluence page(s) verified`
    : 'Context-blind: no linked Confluence spec, RFC, or runbook';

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
  } else if (statusCategory === 'indeterminate') {
    progressScore = 7;
    progressDetail = `In progress (${statusName})`;
  } else {
    progressScore = 3;
    progressDetail = `Not started (${statusName})`;
  }

  // 6. Scope & Release Metadata (10 pts)
  const hasLabels = labels.length > 0;
  const hasDueDate = Boolean(fields.duedate);
  const metaScore = (hasLabels ? 5 : 0) + (hasDueDate || statusCategory === 'done' ? 5 : 0);
  const metaDetail = hasLabels
    ? `Tagged (${labels.slice(0, 3).join(', ')})${hasDueDate ? ` · Due ${fields.duedate}` : ''}`
    : 'Missing release/component labels for scope tracking';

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
    { id: 'context', label: 'Confluence Context', score: contextScore, max: 20, passed: hasConfluenceSpec, detail: contextDetail },
    { id: 'blockers', label: 'Blocker Hygiene', score: blockerScore, max: 20, passed: activeBlockers.length === 0, detail: blockerDetail },
    { id: 'owner', label: 'Owner Assigned', score: ownerScore, max: 15, passed: Boolean(assigneeName), detail: ownerDetail },
    { id: 'progress', label: 'Execution Progress', score: progressScore, max: 10, passed: progressScore >= 7, detail: progressDetail },
    { id: 'metadata', label: 'Scope Metadata', score: metaScore, max: 10, passed: metaScore >= 5, detail: metaDetail },
  ];

  const riskFlags = [];
  if (activeBlockers.length > 0) riskFlags.push('BLOCKED');
  if (!hasConfluenceSpec) riskFlags.push('MISSING_SPEC');
  if (!assigneeName) riskFlags.push('UNASSIGNED');
  if (specScore < 15) riskFlags.push('WEAK_AC');
  if (isHighPriorityTodo) riskFlags.push('HIGH_PRIO_TODO');
  if (waiver?.decision === 'HOLD') riskFlags.push('MANUAL_HOLD');

  let gateStatus = 'GO';
  if (waiver?.decision === 'HOLD' || activeBlockers.length > 0 || totalScore < 55) {
    gateStatus = 'NO-GO';
  } else if (totalScore < 80 || (!hasConfluenceSpec && /highest|high|critical/i.test(priorityName))) {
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
    score: totalScore,
    gateStatus,
    riskFlags,
    activeBlockers,
    specLinks,
    checks,
    waiver: waiver || null,
    updated: fields.updated || null,
  };
}

/**
 * Aggregates individual issue audits into a project-level Release Readiness summary.
 */
export function aggregateProjectReadiness(projectKey, projectName, issueAudits = [], confluencePagesCount = 0) {
  const totalIssues = issueAudits.length;
  if (totalIssues === 0) {
    return {
      projectKey,
      projectName: projectName || projectKey,
      totalIssues: 0,
      averageScore: 0,
      gateVerdict: 'HOLD',
      verdictReason: 'No Jira issues found in this project yet.',
      readyCount: 0,
      holdCount: 0,
      noGoCount: 0,
      blockedCount: 0,
      missingSpecCount: 0,
      unassignedCount: 0,
      specCoveragePct: 0,
      confluencePagesCount,
      issues: [],
    };
  }

  const sumScore = issueAudits.reduce((acc, item) => acc + item.score, 0);
  const averageScore = Math.round(sumScore / totalIssues);
  const readyCount = issueAudits.filter((i) => i.gateStatus === 'GO').length;
  const holdCount = issueAudits.filter((i) => i.gateStatus === 'HOLD').length;
  const noGoCount = issueAudits.filter((i) => i.gateStatus === 'NO-GO').length;
  const blockedCount = issueAudits.filter((i) => i.activeBlockers.length > 0 || i.waiver?.decision === 'HOLD').length;
  const missingSpecCount = issueAudits.filter((i) => i.specLinks.length === 0).length;
  const unassignedCount = issueAudits.filter((i) => i.assignee === 'Unassigned').length;
  const specCoveragePct = Math.round(((totalIssues - missingSpecCount) / totalIssues) * 100);

  let gateVerdict = 'GO';
  let verdictReason = `Release meets confidence bar (${averageScore}/100) with zero active blockers.`;
  if (blockedCount > 0 || averageScore < 55) {
    gateVerdict = 'NO-GO';
    verdictReason =
      blockedCount > 0
        ? `${blockedCount} issue(s) have unresolved blockers or manual HOLD gates.`
        : `Overall readiness score (${averageScore}/100) is below the 55-point minimum ship floor.`;
  } else if (averageScore < 80 || noGoCount > 0 || specCoveragePct < 50) {
    gateVerdict = 'HOLD';
    verdictReason = `${noGoCount} NO-GO issue(s) and ${missingSpecCount} context-blind issue(s) require review before release.`;
  }

  return {
    projectKey,
    projectName: projectName || projectKey,
    totalIssues,
    averageScore,
    gateVerdict,
    verdictReason,
    readyCount,
    holdCount,
    noGoCount,
    blockedCount,
    missingSpecCount,
    unassignedCount,
    specCoveragePct,
    confluencePagesCount,
    issues: issueAudits.sort((a, b) => a.score - b.score),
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
    .slice(0, 20)
    .map((item) => {
      const flags = item.riskFlags.length > 0 ? item.riskFlags.join(', ') : 'CLEAN';
      return (
        `<tr>` +
        `<td><strong>${escapeHtml(item.key)}</strong></td>` +
        `<td>${escapeHtml(item.summary)}</td>` +
        `<td>${escapeHtml(item.status)}</td>` +
        `<td>${escapeHtml(item.assignee)}</td>` +
        `<td><strong>${item.score}/100</strong> (${escapeHtml(item.gateStatus)})</td>` +
        `<td>${escapeHtml(flags)}</td>` +
        `</tr>`
      );
    })
    .join('');

  return (
    `<h2>${safeRelease}</h2>` +
    `<p><strong>Generated by ShipGate Sentinel</strong> · ${escapeHtml(timestamp)} · Project: <strong>${escapeHtml(report.projectKey)}</strong></p>` +
    `<ac:structured-macro ac:name="info"><ac:rich-text-body>` +
    `<p><strong>Gate Verdict:</strong> <ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">${verdictColor}</ac:parameter><ac:parameter ac:name="title">${escapeHtml(report.gateVerdict)}</ac:parameter></ac:structured-macro> — ${escapeHtml(report.verdictReason)}</p>` +
    `</ac:rich-text-body></ac:structured-macro>` +
    `<h3>Executive Readiness Metrics</h3>` +
    `<ul>` +
    `<li><strong>Release Confidence Score:</strong> ${report.averageScore}/100 across ${report.totalIssues} audited Jira issues</li>` +
    `<li><strong>Gate Breakdown:</strong> ${report.readyCount} GO · ${report.holdCount} HOLD · ${report.noGoCount} NO-GO</li>` +
    `<li><strong>Confluence Context Coverage:</strong> ${report.specCoveragePct}% (${report.totalIssues - report.missingSpecCount}/${report.totalIssues} linked to specs)</li>` +
    `<li><strong>Active Blockers / Unassigned:</strong> ${report.blockedCount} blockers · ${report.unassignedCount} unassigned</li>` +
    `</ul>` +
    `<h3>Issue Readiness Matrix (Lowest Score First)</h3>` +
    `<table><thead><tr><th>Key</th><th>Summary</th><th>Status</th><th>Owner</th><th>Readiness</th><th>Risk Flags</th></tr></thead>` +
    `<tbody>${rowsHtml}</tbody></table>` +
    `<p><em>Published automatically via ShipGate Forge &amp; Atlassian MCP.</em></p>`
  );
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
