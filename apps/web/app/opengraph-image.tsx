import { ImageResponse } from 'next/og';

// RR-125 (S25-0206): the sharing picture used when a THE NET page is posted on social media or in a message.
export const alt = 'THE NET, the Dallas–Fort Worth business network ecosystem';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '80px 96px', background: '#04140f', color: '#fbf8f2' }}>
        <div style={{ display: 'flex', fontSize: 26, letterSpacing: 8, color: '#d8bd8a', textTransform: 'uppercase' }}>Dallas–Fort Worth</div>
        <div style={{ display: 'flex', fontSize: 150, fontWeight: 600, marginTop: 18, letterSpacing: 4 }}>THE NET</div>
        <div style={{ display: 'flex', width: 160, height: 4, background: '#c9a96e', marginTop: 26 }} />
        <div style={{ display: 'flex', fontSize: 40, marginTop: 34, color: '#ece4d4', maxWidth: 900 }}>The business network ecosystem where members place each other in front of their audiences.</div>
      </div>
    ),
    size,
  );
}
