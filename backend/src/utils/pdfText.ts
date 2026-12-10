import { PDFParse } from "pdf-parse";

/**
 * Extracts text per page from a PDF using pdf-parse v2 (current pdfjs-dist).
 *
 * The bytes are copied into a fresh Uint8Array: pdf.js may detach/transfer the
 * buffer it is given, and Node Buffers can be views into a shared memory pool,
 * so passing the caller's Buffer directly is unsafe.
 */
export async function pdfToPages(buffer: Buffer): Promise<string[]> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText({ pageJoiner: "", cellSeparator: " " });
    return result.pages.map((p) => p.text);
  } finally {
    await parser.destroy();
  }
}

/**
 * Plain text of the whole PDF. Output is kept close to pdf-parse v1: pages
 * joined by a blank line, no "-- n of N --" markers, same-line items separated by a space.
 */
export async function pdfToText(buffer: Buffer): Promise<string> {
  return (await pdfToPages(buffer)).join("\n\n");
}
