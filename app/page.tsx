'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { TopNav } from '@/components/TopNav';
import { CompanionEntry } from '@/components/CompanionEntry';

/** Home (brief: Screens → 1. Home). Host names the episode and opens the studio. */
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
      <main style={{ maxWidth: 620, margin: '0 auto', padding: '64px 24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <CompanionEntry />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="section-title" style={{ color: 'var(--accent-text)' }}>Podcast Studio</span>
          <h1 style={{ fontSize: 40, lineHeight: 1.1 }}>Start a new episode</h1>
          <p className="muted" style={{ margin: 0, fontSize: 15 }}>Record 3-person video & audio, run party games, and drop live sound effects.</p>
        </div>

        <div className="panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label className="field">Episode title
            <input className="input" autoFocus placeholder="e.g. Episode 5 — Fast Money & Blind Ranking" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && open()} />
          </label>
          <button className="btn btn-primary" style={{ minHeight: 50, fontSize: 16 }} onClick={() => open()}>Open the studio</button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 13 }}>Want to test games solo?</span>
          <button className="btn" style={{ minHeight: 36, fontSize: 13 }} onClick={() => open('test')}>3-Player test room</button>
          <button className="btn" style={{ minHeight: 36, fontSize: 13 }} onClick={() => open('test 2')}>2-Player test room</button>
        </div>
      </main>
    </div>
  );
}
