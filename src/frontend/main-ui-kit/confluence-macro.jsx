import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const cardStyles = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
});

const pillStyles = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.100',
  padding: 'space.150',
  minWidth: '140px',
});

function gateAppearance(verdict) {
  if (verdict === 'GO') return 'success';
  if (verdict === 'HOLD') return 'moved';
  return 'removed';
}

const ConfluenceMacroApp = () => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [projects, setProjects] = useState([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState('');
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);

  const loadMacro = async (projectKey) => {
    setRefreshing(true);
    setError(null);
    try {
      const res = await invoke('getMacroReadiness', { projectKey });
      setProjects(res.projects || []);
      setSelectedProjectKey(res.selectedProjectKey || '');
      setReport(res.report || null);
    } catch (err) {
      setError(err?.message || 'Unable to load live Jira release gate.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadMacro('');
  }, []);

  if (loading) {
    return (
      <Box xcss={cardStyles}>
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading live ShipGate Release Readiness widget...</Text>
        </Inline>
      </Box>
    );
  }

  if (error) {
    return (
      <SectionMessage title="ShipGate Live Gate Error" appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!report) {
    return (
      <SectionMessage title="ShipGate Live Gate" appearance="information">
        <Text>No Jira projects found on this site yet.</Text>
      </SectionMessage>
    );
  }

  const projectOptions = projects.map((p) => ({
    label: `${p.key} — ${p.name}`,
    value: p.key,
  }));

  return (
    <Box xcss={cardStyles}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center" shouldWrap>
          <Inline space="space.100" alignBlock="center">
            <Heading as="h3">{`ShipGate Live Gate — ${report.projectName}`}</Heading>
            <Lozenge appearance={gateAppearance(report.gateVerdict)}>{report.gateVerdict}</Lozenge>
            <Lozenge appearance="inprogress">{`${report.averageScore}/100`}</Lozenge>
          </Inline>
          <Inline space="space.100" alignBlock="center">
            <Box xcss={xcss({ minWidth: '200px' })}>
              <Select
                options={projectOptions}
                value={projectOptions.find((o) => o.value === selectedProjectKey)}
                onChange={(opt) => loadMacro(opt?.value || '')}
              />
            </Box>
            <LoadingButton
              appearance="subtle"
              isLoading={refreshing}
              onClick={() => loadMacro(selectedProjectKey)}
            >
              Refresh
            </LoadingButton>
          </Inline>
        </Inline>

        <ProgressBar value={report.averageScore / 100} />

        <Text>{report.verdictReason}</Text>

        <Inline space="space.150" shouldWrap>
          <Box xcss={pillStyles}>
            <Stack space="space.025">
              <Text>Spec Coverage</Text>
              <Strong>{`${report.specCoveragePct}%`}</Strong>
            </Stack>
          </Box>
          <Box xcss={pillStyles}>
            <Stack space="space.025">
              <Text>Spec Drift Alerts</Text>
              <Strong>{String(report.driftCount || 0)}</Strong>
            </Stack>
          </Box>
          <Box xcss={pillStyles}>
            <Stack space="space.025">
              <Text>Active Blockers</Text>
              <Strong>{String(report.blockedCount || 0)}</Strong>
            </Stack>
          </Box>
          <Box xcss={pillStyles}>
            <Stack space="space.025">
              <Text>Gate Split</Text>
              <Strong>{`${report.readyCount} GO · ${report.holdCount} HOLD · ${report.noGoCount} NO-GO`}</Strong>
            </Stack>
          </Box>
        </Inline>

        {report.pathToGo?.steps?.length > 0 && (
          <Stack space="space.075">
            <Strong>{`Top Path-to-GO Actions (${report.pathToGo.currentScore}% -> ${report.pathToGo.projectedScore}%):`}</Strong>
            {report.pathToGo.steps.slice(0, 3).map((step, idx) => (
              <Text key={`${step.issueKey}-${idx}`}>
                {`${idx + 1}. [${step.projectScoreImpact}] ${step.action}`}
              </Text>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <ConfluenceMacroApp />
  </React.StrictMode>
);
