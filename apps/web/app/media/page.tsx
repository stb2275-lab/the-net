import { Empty, PageHead } from '@/components/Bits';

export const metadata = { title: 'Media' };

export default function Media() {
  return (
    <>
      <PageHead eyebrow="Media" title="Member clips and shows" lede="The newest member clips first. Every clip is hosted on a playback service and embedded here." />
      <section className="section tight">
        <div className="wrap">
          <Empty title="Member clips are published here">Clips appear once members record their stories and the video hosting service is approved.</Empty>
          <div className="panel" style={{ marginTop: 28 }}>
            <h2>Participating shows</h2>
            <div className="row"><b>Beyond Potential Podcast</b><span className="tag">Host partner</span></div>
            <div className="row"><b>Joseph Jones Podcast</b><span className="tag">Host partner</span></div>
            <div className="row"><span>Member shows in the guest swap rotation</span><span className="small muted">Hosts decide their own guests</span></div>
          </div>
        </div>
      </section>
    </>
  );
}
