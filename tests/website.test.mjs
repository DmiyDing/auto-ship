import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildSite, routes, origin } from '../website/build.mjs';
import { copy, guides } from '../website/content.mjs';
const source = path.resolve('website');
// Git may check text out with CRLF on Windows; compare semantic text consistently.
const readText = file => fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const htmlAt = (out,r) => readText(path.join(out,r,'index.html'));

test('Website builds eight reproducible pages with reciprocal languages, canonical and social metadata',()=>{
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'auto-ship-site-'));
 try {
  assert.equal(buildSite(out).length,8);
  for(const r of routes) {
   const html=htmlAt(out,r), locale=r.startsWith('/en/')?'en':'zh';
   assert.equal(html,htmlAt(source,r),`Stale generated page: ${r}`);
   assert.ok(html.includes(`<html lang="${copy[locale].lang}">`));
   assert.ok(html.includes(`<link rel="canonical" href="${origin}${r}">`));
   for(const lang of ['zh-CN','en','x-default']) assert.equal((html.match(new RegExp(`rel="alternate" hreflang="${lang}"`,'g'))||[]).length,1);
   for(const tag of ['og:title','og:description','og:image','twitter:title','twitter:description','twitter:image']) assert.match(html,new RegExp(`(?:property|name)="${tag}" content="[^"<]+"`));
   assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
   assert.ok(html.includes(`/assets/og-${locale}.png`));
   assert.equal((html.match(/<h1>/g)||[]).length,1);
   const schemas=[...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m=>JSON.parse(m[1]));
   if(r.includes('/guides/')) {
    assert.deepEqual(schemas.map(s=>s['@type']),['BreadcrumbList']);
    assert.equal(schemas[0].itemListElement.at(-1).item,origin+r);
    assert.match(html,/<pre[^>]*><code>/);
   } else {
    assert.deepEqual(schemas.map(s=>s['@type']),['SoftwareApplication','FAQPage']);
    assert.equal(schemas[0].identifier,'@dmiyding/auto-ship');
    assert.equal(schemas[0].runtimePlatform,'Node.js >= 20.11');
    assert.equal(schemas[0].featureList.length,4);
    assert.equal(schemas[0].license,'https://opensource.org/license/mit');
    assert.equal(schemas[0].isAccessibleForFree,true);
    for (const faq of schemas[1].mainEntity) {assert.ok(html.includes(faq.name));assert.ok(html.includes(faq.acceptedAnswer.text));}
    for (const kind of ['logo','overview']) for (const suffix of ['', '-dark']) assert.ok(html.includes(`/assets/${kind}-${locale}${suffix}.svg`));
   }
   for(const m of html.matchAll(/(?:href|src|srcset)="([^" ]+)"/g)) {
    const link=m[1];
    if(!link.startsWith('/')) continue;
    const [pathname,fragment]=link.split('#');
    const target=path.join(out,pathname.endsWith('/')?`${pathname}index.html`:pathname);
    assert.ok(fs.existsSync(target),`${r}: broken ${link}`);
    if(fragment) assert.ok(fs.readFileSync(target,'utf8').includes(`id="${fragment}"`),`${r}: missing ${link}`);
   }
   for(const m of html.matchAll(/rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)) {
    const target=m[2].slice(origin.length), targetHtml=htmlAt(out,target);
    assert.ok(targetHtml.includes(`href="${origin}${r}"`),`Missing reciprocal alternate ${r} -> ${target}`);
   }
  }
  for(const file of ['sitemap.xml','llms.txt']) assert.equal(readText(path.join(out,file)),readText(path.join(source,file)));
 } finally {fs.rmSync(out,{recursive:true,force:true});}
});

test('Website sitemap, LLM guide inventory and static PNG dimensions stay complete',()=>{
 const sitemap=fs.readFileSync(path.join(source,'sitemap.xml'),'utf8'), llms=fs.readFileSync(path.join(source,'llms.txt'),'utf8');
 assert.deepEqual([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]).sort(),routes.map(r=>origin+r).sort());
 assert.equal((sitemap.match(/<xhtml:link /g)||[]).length,24);
 for(const r of routes) assert.ok(llms.includes(origin+r));
 for(const host of ['codex','claude-code','cursor','grok-build','antigravity']) assert.ok(llms.includes(`npx @dmiyding/auto-ship install ${host}`));
 assert.doesNotMatch(llms,/If the npm version is unavailable/);
 for(const text of ['L1:','L2:','L3:','Node.js >= 20.11','MIT','50%']) assert.ok(llms.includes(text));
 assert.equal(guides.length,3);
 for(const locale of ['zh','en']) {
  const png=fs.readFileSync(path.join(source,`assets/og-${locale}.png`));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1200); assert.equal(png.readUInt32BE(20),630);
 }
});
