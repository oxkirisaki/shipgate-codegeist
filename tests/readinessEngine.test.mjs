import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractAdfText,
  hasStructuredAdfElements,
  stripStorageHtml,
  extractActiveBlockers,
  extractConfluenceLinks,
  analyzeConfluenceSpecDrift,
  evaluateIssueReadiness,
  computePathToGo,
  aggregateProjectReadiness,
  buildConfluenceReleaseBriefHtml,
} from '../src/services/readinessEngine.js';

function makeIssue(overrides = {}) {
  const { fields: fieldOverrides = {}, ...rest } = overrides;
  return {
    key: 'PAY-1',
    fields: {
      summary: 'Enable idempotent webhook retries',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      priority: { name: 'High' },
      issuetype: { name: 'Story' },
      assignee: { displayName: 'Alex Chen' },
      labels: ['release-critical', 'payments'],
      fixVersions: [{ name: 'v2.4.0' }],
      duedate: '2026-12-22',
      subtasks: [],
      issuelinks: [],
      updated: '2026-12-19T10:00:00.000Z',
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Acceptance criteria: verify rollback plan, idempotency key deduplication, and canary monitoring across staging and production.',
              },
            ],
          },
        ],
      },
      ...fieldOverrides,
    },
    ...rest,
  };
}

describe('extractAdfText & hasStructuredAdfElements', () => {
  test('extracts nested ADF text cleanly', () => {
    const adf = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Acceptance' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Must pass smoke tests.' }] },
      ],
    };
    assert.equal(extractAdfText(adf), 'Acceptance Must pass smoke tests.');
    assert.equal(hasStructuredAdfElements(adf), true);
  });

  test('handles null, string, and unstructured ADF nodes', () => {
    assert.equal(extractAdfText(null), '');
    assert.equal(extractAdfText('plain text'), 'plain text');
    assert.equal(hasStructuredAdfElements(null), false);
    assert.equal(hasStructuredAdfElements({ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }), false);
  });

  test('detects bulletList, taskList, table, and codeBlock', () => {
    for (const type of ['bulletList', 'orderedList', 'taskList', 'codeBlock', 'table']) {
      assert.equal(hasStructuredAdfElements({ type, content: [] }), true);
    }
  });
});

describe('stripStorageHtml', () => {
  test('removes scripts, styles, tags and decodes common entities', () => {
    const html = '<style>body{}</style><script>alert(1)</script><p>A&nbsp;&amp;&nbsp;&lt;B&gt;</p>';
    assert.equal(stripStorageHtml(html), 'A & <B>');
  });
});

describe('extractActiveBlockers', () => {
  test('keeps only open inward blocking issues', () => {
    const links = [
      { type: { inward: 'is blocked by' }, inwardIssue: { key: 'PAY-9', fields: { summary: 'API down', status: { name: 'Open', statusCategory: { key: 'new' } } } } },
      { type: { inward: 'is blocked by' }, inwardIssue: { key: 'PAY-8', fields: { summary: 'Done blocker', status: { name: 'Done', statusCategory: { key: 'done' } } } } },
      { type: { inward: 'relates to' }, inwardIssue: { key: 'PAY-7', fields: { summary: 'Related', status: { name: 'Open', statusCategory: { key: 'new' } } } } },
    ];
    const blockers = extractActiveBlockers(links);
    assert.equal(blockers.length, 1);
    assert.equal(blockers[0].key, 'PAY-9');
  });
});

describe('extractConfluenceLinks', () => {
  test('merges matchedPages and remoteLinks while deduplicating and filtering unrelated URLs', () => {
    const matched = [{ id: '101', title: 'RFC Payments', url: 'https://site.atlassian.net/wiki/spaces/PAY/pages/101', bodyStorage: '<p>spec</p>' }];
    const remote = [
      { object: { url: 'https://site.atlassian.net/wiki/spaces/PAY/pages/101', title: 'Duplicate RFC' }, application: { type: 'confluence' } },
      { object: { url: 'https://docs.example.com/runbook', title: 'Checkout Runbook' } },
      { object: { url: 'https://example.com/cat-photo', title: 'Random' } },
    ];
    const specs = extractConfluenceLinks(remote, matched);
    assert.equal(specs.length, 2);
    assert.equal(specs[0].id, '101');
    assert.equal(specs[1].title, 'Checkout Runbook');
  });
});

describe('analyzeConfluenceSpecDrift', () => {
  test('flags SPEC_DRIFT_STALE as HIGH when Jira issue is Done', () => {
    const issue = makeIssue({ fields: { updated: '2026-12-18T10:00:00.000Z' } });
    const specs = [{ title: 'Payments RFC', updatedAt: '2026-12-19T12:00:00.000Z', bodyStorage: '<p>All good</p>' }];
    const findings = analyzeConfluenceSpecDrift(issue, 'All good', 'done', specs);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].type, 'SPEC_DRIFT_STALE');
    assert.equal(findings[0].severity, 'HIGH');
    assert.match(findings[0].detail, /1d AFTER/);
  });

  test('flags SPEC_DRIFT_STALE as MEDIUM when not done and ignores <=60s delta', () => {
    const issue = makeIssue({ fields: { updated: '2026-12-19T10:00:00.000Z' } });
    const within = [{ title: 'Spec', updatedAt: '2026-12-19T10:00:30.000Z', bodyStorage: '<p>OK</p>' }];
    assert.equal(analyzeConfluenceSpecDrift(issue, 'OK', 'indeterminate', within).length, 0);

    const lag = [{ title: 'Spec', updatedAt: '2026-12-19T12:00:00.000Z', bodyStorage: '<p>OK</p>' }];
    const findings = analyzeConfluenceSpecDrift(issue, 'OK', 'indeterminate', lag);
    assert.equal(findings[0].severity, 'MEDIUM');
    assert.match(findings[0].detail, /2h AFTER/);
  });

  test('flags MISSING_ROLLBACK when Confluence mandates guardrails omitted in Jira', () => {
    const issue = makeIssue();
    const specs = [{ title: 'Rollout Plan', bodyStorage: '<p>Zero-downtime migration and rollback mandatory.</p>' }];
    assert.equal(analyzeConfluenceSpecDrift(issue, 'Update button color', 'indeterminate', specs).length, 1);
    assert.equal(analyzeConfluenceSpecDrift(issue, 'Verify rollback plan included', 'indeterminate', specs).length, 0);
  });

  test('counts unchecked Confluence action items as OPEN_SPEC_TASKS', () => {
    const issue = makeIssue();
    const specs = [
      {
        title: 'Launch Checklist',
        bodyStorage:
          '<ac:task><ac:task-status>incomplete</ac:task-status></ac:task>' +
          '<ac:task><ac:task-status>complete</ac:task-status></ac:task>' +
          '<ac:task><ac:task-status> incomplete </ac:task-status></ac:task>',
      },
    ];
    const findings = analyzeConfluenceSpecDrift(issue, 'ok', 'indeterminate', specs);
    assert.equal(findings.length, 1);
    assert.equal(findings[0].type, 'OPEN_SPEC_TASKS');
    assert.match(findings[0].detail, /2 unchecked/);
  });
});

describe('evaluateIssueReadiness', () => {
  test('scores fully documented synced Done issue as 100/100 GO', () => {
    const issue = makeIssue({
      fields: {
        status: { name: 'Done', statusCategory: { key: 'done' } },
        updated: new Date().toISOString(),
      },
    });
    const pages = [{ id: '1', title: 'RFC', url: 'https://site/wiki/1', updatedAt: '2026-12-01T00:00:00.000Z', bodyStorage: '<p>rollback spec</p>' }];
    const audit = evaluateIssueReadiness(issue, [], pages);
    assert.equal(audit.score, 100);
    assert.equal(audit.gateStatus, 'GO');
    assert.equal(audit.driftFindings.length, 0);
    assert.equal(audit.riskFlags.length, 0);
  });

  test('handles brief unstructured description and High priority To Do item', () => {
    const todo = makeIssue({
      fields: {
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        priority: { name: 'Highest' },
        description: 'Basic summary covering payment webhook flow without criteria.',
      },
    });
    const audit = evaluateIssueReadiness(todo);
    assert.equal(audit.checks.find((c) => c.id === 'spec').score, 15);
    assert.equal(audit.checks.find((c) => c.id === 'blockers').score, 10);
    assert.equal(audit.checks.find((c) => c.id === 'progress').score, 3);
    assert.ok(audit.riskFlags.includes('HIGH_PRIO_TODO'));
  });

  test('forces NO-GO when active blocker exists', () => {
    const issue = makeIssue({
      fields: {
        issuelinks: [
          { type: { inward: 'is blocked by' }, inwardIssue: { key: 'PAY-99', fields: { summary: 'DB lock', status: { name: 'Open', statusCategory: { key: 'new' } } } } },
        ],
      },
    });
    const audit = evaluateIssueReadiness(issue);
    assert.equal(audit.gateStatus, 'NO-GO');
    assert.ok(audit.riskFlags.includes('BLOCKED'));
  });

  test('forces HOLD on High priority issue missing Confluence spec even when score >= 80', () => {
    const issue = makeIssue({
      fields: {
        status: { name: 'Done', statusCategory: { key: 'done' } },
        priority: { name: 'Critical' },
      },
    });
    const audit = evaluateIssueReadiness(issue, [], []);
    assert.equal(audit.score, 80);
    assert.equal(audit.gateStatus, 'HOLD');
    assert.ok(audit.riskFlags.includes('MISSING_SPEC'));
  });

  test('respects APPROVED, WAIVED, and HOLD waivers', () => {
    const bareIssue = makeIssue({ fields: { description: '', assignee: null, labels: [], fixVersions: [], duedate: null } });
    assert.ok(evaluateIssueReadiness(bareIssue, [], [], { decision: 'APPROVED' }).score >= 90);
    assert.ok(evaluateIssueReadiness(bareIssue, [], [], { decision: 'WAIVED' }).score >= 80);
    const held = evaluateIssueReadiness(makeIssue(), [], [], { decision: 'HOLD' });
    assert.equal(held.score, 45);
    assert.equal(held.gateStatus, 'NO-GO');
    assert.ok(held.riskFlags.includes('MANUAL_HOLD'));
  });

  test('computes subtask progress ratio and flags stale In-Progress tickets', () => {
    const withSubtasks = makeIssue({
      fields: {
        subtasks: [
          { fields: { status: { statusCategory: { key: 'done' } } } },
          { fields: { status: { statusCategory: { key: 'new' } } } },
        ],
      },
    });
    const subAudit = evaluateIssueReadiness(withSubtasks);
    assert.equal(subAudit.checks.find((c) => c.id === 'progress').score, 5);

    const staleDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    const staleAudit = evaluateIssueReadiness(makeIssue({ fields: { updated: staleDate } }));
    assert.ok(staleAudit.riskFlags.includes('STALE'));
  });
});

describe('computePathToGo', () => {
  test('returns empty projection for empty audit list', () => {
    assert.deepEqual(computePathToGo([]), { currentScore: 0, projectedScore: 0, steps: [] });
  });

  test('ranks BLOCKER before SPEC_DRIFT, MISSING_SPEC, OWNER, and AC', () => {
    const blocked = evaluateIssueReadiness(makeIssue({
      key: 'PAY-10',
      fields: {
        assignee: null,
        description: 'short',
        issuelinks: [{ type: { inward: 'is blocked by' }, inwardIssue: { key: 'PAY-2', fields: { status: { name: 'Open', statusCategory: { key: 'new' } } } } }],
      },
    }));
    const drifting = evaluateIssueReadiness(
      makeIssue({ key: 'PAY-11', fields: { updated: '2026-12-10T00:00:00.000Z' } }),
      [],
      [{ id: '5', title: 'Spec', updatedAt: '2026-12-19T00:00:00.000Z', bodyStorage: '<p>ok</p>' }]
    );
    const path = computePathToGo([drifting, blocked]);
    assert.equal(path.steps[0].category, 'BLOCKER');
    assert.equal(path.steps[1].category, 'SPEC_DRIFT');
    assert.ok(path.projectedScore > path.currentScore);
    assert.ok(path.projectedScore <= 100);
  });
});

describe('aggregateProjectReadiness', () => {
  test('returns HOLD for empty filter results', () => {
    const report = aggregateProjectReadiness('PAY', 'Payments', [], 4, 'v9.9.9');
    assert.equal(report.totalIssues, 0);
    assert.equal(report.gateVerdict, 'HOLD');
    assert.equal(report.confluencePagesCount, 4);
  });

  test('supports fuzzy releaseFilter and UNSCHEDULED scoping and sorts lowest score first', () => {
    const syncedPage = [{ id: '1', title: 'RFC', url: 'https://site/wiki/1', bodyStorage: '<p>rollback</p>' }];
    const i1 = evaluateIssueReadiness(makeIssue({ key: 'PAY-1', fields: { fixVersions: [{ name: 'v2.4.0' }], status: { name: 'Done', statusCategory: { key: 'done' } } } }), [], syncedPage);
    const i2 = evaluateIssueReadiness(makeIssue({ key: 'PAY-2', fields: { fixVersions: [], assignee: null, description: '' } }), [], []);

    const v24 = aggregateProjectReadiness('PAY', 'Payments', [i1, i2], 1, '2.4');
    assert.equal(v24.totalIssues, 1);
    assert.equal(v24.gateVerdict, 'GO');

    const unsched = aggregateProjectReadiness('PAY', 'Payments', [i1, i2], 1, 'UNSCHEDULED');
    assert.equal(unsched.totalIssues, 1);
    assert.equal(unsched.issues[0].key, 'PAY-2');

    const all = aggregateProjectReadiness('PAY', 'Payments', [i1, i2], 1, 'ALL');
    assert.equal(all.issues[0].key, 'PAY-2');
    assert.equal(all.specCoveragePct, 50);
  });
});

describe('buildConfluenceReleaseBriefHtml', () => {
  test('escapes XSS vectors and includes Confluence status macro, drift alerts, and Path to GO', () => {
    const drifting = evaluateIssueReadiness(
      makeIssue({ key: 'PAY-1', fields: { summary: '<script>xss()</script>', updated: '2026-12-10T00:00:00.000Z' } }),
      [],
      [{ id: '5', title: 'Spec <b>1</b>', updatedAt: '2026-12-19T00:00:00.000Z', bodyStorage: '<p>rollback</p>' }]
    );
    const report = aggregateProjectReadiness('PAY', 'Payments', [drifting], 1, 'ALL');
    const html = buildConfluenceReleaseBriefHtml(report, 'Release <v2.4>');
    assert.ok(html.includes('&lt;script&gt;xss()&lt;/script&gt;'));
    assert.ok(!html.includes('<script>xss()</script>'));
    assert.ok(html.includes('ac:name="status"'));
    assert.ok(html.includes('data-layout="wide"'));
    assert.ok(html.includes('<th>Score</th>'));
    assert.ok(html.includes('Spec Drift Alerts'));
    assert.ok(html.includes('Simulated Path to GO'));
  });
});
