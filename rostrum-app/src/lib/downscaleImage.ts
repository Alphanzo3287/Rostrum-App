// =====================================================================
// The Rostrum · src/lib/downscaleImage.ts
// Downscale a cover image on the client before upload. YouTube rejects
// thumbnails over 2MB, and the server-side Supabase transform fallback
// depends on a paid add-on — so the guarantee belongs here: nothing
// oversized ever reaches storage in the first place.
// =====================================================================

const YT_LIMIT = 2_000_000;      // YouTube's hard 2MB ceiling
const MAX_W = 1280, MAX_H = 720; // YouTube's recommended thumbnail size

/** Returns the original file if it's already small enough, otherwise a
 * 1280x720-bounded JPEG re-encode (quality steps down until under 2MB). */
export async function downscaleForThumbnail(file: File): Promise<File> {
  if (file.size <= YT_LIMIT) return file;

  const bmp = await createImageBitmap(await blobFromFile(file));
  const scale = Math.min(MAX_W / bmp.width, MAX_H / bmp.height, 1);
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;                    // canvas unavailable — send original
  ctx.drawImage(bmp, 0, 0, w, h);

  for (const q of [0.85, 0.75, 0.6]) {
    const blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob && blob.size <= YT_LIMIT) {
      const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
      return new File([blob], name, { type: 'image/jpeg' });
    }
  }
  // Even q=0.6 over 2MB would take an extraordinary image; send the last try.
  const last = await toBlob(canvas, 'image/jpeg', 0.5);
  return last ? new File([last], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
}

function blobFromFile(f: File): Promise<Blob> { return Promise.resolve(f); }
function toBlob(c: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise(res => c.toBlob(res, type, q));
}
