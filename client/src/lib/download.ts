/** Save a file the browser already has in memory. */
export function saveFile(filename: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Save a base64 PDF from the API as a file. */
export function downloadPdf(filename: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  saveFile(filename, new Blob([bytes], { type: "application/pdf" }));
}
