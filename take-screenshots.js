/**
 * take-screenshots.js
 * Drives Chrome with the user's existing session to screenshot nmlphil.com
 * Run: node take-screenshots.js
 * IMPORTANT: Close Chrome before running this script.
 */

const puppeteer = require('puppeteer-core');
const path = require('path');
const fs   = require('fs');

const BASE_URL    = 'https://nmlphil.com';
const CHROME_EXE  = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE_DIR = 'C:\\Users\\nusr\\AppData\\Local\\Temp\\puppeteer-session';
const OUT_DIR     = 'd:\\NMLQuotationSytem\\nmlquotesystemv2\\public\\screenshots';

fs.mkdirSync(OUT_DIR, { recursive: true });

const delay = ms => new Promise(r => setTimeout(r, ms));

async function shot(page, filename, selector) {
  const dest = path.join(OUT_DIR, filename);
  if (selector) {
    try {
      const el = await page.$(selector);
      if (el) {
        await el.screenshot({ path: dest });
        console.log(`  [clip] ${filename}`);
        return;
      }
    } catch(_) {}
  }
  await page.screenshot({ path: dest, fullPage: false });
  console.log(`  [view] ${filename}`);
}

async function waitForContent(page, timeout = 8000) {
  try {
    await page.waitForFunction(
      () => !document.querySelector('.loading, [data-loading], .spinner'),
      { timeout }
    );
  } catch(_) {}
  await delay(1500);
}

async function navigateTo(page, hash) {
  await page.evaluate(h => { window.location.hash = h; }, hash);
  await delay(2500);
}

(async () => {
  console.log('Launching Chrome with existing session...');

  const browser = await puppeteer.launch({
    executablePath: CHROME_EXE,
    userDataDir: PROFILE_DIR,
    headless: false,           // visible so we can see what's happening
    defaultViewport: { width: 1280, height: 820 },
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--start-maximized',
      '--profile-directory=Default'
    ]
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 820 });

  // ── Fig 3.1 — Login page ─────────────────────────────────────────────────
  console.log('\n[3.1] Navigating to login page...');
  await page.goto(`${BASE_URL}/#/admin-login`, { waitUntil: 'networkidle2', timeout: 20000 });
  await delay(2000);
  await shot(page, 'sc_0.png');
  console.log('     Screenshot saved: sc_0.png (login page)');

  // ── Wait for manual login ────────────────────────────────────────────────
  console.log('\n>>> ACTION REQUIRED: Please log in to the staff portal in the Chrome window.');
  console.log('>>> Waiting up to 2 minutes for you to log in...\n');
  try {
    await page.waitForFunction(
      () => window.location.hash && !window.location.hash.includes('login'),
      { timeout: 120000, polling: 1000 }
    );
    console.log('Login detected! Continuing...');
    await delay(3000); // let the dashboard fully render
  } catch(_) {
    console.log('Timed out waiting for login. Proceeding anyway...');
  }

  // ── Fig 4.1 / 6.1 — Staff dashboard ─────────────────────────────────────
  console.log('\n[4.1] Staff dashboard...');
  await navigateTo(page, '/admin');
  // Wait for quote buttons to actually render (Supabase fetch may take a few seconds)
  try {
    await page.waitForSelector('button[onclick*="/quote/"]', { timeout: 15000 });
    console.log('  Quote list loaded.');
  } catch(_) {
    console.log('  No quote buttons appeared — proceeding anyway.');
    await delay(2000);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'sc_1.png');

  // ── Fig 6.1 — Active Quotes table ────────────────────────────────────────
  console.log('\n[6.1] Active Quotes table...');
  await shot(page, 'sc_2.png');

  // ── Find first quote and open it ─────────────────────────────────────────
  console.log('\nOpening first available quote...');
  let quoteId = null;
  try {
    const btn = await page.$('button[onclick*="/quote/"]');
    if (btn) {
      const onclick = await page.evaluate(el => el.getAttribute('onclick'), btn);
      const m = onclick.match(/\/quote\/([a-zA-Z0-9]+)/);
      quoteId = m ? m[1] : null;
      console.log(`  Found quote: ${quoteId}`);
      await btn.click();
      // Wait for quote details to load
      await delay(1000);
      await page.waitForFunction(
        () => window.location.hash.includes('/quote/'),
        { timeout: 10000 }
      ).catch(() => {});
      await delay(4000);
    } else {
      console.log('  No quotes found — quote detail screenshots will show current page.');
    }
  } catch(e) {
    console.log('  Quote open failed:', e.message);
  }

  // ── Fig 7.1 — Quote Details top section ─────────────────────────────────
  console.log('\n[7.1] Quote Details...');
  await waitForContent(page);
  // Scroll to top
  await page.evaluate(() => window.scrollTo(0, 0));
  await delay(500);
  await shot(page, 'sc_3.png');

  // ── Fig 7.2 — Edit Customer Info ─────────────────────────────────────────
  console.log('\n[7.2] Edit Customer Info...');
  try {
    await page.evaluate(() => window.scrollTo(0, 0));
    await delay(400);
    // The button has onclick="window.editCustomerInfo('...')"
    const clicked = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button[onclick]')].find(b =>
        b.getAttribute('onclick').includes('editCustomerInfo')
      );
      if (btn) { btn.click(); return true; }
      return false;
    });
    await delay(1800);
    await shot(page, 'sc_4.png');
    console.log(`  Edit customer btn found: ${clicked}`);
    // Close the inline edit by clicking Cancel
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel');
      if (btn) btn.click();
    });
    await delay(500);
  } catch(e) {
    console.log('  Edit customer failed:', e.message);
    await shot(page, 'sc_4.png');
  }

  // ── Fig 7.1a — Staff Remarks ─────────────────────────────────────────────
  console.log('\n[7.1a] Staff Remarks textarea...');
  try {
    await page.evaluate(() => {
      // placeholder="Remarks visible to customer and printed on PDF..."
      const ta = document.querySelector('textarea[placeholder*="Remarks visible"]');
      if (ta) ta.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await delay(800);
  } catch(_) {}
  await shot(page, 'sc_5.png');

  // ── Fig 7.3 — Add Service modal ──────────────────────────────────────────
  console.log('\n[7.3] Add Service modal...');
  try {
    const opened = await page.evaluate(() => {
      // button onclick="window.openQuoteAddServiceModal(...)"
      const btn = [...document.querySelectorAll('button[onclick]')].find(b =>
        b.getAttribute('onclick').includes('openQuoteAddServiceModal')
      );
      if (btn) { btn.scrollIntoView({ block: 'center' }); btn.click(); return true; }
      return false;
    });
    await delay(2000);
    console.log(`  Add Service btn found: ${opened}`);
    await shot(page, 'sc_6.png');
  } catch(e) {
    console.log('  Add Service failed:', e.message);
    await shot(page, 'sc_6.png');
  }

  // ── Fig 7.4 — Nominal Value field (select Mass Standards sample type) ────
  console.log('\n[7.4] Nominal Value field...');
  try {
    // First select the lab that has Mass Standards
    const labSelect = await page.$('#q-add-service-lab, select[data-field="calib-type"]');
    if (labSelect) {
      await page.evaluate(sel => {
        const opt = [...sel.options].find(o => o.text.includes('Mass'));
        if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      }, labSelect);
      await delay(1200);
    }
    // Then select sample type
    const stSelect = await page.$('#q-add-service-sample-type, select[data-field="calib-sample-type"]');
    if (stSelect) {
      await page.evaluate(sel => {
        const opt = [...sel.options].find(o =>
          o.text.includes('Test Weight') || o.text.includes('Free Nominal')
        );
        if (opt) { sel.value = opt.value; sel.dispatchEvent(new Event('change', { bubbles: true })); }
      }, stSelect);
      await delay(1500);
    }
    await shot(page, 'sc_7.png');
    // Close modal — click Cancel button inside the modal
    await page.evaluate(() => {
      const modal = document.getElementById('quote-add-service-modal');
      if (!modal) return;
      const btn = [...modal.querySelectorAll('button')].find(b =>
        b.textContent.trim() === 'Cancel' || b.textContent.trim() === 'Close'
      );
      if (btn) btn.click();
    });
    await delay(600);
  } catch(e) {
    console.log('  Nominal value failed:', e.message);
    await shot(page, 'sc_7.png');
    await page.keyboard.press('Escape').catch(() => {});
  }

  // ── Fig 7.5 — Mark Ready button ──────────────────────────────────────────
  console.log('\n[7.5] Mark Ready button...');
  try {
    await page.evaluate(() => {
      // button onclick="window.toggleItemReady(...)"
      const btn = [...document.querySelectorAll('button[onclick]')].find(b =>
        b.getAttribute('onclick').includes('toggleItemReady')
      );
      if (btn) btn.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await delay(800);
  } catch(_) {}
  await shot(page, 'sc_8.png');

  // ── Fig 7.6 — Per-lab Mark Ready ─────────────────────────────────────────
  console.log('\n[7.6] Per-lab Mark Ready...');
  try {
    await page.evaluate(() => {
      // button onclick="window.markLabReady(...)"
      const btn = [...document.querySelectorAll('button[onclick]')].find(b =>
        b.getAttribute('onclick').includes('markLabReady')
      );
      if (btn) btn.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await delay(800);
  } catch(_) {}
  await shot(page, 'sc_9.png');

  // ── Fig 7.8 — Temporarily Suspend button ─────────────────────────────────
  console.log('\n[7.8] Suspend button...');
  try {
    await page.evaluate(() => {
      // button onclick="window.toggleItemSuspended(...)"
      const btn = [...document.querySelectorAll('button[onclick]')].find(b =>
        b.getAttribute('onclick').includes('toggleItemSuspended')
      );
      if (btn) btn.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await delay(800);
  } catch(_) {}
  await shot(page, 'sc_10.png');

  // ── Fig 8.1 — Manage Staff page ─────────────────────────────────────────
  console.log('\n[8.1] Manage Staff...');
  await navigateTo(page, '/manage-staff');
  await waitForContent(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'sc_11.png');

  // ── Fig 10.1 — Manage Services page ─────────────────────────────────────
  console.log('\n[10.1] Manage Services...');
  await navigateTo(page, '/manage-services');
  await waitForContent(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'sc_12.png');

  // ────────────────────────────────────────────────────────────────────────
  await browser.close();
  console.log(`\nAll screenshots saved to: ${OUT_DIR}`);
  console.log('Now rebuild the Word document.');
})().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
