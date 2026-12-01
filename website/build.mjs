import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copy, guides, install, repo } from './content.mjs';
const source = path.dirname(fileURLToPath(import.meta.url));
export const origin = 'https://autoship.' + 'ding' + 'dada.dev';
export const route = (locale, slug = '') => `${locale === 'en' ? '/en' : ''}/${slug ? `guides/${slug}/` : ''}`;
export const routes = ['zh', 'en'].flatMap(locale => [route(locale), ...guides.map(g => route(locale, g.slug))]);
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const json = data => `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`;
const alternates = slug => [['zh-CN','zh'], ['en','en'], ['x-default','zh']].map(([lang,locale]) => `<link rel="alternate" hreflang="${lang}" href="${origin}${route(locale,slug)}">`).join('\n');
const picture = (kind,locale,alt,width,height) => `<picture><source media="(prefers-color-scheme: dark)" srcset="/assets/${kind}-${locale}-dark.svg"><img src="/assets/${kind}-${locale}.svg" width="${width}" height="${height}" alt="${esc(alt)}"></picture>`;
const guideLinks = (locale,exclude) => `<ul class="guide-links">${guides.filter(g => g.slug !== exclude).map(g => `<li><a href="${route(locale,g.slug)}"><span>${esc(g[locale].title)}</span><span class="guide-arrow">${esc(copy[locale].readGuide)}</span></a></li>`).join('')}</ul>`;

function page(locale, guide) {
 const c = copy[locale], slug = guide?.slug || '', url = origin + route(locale,slug), title = guide?.[locale].title || c.title, description = guide?.[locale].answer || c.description;
 const image = `${origin}/assets/og-${locale}.png`;
 const schemas = guide ? [ {'@context':'https://schema.org','@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:c.home,item:origin+route(locale)},{'@type':'ListItem',position:2,name:title,item:url}]} ] : [
 {'@context':'https://schema.org','@type':'SoftwareApplication',name:'auto-ship',url,description:c.description,applicationCategory:'DeveloperApplication',operatingSystem:'macOS, Linux, Windows',runtimePlatform:'Node.js >= 20.11',softwareRequirements:'Node.js >= 20.11 and Git',license:'https://opensource.org/license/mit',isAccessibleForFree:true,downloadUrl:'https://www.npmjs.com/package/@dmiyding/auto-ship',identifier:'@dmiyding/auto-ship',sameAs:repo,featureList:['Claude Code','Codex','Cursor / Grok Build','Antigravity'],inLanguage:c.lang},
 {'@context':'https://schema.org','@type':'FAQPage',inLanguage:c.lang,mainEntity:c.faqs.map(([q,a])=>({'@type':'Question',name:q,acceptedAnswer:{'@type':'Answer',text:a}}))} ];

 const content = guide ? `<article class="guide">
  <nav class="breadcrumbs" aria-label="${locale==='zh'?'面包屑':'Breadcrumb'}"><a href="${route(locale)}">${c.home}</a> / ${c.guides}</nav>
  <p class="eyebrow">PRACTICAL GUIDE · MIT OPEN SOURCE</p>
  <h1>${esc(title)}</h1>
  <p class="lead">${esc(guide[locale].answer)}</p>
  <div class="code-window"><div class="terminal-bar"><span class="dots"><i></i><i></i><i></i></span><span>CLI</span><button type="button" class="copy-btn-dark" data-copy-target="guide-code" data-copied="${esc(c.copiedCmd)}" data-copied-btn="${esc(c.copiedBtn)}" data-fallback="${esc(c.fallback)}">${esc(c.copyCmd)}</button></div><pre id="guide-code" tabindex="0"><code>${esc(guide.code)}</code></pre></div>
  ${guide[locale].sections.map(([h,p])=>`<section><h2>${esc(h)}</h2><p>${esc(p)}</p></section>`).join('')}
  <div class="guide-refs"><a href="${route(locale)}#install">${c.install} ↓</a><a href="${repo}/blob/main/docs/030-relay-handoff.md">${locale==='zh'?'接力协议源码文档 ↗':'Handoff protocol reference ↗'}</a><a href="${repo}/blob/main/adapters/${slug.startsWith('claude')?'claude-code':slug.startsWith('codex')?'codex/skills/auto-ship':'cursor'}/${slug.startsWith('claude')?'README.md':'SKILL.md'}">${locale==='zh'?'适配器参考 ↗':'Adapter reference ↗'}</a></div>
  <h2>${c.related}</h2>${guideLinks(locale,slug)}
 </article>` : `<section class="hero">
  <div class="hero-badge"><span class="hero-dot" aria-hidden="true"></span><span>${esc(c.badge)}</span></div>
  <h1>${c.hero}</h1>
  <p class="lead">${esc(c.lead)}</p>
  <div class="actions">
   <a class="button primary" href="#install">${esc(c.start)}</a>
   <a class="button" href="#npx-install">${esc(c.npxJump)}</a>
   <a class="button" href="${repo}">${esc(c.source)}</a>
  </div>
  <div class="host-strip" aria-label="${locale==='zh'?'支持的 AI 工具':'Supported AI hosts'}">${c.hosts.map(([name,tier])=>`<span class="host-pill"><strong>${esc(name)}</strong><span class="host-tier">${esc(tier)}</span></span>`).join('')}</div>
  <div class="terminal-proof">
   <div class="terminal-bar"><span class="dots"><i></i><i></i><i></i></span><span>${esc(c.terminalTitle)}</span><span>${esc(c.preview)}</span></div>
   <div class="terminal-body"><div class="terminal-line">${esc(c.terminalBanner)}</div><div class="terminal-note">${esc(c.terminalNote)}</div></div>
  </div>
 </section>
 <section class="overview-wrap" aria-label="${esc(c.overview)}"><div class="overview">${picture('overview',locale,c.overview,1200,640)}</div></section>
 <section class="features-section">
  <div class="section-head"><p class="eyebrow">${esc(c.featuresEyebrow)}</p><h2>${esc(c.featuresTitle)}</h2><p>${esc(c.featuresLead)}</p></div>
  <div class="features">${c.features.map(([tag,h,p,contrast])=>`<article class="feature-card"><span class="feature-tag">${esc(tag)}</span><h3>${esc(h)}</h3><p>${esc(p)}</p><div class="contrast-pill"><strong>✓</strong> ${esc(contrast)}</div></article>`).join('')}</div>
 </section>
 <section id="install">
  <div class="section-head"><p class="eyebrow">GET STARTED</p><h2>${esc(c.installTitle)}</h2><p>${esc(c.installLead)}</p></div>
  <div class="install-grid">
   <div class="install-card">
    <div class="install-card-head">
     <div><span class="step-badge">${esc(c.beginnerBadge)}</span><h3>${esc(c.beginnerTitle)}</h3></div>
     <button id="copy" type="button" class="primary small" data-copied="${esc(c.copied)}" data-fallback="${esc(c.fallback)}">${esc(c.copy)}</button>
    </div>
    <div class="code-window"><div class="terminal-bar"><span class="dots"><i></i><i></i><i></i></span><span>Prompt → AI</span></div><pre id="install-prompt" tabindex="0">${esc(c.prompt)}</pre></div>
    <p id="copy-status" role="status" aria-live="polite"></p>
   </div>
   <div class="install-card" id="npx-install">
    <div class="install-card-head">
     <div><span class="step-badge dev">${esc(c.devBadge)}</span><h3>${esc(c.devTitle)}</h3></div>
     <button type="button" class="small" data-copy-target="npx-code" data-status-target="npx-status" data-copied="${esc(c.copiedCmd)}" data-copied-btn="${esc(c.copiedBtn)}" data-fallback="${esc(c.fallback)}">${esc(c.copyCmd)}</button>
    </div>
    <div class="code-window"><div class="terminal-bar"><span class="dots"><i></i><i></i><i></i></span><span>@dmiyding/auto-ship</span></div><pre id="npx-code" tabindex="0"><code>${esc(install)}</code></pre></div>
    <p id="npx-status" class="muted" role="status" aria-live="polite" style="min-height:1.4em;margin:10px 0 0"></p>
    <div class="install-foot"><span>${esc(c.caution)}</span><a href="${repo}/blob/main/SETUP.md">${esc(c.setup)} ↗</a></div>
   </div>
  </div>
 </section>
 <section id="usage">
  <div class="section-head"><p class="eyebrow">${esc(c.usageEyebrow)}</p><h2>${esc(c.usageTitle)}</h2><p>${esc(c.usageLead)}</p></div>
  <div class="usage-grid">${c.usageCards.map(([title,sub,prompt],idx)=>`<article class="usage-card"><div class="usage-card-top"><h3>${esc(title)}</h3><button type="button" class="small" data-copy-target="usage-prompt-${idx}" data-status-target="usage-status-${idx}" data-copied="${esc(c.copiedPrompt)}" data-copied-btn="${esc(c.copiedBtn)}" data-fallback="${esc(c.fallback)}">${esc(c.copyPromptBtn)}</button></div><p>${esc(sub)}</p><blockquote class="usage-quote" id="usage-prompt-${idx}">${esc(prompt)}</blockquote><div class="copy-status-inline" id="usage-status-${idx}" role="status" aria-live="polite"></div></article>`).join('')}</div>
 </section>
 <section id="guides">
  <div class="section-head"><p class="eyebrow">${esc(c.guidesEyebrow)}</p><h2>${esc(c.guides)}</h2><p>${esc(c.guidesLead)}</p></div>
  ${guideLinks(locale)}
 </section>
 <section id="faq">
  <div class="section-head"><p class="eyebrow">${esc(c.faqEyebrow)}</p><h2>${esc(c.faqTitle)}</h2></div>
  <div class="faq-grid">${c.faqs.map(([q,a])=>`<article class="faq-item"><h3>${esc(q)}</h3><p>${esc(a)}</p></article>`).join('')}</div>
 </section>`;

 return `<!doctype html>
<html lang="${c.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${url}">
${alternates(slug)}
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml"><meta name="color-scheme" content="light dark">
<meta property="og:type" content="${guide?'article':'website'}"><meta property="og:site_name" content="auto-ship"><meta property="og:locale" content="${locale==='zh'?'zh_CN':'en_US'}"><meta property="og:locale:alternate" content="${locale==='zh'?'en_US':'zh_CN'}"><meta property="og:url" content="${url}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(c.title)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${image}"><meta name="twitter:image:alt" content="${esc(c.title)}">
<link rel="stylesheet" href="/style.css">${schemas.map(json).join('\n')}</head><body>
<div class="site-header-wrap"><header><a href="${route(locale)}" aria-label="auto-ship ${c.home}">${picture('logo',locale,'auto-ship',356,88)}</a><nav aria-label="${locale==='zh'?'主导航':'Main navigation'}"><a href="${route(locale)}#install">${c.install}</a><a href="${route(locale)}#usage">${c.usage}</a><a href="${route(locale)}#guides">${c.guides}</a><a href="${route(locale==='zh'?'en':'zh',slug)}" lang="${locale==='zh'?'en':'zh-CN'}" hreflang="${locale==='zh'?'en':'zh-CN'}">${c.switch}</a><a class="nav-cta" href="${repo}">GitHub ↗</a></nav></header></div>
<main>${content}</main><footer><span>auto-ship · ${c.free}</span><a href="https://www.npmjs.com/package/@dmiyding/auto-ship">npm</a><a href="${repo}/blob/main/LICENSE">MIT</a><a href="/llms.txt">llms.txt</a><a href="/sitemap.xml">Sitemap</a></footer><script src="/app.js" defer></script></body></html>\n`;
}

export function buildSite(out = source) {
 fs.mkdirSync(out,{recursive:true});
 if (path.resolve(out)!==source) for (const item of ['style.css','app.js','assets','CNAME','robots.txt']) fs.cpSync(path.join(source,item),path.join(out,item),{recursive:true});
 for(const locale of ['zh','en']) for(const guide of [undefined,...guides]) {const dest=path.join(out,route(locale,guide?.slug),'index.html');fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,page(locale,guide));}
 fs.writeFileSync(path.join(out,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${routes.map(r=>{const slug=r.split('/guides/')[1]?.replace(/\/$/,'') || '';return `<url><loc>${origin}${r}</loc>${[['zh-CN','zh'],['en','en'],['x-default','zh']].map(([lang,locale])=>`<xhtml:link rel="alternate" hreflang="${lang}" href="${origin}${route(locale,slug)}"/>`).join('')}</url>`;}).join('\n')}\n</urlset>\n`);
 fs.writeFileSync(path.join(out,'llms.txt'),`# auto-ship\n\n> Forever free MIT open-source engineering delivery assistant. 零运行时依赖、永久免费 MIT 开源。\n\nPackage: @dmiyding/auto-ship\nRequires: Node.js >= 20.11 and Git. Platforms: macOS, Linux, Windows.\nFour host families: Claude Code, Codex, Cursor / Grok Build, Antigravity.\n\n## Installation\n\nAdd --dry-run first to inspect the destination. Use --force only to refresh auto-ship. Cursor / Grok Build --target is the project path. Restart Claude Code and verify /hooks after installing hooks.\n\n\`\`\`sh\n${install}\n\`\`\`\n\n## Assurance boundaries\n\n- L1: skill and project-rule instructions depend on the AI following them. Cursor / Grok Build and Antigravity do not claim L3 interception.\n- L2: deterministic local CLI checks for strict JSON, CAS revision, confirmed briefs, HEAD + dirty-tree digest, stale review invalidation, monotonic budgets and atomic handoff claims. Codex adds telemetry and handoff support when available.\n- L3: depends on actual loaded host capabilities. Optional Claude Code hooks gate matching tasks and sessions with unconfirmed briefs or unknown effects. They are not a full sandbox and do not prove evidence authenticity.\n\n## Core FAQ\n\n${copy.en.faqs.map(([q,a])=>`### ${q}\n${a}`).join('\n\n')}\n\n## Official pages and guides\n\n${['zh','en'].map(locale=>`- [${copy[locale].home}](${origin}${route(locale)})\n${guides.map(g=>`- [${g[locale].title}](${origin}${route(locale,g.slug)})`).join('\n')}`).join('\n')}\n\n## Source and protocol\n\n- [Source and MIT license](${repo})\n- [Setup](${repo}/blob/main/SETUP.md)\n- [State and delivery](${repo}/blob/main/docs/020-state-and-delivery.md)\n- [Relay handoff](${repo}/blob/main/docs/030-relay-handoff.md)\n`);
 return routes;
}
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {buildSite(process.argv[2]);console.log(`Built ${routes.length} pages.`);}
