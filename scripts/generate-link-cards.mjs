/**
 * Renders the link-preview cards in public/og from the site's own globe.
 *
 *   npm run build && npm start     # in one terminal
 *   npm run cards                  # in another (pass a URL to use another server)
 *
 * Uses Puppeteer's Chrome; set PUPPETEER_EXECUTABLE_PATH to use a different one.
 */
import { mkdir } from "node:fs/promises";
import puppeteer from "puppeteer";

const base = process.argv[2] ?? "http://localhost:3000";
const outDir = new URL("../public/og/", import.meta.url);

const NAME = "Michael<br>Roberts";
const TAGLINE = "Software engineer, builder,<br>and lifelong learner";
const DOMAIN = "orbitfolio.dev";

// `globe` is the square globe picture: [size, left, top] in px.
const cards = [
  {
    file: "card-large.jpg", width: 1200, height: 630,
    globe: [860, 470, -80], left: 72, name: 104, tagline: 30, domain: 24,
  },
  {
    file: "card-medium.jpg", width: 800, height: 420,
    globe: [570, 342, -50], left: 44, name: 74, tagline: 23, domain: 19,
  },
  // Chat apps shrink this to a thumbnail: just the planet and a big name.
  {
    file: "card-mobile.jpg", width: 600, height: 600,
    globe: [760, 60, -190], left: 40, name: 92, domain: 28, bottom: true,
  },
];

const browser = await puppeteer.launch({
  args: [
    "--no-sandbox",
    "--ignore-gpu-blocklist",
    "--enable-unsafe-swiftshader",
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 600, height: 600, deviceScaleFactor: 2 });
  await page.goto(`${base}/?bare`, { waitUntil: "load" });
  await page.addStyleTag({
    content: "body > :not(:has(canvas)) { visibility: hidden !important }",
  });
  await page.waitForSelector("canvas");
  // Let the textures upload and the fade-in finish.
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const globe = await page.screenshot({ encoding: "base64" });

  // Borrow the site's stylesheets so the cards use the same typeface.
  const { htmlClass, styles } = await page.evaluate(() => ({
    htmlClass: document.documentElement.className,
    styles: [...document.querySelectorAll('link[rel="stylesheet"]')].map(
      (link) => link.href,
    ),
  }));

  await mkdir(outDir, { recursive: true });
  for (const card of cards) {
    const [size, left, top] = card.globe;
    await page.setViewport({
      width: card.width,
      height: card.height,
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<!doctype html><html class="${htmlClass}"><head>
      ${styles.map((href) => `<link rel="stylesheet" href="${href}">`).join("")}
      <style>
        body { margin: 0; background: #020307; color: #f8fafc; overflow: hidden }
        .globe { position: absolute; width: ${size}px; max-width: none; left: ${left}px; top: ${top}px }
        .shade { position: absolute; inset: 0;
          background: linear-gradient(to top, #020307 12%, rgba(2,3,7,.82) 38%, transparent 66%) }
        .text { position: absolute; left: ${card.left}px; top: 0; bottom: 0; display: flex;
          flex-direction: column; justify-content: ${card.bottom ? "flex-end" : "center"};
          ${card.bottom ? `padding-bottom: ${card.left}px` : ""} }
        h1 { margin: 0 0 0 -.05em; font-size: ${card.name}px; font-weight: 600; line-height: .96; letter-spacing: -.04em }
        .tagline { margin: ${card.name * 0.3}px 0 0; font-size: ${card.tagline}px; line-height: 1.35; color: #cbd5e1 }
        .domain { margin: ${card.name * 0.26}px 0 0; font-size: ${card.domain}px; font-weight: 500; line-height: 1; color: #93c5fd }
      </style></head><body>
        <img class="globe" src="data:image/png;base64,${globe}">
        ${card.bottom ? '<div class="shade"></div>' : ""}
        <div class="text">
          <h1>${NAME}</h1>
          ${card.tagline ? `<p class="tagline">${TAGLINE}</p>` : ""}
          <p class="domain">${DOMAIN}</p>
        </div>
      </body></html>`,
      { waitUntil: "load" },
    );
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: new URL(card.file, outDir).pathname,
      type: "jpeg",
      quality: 88,
    });
    console.log(`public/og/${card.file}  ${card.width}×${card.height}`);
  }
} finally {
  await browser.close();
}
