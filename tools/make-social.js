'use strict';

// Makes media/social-preview.png, 1280 by 640: the picture that GitHub shows
// with links to the repository. It is uploaded in the repository's settings.
// Usage: node tools/make-social.js
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const ROOT = path.join(__dirname, '..');
const OUTPUT = path.join(ROOT, 'media', 'social-preview.png');

// The icon with the colors of the dark theme's header.
const icon = fs
  .readFileSync(path.join(ROOT, 'assets', 'icons', 'icon.svg'), 'utf8')
  .replace(/<!--[^]*?-->/g, '')
  .replace('#222222', '#e8e8e8')
  .replace('#f2f2f2', '#1c1c1c');

const html = `<!DOCTYPE html><meta charset="utf-8"><style>
  body { margin: 0; width: 1280px; height: 640px; box-sizing: border-box; padding: 0 96px; display: flex; flex-direction: column;
    justify-content: center; background: #1c1c1c; color: #e8e8e8; font-family: "Segoe UI", system-ui, sans-serif; }
  .brand { display: flex; align-items: center; gap: 28px; }
  .brand svg { width: 112px; height: 112px; }
  h1 { margin: 0; font-size: 92px; font-weight: 700; letter-spacing: -1px; }
  p { margin: 28px 0 44px; font-size: 34px; color: #ababab; }
  pre { margin: 0; padding: 28px 34px; background: #272727; border-radius: 18px; font: 28px/1.7 "Cascadia Mono", Consolas, monospace; }
  .muted { color: #ababab; }
  mark { padding: 3px 0 5px; background: #3d3d3d; color: inherit; border-bottom: 1px solid #d0d0d0; }
  .one, .two { border-bottom: 4px solid #7fa6db; }
  .two { border-color: #dca866; }
</style><body>
  <div class="brand">${icon}<h1>RegexLab</h1></div>
  <p>Test, explain and share regular expressions. Nothing leaves your device.</p>
  <pre><span class="muted">/</span>(?&lt;<span class="one">level</span>&gt;ERROR|WARN) (<span class="two">\\w+</span>)<span class="muted">/g</span>
2026-12-24 <mark><span class="one">ERROR</span> <span class="two">Payment</span></mark> service timed out
2026-12-24 <mark><span class="one">WARN</span> <span class="two">Disk</span></mark> usage at 91%</pre>
</body>`;

async function main() {
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.setContent(html);
  await page.screenshot({ path: OUTPUT });
  await browser.close();
  console.log(`media/social-preview.png: ${Math.round(fs.statSync(OUTPUT).size / 1024)} KB`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
