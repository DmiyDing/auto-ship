// Optional browser tooling is installed outside this dependency-free project.
// PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs npm run test:site:responsive
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { routes } from './build.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root=path.resolve('website');
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const file=path.resolve(root,`.${decodeURIComponent(url.pathname)}`,url.pathname.endsWith('/')?'index.html':'');
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',types[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
 browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 const base=`http://127.0.0.1:${server.address().port}`;
 for(const width of [1360,390]) for(const colorScheme of ['light','dark']) {
  const context=await browser.newContext({viewport:{width,height:900},colorScheme,permissions:['clipboard-read','clipboard-write']});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400) errors.push(`${r.status()} ${r.url()}`);});
  for(const r of routes){
   assert.equal((await page.goto(base+r)).status(),200);
   await page.evaluate(()=>document.fonts.ready);
   assert.ok((await page.title()).length>10);
   assert.equal(await page.locator('h1').count(),1);
   assert.ok((await page.locator('main').innerText()).length>300);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`Overflow ${width} ${colorScheme} ${r}`);
   assert.equal(await page.locator('img').evaluateAll(imgs=>imgs.every(i=>i.complete&&i.naturalWidth>0)),true);
   const toggle=page.locator('header a[hreflang]');
   const target=await toggle.getAttribute('href');
   await toggle.click(); assert.equal(new URL(page.url()).pathname,target);
   if(!r.includes('/guides/')) {
    await page.goto(base+r);await page.locator('#copy').click();
    await page.waitForFunction(()=>document.querySelector('#copy-status').textContent.length>5);
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),await page.locator('#install-prompt').textContent());
   }
   if(process.env.SCREENSHOT_DIR){fs.mkdirSync(process.env.SCREENSHOT_DIR,{recursive:true});await page.goto(base+r);await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,`${width}-${colorScheme}-${r.replaceAll('/','_')}.png`),fullPage:true});}
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log('PASS: 8 pages × 2 viewports × 2 themes; no overflow/errors, images, language switches and copy controls.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
