export const LOGO_MAX_BYTES = 300 * 1024;

export function fileToLogoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      reject(new Error("Use a PNG, JPG, WEBP, or GIF logo."));
      return;
    }
    if (file.size > LOGO_MAX_BYTES) {
      reject(new Error("Logo must be under 300 KB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      if (!result.startsWith("data:image/")) {
        reject(new Error("Could not read that logo."));
        return;
      }
      resolve(result);
    };
    reader.onerror = () => reject(new Error("Could not read that logo."));
    reader.readAsDataURL(file);
  });
}

/**
 * Reads a PNG/JPG/WEBP/GIF for the brand image. Big pictures are scaled down in the browser so a normal
 * phone photo still fits the 300 KB limit. GIFs are kept as they are (scaling would drop the animation).
 */
export async function imageFileToLogoDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) throw new Error("Use a PNG, JPG, WEBP, or GIF image.");
  if (file.size <= LOGO_MAX_BYTES || /gif/i.test(file.type)) return fileToLogoDataUrl(file);
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Could not read that image.");
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not read that image.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.9, 0.75, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (blob && blob.size <= LOGO_MAX_BYTES && blob.type === "image/webp") {
      return fileToLogoDataUrl(new File([blob], "brand.webp", { type: "image/webp" }));
    }
  }
  throw new Error("Image must be under 300 KB. Try a smaller picture.");
}
