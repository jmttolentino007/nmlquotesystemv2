import puppeteer from 'puppeteer-core';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const output = resolve(import.meta.dirname, 'pagination-test.pdf');
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.jspdf && window.html2canvas, { timeout: 30000 });

  const bytes = await page.evaluate(async () => {
    const rows = Array.from({ length: 18 }, (_, index) => {
      const number = index + 1;
      return `
        <tr class="pdf-equipment-header"><td colspan="5" style="border:1px solid #000;padding:6px;background:#eee"><strong>SAMPLE INSTRUMENT ${number}</strong> — Make: Sample, Model: M-${number}, SN/ID: TEST-${number}</td></tr>
        <tr class="pdf-service-row"><td style="border:1px solid #000;padding:6px">Calibration Service<div style="font-size:10px;color:#1f4e79"><strong>Range / Calibration point:</strong> Range A</div></td><td style="border:1px solid #000;text-align:center">1</td><td style="border:1px solid #000;text-align:right">100.00</td><td style="border:1px solid #000;text-align:right">100.00</td><td style="border:1px solid #000"></td></tr>
        <tr class="pdf-service-row"><td style="border:1px solid #000;padding:6px">Calibration Service<div style="font-size:10px;color:#1f4e79"><strong>Range / Calibration point:</strong> Range B</div></td><td style="border:1px solid #000;text-align:center">2</td><td style="border:1px solid #000;text-align:right">150.00</td><td style="border:1px solid #000;text-align:right">300.00</td><td style="border:1px solid #000"></td></tr>`;
    }).join('');

    const element = document.createElement('div');
    element.innerHTML = `
      <div id="print-header-container"><img src="./letterheadheader.png" style="width:100%"></div>
      <div class="print-content-area" style="font-family:Arial;font-size:13px;padding:8mm 20mm 0">
        <h1 style="text-align:center">QUOTATION</h1>
        <div class="print-table-wrapper">
          <table class="quotation-table" style="width:100%;border-collapse:collapse;font-size:12px">
            <thead><tr><th style="border:1px solid #000">Service</th><th style="border:1px solid #000">Qty</th><th style="border:1px solid #000">Unit Fee</th><th style="border:1px solid #000">Total</th><th style="border:1px solid #000">Remarks</th></tr></thead>
            <tbody>${rows}</tbody>
            <tfoot><tr class="pdf-grand-total"><td colspan="3" style="border:1px solid #000;text-align:right"><strong>GRAND TOTAL</strong></td><td style="border:1px solid #000;text-align:right"><strong>7,200.00</strong></td><td style="border:1px solid #000"></td></tr></tfoot>
          </table>
        </div>
        <div class="quotation-terms"><p>Payment instructions and Citizen's Charter information begin here.</p><p>This synthetic content contains no customer information.</p></div>
      </div>
      <div id="print-footer-container"><img src="./letterheadfooter.png" style="width:100%"></div>`;
    document.body.appendChild(element);
    const { generateQuotePDF } = await import('./js/printing.js');
    const blob = await generateQuotePDF(element, 'TEST-QUOTATION');
    element.remove();
    if (!blob) throw new Error('PDF generation returned no data');
    return [...new Uint8Array(await blob.arrayBuffer())];
  });

  writeFileSync(output, Buffer.from(bytes));
  console.log(JSON.stringify({ status: 'ok', output, bytes: bytes.length }));
} finally {
  await browser.close();
}
