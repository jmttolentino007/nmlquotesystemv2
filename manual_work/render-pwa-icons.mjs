import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const svg = readFileSync(new URL('../public/icons/nml-app.svg', import.meta.url), 'utf8');
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] });
try {
    for (const size of [192, 512]) {
        const page = await browser.newPage();
        await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
        await page.setContent(`<style>html,body{margin:0}svg{width:${size}px;height:${size}px}</style>${svg}`);
        await page.screenshot({ path: new URL(`../public/icons/nml-app-${size}.png`, import.meta.url).pathname.slice(1) });
        await page.close();
    }
} finally {
    await browser.close();
}
