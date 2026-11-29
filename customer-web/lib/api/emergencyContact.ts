import { api } from './client';

export type EmergencyContact = { name: string; phone: string; email?: string };

// Trusted contact stored on the account so SOS can text them.
export const getEmergencyContact = () => api.get<{ contact: EmergencyContact | null }>('/users/me/emergency-contact').then(r => r?.contact ?? null);
export const saveEmergencyContact = (c: EmergencyContact) => api.post<EmergencyContact>('/users/me/emergency-contact', c);
export const removeEmergencyContact = () => api.delete<{ removed: boolean }>('/users/me/emergency-contact');
