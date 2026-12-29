/** Which files the studio accepts, checked before anything is sent. */

export type MediaKind = "image" | "video" | "audio";

const EXTENSIONS: Record<MediaKind, string[]> = {
  image: ["png", "jpg", "jpeg", "webp", "gif", "bmp"],
  video: ["mp4", "mov", "avi", "mkv", "webm"],
  audio: ["mp3", "wav", "aac", "flac", "ogg", "m4a"],
};

const LABELS: Record<MediaKind, string> = {
  image: "PNG, JPG, WebP, GIF or BMP",
  video: "MP4, MOV, AVI, MKV or WebM",
  audio: "MP3, WAV, AAC, FLAC, OGG or M4A",
};

export function acceptFor(...kinds: MediaKind[]): string {
  return kinds.flatMap((k) => EXTENSIONS[k].map((ext) => `.${ext}`)).join(",");
}

export type FileCheck = { ok: true; kind: MediaKind } | { ok: false; reason: string };

export function checkMediaFile(file: File, ...kinds: MediaKind[]): FileCheck {
  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "";
  const kind = kinds.find((k) => EXTENSIONS[k].includes(ext));
  if (kind && file.size === 0) return { ok: false, reason: "The file is empty. Export it again and retry." };
  if (kind) return { ok: true, kind };
  if (kinds.includes("image") && (ext === "heic" || ext === "heif")) {
    return { ok: false, reason: "iPhone HEIC photos aren’t supported. Export the photo as JPG or PNG and try again." };
  }
  const allowed = kinds.length === 1 ? LABELS[kinds[0]] : kinds.map((k) => `${k}: ${LABELS[k]}`).join("; ");
  return { ok: false, reason: `${ext ? `.${ext} files aren’t` : "This file type isn’t"} supported. Use ${allowed}.` };
}

/** True when the browser can actually decode the picture, whatever its extension says. */
export async function isReadableImage(file: File): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return true;
  } catch {
    return false;
  }
}
