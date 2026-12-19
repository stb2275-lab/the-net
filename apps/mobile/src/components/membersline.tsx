import React from 'react';
import { View } from 'react-native';
import { P, Button } from './ui';
import { useI18n } from '../lib/i18n';

// Website RR-168 (audit N-06): one shared line on the Members screens so a member can tell the five apart.
export function MembersLine() {
  const { t } = useI18n();
  return <P muted style={{ fontSize: 13, marginBottom: 10 }} testID="members-line">{t.membersLine}</P>;
}

// Website RR-168 (audit F-18): how points work, with the points each level needs from the same level table as the Classroom.
export function PointsLine({ levels, onRules }: { levels: { level: number; minPoints: number }[]; onRules: () => void }) {
  const { t } = useI18n();
  const lv = levels.filter(l => l.level > 1).map(l => t.ptLevelAt.replace('{level}', String(l.level)).replace('{points}', String(l.minPoints))).join(', ');
  return (
    <View style={{ marginBottom: 10 }} testID="points-line">
      <P style={{ fontSize: 13 }}>{`${t.ptHow} ${t.ptEarn}${lv ? ` ${t.ptLevels.replace('{levels}', lv)}` : ''}`}</P>
      <Button small kind="line" title={t.ptRules} onPress={onRules} testID="points-rules" />
    </View>
  );
}
