// Responsive audit: screenshots every main view at phone/tablet/desktop widths
// and reports horizontal overflow and undersized tap targets.
// Usage: QA_BASE=http://localhost:3000 OUT=./qa-shots node scripts/qa-responsive.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.QA_BASE || 'http://localhost:3000';
const OUT = process.env.OUT || 'qa-shots';
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const VIEWPORTS = [
  { name: 'phone-360', width: 360, height: 780, mobile: true },
  { name: 'phone-390', width: 390, height: 844, mobile: true },
  { name: 'tablet-768', width: 768, height: 1024, mobile: true },
  { name: 'tablet-1024', width: 1024, height: 768, mobile: true },
  { name: 'desktop-1440', width: 1440, height: 900, mobile: false }
].filter((v) => !ONLY || ONLY.includes(v.name));

fs.mkdirSync(OUT, { recursive: true });
const report = [];

async function audit(page, label) {
  // Let scroll-reveal settle: mark everything visible for the audit screenshot.
  await page.evaluate(() => document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible')));
  await page.waitForTimeout(500);
  const result = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const overflow = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > vw + 1 || r.left < -1) {
        // Skip children of horizontal scroll containers (intentional).
        let p = el.parentElement;
        let scrolled = false;
        while (p && p !== document.body) {
          const cs = getComputedStyle(p);
          if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') && p.scrollWidth > p.clientWidth) { scrolled = true; break; }
          p = p.parentElement;
        }
        if (!scrolled) overflow.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0] || ''} r=${Math.round(r.right)}`);
      }
    }
    const small = [];
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role=tab]')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      if (el.type === 'checkbox' || el.type === 'radio') continue;
      if (r.height < 40 || r.width < 40) small.push(`${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || el.name || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return {
      docWidth: document.documentElement.scrollWidth,
      vw,
      overflow: [...new Set(overflow)].slice(0, 12),
      small: [...new Set(small)].slice(0, 15)
    };
  });
  report.push({ label, ...result });
}

async function shot(page, vp, name) {
  await audit(page, `${vp.name}/${name}`);
  await page.screenshot({ path: path.join(OUT, `${vp.name}__${name}.png`), fullPage: true });
}

async function clickText(page, text) {
  await page.getByRole('button', { name: text, exact: false }).first().click();
  await page.waitForTimeout(900);
}

async function loginAs(page, label) {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  const menuBtn = page.locator('.nav-menu-toggle');
  if (await menuBtn.isVisible().catch(() => false)) await menuBtn.click();
  await page.getByRole('button', { name: /Masuk \/ Daftar/ }).first().click();
  await page.waitForTimeout(600);
  if (label === 'admin') {
    // Staff sign in through the normal form; the login page has no admin shortcut.
    await page.locator('#auth-email').fill('admin@d5rent.id');
    await page.locator('#auth-pass').fill(process.env.QA_ADMIN_PASSWORD || 'Admin123!');
    await page.getByRole('button', { name: 'Masuk Sekarang' }).click();
  } else {
    await page.getByRole('button', { name: label }).click();
  }
  await page.waitForTimeout(1500);
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
try {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.mobile,
      hasTouch: vp.mobile,
      deviceScaleFactor: 1,
      reducedMotion: 'reduce'
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await shot(page, vp, '01-landing');

    const menuBtn = page.locator('.nav-menu-toggle');
    if (await menuBtn.isVisible().catch(() => false)) {
      await menuBtn.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `${vp.name}__02-menu.png`) });
      await menuBtn.click();
    }

    await page.getByRole('button', { name: /Masuk \/ Daftar/ }).first().click().catch(async () => {
      await menuBtn.click();
      await page.getByRole('button', { name: /Masuk \/ Daftar/ }).first().click();
    });
    await page.waitForTimeout(600);
    await shot(page, vp, '03-auth');

    // Customer flow
    await page.getByRole('button', { name: 'Demo Verified: Budi' }).click();
    await page.getByRole('button', { name: /Reservasi Saya/ }).waitFor({ timeout: 30000 });
    await shot(page, vp, '04-customer-reservasi');
    await clickText(page, 'Profil & KYC');
    await shot(page, vp, '05-customer-profil');

    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.locator('.fleet-card').first().getByRole('button', { name: /Pesan Unit Ini/ }).click();
    await page.waitForTimeout(1200);
    await shot(page, vp, '06-checkout');

    // Admin flow
    await ctx.clearCookies();
    await page.evaluate(() => localStorage.clear());
    await loginAs(page, 'admin');
    await page.locator('.admin-tab-btn').first().waitFor({ timeout: 30000 }).catch(() => {});
    const tabBtns = page.locator('.admin-tab-btn');
    const n = await tabBtns.count();
    if (n === 0) report.push({ label: `${vp.name}/admin`, missing: true });
    for (let t = 0; t < n; t += 1) {
      const name = ((await tabBtns.nth(t).innerText()).trim().split(/\s+/)[0] || 'tab').toLowerCase();
      await tabBtns.nth(t).click();
      await page.waitForTimeout(1000);
      await shot(page, vp, `${String(7 + t).padStart(2, '0')}-admin-${name}`);
    }
    if (errors.length) report.push({ label: `${vp.name}/errors`, errors });
    await ctx.close();
  }
} finally {
  await browser.close();
}

for (const r of report) {
  const flags = [];
  if (r.missing) flags.push('MISSING TAB');
  if (r.docWidth > r.vw) flags.push(`H-SCROLL ${r.docWidth}>${r.vw}`);
  if (r.overflow?.length) flags.push(`overflow: ${r.overflow.join(', ')}`);
  if (r.small?.length) flags.push(`small targets: ${r.small.join('; ')}`);
  if (r.errors) flags.push(`JS errors: ${r.errors.join(' | ')}`);
  console.log(`${r.label}: ${flags.length ? flags.join(' || ') : 'OK'}`);
}
