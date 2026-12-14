'use client';

// Compresses a photo in the browser before upload. Phone cameras produce
// multi-megabyte images; a package photo only needs to be good enough for a
// driver to recognise the item, so we scale down hard and save bandwidth on
// connections that may be metered.
const MAX_DIMENSION = 1024;
const JPEG_QUALITY = 0.7;

export function compressImage(file: File, maxDimension = MAX_DIMENSION): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not load the image'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process the image'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // Keep transparency for PNG cut-outs (JPEG would turn it black).
        resolve(file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', JPEG_QUALITY));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
