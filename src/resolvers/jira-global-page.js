import Resolver from '@forge/resolver';
import {
  auditProjectReadiness,
  fetchConfluenceSpaces,
  fetchJiraProjects,
  listAllWaivers,
  publishConfluenceReleaseBrief,
  saveWaiver,
} from '../services/atlassianClient';

const resolver = new Resolver();

resolver.define('bootstrapDashboard', async ({ context }) => {
  const contextProjectKey = context?.extension?.project?.key || '';
  const [projects, spaces, waivers] = await Promise.all([
    fetchJiraProjects(),
    fetchConfluenceSpaces(),
    listAllWaivers(),
  ]);

  let targetKey = contextProjectKey;
  if (!targetKey && projects.length > 0) {
    // Prefer a software project (e.g. ShipPay Core / PAY) if present
    const preferred =
      projects.find((p) => p.key === 'PAY') ||
      projects.find((p) => p.projectTypeKey === 'software') ||
      projects[0];
    targetKey = preferred.key;
  }

  let initialReport = null;
  if (targetKey) {
    initialReport = await auditProjectReadiness(targetKey, 30, 'ALL');
  }

  return {
    contextProjectKey,
    selectedProjectKey: targetKey,
    projects,
    spaces,
    waivers,
    initialReport,
  };
});

resolver.define('scanProject', async ({ payload }) => {
  const projectKey = String(payload?.projectKey || '').trim();
  const releaseFilter = String(payload?.releaseFilter || 'ALL').trim() || 'ALL';
  if (!projectKey) {
    throw new Error('projectKey is required');
  }
  return await auditProjectReadiness(projectKey, 30, releaseFilter);
});

resolver.define('publishBrief', async ({ payload }) => {
  const projectKey = String(payload?.projectKey || '').trim();
  const spaceId = payload?.spaceId ? String(payload.spaceId) : undefined;
  const releaseName = payload?.releaseName ? String(payload.releaseName).trim() : undefined;
  const releaseFilter = String(payload?.releaseFilter || 'ALL').trim() || 'ALL';
  if (!projectKey) {
    throw new Error('projectKey is required');
  }
  return await publishConfluenceReleaseBrief({ projectKey, spaceId, releaseName, releaseFilter });
});

resolver.define('recordWaiver', async ({ payload, context }) => {
  const issueKey = String(payload?.issueKey || '').trim().toUpperCase();
  const decision = String(payload?.decision || 'APPROVED').trim().toUpperCase();
  const reason = String(payload?.reason || '').trim();
  if (!issueKey || !reason) {
    throw new Error('issueKey and reason are required');
  }
  const actor = context?.accountId ? `Atlassian User (${context.accountId.slice(-6)})` : 'Release Lead';
  const record = await saveWaiver({ issueKey, decision, reason, actor });
  const waivers = await listAllWaivers();
  return { record, waivers };
});

export const handler = resolver.getDefinitions();
