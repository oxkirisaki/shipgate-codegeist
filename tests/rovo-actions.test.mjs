import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const mockState = {
  projects: [{ key: 'PAY', name: 'ShipPay Core' }],
  report: null,
  singleAudit: null,
  publishResult: null,
  lastWaiverInput: null,
};

const mockClientUrl = 'shipgate:mock-atlassian-client';
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './services/atlassianClient' || specifier === './services/atlassianClient.js') {
      return { url: mockClientUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === mockClientUrl) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          export async function fetchJiraProjects() { return globalThis.__shipgateMock.projects; }
          export async function auditProjectReadiness(projectKey, maxIssues, releaseFilter) {
            globalThis.__shipgateMock.lastCall = { fn: 'auditProjectReadiness', projectKey, maxIssues, releaseFilter };
            return globalThis.__shipgateMock.report;
          }
          export async function auditSingleIssue(issueKey) {
            globalThis.__shipgateMock.lastCall = { fn: 'auditSingleIssue', issueKey };
            return globalThis.__shipgateMock.singleAudit;
          }
          export async function publishConfluenceReleaseBrief(args) {
            globalThis.__shipgateMock.lastCall = { fn: 'publishConfluenceReleaseBrief', ...args };
            return globalThis.__shipgateMock.publishResult;
          }
          export async function saveWaiver(args) {
            globalThis.__shipgateMock.lastWaiverInput = args;
            return { ...args, updatedAt: '2026-12-19T14:00:00.000Z' };
          }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

globalThis.__shipgateMock = mockState;

const {
  scanProjectReadinessAction,
  auditIssueContextAction,
  findSpecGapsAction,
  detectSpecDriftAction,
  publishReleaseBriefAction,
  recordGateOverrideAction,
} = await import('../src/rovo-actions.js');

function buildMockReport(issueCount = 12, driftCount = 12) {
  const issues = Array.from({ length: issueCount }, (_, idx) => ({
    key: `PAY-${idx + 1}`,
    summary: `Payment feature ${idx + 1}`,
    score: idx < 5 ? 45 : 85,
    gateStatus: idx < 5 ? 'NO-GO' : 'GO',
    priority: idx % 2 === 0 ? 'High' : 'Medium',
    status: 'In Progress',
    assignee: idx % 2 === 0 ? 'Alex' : 'Unassigned',
    fixVersions: ['v2.4.0'],
    specLinks: idx % 2 === 0 ? [] : [{ title: 'RFC Payments' }],
    riskFlags: idx % 2 === 0 ? ['MISSING_SPEC'] : [],
  }));
  const driftAlerts = Array.from({ length: driftCount }, (_, idx) => ({
    issueKey: `PAY-${idx + 1}`,
    type: 'SPEC_DRIFT_STALE',
    severity: 'HIGH',
    specTitle: `RFC ${idx + 1}`,
    detail: 'Spec updated after Jira issue',
  }));
  return {
    projectKey: 'PAY',
    projectName: 'ShipPay Core',
    releaseFilter: 'v2.4.0',
    availableReleases: ['v2.4.0'],
    gateVerdict: 'HOLD',
    verdictReason: 'Drift alerts require review.',
    averageScore: 68,
    totalIssues: issueCount,
    readyCount: 7,
    holdCount: 0,
    noGoCount: 5,
    blockedCount: 0,
    driftCount,
    specCoveragePct: 50,
    confluencePagesCount: 6,
    pathToGo: { currentScore: 68, projectedScore: 84, steps: [] },
    driftAlerts,
    issues,
  };
}

describe('rovo-actions.js (6 MCP / Rovo Tools)', () => {
  beforeEach(() => {
    mockState.projects = [{ key: 'PAY', name: 'ShipPay Core' }];
    mockState.report = buildMockReport();
    mockState.singleAudit = { key: 'PAY-1', score: 92, gateStatus: 'GO', driftFindings: [] };
    mockState.publishResult = {
      pageId: '9911',
      title: 'ShipPay Release v2.4',
      gateVerdict: 'HOLD',
      averageScore: 68,
      driftCount: 1,
    };
    mockState.lastWaiverInput = null;
    mockState.lastCall = null;
  });

  test('scanProjectReadinessAction returns bounded risks/drift and defaults projectKey', async () => {
    const res = await scanProjectReadinessAction({ releaseFilter: 'v2.4.0', maxIssues: 15 });
    assert.equal(res.ok, true);
    assert.equal(res.projectKey, 'PAY');
    assert.equal(res.driftAlerts.length, 10);
    assert.equal(res.topRisks.length, 8);
    assert.equal(mockState.lastCall.maxIssues, 15);

    mockState.projects = [];
    const empty = await scanProjectReadinessAction({});
    assert.equal(empty.ok, false);
  });

  test('auditIssueContextAction validates issueKey and normalizes uppercase', async () => {
    assert.equal((await auditIssueContextAction({})).ok, false);
    const res = await auditIssueContextAction({ issueKey: ' pay-1 ' });
    assert.equal(res.ok, true);
    assert.equal(mockState.lastCall.issueKey, 'PAY-1');
  });

  test('findSpecGapsAction filters undocumented issues only', async () => {
    const res = await findSpecGapsAction({ projectKey: 'pay' });
    assert.equal(res.ok, true);
    assert.equal(res.undocumentedCount, 6);
    assert.equal(res.undocumentedIssues.length, 6);
  });

  test('detectSpecDriftAction passes releaseFilter and returns full driftAlerts', async () => {
    const res = await detectSpecDriftAction({ projectKey: 'PAY', releaseFilter: 'v2.4.0' });
    assert.equal(res.ok, true);
    assert.equal(res.driftCount, 12);
    assert.equal(res.driftAlerts.length, 12);
  });

  test('publishReleaseBriefAction formats confirmation message with verdict and score', async () => {
    const res = await publishReleaseBriefAction({ projectKey: 'PAY', spaceId: 'SPC-1', releaseName: 'ShipPay v2.4' });
    assert.equal(res.ok, true);
    assert.equal(res.pageId, '9911');
    assert.match(res.message, /HOLD/);
    assert.match(res.message, /68\/100/);
  });

  test('recordGateOverrideAction validates required fields and records actor', async () => {
    assert.equal((await recordGateOverrideAction({ issueKey: 'PAY-1' })).ok, false);
    assert.equal((await recordGateOverrideAction({ reason: 'ok' })).ok, false);
    const res = await recordGateOverrideAction({ issueKey: 'pay-4', decision: 'waived', reason: 'Verified on staging' });
    assert.equal(res.ok, true);
    assert.equal(mockState.lastWaiverInput.issueKey, 'PAY-4');
    assert.equal(mockState.lastWaiverInput.decision, 'WAIVED');
    assert.equal(mockState.lastWaiverInput.actor, 'Rovo / MCP Reviewer');
  });
});
