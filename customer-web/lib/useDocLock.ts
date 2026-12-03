import { useEffect } from 'react';

// Locks page scrolling for a full-screen screen by putting a class on <html>
// while it is mounted. This replaces `html:has(.screen)` CSS rules: older
// Android WebViews either lack :has() or fail to re-evaluate it after
// navigation, which left the lock stuck on every later page.
export function useDocLock(className: string, active = true) {
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.classList.add(className);
    return () => { root.classList.remove(className); };
  }, [className, active]);
}
