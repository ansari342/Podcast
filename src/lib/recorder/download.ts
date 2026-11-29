'use client';
/**
 * Joins a track's chunks into one file without holding it all in memory (L2). In Chrome/Edge it asks where to save
 * and streams each chunk straight to disk, so an hour of 1080p (several GB) downloads safely. Elsewhere it falls back
 * to an in-memory file (fine for shorter episodes).
 * WAV chunks each carry a 44-byte header: we write one header for the whole file, then each chunk's samples.
 *
 * The save dialog is opened FIRST, before any network request: Chrome only allows it while the click is still
 * "fresh" (a few seconds), so waiting on the chunk list first — or opening a second dialog after a long download —
 * made it throw and the whole download failed.
 */
type Picker = (o: { suggestedName: string; types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
export type ChunkList = { urls: string[]; sizes: number[] };

function wavHeader(dataBytes: number, rate = 48000, bits = 24, ch = 1) {
  const h = new DataView(new ArrayBuffer(44)); const w = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); h.setUint32(4, 36 + dataBytes, true); w(8, 'WAVE'); w(12, 'fmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true);
  h.setUint16(22, ch, true); h.setUint32(24, rate, true); h.setUint32(28, (rate * ch * bits) / 8, true); h.setUint16(32, (ch * bits) / 8, true); h.setUint16(34, bits, true);
  w(36, 'data'); h.setUint32(40, dataBytes, true); return new Uint8Array(h.buffer);
}

/** Returns false if the person cancelled, otherwise how many chunks couldn't be fetched (0 = perfect). */
export async function downloadJoined(list: () => Promise<ChunkList>, name: string, ext: string, onProgress: (pct: number) => void): Promise<false | number> {
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let out: FileSystemWritableFileStream | null = null;
  if (picker) {
    try {
      const handle = await picker({ suggestedName: `${name}.${ext}`, types: [{ description: ext.toUpperCase(), accept: { [mimeOf(ext)]: [`.${ext}`] } }] });
      out = await handle.createWritable();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
      out = null; // dialog not allowed here (e.g. SecurityError) → fall back to an in-memory file below
    }
  }
  return writeJoined(out, await list(), name, ext, onProgress);
}

type DirPicker = (o?: { mode?: 'readwrite'; id?: string }) => Promise<FileSystemDirectoryHandle>;
/**
 * One click for a track recorded in several parts (someone rejoined or reloaded). Each part is its own recording, so
 * it saves as its own playable file. In Chrome/Edge you pick a folder ONCE and every part streams into it; elsewhere
 * each part downloads normally (the browser may ask once to allow several downloads).
 */
export async function downloadParts(parts: { id: string }[], list: (id: string) => Promise<ChunkList>, name: string, ext: string, onProgress: (label: string) => void): Promise<false | number> {
  const dirPicker = (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker;
  let dir: FileSystemDirectoryHandle | null = null;
  if (dirPicker) {
    try { dir = await dirPicker({ mode: 'readwrite', id: 'library' }); }
    catch (e) { if ((e as Error).name === 'AbortError') return false; dir = null; }
  }
  let missing = 0;
  for (let i = 0; i < parts.length; i++) {
    const file = `${name} (part ${i + 1})`;
    const out = dir ? await (await dir.getFileHandle(`${file}.${ext}`, { create: true })).createWritable() : null;
    missing += await writeJoined(out, await list(parts[i].id), file, ext, (pct) => onProgress(`Part ${i + 1}/${parts.length}: ${pct}%`));
  }
  return missing;
}

export type EpisodeFile =
  | { kind: 'track'; name: string; ext: string; parts: string[]; list: (part: string) => Promise<ChunkList> }
  | { kind: 'text'; name: string; text: string; type: string };
/**
 * "Download all" for an episode: pick a folder ONCE, then every track (each part as its own file) and the marker files
 * stream into a subfolder named after the episode. Without folder access (Safari/Firefox) each file downloads normally.
 * One bad file doesn't stop the rest; returns how many files failed and how many chunks were unreadable.
 */
export async function downloadEpisode(folder: string, files: EpisodeFile[], onProgress: (label: string) => void): Promise<false | { failed: string[]; missing: number }> {
  const dirPicker = (window as unknown as { showDirectoryPicker?: DirPicker }).showDirectoryPicker;
  let dir: FileSystemDirectoryHandle | null = null;
  if (dirPicker) {
    try { const root = await dirPicker({ mode: 'readwrite', id: 'library' }); dir = await root.getDirectoryHandle(folder, { create: true }); }
    catch (e) { if ((e as Error).name === 'AbortError') return false; dir = null; }
  }
  const failed: string[] = []; let missing = 0;
  const open = async (file: string) => (dir ? (await dir.getFileHandle(file, { create: true })).createWritable() : null);
  for (let k = 0; k < files.length; k++) {
    const f = files[k]; const step = `File ${k + 1}/${files.length}`;
    try {
      if (f.kind === 'text') {
        const out = await open(f.name);
        if (out) { await out.write(new Blob([f.text], { type: f.type })); await out.close(); }
        else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([f.text], { type: f.type })); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30_000); }
        continue;
      }
      for (let i = 0; i < f.parts.length; i++) {
        const file = f.parts.length > 1 ? `${f.name} (part ${i + 1})` : f.name;
        const out = await open(`${file}.${f.ext}`);
        missing += await writeJoined(out, await f.list(f.parts[i]), file, f.ext, (pct) => onProgress(`${step}${f.parts.length > 1 ? `, part ${i + 1}` : ''}: ${pct}%`));
      }
    } catch (e) { console.error('Download all: failed', f.name, e); failed.push(f.name); }
  }
  return { failed, missing };
}

const mimeOf = (ext: string) => (ext === 'wav' ? 'audio/wav' : ext === 'mp4' ? 'video/mp4' : 'video/webm');

/** Streams one part's chunks to `out` (or builds an in-memory file when there's no writable). Returns unreadable-chunk count. */
async function writeJoined(out: FileSystemWritableFileStream | null, { urls, sizes }: ChunkList, name: string, ext: string, onProgress: (pct: number) => void): Promise<number> {
  const isWav = ext === 'wav';
  // WAV needs the total length up front; the server lists each chunk's size.
  const wavData = isWav ? sizes.reduce((a, n) => a + Math.max(0, n - 44), 0) : 0;
  let missing = 0;
  // A chunk that can't be fetched is skipped (video) or replaced with silence (WAV, keeps sync) instead of failing the whole file.
  const chunk = async (i: number): Promise<Uint8Array<ArrayBuffer>> => {
    try { const buf = new Uint8Array(await (await fetchRetry(urls[i])).arrayBuffer()) as Uint8Array<ArrayBuffer>; return isWav ? buf.subarray(44) : buf; }
    catch { missing++; return isWav ? new Uint8Array(Math.max(0, sizes[i] - 44)) : new Uint8Array(0); }
  };
  if (out) {
    try {
      if (isWav) await out.write(wavHeader(wavData));
      for (let i = 0; i < urls.length; i++) { onProgress(Math.round((i / urls.length) * 100)); await out.write(await chunk(i)); }
      await out.close(); return missing;
    } catch (e) { await out.abort().catch(() => {}); throw e; }
  }
  const blobParts: BlobPart[] = isWav ? [wavHeader(wavData)] : [];
  for (let i = 0; i < urls.length; i++) { onProgress(Math.round((i / urls.length) * 100)); blobParts.push(await chunk(i)); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(blobParts, { type: mimeOf(ext) })); a.download = `${name}.${ext}`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000); return missing;
}

async function fetchRetry(url: string, tries = 3): Promise<Response> {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (r.ok) return r; if (i >= tries - 1) throw new Error(`HTTP ${r.status}`); }
    catch (e) { if (i >= tries - 1) throw e; }
    await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
  }
}
