import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H1, Field, Button, Notice } from '../../../src/components/ui';
import { api, ApiError } from '../../../src/lib/api';
import { useI18n } from '../../../src/lib/i18n';
import { errorText } from '../../../src/lib/errors';
import { withMember } from '../../../src/components/membergate';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Appeal a moderation decision (POST /v1/moderation/appeals), the same as the website's /portal/appeal/<action id>, which moderation notices link to.
function AppealScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useI18n();
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null); setBusy(true);
    try { await api('/v1/moderation/appeals', { body: { actionId: id, statement: statement.trim() } }); setDone(t.apFiled); }
    catch (e) { if (e instanceof ApiError && e.status === 409) setDone(t.apAlready); else setErr(errorText(e, t)); }
    finally { setBusy(false); }
  };
  if (!id || !UUID.test(id)) return <Screen testID="appeal" edges={['bottom']}><Notice tone="error">{t.notFound}</Notice></Screen>;
  return (
    <Screen testID="appeal" edges={['bottom']}>
      <H1>{t.apTitle}</H1>
      <P muted>{t.apNote}</P>
      {done ? <>
        <Notice tone="ok" testID="appeal-done">{done}</Notice>
        <Button kind="line" title={t.apBack} onPress={() => router.replace('/business/notifications')} testID="appeal-back" />
      </> : <>
        {err ? <Notice tone="error" testID="appeal-error">{err}</Notice> : null}
        <Field label={t.apStatement} value={statement} onChangeText={setStatement} multiline maxLength={3000} testID="appeal-statement" />
        <Button title={t.apSend} busy={busy} disabled={statement.trim().length < 10} onPress={send} testID="appeal-send" />
      </>}
    </Screen>
  );
}

export default withMember(AppealScreen, false, true);
