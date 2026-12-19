import React from 'react';
import { Card, H2, P } from './ui';
import { useI18n } from '../lib/i18n';

// Website RR-93: the plain explanation of a share and the ranking, shown on the public Share Scoreboard and on the member's Shares screen.
export function ShareExplained() {
  const { t } = useI18n();
  return (
    <Card testID="scoreboard-explained">
      <H2>{t.sbExplainedTitle}</H2>
      <P style={{ fontSize: 14, marginBottom: 6 }}>{t.sbExplained1}</P>
      <P style={{ fontSize: 14, marginBottom: 6 }}>{t.sbExplained2}</P>
      <P style={{ fontSize: 14 }}>{t.sbExplained3}</P>
    </Card>
  );
}
