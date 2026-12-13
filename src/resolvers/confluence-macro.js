import Resolver from '@forge/resolver';
import { auditProjectReadiness, fetchJiraProjects } from '../services/atlassianClient';

const resolver = new Resolver();

resolver.define('getMacroReadiness', async ({ payload }) => {
  const projects = await fetchJiraProjects();
  if (projects.length === 0) {
    return { projects: [], selectedProjectKey: '', report: null };
  }

  let targetKey = String(payload?.projectKey || '').trim().toUpperCase();
  if (!targetKey || !projects.some((p) => p.key === targetKey)) {
    const preferred =
      projects.find((p) => p.key === 'PAY') ||
      projects.find((p) => p.projectTypeKey === 'software') ||
      projects[0];
    targetKey = preferred.key;
  }

  const report = await auditProjectReadiness(targetKey, 25, 'ALL');
  return {
    projects,
    selectedProjectKey: targetKey,
    report,
  };
});

export const handler = resolver.getDefinitions();
