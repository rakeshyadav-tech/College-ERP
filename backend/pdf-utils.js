import { existsSync } from 'node:fs';

const devanagariFont = '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf';

export function writeMixedText(doc, value, options = {}) {
  const text = String(value ?? '');
  if (!text) return doc;
  const runs = text.match(/[\p{Script=Devanagari}\u200c\u200d]+|[^\p{Script=Devanagari}\u200c\u200d]+/gu) ?? [text];
  for (const [index, run] of runs.entries()) {
    const isDevanagari = /\p{Script=Devanagari}/u.test(run);
    if (isDevanagari && !existsSync(devanagariFont)) {
      throw new Error('Missing Devanagari PDF font.');
    }
    doc.font(isDevanagari ? devanagariFont : 'Helvetica').text(run, {
      ...options,
      continued: index + 1 < runs.length
    });
  }
  doc.font('Helvetica');
  return doc;
}

export function collectPdfBuffer(doc) {
  const chunks = [];
  const output = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  return output;
}
