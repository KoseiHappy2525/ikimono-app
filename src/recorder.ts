/* 録音層（P0-2）。getUserMedia + MediaRecorder。
   Safari/iOS では audio/mp4(m4a) になる前提で、MediaRecorder.isTypeSupported で選ぶ。
   HTTPS または localhost（secure context）でのみマイクが使える点に注意（配信は HTTPS 必須）。 */

// Safari/iOS を最優先。次に Chrome/Firefox 系。
const MIME_CANDIDATES = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined'
    && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
}

export function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of MIME_CANDIDATES) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* noop */ }
  }
  return ''; // ブラウザ既定にまかせる
}

export function fileExt(mime: string): string {
  if (mime.includes('mp4')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('ogg')) return 'ogg';
  return 'bin';
}

export interface RecResult { blob: Blob; mime: string; durationMs: number; }

export class Recorder {
  private mr: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private startAt = 0;
  private mime = '';

  get active(): boolean { return !!this.mr && this.mr.state === 'recording'; }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.mime = pickMime();
    this.chunks = [];
    const opts: MediaRecorderOptions = this.mime ? { mimeType: this.mime } : {};
    this.mr = new MediaRecorder(this.stream, opts);
    this.mr.ondataavailable = (e: BlobEvent) => { if (e.data && e.data.size > 0) this.chunks.push(e.data); };
    this.startAt = Date.now();
    this.mr.start();
  }

  stop(): Promise<RecResult> {
    return new Promise((resolve) => {
      const mr = this.mr;
      if (!mr) {
        resolve({ blob: new Blob([]), mime: this.mime, durationMs: 0 });
        return;
      }
      const finish = () => {
        const mime = this.mime || mr.mimeType || 'audio/webm';
        const blob = new Blob(this.chunks, { type: mime });
        const durationMs = Date.now() - this.startAt;
        this.cleanup();
        resolve({ blob, mime, durationMs });
      };
      mr.onstop = finish;
      try { mr.stop(); } catch (e) { finish(); }
    });
  }

  /* マイクを即座に解放する（録音を破棄して中断。おしまい等の離脱時に使う）。 */
  abort(): void { this.cleanup(); }

  private cleanup(): void {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.mr = null;
    this.chunks = [];
  }
}

/* 研究者が準備のときにマイク許可を済ませておくための確認（指示書 P0-2）。
   許可ダイアログを出して、すぐにトラックを止める。 */
export async function checkMic(): Promise<'ok' | 'denied' | 'error'> {
  if (!recordingSupported()) return 'error';
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach(t => t.stop());
    return 'ok';
  } catch (e: any) {
    const name = e && (e.name || '');
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    return 'error';
  }
}
