import Resolver from '@forge/resolver';
import {
  auditSingleIssue,
  postReadinessCommentToIssue,
  saveWaiver,
} from '../services/atlassianClient';

const resolver = new Resolver();

resolver.define('getIssueAudit', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('No Jira issue key available in panel context.');
  }
  return await auditSingleIssue(issueKey);
});

resolver.define('postChecklistComment', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('No Jira issue key available in panel context.');
  }
  const audit = await auditSingleIssue(issueKey);
  await postReadinessCommentToIssue(issueKey, audit);
  return { ok: true, issueKey, score: audit.score };
});

resolver.define('setIssueGateDecision', async ({ payload, context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('No Jira issue key available in panel context.');
  }
  const decision = String(payload?.decision || 'APPROVED').toUpperCase();
  const reason = String(payload?.reason || 'Updated from Jira Issue Panel').trim();
  const actor = context?.accountId ? `Jira User (${context.accountId.slice(-6)})` : 'Engineer';
  await saveWaiver({ issueKey, decision, reason, actor });
  return await auditSingleIssue(issueKey);
});

export const handler = resolver.getDefinitions();
