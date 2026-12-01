import HTMLtoDOCX from 'html-to-docx';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const publicDir = resolve(root, 'public');
let html = readFileSync(resolve(publicDir, 'NMLPhil_Staff_Manual_v2_enhanced.html'), 'utf8');

html = html
  .replace(/<script>[\s\S]*?<\/script>/g, '')
  .replace(/<div[^>]*class="no-print"[\s\S]*?<\/div>\s*<style>[\s\S]*?<\/style>/g, '')
  .replace(/<img([^>]+)src="([^"]+)"([^>]*)>/g, (tag, before, src, after) => {
    if (/^(data:|https?:)/.test(src)) return tag;
    const file = resolve(publicDir, src.replaceAll('/', '\\'));
    const mime = extname(file).toLowerCase() === '.jpg' || extname(file).toLowerCase() === '.jpeg' ? 'image/jpeg' : 'image/png';
    return `<img${before}src="data:${mime};base64,${readFileSync(file).toString('base64')}"${after}>`;
  });

const header = `<table style="width:100%;font-family:Century Gothic;font-size:8pt;border-bottom:1px solid #58783f"><tr><td><b>NMLPhil Online Quotation System</b><br>Staff Operations Manual</td><td style="text-align:right;color:#58783f"><b>NML Staff Manual No. SM-QMS-01</b><br>Version 2.1 – September 2026</td></tr></table>`;
const footer = `<p style="font-family:Century Gothic;font-size:8pt;text-align:center;border-top:1px solid #cbd5c6;color:#4b5548">INTERNAL USE ONLY</p>`;

const buffer = await HTMLtoDOCX(html, header, {
  pageSize: { width: 11900, height: 16840 },
  margins: { top: 1417, right: 1134, bottom: 1134, left: 1134, header: 720, footer: 720 },
  title: 'NMLPhil Online Quotation System — Staff Operations Manual',
  subject: 'Operations and administration of the NMLPhil Online Quotation System',
  creator: 'National Metrology Laboratory, ITDI-DOST',
  description: 'Enhanced internal staff manual formatted in the NML guidance-document style.',
  font: 'Century Gothic',
  fontSize: 20,
  header: true,
  footer: true,
  pageNumber: true,
  skipFirstHeaderFooter: true,
  table: { row: { cantSplit: true } },
  lang: 'en-PH',
});

const output = resolve(publicDir, 'NMLPhil_Staff_Manual_v2_enhanced.docx');
writeFileSync(output, buffer);
console.log(`Wrote ${output}`);
