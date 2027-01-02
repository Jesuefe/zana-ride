'use client';

import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Mail, Save, ShieldCheck, Wifi } from 'lucide-react';
import { api } from '../lib/api/client';

type Status = { hasKey: boolean; enabled: boolean; model: string; features: { support: boolean; digest: boolean; watch: boolean; digestEmail: string } };

// Claude for customer support and the daily report. The key is typed here, stored encrypted, and never shown again.
export default function ClaudeOpsCard() {
  const [s, setS] = useState<Status | null>(null);
  const [key, setKey] = useState('');
  const [model, setModel] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try { const v = await api.get<Status>('/admin/ai-ops/status'); setS(v); setModel(v.model); setEmail(v.features.digestEmail); } catch (e: any) { setErr(e?.message ?? 'Could not load Claude settings.'); }
  };
  useEffect(() => { void load(); }, []);

  const run = async (name: string, fn: () => Promise<string>) => {
    setBusy(name); setMsg(null); setErr(null);
    try { setMsg(await fn()); } catch (e: any) { setErr(e?.message ?? 'Something went wrong.'); } finally { setBusy(null); }
  };
  const save = (patch: Record<string, unknown>, done: string) => run('save', async () => {
    const n = await api.put<Status>('/admin/ai-ops/settings', patch); setS(n); setKey(''); return done;
  });

  if (!s) return err ? <p className="text-sm text-red-600">{err}</p> : null;
  const Toggle = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
    <button onClick={onClick} className={`relative w-11 h-6 rounded-full ${on ? 'bg-zana-primary' : 'bg-gray-300'}`}><span className={`absolute top-1 w-4 h-4 bg-white rounded-full ${on ? 'left-6' : 'left-1'}`} /></button>
  );
  return (
    <section className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="p-5 border-b border-gray-100 flex items-center gap-3">
        <Bot size={20} className="text-zana-primary" />
        <div><h2 className="font-bold text-gray-900">Eva, your AI teammate (Claude)</h2><p className="text-xs text-gray-500">Eva answers customers in live chat using their real rides and payments, hands hard cases to the right team, watches the whole system every 5 minutes (SOS, rides with no driver, stuck refunds, unanswered chats) and emails you a report every day at 21:00 Kigali time. She can only read data and alert people. She cannot refund, pay or change anything.</p></div>
      </div>
      <div className="p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm">{s.hasKey ? <><CheckCircle2 size={16} className="text-green-600" /><span className="font-semibold text-green-700">Claude key saved</span></> : <span className="font-semibold text-amber-700">No Claude key yet. Paste one below.</span>}</div>
        <div className="grid md:grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-gray-600">Anthropic API key<input type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder={s.hasKey ? 'Saved. Paste a new one to replace it' : 'sk-ant-...'} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-normal" /></label>
          <label className="text-xs font-semibold text-gray-600">Model<input value={model} onChange={e => setModel(e.target.value)} className="mt-1 w-full border border-gray-200 rounded-lg px-3 py-2 text-sm font-normal" /></label>
        </div>
        <label className="text-xs font-semibold text-gray-600 block">Send the daily report to<input type="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full md:w-1/2 border border-gray-200 rounded-lg px-3 py-2 text-sm font-normal" /></label>
        <div className="grid md:grid-cols-4 gap-2">
          <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50"><div className="text-sm font-semibold">Claude on</div><Toggle on={s.enabled} onClick={() => save({ enabled: !s.enabled }, s.enabled ? 'Claude is off.' : 'Claude is on.')} /></div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50"><div><div className="text-sm font-semibold">Answer customer chats</div><div className="text-xs text-gray-500">Customers only</div></div><Toggle on={s.features.support} onClick={() => save({ support: !s.features.support }, s.features.support ? 'Customer replies are off.' : 'Claude now answers new customer chats.')} /></div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50"><div><div className="text-sm font-semibold">System watch</div><div className="text-xs text-gray-500">Alerts every 5 min</div></div><Toggle on={s.features.watch} onClick={() => save({ watch: !s.features.watch }, s.features.watch ? 'System watch is off.' : 'Eva is now watching the system.')} /></div>
          <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50"><div><div className="text-sm font-semibold">Daily report</div><div className="text-xs text-gray-500">21:00 Kigali</div></div><Toggle on={s.features.digest} onClick={() => save({ digest: !s.features.digest }, s.features.digest ? 'Daily report is off.' : 'Daily report is on.')} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy !== null} onClick={() => save({ apiKey: key.trim() || undefined, model: model.trim(), digestEmail: email.trim() }, 'Saved. The key is encrypted and cannot be read back.')} className="flex items-center gap-2 bg-zana-primary text-white font-semibold px-4 py-2.5 rounded-lg disabled:opacity-50"><Save size={16} />{busy === 'save' ? 'Saving…' : 'Save'}</button>
          <button disabled={busy !== null || !s.hasKey} onClick={() => run('test', async () => { const r = await api.post<{ ok: boolean; error?: string }>('/admin/ai-ops/test', {}); if (!r.ok) throw new Error(`Claude did not answer (${r.error}). Check the key.`); return 'Claude answered. The connection works.'; })} className="flex items-center gap-2 border border-gray-200 font-semibold px-4 py-2.5 rounded-lg disabled:opacity-50"><Wifi size={16} />{busy === 'test' ? 'Testing…' : 'Test Claude'}</button>
          <button disabled={busy !== null} onClick={() => run('digest', async () => { const r = await api.post<{ sent: boolean; reason?: string; usedClaude?: boolean }>('/admin/ai-ops/digest/send-now', {}); if (!r.sent) throw new Error(`Not sent: ${r.reason}`); return r.usedClaude ? 'Report sent, written by Claude.' : 'Report sent (plain version, Claude was unavailable).'; })} className="flex items-center gap-2 border border-gray-200 font-semibold px-4 py-2.5 rounded-lg disabled:opacity-50"><Mail size={16} />{busy === 'digest' ? 'Sending…' : 'Send report now'}</button>
        </div>
        {msg && <p className="text-sm text-green-700">{msg}</p>}{err && <p className="text-sm text-red-600">{err}</p>}
        <div className="pt-3 border-t border-gray-100 text-xs text-gray-500 flex gap-2"><ShieldCheck size={15} className="text-zana-primary shrink-0" />Customer details (name, phone, rides, wallet) are sent to Claude to answer their chat. Every AI reply and escalation is written to the audit log.</div>
      </div>
    </section>
  );
}
