import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isPdfFileName } from '../src/lib/pdf.ts';

test('PDF detection ignores case and URL query strings', () => {
  assert.equal(isPdfFileName('Letter.PDF'), true);
  assert.equal(isPdfFileName('/api/letters/4/local/view?name=letter.pdf&inline=1'), true);
  assert.equal(isPdfFileName('letter.pdf#page=2'), true);
});

test('non-PDF attachments are never inferred to be PDFs', () => {
  assert.equal(isPdfFileName('letter.docx'), false);
  assert.equal(isPdfFileName('scanned-image.png'), false);
  assert.equal(isPdfFileName(''), false);
  assert.equal(isPdfFileName('pdf'), false);
});
