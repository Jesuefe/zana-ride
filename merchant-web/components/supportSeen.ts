const KEY = 'zana_support_seen';
type Message = { sender: string; createdAt: string };
export const lastReply = (messages: Message[]) => messages.filter(m => m.sender === 'staff').map(m => m.createdAt).sort().pop() ?? '';
export const readSeen = () => { try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; } };
export function markSupportSeen(messages: Message[]) {
  const at = lastReply(messages);
  if (at) try { localStorage.setItem(KEY, at); } catch { /* the dot just stays */ }
}
