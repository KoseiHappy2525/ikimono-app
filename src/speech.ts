/* 読み上げ（P0-3）: Web Speech API（speechSynthesis）。
   録音画面の質問を ja-JP・少しゆっくりで読み上げる。使えない環境ではボタンを隠す（main.ts 側で判定）。
   iOS Safari では最初の発話がユーザー操作（タップ）起点である必要があるため、
   読み上げはボタン押下／画面遷移のタップ処理内から呼ぶ。システム音声なのでオフラインでも動く想定。 */

export function ttsSupported(): boolean {
  return typeof window !== 'undefined'
    && 'speechSynthesis' in window
    && typeof SpeechSynthesisUtterance !== 'undefined';
}

let jaVoice: SpeechSynthesisVoice | null = null;

function pickJaVoice(): SpeechSynthesisVoice | null {
  if (!ttsSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || !voices.length) return null;
  return voices.find(v => /ja[-_]?JP/i.test(v.lang))
    || voices.find(v => (v.lang || '').toLowerCase().startsWith('ja'))
    || null;
}

// 音声一覧は非同期で読み込まれることがある（特に初回）。変化時に拾い直す。
if (ttsSupported()) {
  const refresh = () => { jaVoice = pickJaVoice(); };
  refresh();
  try {
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
  } catch (e) {
    (window.speechSynthesis as any).onvoiceschanged = refresh;
  }
}

export function speak(text: string, opts?: { rate?: number }): void {
  if (!ttsSupported() || !text) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel(); // 直前の読み上げを止めてから
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP';
    u.rate = opts && opts.rate != null ? opts.rate : 0.9; // 少しゆっくり
    const v = jaVoice || pickJaVoice();
    if (v) u.voice = v;
    synth.speak(u);
  } catch (e) { /* noop */ }
}

export function cancelSpeech(): void {
  if (!ttsSupported()) return;
  try { window.speechSynthesis.cancel(); } catch (e) { /* noop */ }
}
