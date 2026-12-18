import React from 'react';
import { Linking, View } from 'react-native';
import { Card, H2, P, Button } from './ui';
import { useI18n } from '../lib/i18n';

export type PagePayload = {
  preview?: boolean;
  page: { status: string; tagline: string | null; bookingUrl: string | null } | null;
  sections: { key: string; locale: string; body: string | { text?: string }; visibility: string }[];
  testimonials: { id: string; name: string; relationship: string | null; materialConnection: string | null; body: string }[];
  projects: { id: string; title: string; summary: string; completedOn: string | null; city: string | null; client: string | null; link: string | null }[];
};

const text = (b: PagePayload['sections'][number]['body']) => (typeof b === 'string' ? b : b?.text ?? '');

/** The story page of a member business, the same parts as the website's /m page: story sections, portfolio, client testimonials and the booking link. */
export function StoryPage({ p }: { p: PagePayload }) {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  return (
    <View testID="story-page">
      {p.page?.bookingUrl?.startsWith('https://') ? <Button title={t.pgBook} onPress={() => Linking.openURL(p.page!.bookingUrl!)} testID="story-book" /> : null}
      {p.sections.filter(s => s.key !== 'story' && text(s.body).trim()).map(s => <Card key={s.key} testID="story-section">
        <H2>{tr[`pfSec_${s.key}`] ?? s.key.replace(/_/g, ' ')}</H2>
        <P testID="story-section-body">{text(s.body)}</P>
      </Card>)}
      {p.projects.length ? <Card testID="story-projects">
        <H2>{t.pgProjects}</H2>
        {p.projects.map(x => <View key={x.id} testID="story-project" style={{ marginBottom: 10 }}>
          <P style={{ fontWeight: '700' }}>{x.title}</P>
          {[x.completedOn ? String(x.completedOn).slice(0, 7) : null, x.city, x.client].filter(Boolean).length ? <P muted style={{ fontSize: 13 }}>{[x.completedOn ? String(x.completedOn).slice(0, 7) : null, x.city, x.client].filter(Boolean).join(' · ')}</P> : null}
          <P>{x.summary}</P>
          {x.link?.startsWith('https://') ? <P accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(x.link!)}>{t.pgViewProject}</P> : null}
        </View>)}
      </Card> : null}
      {p.testimonials.length ? <Card testID="story-testimonials">
        <H2>{t.pgClients}</H2>
        {p.testimonials.map(x => <View key={x.id} testID="story-testimonial" style={{ marginBottom: 10 }}>
          <P>{x.body}</P>
          <P muted style={{ fontSize: 13 }}>{`${x.name}${x.relationship ? `, ${x.relationship}` : ''}${x.materialConnection ? ` · ${x.materialConnection}` : ''}`}</P>
        </View>)}
      </Card> : null}
    </View>
  );
}
