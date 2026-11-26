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
