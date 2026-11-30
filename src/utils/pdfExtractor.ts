import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function extractFullPdfText(
  dataUrl: string,
  maxPages = 40
): Promise<{ pageCount: number; fullText: string; firstPageText: string }> {
  const loadingTask = pdfjsLib.getDocument({ url: dataUrl });
  const pdf = await loadingTask.promise;
  const limit = Math.min(pdf.numPages, maxPages);
  const pageBlocks: string[] = [];
  let firstPageText = '';

  for (let p = 1; p <= limit; p++) {
    const page = await pdf.getPage(p);
    const txt = await page.getTextContent();
    const pageText = txt.items
      .map((it: any) => it.str || '')
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (p === 1) firstPageText = pageText;
    if (pageText) {
      pageBlocks.push(`[Page ${p}]\n${pageText}`);
    }
  }

  return {
    pageCount: pdf.numPages,
    fullText: pageBlocks.join('\n\n'),
    firstPageText,
  };
}
