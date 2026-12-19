import React, { useEffect, useState } from 'react';
import { Image, Share } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, H1, P, Card, Button, LoadState, Notice } from '../../src/components/ui';
import { api, authHeaders, url } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { CardSettings, type CardData } from '../../src/components/cardsettings';
import { withMember } from '../../src/components/membergate';

type Mine = { card: (CardData & { token: string; link: string; active: boolean; scans: number; preview: { member: { business: string; personName: string | null; personTitle: string | null } } }) | null; listed: boolean };

function MyCard() {
  const { t } = useI18n();
  const { business, me } = useSession();
  const role = me?.businesses.find(x => x.id === business?.id)?.role;
  const manage = role === 'owner' || role === 'manager';
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  useEffect(() => { authHeaders().then(setHeaders); }, []);
  const { data, error, loading, reload } = useLoad(() => api<Mine>(`/v1/cards/mine?businessId=${business!.id}`), [business?.id], 'card-' + business?.id);
  const c = data?.card;
  return (
    <Screen testID="my-card" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <PageIntro k="card" />
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !c ? <Notice testID="card-not-set">{t.cardNotSet}</Notice> : null}
      {c ? <>
        <H1>{c.preview.member.business}</H1>
        {c.preview.member.personName ? <P>{c.preview.member.personName}{c.preview.member.personTitle ? ` · ${c.preview.member.personTitle}` : ''}</P> : null}
        <Card style={{ alignItems: 'center' }}>
          {headers ? <Image testID="card-qr" accessibilityRole="image" accessibilityLabel={t.businessCard} source={{ uri: url(`/v1/cards/mine/qr.png?businessId=${business!.id}`), headers }} style={{ width: 240, height: 240 }} /> : null}
          <P muted style={{ marginTop: 8 }}>{c.scans} {t.scans}</P>
        </Card>
        <P muted selectable>{c.link}</P>
        <Button title={t.share} onPress={() => Share.share({ message: c.link, url: c.link })} testID="card-share" />
      </> : null}
      {data ? manage ? <CardSettings key={business!.id} biz={business!.id} c={c ?? null} onSaved={reload} /> : <P muted testID="card-owner-only">{t.cdsOwnerOnly}</P> : null}
    </Screen>
  );
}

export default withMember(MyCard, true);
