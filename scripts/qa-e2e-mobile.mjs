// Mobile E2E: customer pays an outstanding fine, books a car, pays, and sees it confirmed.
// Usage: QA_BASE=http://localhost:3000 node scripts/qa-e2e-mobile.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.QA_BASE || 'http://localhost:3000';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const step = (m) => console.log('  ok  ', m);
try {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.locator('.nav-menu-toggle').click();
  await page.getByRole('button', { name: 'Armada' }).first().click();
  step('mobile menu opens and navigates');
  await page.getByRole('button', { name: /Masuk \/ Daftar/ }).click();
  await page.getByRole('button', { name: 'Demo Verified: Budi' }).click();
  await page.getByRole('button', { name: /Reservasi Saya/ }).waitFor();
  step('demo login');

  await page.getByText(/D5-\d{4}-\d{4}/).first().waitFor({ timeout: 30000 });
  for (let i = 0; i < 5; i += 1) {
    const fineBtn = page.getByRole('button', { name: 'Lunasi Denda Portal' }).first();
    if (!(await fineBtn.count())) break;
    await fineBtn.click();
    await page.getByRole('button', { name: 'Simulasi Bayar Berhasil' }).click();
    await page.waitForTimeout(2500);
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.locator('.nav-menu-toggle').click();
    await page.getByRole('button', { name: /Reservasi & KYC/ }).click();
    await page.getByText(/D5-\d{4}-\d{4}/).first().waitFor({ timeout: 30000 });
    step('outstanding fine paid');
  }

  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.locator('.fleet-card').first().getByRole('button', { name: /Pesan Unit Ini/ }).click();
  const start = new Date(Date.now() + (100 + Math.floor(Math.random() * 150)) * 86400000);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 86400000);
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await page.locator('#co-mulai').fill(local(start));
  await page.locator('#co-selesai').fill(local(end));
  await page.waitForTimeout(800);
  await page.locator('#co-sk').check(); // Syarat & Ketentuan must be accepted before booking
  await page.getByRole('button', { name: /Buat Reservasi/ }).click();
  await page.getByRole('button', { name: 'Simulasi Bayar Berhasil' }).waitFor({ timeout: 10000 });
  step('reservation created, payment screen shown');
  await page.getByRole('button', { name: 'Simulasi Bayar Berhasil' }).click();
  await page.waitForTimeout(1500);
  const body = await page.locator('body').innerText();
  if (!/Dikonfirmasi|Lunas|berhasil/i.test(body)) throw new Error('payment confirmation not visible');
  step('payment confirmed');
  const vw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (vw > 0) throw new Error('horizontal scroll ' + vw);
  step('no horizontal scroll on payment/invoice');
  if (errors.length) throw new Error('JS errors: ' + errors.join(' | '));
  console.log('\nE2E mobile: PASS');
} catch (e) {
  await page.screenshot({ path: 'qa-e2e-fail.png', fullPage: true });
  console.log('\nE2E mobile: FAIL -', e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
