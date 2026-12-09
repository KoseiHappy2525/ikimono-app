/* 気づきの段階（0〜3）の自動の目安（指示書 1 章・P0-6）。
   あくまで判定の補助。試作の stageAuto() と同一ロジックを、研究者画面と
   書き出し（export.ts）の両方から使えるよう共通化した。 */
export function stageAuto(r: any): number | null {
  const d = (r.trials || []).filter((t: any) => t.rating);
  if (!d.length) return null;
  let st = 0;
  if (d.some((t: any) => t.rating !== 'hit') || (r.memos || []).some((m: any) => m.stamps.includes('えっ！') || m.stamps.includes('なんで？'))) st = 1;
  if (st >= 1 && r.reflect && (r.reflect.text.trim() || r.reflect.note.trim())) st = 2;
  if (st >= 2 && d.length >= 2 && d.slice(0, -1).some((t: any) => t.changes.length)) st = 3;
  return st;
}
