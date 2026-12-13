import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import {
  aggregateProjectReadiness,
  buildConfluenceReleaseBriefHtml,
  evaluateIssueReadiness,
} from './readinessEngine';

const WAIVER_INDEX_KEY = 'shipgate:waiver:index';

async function requestJiraApi(apiRoute, options = {}) {
  try {
    const res = await api.asUser().requestJira(apiRoute, options);
    if (res.status === 401 || res.status === 403) {
      return await api.asApp().requestJira(apiRoute, options);
    }
    return res;
  } catch {
    return await api.asApp().requestJira(apiRoute, options);
  }
}

async function requestConfluenceApi(apiRoute, options = {}) {
  try {
    const res = await api.asUser().requestConfluence(apiRoute, options);
    if (res.status === 401 || res.status === 403) {
      return await api.asApp().requestConfluence(apiRoute, options);
    }
    return res;
  } catch {
    return await api.asApp().requestConfluence(apiRoute, options);
  }
}

export async function getWaiver(issueKey) {
  try {
    return (await kvs.get(`shipgate:waiver:${issueKey}`)) || null;
  } catch {
    return null;
  }
}

export async function listAllWaivers() {
  try {
    const keys = (await kvs.get(WAIVER_INDEX_KEY)) || [];
    const records = await Promise.all(keys.map((k) => kvs.get(`shipgate:waiver:${k}`)));
    return records.filter(Boolean).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  } catch {
    return [];
  }
}

export async function saveWaiver({ issueKey, decision, reason, actor = 'Team Reviewer' }) {
  const normalizedDecision = String(decision || 'APPROVED').toUpperCase();
  const validDecision = ['APPROVED', 'WAIVED', 'HOLD'].includes(normalizedDecision)
    ? normalizedDecision
    : 'APPROVED';

  const record = {
    issueKey,
    decision: validDecision,
    reason: String(reason || 'Reviewed via ShipGate'),
    actor,
    updatedAt: new Date().toISOString(),
  };

  await kvs.set(`shipgate:waiver:${issueKey}`, record);

  const existingKeys = (await kvs.get(WAIVER_INDEX_KEY)) || [];
  if (!existingKeys.includes(issueKey)) {
    const updatedKeys = [issueKey, ...existingKeys].slice(0, 100);
    await kvs.set(WAIVER_INDEX_KEY, updatedKeys);
  }
  return record;
}

export async function fetchJiraProjects() {
  const res = await requestJiraApi(route`/rest/api/3/project/search?maxResults=50`);
  if (!res.ok) {
    throw new Error(`Failed to fetch Jira projects (HTTP ${res.status})`);
  }
  const data = await res.json();
  return (data.values || []).map((p) => ({
    id: p.id,
    key: p.key,
    name: p.name,
    projectTypeKey: p.projectTypeKey,
  }));
}

export async function fetchConfluenceSpaces() {
  const res = await requestConfluenceApi(route`/wiki/api/v2/spaces?limit=25`);
  if (!res.ok) {
    return [];
  }
  const data = await res.json();
  return (data.results || []).map((s) => ({
    id: String(s.id),
    key: s.key,
    name: s.name,
    type: s.type,
  }));
}

/**
 * Fetches recent Confluence pages WITH actual storage body + version timestamp
 * so ShipGate can run real content & stale-timestamp Spec Drift analysis.
 */
export async function fetchRecentConfluencePages(limit = 40) {
  const res = await requestConfluenceApi(
    route`/wiki/api/v2/pages?limit=${limit}&body-format=storage&sort=-modified-date`
  );
  if (!res.ok) {
    return [];
  }
  const data = await res.json();
  return (data.results || [])
    .filter((p) => !String(p.title || '').startsWith('ShipGate Release Brief'))
    .map((p) => ({
      id: String(p.id),
      title: p.title || 'Untitled Page',
      spaceId: String(p.spaceId || ''),
      url: p?._links?.webui ? `/wiki${p._links.webui}` : '',
      updatedAt: p?.version?.createdAt || p?.createdAt || null,
      bodyStorage: p?.body?.storage?.value || '',
    }));
}

export async function fetchIssueRemoteLinks(issueKey) {
  try {
    const res = await requestJiraApi(route`/rest/api/3/issue/${issueKey}/remotelink`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * Matches Confluence pages by:
 * 1) Explicit Jira remoteLink pointing to the page ID / URL
 * 2) Direct Jira issue key mention in Confluence title OR storage body
 * 3) Strong keyword overlap (>= 2 domain terms) with page title
 */
function matchConfluencePagesForIssue(issue, remoteLinks = [], pages = []) {
  const keyLower = String(issue?.key || '').toLowerCase();
  const remoteUrls = (remoteLinks || []).map((rl) => String(rl?.object?.url || '').toLowerCase());
  const summaryWords = String(issue?.fields?.summary || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['with', 'from', 'that', 'this', 'into', 'when', 'need', 'have', 'should'].includes(w));

  return pages
    .filter((p) => {
      const pid = String(p.id || '').toLowerCase();
      const titleLower = String(p.title || '').toLowerCase();
      const bodyLower = String(p.bodyStorage || '').toLowerCase();

      if (pid && remoteUrls.some((u) => u.includes(`/pages/${pid}`) || u.includes(`pageid=${pid}`))) {
        return true;
      }
      if (keyLower && (titleLower.includes(keyLower) || bodyLower.includes(keyLower))) {
        return true;
      }
      const overlap = summaryWords.filter((w) => titleLower.includes(w));
      return overlap.length >= 2;
    })
    .map((p) => ({ ...p, source: 'Confluence Spec (Body Inspected)' }));
}

const AUDIT_FIELDS = [
  'summary',
  'description',
  'status',
  'priority',
  'issuetype',
  'assignee',
  'labels',
  'fixVersions',
  'subtasks',
  'issuelinks',
  'duedate',
  'updated',
  'project',
];

export async function auditSingleIssue(issueKey) {
  const fieldsQuery = AUDIT_FIELDS.join(',');
  const res = await requestJiraApi(route`/rest/api/3/issue/${issueKey}?fields=${fieldsQuery}`);
  if (!res.ok) {
    throw new Error(`Could not load Jira issue ${issueKey} (HTTP ${res.status})`);
  }
  const issue = await res.json();
  const [remoteLinks, pages, waiver] = await Promise.all([
    fetchIssueRemoteLinks(issueKey),
    fetchRecentConfluencePages(40),
    getWaiver(issueKey),
  ]);
  const matchedPages = matchConfluencePagesForIssue(issue, remoteLinks, pages);
  return evaluateIssueReadiness(issue, remoteLinks, matchedPages, waiver);
}

export async function auditProjectReadiness(projectKey, maxIssues = 30, releaseFilter = 'ALL') {
  const safeLimit = Math.min(Math.max(Number(maxIssues) || 30, 1), 50);
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;

  const res = await requestJiraApi(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      jql,
      maxResults: safeLimit,
      fields: AUDIT_FIELDS,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Jira JQL search failed for project ${projectKey} (HTTP ${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = await res.json();
  const issues = data.issues || [];
  const projectName = issues[0]?.fields?.project?.name || projectKey;
  const pages = await fetchRecentConfluencePages(40);

  const audits = await Promise.all(
    issues.map(async (issue) => {
      const [remoteLinks, waiver] = await Promise.all([
        fetchIssueRemoteLinks(issue.key),
        getWaiver(issue.key),
      ]);
      const matchedPages = matchConfluencePagesForIssue(issue, remoteLinks, pages);
      return evaluateIssueReadiness(issue, remoteLinks, matchedPages, waiver);
    })
  );

  return aggregateProjectReadiness(projectKey, projectName, audits, pages.length, releaseFilter);
}

export async function postReadinessCommentToIssue(issueKey, audit) {
  const lines = [
    `ShipGate v3 Readiness Audit — Score: ${audit.score}/100 (${audit.gateStatus})`,
    ...audit.checks.map((c) => `${c.passed ? '[PASS]' : '[GAP]'} ${c.label} (${c.score}/${c.max}): ${c.detail}`),
    ...(audit.driftFindings || []).map((d) => `[DRIFT:${d.severity}] ${d.detail}`),
  ];

  const adfBody = {
    body: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'heading',
          attrs: { level: 4 },
          content: [{ type: 'text', text: lines[0] }],
        },
        {
          type: 'bulletList',
          content: lines.slice(1).map((line) => ({
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: line }] }],
          })),
        },
      ],
    },
  };

  const res = await requestJiraApi(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(adfBody),
  });
  if (!res.ok) {
    throw new Error(`Failed to post comment on ${issueKey} (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function publishConfluenceReleaseBrief({ projectKey, spaceId, releaseName, releaseFilter = 'ALL' }) {
  const report = await auditProjectReadiness(projectKey, 35, releaseFilter);
  let targetSpaceId = spaceId;
  if (!targetSpaceId) {
    const spaces = await fetchConfluenceSpaces();
    if (spaces.length === 0) {
      throw new Error('No accessible Confluence spaces found on this site.');
    }
    targetSpaceId = spaces[0].id;
  }

  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const pageTitle = releaseName
    ? `${releaseName} (${stamp})`
    : `ShipGate Release Brief — ${projectKey} (${stamp})`;
  const storageHtml = buildConfluenceReleaseBriefHtml(report, pageTitle);

  const res = await requestConfluenceApi(route`/wiki/api/v2/pages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      spaceId: String(targetSpaceId),
      status: 'current',
      title: pageTitle,
      body: {
        representation: 'storage',
        value: storageHtml,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to publish Confluence page (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }

  const created = await res.json();
  return {
    pageId: created.id,
    title: created.title,
    webui: created?._links?.webui ? `/wiki${created._links.webui}` : '',
    gateVerdict: report.gateVerdict,
    averageScore: report.averageScore,
    driftCount: report.driftCount,
  };
}
