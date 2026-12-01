import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import puppeteer from 'puppeteer-core';

const publicDir = new URL('../public/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', publicDir), 'utf8'));
assert.equal(manifest.display, 'standalone');
for (const size of [192, 512]) {
    const icon = readFileSync(new URL(`icons/nml-app-${size}.png`, publicDir));
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
}
const server = createServer((request, response) => {
    const path = request.url === '/' ? '/index.html' : request.url.split('?')[0];
    try {
        const file = readFileSync(join(new URL(publicDir).pathname.slice(1), path));
        const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[extname(path)] || 'application/octet-stream';
        response.writeHead(200, { 'Content-Type': type });
        response.end(file);
    } catch {
        response.writeHead(404);
        response.end('Not found');
    }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await puppeteer.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--no-sandbox'] });
try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/offline.html`);
    const result = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.register('/sw.js');
        const ready = await Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 15000))]);
        return { scope: registration.scope, ready };
    });
    assert.equal(result.ready, true);
    assert.match(result.scope, /127\.0\.0\.1/);
    await page.evaluate(() => navigator.serviceWorker.controller || new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })));
    await page.setOfflineMode(true);
    const cached = await page.evaluate(async () => ({
        shell: (await fetch('/index.html')).ok,
        app: (await fetch('/js/app.js?v=9')).ok
    }));
    assert.deepEqual(cached, { shell: true, app: true });
    console.log('PWA manifest, square icons, and service worker installation verified.');
} finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
}
