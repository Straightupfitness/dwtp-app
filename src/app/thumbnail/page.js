'use client';
import { useState } from 'react';

export default function ThumbnailPage() {
  const [f, setF] = useState({ key: '', title: '', date: '', scene: '', strike: false });
  const [img, setImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function go(e) {
    e.preventDefault(); setBusy(true); setErr(''); setImg(null);
    const r = await fetch('/api/thumbnail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-thumbnail-key': f.key },
      body: JSON.stringify({ title: f.title, date: f.date, scene: f.scene, strike: f.strike }),
    });
    if (!r.ok) setErr(await r.text()); else setImg(URL.createObjectURL(await r.blob()));
    setBusy(false);
  }
  const box = { display: 'block', width: '100%', margin: '6px 0 14px', padding: 8, font: 'inherit' };
  return (
    <main style={{ maxWidth: 760, margin: '30px auto', padding: 16, fontFamily: 'system-ui' }}>
      <h1>Real Talk Tuesday thumbnail</h1>
      <form onSubmit={go}>
        <label>Password<input style={box} type="password" value={f.key} onChange={set('key')} /></label>
        <label>Title (use a new line for line 2, *12* for an orange number)
          <textarea style={box} rows={2} value={f.title} onChange={set('title')} placeholder={'NOT YOUR\nDISCIPLINE'} /></label>
        <label>Date<input style={box} value={f.date} onChange={set('date')} placeholder="12/8/26" /></label>
        <label>Scene (what the picture shows)
          <textarea style={box} rows={5} value={f.scene} onChange={set('scene')}
            placeholder="THE WOMAN: the same brunette woman in her late 40s, cozy cardigan, sitting on the edge of her bed at dawn... DETAILS: ... FEELING: ..." /></label>
        <label><input type="checkbox" checked={f.strike} onChange={set('strike')} /> Red X over the title</label>
        <button disabled={busy} style={{ display: 'block', marginTop: 14, padding: '10px 18px' }}>{busy ? 'Generating…' : 'Generate thumbnail'}</button>
      </form>
      {err && <p style={{ color: 'crimson' }}>{err}</p>}
      {img && (<><img src={img} alt="thumbnail" style={{ width: '100%', marginTop: 20 }} />
        <p><a href={img} download={`RTT_${f.date.replace(/\//g, '-')}.png`}>Download PNG</a></p></>)}
    </main>
  );
}
