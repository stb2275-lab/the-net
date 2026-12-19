import React from 'react';
import { router } from 'expo-router';
import { Screen, P, ListItem, LoadState, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';

import type { AgentList } from '../../src/lib/types';
import { AiPermission } from '../../src/components/aipermission';
import { withMember } from '../../src/components/membergate';

// The AI assistants the network offers. They stay off until an administrator approves the AI provider; the app says so plainly.
function Agents() {
  const { t } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<AgentList>('/v1/agents'), []);
  const ready = !!data && data.provider.enabled && data.provider.keyConfigured;
  return (
    <Screen testID="agents" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !ready ? <Notice testID="agents-off">{t.agentsOff}</Notice> : null}
      {data ? <AiPermission /> : null}
      {data?.agents.map(a => <ListItem key={a.key} testID="agent-row" title={a.name} subtitle={a.enabled ? a.role : t.agentTurnedOff} note={(t as unknown as Record<string, string>)[`agAsk_${a.key}`]} noteTestID="agent-ask" onPress={() => router.push(`/business/agent/${a.key}`)} />)}
      {data ? <P muted style={{ fontSize: 13, marginTop: 12 }}>{t.agentDraft}</P> : null}
    </Screen>
  );
}

export default withMember(Agents, false);
