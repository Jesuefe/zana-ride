// A face photo for the customer to recognise their driver: front camera, no
// stamps, small. Falls back to a normal file picker in a desktop browser.
export async function captureHeadshot(): Promise<string | null> {
  const { Camera, CameraResultType, CameraSource, CameraDirection } = await import('@capacitor/camera');
  try {
    const photo = await Camera.getPhoto({
      quality: 80, width: 800, height: 800, correctOrientation: true,
      resultType: CameraResultType.DataUrl, source: CameraSource.Camera, direction: CameraDirection.Front,
    });
    return photo.dataUrl ?? null;
  } catch {
    return null; // the driver closed the camera
  }
}
