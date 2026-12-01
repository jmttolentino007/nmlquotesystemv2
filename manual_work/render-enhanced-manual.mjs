import puppeteer from 'puppeteer-core';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const htmlPath = resolve(root, 'public', 'NMLPhil_Staff_Manual_v2_enhanced.html');
const pdfPath = resolve(root, 'public', 'NMLPhil_Staff_Manual_v2_enhanced.pdf');
const coverPreview = resolve(import.meta.dirname, 'enhanced_cover_preview.png');
const contentPreview = resolve(import.meta.dirname, 'enhanced_content_preview.png');

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--allow-file-access-from-files'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 1414, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'networkidle0' });
  await page.evaluate(() => document.fonts.ready);

  const pages = await page.$$('.page');
  await pages[0].screenshot({ path: coverPreview });
  await pages[2].screenshot({ path: contentPreview });

  await page.emulateMediaType('print');
  await page.setViewport({ width: 643, height: 971, deviceScaleFactor: 1 });
  const layout = await page.evaluate(() => [...document.querySelectorAll('.page')].map((group) => ({
    height: group.getBoundingClientRect().height,
    sections: [...group.querySelectorAll('.section-header')].map((heading) => ({
      title: heading.textContent.trim().replace(/^—/, '').trim(),
      top: heading.getBoundingClientRect().top - group.getBoundingClientRect().top,
    })),
  })));
  let startPage = 1;
  for (const [index, group] of layout.entries()) {
    console.log(`Group ${index + 1}: starts page ${startPage}, height ${Math.round(group.height)}px, sections ${group.sections.map((s) => `${s.title}@${startPage + Math.floor(s.top / 971)}`).join(', ')}`);
    startPage += Math.max(1, Math.ceil(group.height / 971));
  }
  const pdf = await page.pdf({
    path: pdfPath,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: `
      <div style="width:100%;margin:0 20mm 2mm;font-family:'Century Gothic',Arial,sans-serif;font-size:7.5pt;color:#303a2d;border-bottom:1px solid #58783f;padding-bottom:2mm;display:flex;justify-content:space-between;">
        <span><b>NMLPhil Online Quotation System</b><br>Staff Operations Manual</span>
        <span style="text-align:right;color:#58783f;"><b>NML Staff Manual No. SM-QMS-01</b><br>Version 2.1 – September 2026</span>
      </div>`,
    footerTemplate: `
      <div style="width:100%;margin:2mm 20mm 0;font-family:'Century Gothic',Arial,sans-serif;font-size:8pt;color:#4b5548;border-top:1px solid #cbd5c6;padding-top:2mm;display:grid;grid-template-columns:1fr auto 1fr;">
        <span style="color:#ab5949;font-weight:700;">INTERNAL USE ONLY</span>
        <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
        <span></span>
      </div>`,
  });
  const physicalPages = (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;
  console.log(`Rendered ${pages.length} content groups across ${physicalPages} PDF pages to ${pdfPath}`);
} finally {
  await browser.close();
}
