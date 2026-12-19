import React from 'react';
import { Screen, P, Notice } from '../../src/components/ui';
import { OnMySite } from '../../src/components/eventpartners';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';

// Events on my website: invitations from hosts to place their public events on this business's own website (website /portal/events?tab=partner).
function OnMySiteScreen() {
  const { t } = useI18n();
  const { business } = useSession();
  return (
    <Screen testID="on-my-site" edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.epMineNote}</P>
      {business ? <OnMySite key={business.id} biz={business.id} /> : <Notice>{t.noBusiness}</Notice>}
    </Screen>
  );
}

export default withMember(OnMySiteScreen, true);
