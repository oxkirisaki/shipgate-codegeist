import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  Heading,
  Inline,
  LoadingButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Tag,
  TagGroup,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const panelStyles = xcss({
  padding: 'space.150',
});

const checkRowStyles = xcss({
  backgroundColor: 'elevation.surface.sunken',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.100',
  padding: 'space.150',
});

function gateAppearance(status) {
  if (status === 'GO' || status === 'APPROVED') return 'success';
  if (status === 'HOLD' || status === 'WAIVED') return 'moved';
  return 'removed';
}

function flagColor(flag) {
  if (flag === 'BLOCKED' || flag === 'SPEC_DRIFT' || flag === 'MANUAL_HOLD') return 'red';
  return 'yellow';
}

const IssuePanelApp = () => {
  const [loading, setLoading] = useState(true);
  const [audit, setAudit] = useState(null);
  const [error, setError] = useState(null);
  const [postingComment, setPostingComment] = useState(false);
  const [savingDecision, setSavingDecision] = useState(false);
  const [notice, setNotice] = useState(null);
  const [reason, setReason] = useState('');

  const loadAudit = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getIssueAudit');
      setAudit(data);
    } catch (err) {
      setError(err?.message || 'Unable to evaluate issue readiness.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAudit();
  }, []);

  const handlePostComment = async () => {
    setPostingComment(true);
    setNotice(null);
    setError(null);
    try {
      const res = await invoke('postChecklistComment');
      setNotice(`Posted ShipGate v3 checklist comment to ${res.issueKey} (Score ${res.score}/100).`);
    } catch (err) {
      setError(err?.message || 'Failed to post readiness comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDecision = async (decision) => {
    setSavingDecision(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await invoke('setIssueGateDecision', {
        decision,
        reason: reason.trim() || `Marked ${decision} via ShipGate Issue Panel`,
      });
      setAudit(updated);
      setReason('');
      setNotice(`Saved ${decision} sign-off for ${updated.key} in Forge KVS.`);
    } catch (err) {
      setError(err?.message || 'Failed to save gate decision.');
    } finally {
      setSavingDecision(false);
    }
  };

  if (loading) {
    return (
      <Box xcss={panelStyles}>
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Evaluating ShipGate context &amp; Confluence spec drift...</Text>
        </Inline>
      </Box>
    );
  }

  if (error && !audit) {
    return (
      <Box xcss={panelStyles}>
        <SectionMessage title="ShipGate Error" appearance="error">
          <Text>{error}</Text>
        </SectionMessage>
      </Box>
    );
  }

  return (
    <Box xcss={panelStyles}>
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h3">{`Readiness Score: ${audit.score}/100`}</Heading>
            <Lozenge appearance={gateAppearance(audit.gateStatus)}>{audit.gateStatus}</Lozenge>
          </Inline>
          <Button appearance="subtle" onClick={loadAudit}>
            Refresh
          </Button>
        </Inline>

        <ProgressBar value={audit.score / 100} />

        {audit.riskFlags.length > 0 && (
          <TagGroup>
            {audit.riskFlags.map((flag) => (
              <Tag key={flag} text={flag} color={flagColor(flag)} />
            ))}
          </TagGroup>
        )}

        {audit.driftFindings?.length > 0 && (
          <SectionMessage
            title={`Confluence Spec Drift Detected (${audit.driftFindings.length})`}
            appearance="warning"
          >
            <Stack space="space.050">
              {audit.driftFindings.map((d, idx) => (
                <Text key={`${d.type}-${idx}`}>
                  <Strong>{`[${d.severity}] `}</Strong>
                  {d.detail}
                </Text>
              ))}
            </Stack>
          </SectionMessage>
        )}

        {audit.specLinks?.length > 0 && (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Strong>Linked Specs:</Strong>
            <TagGroup>
              {audit.specLinks.slice(0, 3).map((s, idx) => (
                <Tag key={`${s.title}-${idx}`} text={s.title} color="blue" />
              ))}
            </TagGroup>
          </Inline>
        )}

        {audit.waiver && (
          <SectionMessage
            title={`Active Human Override: ${audit.waiver.decision}`}
            appearance={audit.waiver.decision === 'HOLD' ? 'error' : 'information'}
          >
            <Text>{`${audit.waiver.reason} (${audit.waiver.actor})`}</Text>
          </SectionMessage>
        )}

        {notice && (
          <SectionMessage appearance="success">
            <Text>{notice}</Text>
          </SectionMessage>
        )}

        {error && (
          <SectionMessage appearance="error">
            <Text>{error}</Text>
          </SectionMessage>
        )}

        <Stack space="space.100">
          {audit.checks.map((check) => (
            <Box key={check.id} xcss={checkRowStyles}>
              <Inline spread="space-between" alignBlock="center">
                <Stack space="space.025">
                  <Strong>{check.label}</Strong>
                  <Text>{check.detail}</Text>
                </Stack>
                <Lozenge appearance={check.passed ? 'success' : 'moved'}>
                  {`${check.score}/${check.max}`}
                </Lozenge>
              </Inline>
            </Box>
          ))}
        </Stack>

        <Stack space="space.100">
          <Textfield
            name="overrideReason"
            placeholder="Optional sign-off or hold note..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Inline spread="space-between" alignBlock="center" shouldWrap>
            <ButtonGroup>
              <LoadingButton
                appearance="primary"
                isLoading={savingDecision}
                onClick={() => handleDecision('APPROVED')}
              >
                Approve Gate
              </LoadingButton>
              <Button appearance="warning" onClick={() => handleDecision('HOLD')}>
                Place HOLD
              </Button>
            </ButtonGroup>
            <LoadingButton
              appearance="default"
              isLoading={postingComment}
              onClick={handlePostComment}
            >
              Post Checklist Comment
            </LoadingButton>
          </Inline>
        </Stack>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <IssuePanelApp />
  </React.StrictMode>
);
