import puppeteer from 'puppeteer-core';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
const credentials = JSON.parse(await new Promise((done) => input.once('line', done)));
input.close();

const baseUrl = 'https://www.nmlphil.com';
const outputDir = resolve(import.meta.dirname, '..', 'public', 'screenshots');
const captured = [];
const skipped = [];

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});

const visibleText = async (page, text, timeout = 15000) => {
  await page.waitForFunction(
    (wanted) => [...document.querySelectorAll('body *')].some((element) => {
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && element.textContent?.trim() === wanted;
    }),
    { timeout },
    text,
  );
};

const waitForApp = async (page) => {
  await page.waitForFunction(() => !document.querySelector('#loading-overlay:not(.hidden), .loading-overlay:not(.hidden)'), { timeout: 15000 }).catch(() => {});
  await page.waitForNetworkIdle({ idleTime: 500, timeout: 10000 }).catch(() => {});
};

const sanitizePage = async (page) => {
  await page.evaluate(() => {
    const replacements = [
      [/NMLQ\d{10,}/g, 'NMLQYYYYMMDD001'],
      [/\b(?:jsarvesu|rrnavarro|jmttolentino)\b/gi, 'staff-user'],
      [/S\/N:\s*[^\s<]+/gi, 'S/N: SAMPLE-001'],
      [/ID No:\s*[^\s<]+/gi, 'ID No: SAMPLE-001'],
    ];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      let value = node.nodeValue;
      for (const [pattern, replacement] of replacements) value = value.replace(pattern, replacement);
      value = value.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (address) =>
        address.toLowerCase() === 'metrology@itdi.dost.gov.ph' ? address : 'user@example.gov.ph');
      node.nodeValue = value;
    }

    document.querySelectorAll('#quote-table-body tr').forEach((row, rowIndex) => {
      const cells = row.querySelectorAll('td');
      const samples = [
        `NMLQYYYYMMDD00${rowIndex + 1}`,
        `Sample Customer ${rowIndex + 1}`,
        'Sample Client Organisation',
        'staff-a, staff-b',
      ];
      samples.forEach((value, index) => {
        if (cells[index]) cells[index].textContent = value;
      });
    });

    const recentHeading = [...document.querySelectorAll('h3')]
      .find((heading) => heading.textContent?.trim() === 'Recently Updated Quotes');
    const recentList = recentHeading?.parentElement?.nextElementSibling;
    if (recentList) recentList.style.filter = 'blur(5px)';

    const customerHeading = [...document.querySelectorAll('h1,h2,h3')]
      .find((heading) => heading.textContent?.trim() === 'Customer Information');
    const customerCard = customerHeading?.closest('.bg-white');
    const sampleValues = {
      'Name:': 'Ms. Sample Customer',
      'Position:': 'Quality Manager',
      'Company:': 'Sample Calibration Client',
      'Address:': '123 Sample Street, Taguig City',
      'Email:': 'customer@example.com',
    };
    customerCard?.querySelectorAll('div').forEach((container) => {
      const label = container.querySelector(':scope > span.text-gray-500')?.textContent?.trim();
      const value = container.querySelector(':scope > span.font-medium');
      if (label && value && sampleValues[label]) value.textContent = sampleValues[label];
    });
    const sampleInputs = {
      'ci-name-': 'Sample Customer',
      'ci-pos-': 'Quality Manager',
      'ci-co-': 'Sample Calibration Client',
      'ci-addr-': '123 Sample Street, Taguig City',
      'ci-email-': 'customer@example.com',
    };
    Object.entries(sampleInputs).forEach(([prefix, value]) => {
      const field = document.querySelector(`[id^="${prefix}"]`);
      if (field) field.value = value;
    });
  });
};

const shot = async (page, filename) => {
  await sanitizePage(page);
  await page.screenshot({ path: resolve(outputDir, filename), fullPage: false });
  captured.push(filename);
};

const scrollToText = async (page, text) => {
  const found = await page.evaluate((wanted) => {
    const candidates = [...document.querySelectorAll('h1,h2,h3,h4,label,button,p,span')];
    const element = candidates.find((node) => node.textContent?.trim().includes(wanted));
    if (!element) return false;
    element.scrollIntoView({ block: 'center' });
    return true;
  }, text);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return found;
};

const navigate = async (page, route, expectedText, filename) => {
  await page.evaluate((hash) => { window.location.hash = hash; }, route);
  if (expectedText) await visibleText(page, expectedText).catch(() => {});
  await waitForApp(page);
  await shot(page, filename);
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
  page.on('dialog', (dialog) => dialog.dismiss());

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#main-view.active'));
  await page.evaluate(() => { window.location.hash = '/admin-login'; });
  await page.waitForFunction(() => document.querySelector('#admin-login-view.active'));
  await shot(page, 'sc_0.png');

  await page.waitForFunction(() => [...document.querySelectorAll('#admin-login-view button')]
    .some((button) => {
      const rect = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    }));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll('#admin-login-view button')]
      .find((candidate) => {
        const rect = candidate.getBoundingClientRect();
        const style = getComputedStyle(candidate);
        return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      });
    button?.click();
  });
  await page.waitForSelector('#email-auth-modal:not(.hidden) #auth-email', { visible: true });
  await page.type('#auth-email', credentials.email);
  await page.type('#auth-password', credentials.password);
  await page.click('#email-auth-form button[type="submit"]');

  const outcome = await Promise.race([
    page.waitForFunction(() => location.hash.includes('/admin') && !location.hash.includes('/admin-login'), { timeout: 30000 }).then(() => 'authenticated'),
    page.waitForSelector('#force-password-change-panel:not(.hidden)', { visible: true, timeout: 30000 }).then(() => 'password-change'),
    page.waitForSelector('#auth-error-message:not(.hidden)', { visible: true, timeout: 30000 }).then(() => 'error'),
  ]);

  if (outcome === 'error') {
    const message = await page.$eval('#auth-error-message', (element) => element.textContent?.trim());
    throw new Error(`Login failed: ${message || 'unknown authentication error'}`);
  }
  if (outcome === 'password-change') {
    await shot(page, 'login-password-change-required.png');
    console.log(JSON.stringify({ status: 'password-change-required', captured }));
    process.exitCode = 2;
  } else {
    await waitForApp(page);
    await navigate(page, '#/admin-dashboard', 'Dashboard', 'sc_1.png');
    await navigate(page, '#/admin', 'Active Quotes', 'sc_2.png');

    const openedQuote = await page.evaluate(() => {
      const button = document.querySelector('#quote-table-body button[title="View Details"]');
      if (!button) return false;
      button.click();
      return true;
    });

    if (openedQuote) {
      await page.waitForFunction(() => location.hash.includes('/quote/'), { timeout: 15000 });
      await visibleText(page, 'Customer Information').catch(() => {});
      await waitForApp(page);
      await page.evaluate(() => scrollTo(0, 0));
      await shot(page, 'sc_3.png');

      const editingCustomer = await page.evaluate(() => {
        const heading = [...document.querySelectorAll('h1,h2,h3')]
          .find((node) => node.textContent?.trim() === 'Customer Information');
        const edit = [...(heading?.closest('.bg-white')?.querySelectorAll('button') || [])]
          .find((button) => button.textContent?.trim() === 'Edit');
        if (!edit) return false;
        edit.click();
        heading.scrollIntoView({ block: 'center' });
        return true;
      });
      if (editingCustomer) {
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await shot(page, 'sc_4.png');
        await page.evaluate(() => {
          const cancel = [...document.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === 'Cancel');
          cancel?.click();
        });
      } else skipped.push('sc_4.png: Customer Information edit control was unavailable');

      const targets = [
        ['Assign Staff', 'sc_5.png'],
        ['Quantity', 'sc_6.png'],
        ['Mark Ready', 'sc_7.png'],
        ['Update Status', 'sc_8.png'],
        ['Messages', 'sc_9.png'],
        ['Email Completed Quote', 'sc_10.png'],
      ];
      for (const [text, filename] of targets) {
        if (await scrollToText(page, text)) await shot(page, filename);
        else skipped.push(`${filename}: ${text} not present in the selected quote`);
      }
    } else {
      skipped.push('sc_3.png–sc_10.png: no accessible quote row was available');
    }

    await page.evaluate(() => scrollTo(0, 0));
    await page.evaluate(() => { window.location.hash = '#/manage-staff'; });
    if (await visibleText(page, 'Manage Staff', 8000).then(() => true).catch(() => false)) {
      await waitForApp(page);
      await shot(page, 'sc_11.png');
    } else skipped.push('sc_11.png: Manage Staff is not accessible to this account');

    await page.evaluate(() => { window.location.hash = '#/manage-services'; });
    if (await visibleText(page, 'Manage Services', 8000).then(() => true).catch(() => false)) {
      await waitForApp(page);
      await shot(page, 'sc_12.png');
    } else skipped.push('sc_12.png: Manage Services is not accessible to this account');

    console.log(JSON.stringify({ status: 'authenticated', finalRoute: await page.evaluate(() => location.hash), captured, skipped }));
  }
} finally {
  await browser.close();
}
