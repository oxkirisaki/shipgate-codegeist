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

resolver.define('bootstrapDashboard', async () => {
  const [projects, spaces, waivers] = await Promise.all([
    fetchJiraProjects(),
    fetchConfluenceSpaces(),
    listAllWaivers(),
  ]);

  let initialReport = null;
  if (projects.length > 0) {
    initialReport = await auditProjectReadiness(projects[0].key, 30);
  }

  return {
    projects,
    spaces,
    waivers,
    initialReport,
  };
});

resolver.define('scanProject', async ({ payload }) => {
  const projectKey = String(payload?.projectKey || '').trim();
  if (!projectKey) {
    throw new Error('projectKey is required');
  }
  return await auditProjectReadiness(projectKey, 30);
});

resolver.define('publishBrief', async ({ payload }) => {
  const projectKey = String(payload?.projectKey || '').trim();
  const spaceId = payload?.spaceId ? String(payload.spaceId) : undefined;
  const releaseName = payload?.releaseName ? String(payload.releaseName).trim() : undefined;
  if (!projectKey) {
    throw new Error('projectKey is required');
  }
  return await publishConfluenceReleaseBrief({ projectKey, spaceId, releaseName });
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
