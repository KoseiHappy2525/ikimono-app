/* 記録の書き出し（P0-5）。全記録を 1 つの ZIP にまとめる。
   中身（指示書 5 章）:
     - runs.csv  : 1 run = 1 行（試作 copy('csv') と同じ列 ＋ 録音ファイル名）
     - trials.csv: 1 回 = 1 行（回番号・回転・スタート・ふさいだ出口・個体・観察秒・結果ボタン・評価・次に変えたこと）
     - all.json  : 描いた線・メモ・イベントログを含む全データ（localStorage の store そのまま）
     - audio/<参加者ID>_<runId>_<連番>.<ext> : IndexedDB に保存した録音本体
   iPad ではダウンロードが扱いにくいので、呼び出し側で navigator.share に渡す（main.ts）。 */

import JSZip from 'jszip';
import { getAllAudio, type AudioRecord } from './db';
import { fileExt } from './recorder';
import { stageAuto } from './stage';

function csvQuote(x: any): string { return '"' + String(x ?? '').replace(/"/g, '""') + '"'; }
function csvRow(cells: any[]): string { return cells.map(csvQuote).join(','); }
function sanitize(s: string): string { return String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40); }

function pad2(n: number): string { return String(n).padStart(2, '0'); }
function stamp(d = new Date()): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

function startGate(gates: Record<string, string> | undefined): string {
  if (!gates) return '';
  for (const k in gates) if (gates[k] === 'start') return k;
  return '';
}
function closedGates(gates: Record<string, string> | undefined): string {
  if (!gates) return '';
  return Object.keys(gates).filter(k => gates[k] === 'close').join('+');
}
function obsSec(t: any): string {
  if (t && t.obsStart != null && t.obsEnd != null) return String(Math.round((t.obsEnd - t.obsStart) / 1000));
  return '';
}

export interface ExportResult { blob: Blob; filename: string; audioCount: number; }

export async function buildZip(store: any): Promise<ExportResult> {
  const zip = new JSZip();
  const sessions: any[] = store.sessions || [];

  // --- 音声（IndexedDB）を取り出し、ファイル名を決めて audio/ に入れる ---
  const audio: AudioRecord[] = await getAllAudio();
  const pidOf = (sessionId: string) => {
    const s = sessions.find(x => x.id === sessionId);
    return s ? (s.pid || '') : '';
  };
  const audioName = (a: AudioRecord) =>
    `${sanitize(pidOf(a.sessionId) || 'noID')}_${sanitize(a.runId)}_${a.seq}.${fileExt(a.mime)}`;

  const audioByRun: Record<string, string[]> = {};
  const folder = zip.folder('audio')!;
  const sorted = audio.slice().sort((x, y) => (x.runId + ('' + x.seq).padStart(4, '0')).localeCompare(y.runId + ('' + y.seq).padStart(4, '0')));
  for (const a of sorted) {
    const name = audioName(a);
    folder.file(name, a.blob);
    (audioByRun[a.runId] = audioByRun[a.runId] || []).push(name);
  }

  // --- runs.csv（試作 copy('csv') と同じ列 ＋ audio_files） ---
  const runsHeader = ['pid', 'session', 'run_start', 'creature', 'part', 'trials', 'ratings', 'changes', 'end', 'understood_text', 'adult_note', 'stage_auto', 'stage_final', 'memos', 'audio_files'];
  const runsRows: string[] = [runsHeader.join(',')];

  // --- trials.csv ---
  const trialsHeader = ['pid', 'session', 'run_id', 'creature', 'part', 'trial_n', 'rot', 'swap', 'start_gate', 'closed_gates', 'bug', 'obs_sec', 'outcome', 'rating', 'next_changes'];
  const trialsRows: string[] = [trialsHeader.join(',')];

  for (const s of sessions) {
    for (const r of (s.runs || [])) {
      const d = (r.trials || []).filter((t: any) => t.rating);
      const stAuto = stageAuto(r);
      runsRows.push(csvRow([
        s.pid, s.id, new Date(r.startedAt).toLocaleString('ja-JP'), r.creature, r.part,
        d.length, d.map((t: any) => t.rating).join(' '), d.map((t: any) => (t.changes || []).join('+')).join(' / '),
        r.reflect ? (r.reflect.endReason || 'unfinished') : 'unfinished', r.reflect && r.reflect.text, r.reflect && r.reflect.note,
        stAuto === null ? '' : stAuto, r.stageFinal ?? '', (r.memos || []).length, (audioByRun[r.id] || []).join(';')
      ]));
      for (const t of (r.trials || [])) {
        trialsRows.push(csvRow([
          s.pid, s.id, r.id, r.creature, r.part,
          t.n, t.rot, t.swap, startGate(t.gates), closedGates(t.gates), t.bug,
          obsSec(t), t.outcome, t.rating, (t.changes || []).join('+')
        ]));
      }
    }
  }

  // Excel で文字化けしないよう UTF-8 BOM を付ける
  const BOM = '﻿';
  zip.file('runs.csv', BOM + runsRows.join('\n'));
  zip.file('trials.csv', BOM + trialsRows.join('\n'));
  zip.file('all.json', JSON.stringify(store, null, 1));

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `kansatsu_${sanitize(store.pid) || 'all'}_${stamp()}.zip`;
  return { blob, filename, audioCount: audio.length };
}
