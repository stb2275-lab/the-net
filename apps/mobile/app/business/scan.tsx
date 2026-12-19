import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Screen, P, Button, Notice, Field } from '../../src/components/ui';
import { useI18n } from '../../src/lib/i18n';
import { parseLink, routeFor } from '../../src/lib/links';
import { EXTRA_LINK_HOSTS } from '../../src/lib/config';
import { withMember } from '../../src/components/membergate';

// QR scanning: business cards, event pages, member pages and posts printed as THE NET codes open in the app.
function Scan() {
  const { t } = useI18n();
  const [perm, request] = useCameraPermissions();
  const [err, setErr] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const handled = useRef(false);
  const open = (raw: string) => {
    const target = parseLink(raw, EXTRA_LINK_HOSTS);
    if (!target) { setErr(t.notTheNetCode); handled.current = false; return; }
    handled.current = true;
    router.replace(routeFor(target) as never);
  };
  return (
    <Screen testID="scan" edges={['bottom']}>
      <P>{t.scanHint}</P>
      {err ? <Notice tone="error" testID="scan-error">{err}</Notice> : null}
      {!perm ? null : perm.granted ? (
        <View style={{ height: 360, borderRadius: 14, overflow: 'hidden', marginBottom: 16 }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => { if (!handled.current) { handled.current = true; open(data); } }} />
        </View>
      ) : <>
        {perm.canAskAgain ? <Button title={t.turnOn} onPress={request} testID="camera-allow" /> : <Notice>{t.cameraDenied}</Notice>}
      </>}
      <Field label={t.cardLink} value={typed} onChangeText={setTyped} autoCapitalize="none" autoCorrect={false} testID="scan-link" />
      <Button kind="line" title={t.open} disabled={!typed.trim()} onPress={() => open(typed)} testID="scan-open" />
    </Screen>
  );
}

export default withMember(Scan, false);
