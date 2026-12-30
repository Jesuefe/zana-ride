'use client';

import { compressImage } from './image';

/** A phone photo is shrunk first; a PDF is sent as it is (the server limits the size). */
export async function fileToBase64(file: File): Promise<string> {
  if (file.type.startsWith('image/')) return compressImage(file);
  if (file.size > 6 * 1024 * 1024) throw new Error('File is too big. Use a file under 6 MB.');
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('Could not read the file'));
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(file);
  });
}
