# Website / 官网

A dependency-free static bilingual site. `content.mjs` holds the shared copy and three paired guides; `build.mjs` generates eight HTML pages, `sitemap.xml` and `llms.txt`. Edit the source, then regenerate the committed output:

```sh
npm run build:site
npm run test:site
npm test
npm run test:hygiene
git diff --check
```

`npm run build:site -- <output-directory>` creates a standalone deployment directory containing only generated pages and public assets. GitHub Pages builds and uploads this directory. No runtime or production dependencies are added.

`npm run test:site:responsive` runs an optional Playwright browser check for all eight pages at 1360px and 390px in light and dark themes, including language switching, image loading, console health, clipboard behavior and horizontal overflow. Install Playwright in an external tools directory; supply its absolute `index.mjs` location through `PLAYWRIGHT_MODULE`. Use `CHROME_PATH` for an existing Chrome executable, and optional `SCREENSHOT_DIR` for screenshots outside the repository. Browser plugin not available in the implementation session; validation used Playwright with local Chrome.

分享图是固定 1200 × 630 PNG，分别使用中英文文案与高对比浅色背景，确保社交平台不支持 SVG 或深色主题时仍可清晰阅读。首页的 FAQ 内容与 JSON-LD 使用同一份数据。"50%" 仅指示例中审核请求从两次降至一次，不承诺 token 或费用节省幅度。

Guide examples use placeholder task paths and revisions. Initialize a task before checkpointing; replace revision, session and handoff ID with current values. Protocol commands run from a source checkout; installed skills expose the CLI under `runtime/core/bin/auto-ship.mjs`.
