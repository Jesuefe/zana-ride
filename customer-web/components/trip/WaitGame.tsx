'use client';

import { useEffect, useState } from 'react';
import { useLang } from '../../lib/LangContext';

// "Play while you wait": Zana Rider, the Move Kigali endless motorbike game.
// It is a self-contained page in /public/zana-rider, opened full screen in an iframe on the same origin.
// The game tells us to close itself with a postMessage, and the whole thing disappears on its own
// when the driver arrives (this component is only rendered while the driver is on the way).
export default function WaitGame() {
  const { t } = useLang();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data && e.data.zanaRider === 'close') setOpen(false);
    };
    window.addEventListener('message', onMsg);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('message', onMsg); document.body.style.overflow = prev; };
  }, [open]);

  return (
    <>
      <div className="mt-3 overflow-hidden rounded-2xl bg-[#06251F] p-4 text-white">
        <p className="text-base font-black">{t('Play while you wait')}</p>
        <p className="mt-1 text-sm text-white/70">{t('Swipe left and right to dodge traffic, collect coins and ride through Kigali.')}</p>
        <button type="button" onClick={() => setOpen(true)} className="mt-3 rounded-full bg-[#FFC244] px-5 py-2 text-sm font-black text-gray-900 active:scale-95">{t("Let's play")}</button>
      </div>
      {open && (
        <div className="fixed inset-0 z-[80] bg-[#06251F]" style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
          <iframe src="/zana-rider/?embed=1" title="Zana Rider" className="h-full w-full border-0" allow="autoplay" />
        </div>
      )}
    </>
  );
}
