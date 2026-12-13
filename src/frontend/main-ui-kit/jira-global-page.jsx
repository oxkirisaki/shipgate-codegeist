import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  BarChart,
  Box,
  Button,
  DynamicTable,
  EmptyState,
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
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const pageContainerStyles = xcss({
  padding: 'space.300',
  maxWidth: '1240px',
});

const cardStyles = xcss({
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.250',
});

const metricCardStyles = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.200',
  padding: 'space.200',
  minWidth: '210px',
});

function gateAppearance(verdict) {
  if (verdict === 'GO' || verdict === 'APPROVED') return 'success';
  if (verdict === 'HOLD' || verdict === 'WAIVED') return 'moved';
  return 'removed';
}

function sectionAppearance(verdict) {
  if (verdict === 'GO') return 'success';
  if (verdict === 'HOLD') return 'warning';
  return 'error';
}

const App = () => {
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savingWaiver, setSavingWaiver] = useState(false);
  const [error, setError] = useState(null);

  const [projects, setProjects] = useState([]);
  const [spaces, setSpaces] = useState([]);
  const [waivers, setWaivers] = useState([]);
  const [selectedProjectKey, setSelectedProjectKey] = useState('');
  const [selectedSpaceId, setSelectedSpaceId] = useState('');
  const [releaseName, setReleaseName] = useState('');
  const [report, setReport] = useState(null);
  const [filterMode, setFilterMode] = useState('ALL');
  const [publishResult, setPublishResult] = useState(null);

  const [waiverIssueKey, setWaiverIssueKey] = useState('');
  const [waiverDecision, setWaiverDecision] = useState('APPROVED');
  const [waiverReason, setWaiverReason] = useState('');

  useEffect(() => {
    let active = true;
    invoke('bootstrapDashboard')
      .then((res) => {
        if (!active) return;
        setProjects(res.projects || []);
        setSpaces(res.spaces || []);
        setWaivers(res.waivers || []);
        if (res.projects?.length > 0) {
          setSelectedProjectKey(res.projects[0].key);
        }
        if (res.spaces?.length > 0) {
          setSelectedSpaceId(res.spaces[0].id);
        }
        setReport(res.initialReport || null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.message || 'Failed to load ShipGate Release Center.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleScanProject = async (projectKeyToScan) => {
    const key = projectKeyToScan || selectedProjectKey;
    if (!key) return;
    setScanning(true);
    setError(null);
    setPublishResult(null);
    try {
      const nextReport = await invoke('scanProject', { projectKey: key });
      setReport(nextReport);
    } catch (err) {
      setError(err?.message || `Failed to audit project ${key}`);
    } finally {
      setScanning(false);
    }
  };

  const handlePublishBrief = async () => {
    if (!selectedProjectKey) return;
    setPublishing(true);
    setError(null);
    setPublishResult(null);
    try {
      const created = await invoke('publishBrief', {
        projectKey: selectedProjectKey,
        spaceId: selectedSpaceId || undefined,
        releaseName: releaseName || undefined,
      });
      setPublishResult(created);
    } catch (err) {
      setError(err?.message || 'Failed to publish Release Brief to Confluence.');
    } finally {
      setPublishing(false);
    }
  };

  const handleSaveWaiver = async () => {
    if (!waiverIssueKey.trim() || !waiverReason.trim()) {
      setError('Enter both a Jira issue key and a short engineering justification.');
      return;
    }
    setSavingWaiver(true);
    setError(null);
    try {
      const res = await invoke('recordWaiver', {
        issueKey: waiverIssueKey.trim().toUpperCase(),
        decision: waiverDecision,
        reason: waiverReason.trim(),
      });
      setWaivers(res.waivers || []);
      setWaiverIssueKey('');
      setWaiverReason('');
      if (selectedProjectKey) {
        const refreshed = await invoke('scanProject', { projectKey: selectedProjectKey });
        setReport(refreshed);
      }
    } catch (err) {
      setError(err?.message || 'Failed to save gate override.');
    } finally {
      setSavingWaiver(false);
    }
  };

  const filteredIssues = useMemo(() => {
    const list = report?.issues || [];
    if (filterMode === 'NO_GO') return list.filter((i) => i.gateStatus === 'NO-GO');
    if (filterMode === 'MISSING_SPEC') return list.filter((i) => i.specLinks.length === 0);
    if (filterMode === 'GO') return list.filter((i) => i.gateStatus === 'GO');
    return list;
  }, [report, filterMode]);

  const projectOptions = projects.map((p) => ({
    label: `${p.key} — ${p.name}`,
    value: p.key,
  }));

  const spaceOptions = spaces.map((s) => ({
    label: `${s.name} (${s.key})`,
    value: s.id,
  }));

  const chartData = report
    ? [
        ['Ready (GO)', report.readyCount, 'GO'],
        ['Needs Review (HOLD)', report.holdCount, 'HOLD'],
        ['Blocked / Risk (NO-GO)', report.noGoCount, 'NO-GO'],
      ]
    : [];

  const issueTableHead = {
    cells: [
      { key: 'key', content: 'Issue', isSortable: true },
      { key: 'summary', content: 'Summary' },
      { key: 'owner', content: 'Owner' },
      { key: 'score', content: 'Readiness', isSortable: true },
      { key: 'gate', content: 'Gate' },
      { key: 'flags', content: 'Context & Risk Signals' },
    ],
  };

  const issueTableRows = filteredIssues.map((item) => ({
    key: item.key,
    cells: [
      { key: 'key', content: <Strong>{item.key}</Strong> },
      { key: 'summary', content: <Text>{item.summary}</Text> },
      { key: 'owner', content: <Text>{item.assignee}</Text> },
      { key: 'score', content: <Strong>{`${item.score}/100`}</Strong> },
      {
        key: 'gate',
        content: <Lozenge appearance={gateAppearance(item.gateStatus)}>{item.gateStatus}</Lozenge>,
      },
      {
        key: 'flags',
        content:
          item.riskFlags.length > 0 ? (
            <TagGroup>
              {item.riskFlags.slice(0, 3).map((flag) => (
                <Tag key={flag} text={flag} color={flag === 'BLOCKED' ? 'red' : 'yellow'} />
              ))}
            </TagGroup>
          ) : (
            <Lozenge appearance="success">VERIFIED</Lozenge>
          ),
      },
    ],
  }));

  const waiverTableHead = {
    cells: [
      { key: 'issue', content: 'Issue Key' },
      { key: 'decision', content: 'Decision' },
      { key: 'reason', content: 'Justification' },
      { key: 'actor', content: 'Recorded By' },
      { key: 'time', content: 'Timestamp' },
    ],
  };

  const waiverTableRows = waivers.map((w) => ({
    key: `${w.issueKey}-${w.updatedAt}`,
    cells: [
      { key: 'issue', content: <Strong>{w.issueKey}</Strong> },
      { key: 'decision', content: <Lozenge appearance={gateAppearance(w.decision)}>{w.decision}</Lozenge> },
      { key: 'reason', content: <Text>{w.reason}</Text> },
      { key: 'actor', content: <Text>{w.actor}</Text> },
      { key: 'time', content: <Text>{String(w.updatedAt || '').slice(0, 16).replace('T', ' ')}</Text> },
    ],
  }));

  if (loading) {
    return (
      <Box xcss={pageContainerStyles}>
        <Stack space="space.200" alignInline="center">
          <Spinner size="large" />
          <Text>Auditing live Jira projects and Confluence context...</Text>
        </Stack>
      </Box>
    );
  }

  return (
    <Box xcss={pageContainerStyles}>
      <Stack space="space.300">
        {/* Header Bar */}
        <Box xcss={cardStyles}>
          <Stack space="space.200">
            <Inline spread="space-between" alignBlock="center">
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Heading as="h1">ShipGate Release Command Center</Heading>
                  <Lozenge appearance="inprogress">ROVO + MCP ENABLED</Lozenge>
                </Inline>
                <Text>
                  Context-aware release readiness sentinel across live Jira issues, Confluence specs, and Forge KVS approvals.
                </Text>
              </Stack>
              <LoadingButton
                appearance="primary"
                isLoading={scanning}
                onClick={() => handleScanProject(selectedProjectKey)}
              >
                Re-Scan Project
              </LoadingButton>
            </Inline>

            <Inline space="space.200" alignBlock="end">
              <Box xcss={xcss({ minWidth: '320px' })}>
                <Select
                  label="Target Jira Project"
                  options={projectOptions}
                  value={projectOptions.find((o) => o.value === selectedProjectKey)}
                  onChange={(opt) => {
                    const nextKey = opt?.value || '';
                    setSelectedProjectKey(nextKey);
                    handleScanProject(nextKey);
                  }}
                />
              </Box>
              <Box xcss={xcss({ minWidth: '260px' })}>
                <Select
                  label="Confluence Brief Space"
                  options={spaceOptions}
                  value={spaceOptions.find((o) => o.value === selectedSpaceId)}
                  onChange={(opt) => setSelectedSpaceId(opt?.value || '')}
                  placeholder="Auto-select first space"
                />
              </Box>
              <Box xcss={xcss({ minWidth: '240px' })}>
                <Textfield
                  name="releaseName"
                  placeholder="Optional release name (e.g. v2.4)"
                  value={releaseName}
                  onChange={(e) => setReleaseName(e.target.value)}
                />
              </Box>
              <LoadingButton
                appearance="default"
                isLoading={publishing}
                onClick={handlePublishBrief}
              >
                Publish Confluence Brief
              </LoadingButton>
            </Inline>
          </Stack>
        </Box>

        {error && (
          <SectionMessage title="Audit Error" appearance="error">
            <Text>{error}</Text>
          </SectionMessage>
        )}

        {publishResult && (
          <SectionMessage title="Release Brief Published to Confluence" appearance="success">
            <Text>
              Published <Strong>{publishResult.title}</Strong> (Page ID: {publishResult.pageId} · Gate:{' '}
              {publishResult.gateVerdict} · Score: {publishResult.averageScore}/100).
            </Text>
          </SectionMessage>
        )}

        {!report ? (
          <EmptyState
            header="No Jira projects found"
            description="Create a Jira project with at least one issue to run a live ShipGate readiness audit."
          />
        ) : (
          <Stack space="space.300">
            {/* Gate Verdict Banner */}
            <SectionMessage
              title={`Release Gate Verdict: ${report.gateVerdict} — ${report.projectName} (${report.averageScore}/100)`}
              appearance={sectionAppearance(report.gateVerdict)}
            >
              <Text>{report.verdictReason}</Text>
            </SectionMessage>

            {/* KPI Row */}
            <Inline space="space.200" shouldWrap>
              <Box xcss={metricCardStyles}>
                <Stack space="space.100">
                  <Text>Release Confidence</Text>
                  <Heading as="h2">{`${report.averageScore}%`}</Heading>
                  <ProgressBar value={report.averageScore / 100} />
                </Stack>
              </Box>
              <Box xcss={metricCardStyles}>
                <Stack space="space.100">
                  <Text>Confluence Spec Coverage</Text>
                  <Heading as="h2">{`${report.specCoveragePct}%`}</Heading>
                  <Text>{`${report.totalIssues - report.missingSpecCount}/${report.totalIssues} linked to docs`}</Text>
                </Stack>
              </Box>
              <Box xcss={metricCardStyles}>
                <Stack space="space.100">
                  <Text>Active Blockers / Holds</Text>
                  <Heading as="h2">{String(report.blockedCount)}</Heading>
                  <Text>{`${report.noGoCount} NO-GO · ${report.holdCount} HOLD`}</Text>
                </Stack>
              </Box>
              <Box xcss={metricCardStyles}>
                <Stack space="space.100">
                  <Text>Unassigned Issues</Text>
                  <Heading as="h2">{String(report.unassignedCount)}</Heading>
                  <Text>{`${report.confluencePagesCount} Confluence pages indexed`}</Text>
                </Stack>
              </Box>
            </Inline>

            {/* Tabs for Audit Matrix, Distribution Chart, Gate Sign-Off Log */}
            <Box xcss={cardStyles}>
              <Tabs id="shipgate-tabs">
                <TabList>
                  <Tab>{`Issue Readiness Matrix (${report.totalIssues})`}</Tab>
                  <Tab>Gate Distribution</Tab>
                  <Tab>{`Gate Sign-Offs & Waivers (${waivers.length})`}</Tab>
                  <Tab>Rovo &amp; MCP Tools</Tab>
                </TabList>

                <TabPanel>
                  <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                    <Stack space="space.200">
                      <Inline space="space.100">
                        <Button
                          appearance={filterMode === 'ALL' ? 'primary' : 'subtle'}
                          onClick={() => setFilterMode('ALL')}
                        >
                          {`All (${report.totalIssues})`}
                        </Button>
                        <Button
                          appearance={filterMode === 'NO_GO' ? 'primary' : 'subtle'}
                          onClick={() => setFilterMode('NO_GO')}
                        >
                          {`NO-GO (${report.noGoCount})`}
                        </Button>
                        <Button
                          appearance={filterMode === 'MISSING_SPEC' ? 'primary' : 'subtle'}
                          onClick={() => setFilterMode('MISSING_SPEC')}
                        >
                          {`Missing Spec (${report.missingSpecCount})`}
                        </Button>
                        <Button
                          appearance={filterMode === 'GO' ? 'primary' : 'subtle'}
                          onClick={() => setFilterMode('GO')}
                        >
                          {`Ready GO (${report.readyCount})`}
                        </Button>
                      </Inline>

                      <DynamicTable
                        head={issueTableHead}
                        rows={issueTableRows}
                        rowsPerPage={10}
                        emptyView="No issues match this filter."
                      />
                    </Stack>
                  </Box>
                </TabPanel>

                <TabPanel>
                  <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                    <Stack space="space.200">
                      <Heading as="h3">Release Gate Breakdown</Heading>
                      <BarChart
                        data={chartData}
                        xAccessor={0}
                        yAccessor={1}
                        colorAccessor={2}
                        title="Audited Jira Issues by Gate Verdict"
                      />
                    </Stack>
                  </Box>
                </TabPanel>

                <TabPanel>
                  <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                    <Stack space="space.250">
                      <Heading as="h3">Record Human-in-the-Loop Gate Override</Heading>
                      <Inline space="space.150" alignBlock="end">
                        <Box xcss={xcss({ width: '160px' })}>
                          <Textfield
                            name="waiverIssueKey"
                            placeholder="Issue key (e.g. ENG-4)"
                            value={waiverIssueKey}
                            onChange={(e) => setWaiverIssueKey(e.target.value)}
                          />
                        </Box>
                        <Box xcss={xcss({ width: '180px' })}>
                          <Select
                            options={[
                              { label: 'APPROVED', value: 'APPROVED' },
                              { label: 'WAIVED', value: 'WAIVED' },
                              { label: 'HOLD', value: 'HOLD' },
                            ]}
                            value={{ label: waiverDecision, value: waiverDecision }}
                            onChange={(opt) => setWaiverDecision(opt?.value || 'APPROVED')}
                          />
                        </Box>
                        <Box xcss={xcss({ minWidth: '340px' })}>
                          <Textfield
                            name="waiverReason"
                            placeholder="Engineering reason (e.g. Runbook reviewed in standup)"
                            value={waiverReason}
                            onChange={(e) => setWaiverReason(e.target.value)}
                          />
                        </Box>
                        <LoadingButton
                          appearance="primary"
                          isLoading={savingWaiver}
                          onClick={handleSaveWaiver}
                        >
                          Save Sign-Off
                        </LoadingButton>
                      </Inline>

                      <DynamicTable
                        head={waiverTableHead}
                        rows={waiverTableRows}
                        rowsPerPage={8}
                        emptyView="No manual gate overrides recorded yet."
                      />
                    </Stack>
                  </Box>
                </TabPanel>

                <TabPanel>
                  <Box xcss={xcss({ paddingTop: 'space.200', width: '100%' })}>
                    <Stack space="space.150">
                      <Heading as="h3">Exposed Rovo Agent &amp; Atlassian MCP Tools</Heading>
                      <Text>
                        ShipGate registers <Strong>ShipGate Sentinel</Strong> (rovo:agent) and{' '}
                        <Strong>ShipGate MCP</Strong> (rovo:mcp), exposing 5 deterministic release-gate tools to Rovo Studio and external coding agents:
                      </Text>
                      <Text>1. <Strong>scan-project-readiness</Strong> — Audits Jira project issues, blockers, and GO/HOLD/NO-GO score.</Text>
                      <Text>2. <Strong>audit-issue-context</Strong> — Deep-audits a single Jira ticket across 6 engineering readiness checks.</Text>
                      <Text>3. <Strong>find-spec-gaps</Strong> — Cross-checks Jira tickets against Confluence pages to flag undocumented features.</Text>
                      <Text>4. <Strong>publish-release-brief</Strong> — Auto-publishes a formatted Release Readiness Report to Confluence.</Text>
                      <Text>5. <Strong>record-gate-override</Strong> — Persists human-in-the-loop sign-offs and waivers in Forge KVS.</Text>
                    </Stack>
                  </Box>
                </TabPanel>
              </Tabs>
            </Box>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
