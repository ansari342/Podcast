'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { TopNav } from '@/components/TopNav';
import { CompanionEntry } from '@/components/CompanionEntry';

/** Home: minimal, calm studio launcher. */
export default function Home() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const open = (overrideTitle?: string) => {
    const id = Math.random().toString(36).slice(2, 9);
    const t = (overrideTitle ?? title).trim() || 'New episode';
    router.push(`/studio/${id}?title=${encodeURIComponent(t)}`);
  };
  return (
    <div className="app-shell">
      <TopNav current="record" />
      <main style={{ maxWidth: 460, margin: '0 auto', padding: '112px 24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <CompanionEntry />
        <h1 style={{ fontSize: 34, fontWeight: 600 }}>New episode</h1>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label className="field">
            <span className="sr-only">Episode title</span>
            <input className="input" autoFocus placeholder="Episode title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && open()} style={{ minHeight: 48 }} />
          </label>
          <button className="btn btn-primary" style={{ minHeight: 48, fontSize: 15 }} onClick={() => open()}>Open studio</button>
        </div>
        <div style={{ display: 'flex', gap: 16, fontSize: 13, color: 'var(--muted)' }}>
          <button className="btn-ghost" style={{ border: 0, padding: 0, cursor: 'pointer', fontSize: 13 }} onClick={() => open('test')}>Test 3 players</button>
          <button className="btn-ghost" style={{ border: 0, padding: 0, cursor: 'pointer', fontSize: 13 }} onClick={() => open('test 2')}>Test 2 players</button>
        </div>
      </main>
    </div>
  );
}
