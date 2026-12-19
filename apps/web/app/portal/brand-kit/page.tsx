import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Flash } from '@/components/portal/Kit';

// C21-0160 brand asset storage: one private brand kit per member business. People in the business see it; the owner and managers change it.
type Kit = { canEdit: boolean; tagline: string; colors: { label: string; hex: string }[]; fonts: string; voice: string; usageNotes: string; updatedAt: string | null;
  files: { id: string; title: string; filename: string; contentType: string; sizeBytes: number; uploadedBy: string | null; createdAt: string }[]; maxFiles: number };
const KIND: Record<string, string> = { 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/webp': 'WebP', 'image/svg+xml': 'SVG', 'application/pdf': 'PDF', 'application/zip': 'ZIP' };
const size = (n: number) => n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

export default async function BrandKitPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/brand-kit');
  if (!biz) return <><Title>Brand Kit</Title><div className="panel"><p className="muted">The brand kit belongs to a member business. <Link href="/join">Join THE NET</Link> to keep one.</p></div></>;
  const r = await api<Kit>(`/v1/brand-kit/${biz.id}`);
  if (!r.ok) return <><Title>Brand Kit</Title><ApiNotice error={r} /></>;
  const k = r.data; const del = sp.id ? k.files.find(f => f.id === sp.id) : undefined;
  const rows = Array.from({ length: 8 }, (_, i) => k.colors[i] ?? { label: '', hex: '' });
  return (
    <>
      <Title sub="Your logo files, colors, fonts and brand voice in one place, so everyone in your business uses the same look. Only people in your business can see it.">Brand Kit</Title>
      <Flash sp={sp} />
      <div className="panel" data-testid="brand-kit-view">
        <h2>{biz.name}</h2>
        {k.tagline ? <p><b>{k.tagline}</b></p> : null}
        {k.colors.length ? <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>{k.colors.map((c, i) => <div key={i} data-testid="brand-color" style={{ textAlign: 'center' }}>
          <div style={{ width: 56, height: 56, borderRadius: 8, background: c.hex, border: '1px solid #ccc' }} /><div className="small">{c.label}</div><div className="small muted">{c.hex}</div></div>)}</div>
          : <p className="muted">No brand colors yet.</p>}
        {k.fonts ? <p><b>Fonts:</b> {k.fonts}</p> : null}
        {k.voice ? <p><b>Brand voice:</b> {k.voice}</p> : null}
        {k.usageNotes ? <p><b>Usage notes:</b> {k.usageNotes}</p> : null}
        {k.updatedAt ? <p className="small muted">Last changed {dateParts(k.updatedAt).full}.</p> : null}
      </div>

      <div className="panel" data-testid="brand-files">
        <h2>Brand files ({k.files.length} of {k.maxFiles})</h2>
        {del && k.canEdit ? <div className="flash bad" role="alert" data-testid="brand-delete-confirm"><p>Delete {del.title}? This cannot be undone.</p>
          <div className="btns"><Act path={`/v1/brand-kit/${biz.id}/files/${del.id}`} method="DELETE" back="/portal/brand-kit" inline><Btn>Yes, delete it</Btn></Act>
            <Link className="btn btn-quiet" href="/portal/brand-kit">Keep it</Link></div></div> : null}
        {k.files.length ? k.files.map(f => <div key={f.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #eee', padding: '6px 0' }} data-testid="brand-file">
          <span><b>{f.title}</b> <span className="small muted">{KIND[f.contentType] ?? f.contentType}, {size(f.sizeBytes)}, added {dateParts(f.createdAt).full}{f.uploadedBy ? ` by ${f.uploadedBy}` : ''}</span></span>
          <span className="btns"><a className="btn btn-line" href={`/api/brand-kit/${biz.id}/${f.id}`}>Download</a>
            {k.canEdit ? <Link className="btn btn-quiet" href={`/portal/brand-kit?id=${f.id}`}>Delete</Link> : null}</span></div>)
          : <p className="muted" data-testid="brand-empty">No logo yet. Upload your logo so your posts, card and page use it.</p>}
        {k.canEdit ? k.files.length < k.maxFiles ? <form action="/api/brand-kit/upload" method="post" encType="multipart/form-data" style={{ marginTop: 10 }}>
          <input type="hidden" name="businessId" value={biz.id} />
          <input name="title" placeholder="Title (the file name if left blank)" aria-label="File title" maxLength={200} />
          <input type="file" name="file" aria-label="Brand file" accept=".png,.jpg,.jpeg,.gif,.webp,.svg,.pdf,.zip" required />
          <button className="btn btn-line">Add file</button>
          <p className="small muted">PNG, JPEG, GIF, WebP, SVG, PDF or ZIP, up to 5 MB each.</p></form>
          : <p className="small muted">The brand kit holds {k.maxFiles} files. Delete one to add another.</p> : null}
      </div>

      {k.canEdit ? <form action="/api/brand-kit/save" method="post" className="panel" data-testid="brand-kit-form">
        <h2>Edit the brand kit</h2><input type="hidden" name="businessId" value={biz.id} />
        <label className="fld"><span>Tagline</span><input name="tagline" maxLength={160} defaultValue={k.tagline} /></label>
        <p className="small muted">Colors: up to 8, written as #RRGGBB. Leave a row empty to skip it.</p>
        <div className="grid g2">{rows.map((c, i) => <div key={i} className="row" style={{ gap: 8 }}>
          <input name={`label${i}`} aria-label={`Color ${i + 1} name`} placeholder={`Color ${i + 1}`} maxLength={40} defaultValue={c.label} />
          <input name={`hex${i}`} aria-label={`Color ${i + 1} code`} placeholder="#RRGGBB" pattern="#?[0-9a-fA-F]{6}" title="Write the color as # and six letters or numbers, such as #1F6F50" maxLength={7} defaultValue={c.hex} /></div>)}</div>
        <label className="fld"><span>Fonts</span><input name="fonts" maxLength={200} defaultValue={k.fonts} /></label>
        <label className="fld"><span>Brand voice</span><textarea name="voice" maxLength={1000} rows={3} defaultValue={k.voice} /></label>
        <label className="fld"><span>Usage notes</span><textarea name="usageNotes" maxLength={1000} rows={3} defaultValue={k.usageNotes} /></label>
        <button className="btn">Save brand kit</button></form>
        : <div className="panel"><p className="muted">The owner or a manager of your business changes the brand kit.</p></div>}
    </>
  );
}
