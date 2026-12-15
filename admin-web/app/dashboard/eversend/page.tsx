'use client';

import EversendPaymentSettings from '../../../components/EversendPaymentSettings';
import EversendKeyRotation from '../../../components/EversendKeyRotation';

export default function EversendSetupPage() {
  return (
    <>
      <div className="mx-auto max-w-5xl space-y-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.16em] text-[#00866f]">Founder controls · Payments</p>
          <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-900">Eversend integration</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Configure and verify Zana’s Eversend API credentials in one dedicated workspace.
          </p>
        </div>
        <EversendPaymentSettings />
        <EversendKeyRotation />
      </div>
    </>
  );
}
