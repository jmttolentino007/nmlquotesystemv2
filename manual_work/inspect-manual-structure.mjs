import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const referencePath = 'D:/SynologyDrive/ADHOC FILES/New folder/20250518 NML Guidance Document No. B-3 - Infusion Pumps.docx';
const zip = await JSZip.loadAsync(readFileSync(referencePath));
const xml = await zip.file('word/document.xml').async('string');
const decode = (text) => text.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>');

console.log('REFERENCE STRUCTURE');
for (const match of xml.matchAll(/<w:p(?: [^>]*)?>([\s\S]*?)<\/w:p>/g)) {
  const body = match[1];
  const text = decode([...body.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g)].map((item) => item[1]).join('')).trim();
  const style = body.match(/<w:pStyle w:val="([^"]+)/)?.[1] ?? '';
  if (text && ['Subtitle', 'Heading1', 'Heading2', 'Heading3', 'NoSpacing', 'Body'].includes(style)) {
    console.log(`[${style}] ${text.slice(0, 180)}`);
  }
}

console.log('\nMANUAL FIGURES');
const html = readFileSync('public/staff-manual-imgver.html', 'utf8');
for (const match of html.matchAll(/<img src="(screenshots\/[^"]+)"[\s\S]*?<p class="sc-caption">([\s\S]*?)<\/p>/g)) {
  const caption = decode(match[2].replace(/<[^>]+>/g, '')).trim();
  console.log(`${match[1]}\t${caption}`);
}
