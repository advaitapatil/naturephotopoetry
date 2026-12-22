// Turns content/*.md and photos/* into a static site in dist/.
//   node build.mjs            the site
//   node build.mjs --single   also writes preview.html, every page in one file (large photos load from img/)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import site from './site.config.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'dist');
const at = (...p) => path.join(ROOT, ...p);
let single = false;
const base = new URL(site.url).pathname.replace(/\/$/, ''); // e.g. /poems when hosted in a subfolder

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const niceDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/* ---------- reading poems ---------- */

function parse(file, text) {
  const m = text.replace(/\r/g, '').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${file}: needs a header between two --- lines`);
  const meta = Object.fromEntries(m[1].split('\n').filter(Boolean).map(l => {
    const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  }));
  for (const k of ['title', 'date', 'photo']) if (!meta[k]) throw new Error(`${file}: missing "${k}:"`);
  if (!/^\d{4}-\d\d-\d\d$/.test(meta.date)) throw new Error(`${file}: date must look like 2026-12-22`);
  const slug = path.basename(file, '.md');
  const stanzas = m[2].replace(/^\n+|\s+$/g, '').split(/\n\s*\n/).map(s => s.split('\n'));
  return {
    ...meta, slug, stanzas, order: +(meta.order || 0),
    tags: (meta.tags || '').split(',').map(t => t.trim()).filter(Boolean),
    url: `/${meta.date.replaceAll('-', '/')}/${slug}/`,
  };
}

const line = l => esc(l.trim()).replace(/\*(.+?)\*/g, '<em>$1</em>');
const plain = l => l.trim().replace(/\*(.+?)\*/g, '$1');
const verse = p => {
  const loose = p.stanzas.length > 3 && p.stanzas.every(s => s.length === 1);
  return `<div class="verse${loose ? ' loose' : ''}">` + p.stanzas.map(s =>
    '<p>' + s.map(l => `<span${/^\s/.test(l) ? ' class="in"' : ''}>${line(l)}</span>`).join('\n') + '</p>').join('\n') + '</div>';
};

/* ---------- colour: each page takes its ground from the foot of its photograph ---------- */

function oklab(r, g, b) {
  [r, g, b] = [r, g, b].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
async function palette(file) {
  const { data, info } = await sharp(file).rotate().resize(48, 36, { fit: 'fill' }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  let n = 0, L = 0, a = 0, b = 0;
  const lights = [];
  for (let y = 22; y < 36; y++) for (let x = 0; x < 48; x++) {
    const i = (y * 48 + x) * info.channels, c = oklab(data[i], data[i + 1], data[i + 2]);
    lights.push(c[0]); L += c[0]; a += c[1]; b += c[2]; n++;
  }
  L /= n; a /= n; b /= n;
  const hue = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360, chroma = Math.hypot(a, b) * 1.3;
  const o = (l, c) => `oklch(${l} ${Math.min(c, chroma).toFixed(3)} ${hue.toFixed(0)})`;
  // Dark photographs settle to their own shadow tone, so black stays black.
  const shadow = Math.min(.2, Math.max(.09, lights.sort((x, y) => x - y)[n >> 2])).toFixed(3);
  return L < .6
    ? { ground: o(shadow, .045), ink: o(.95, .015), soft: o(.78, .03) }
    : { ground: o(.93, .03), ink: o(.26, .045), soft: o(.44, .05) };
}

/* ---------- photographs ---------- */

async function photo(p) {
  const src = at('photos', p.photo);
  await fs.access(src).catch(() => { throw new Error(`content/${p.slug}.md: photos/${p.photo} not found`); });
  const { width: w, height: h } = (await sharp(src).metadata()).autoOrient;
  const widths = [...new Set([640, 1280, 1920, 2880, 3840].map(x => Math.min(x, w)))];
  await fs.mkdir(path.join(OUT, 'img'), { recursive: true });
  await Promise.all([
    ...widths.map(x => sharp(src).rotate().resize(x).webp({ quality: 86 }).toFile(path.join(OUT, 'img', `${p.slug}-${x}.webp`))),
    sharp(src).rotate().resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 80 }).toFile(path.join(OUT, 'img', `${p.slug}-share.jpg`)),
  ]);
  Object.assign(p, { w, h, widths, colors: await palette(src) });
}
const href = u => single ? '#' + (u === '/' ? 'home' : u.split('/').filter(Boolean).at(-1)) : u;
const img = (p, sizes, eager) => single
  ? `<img data-p="${p.slug}"${eager ? ` data-full="img/${p.slug}-${p.widths.at(-1)}.webp"` : ''} alt="${esc(p.alt || '')}" width="${p.w}" height="${p.h}">`
  : `<img src="/img/${p.slug}-${p.widths[0]}.webp" srcset="${p.widths.map(x => `/img/${p.slug}-${x}.webp ${x}w`).join(', ')}" sizes="${sizes}" width="${p.w}" height="${p.h}" alt="${esc(p.alt || '')}"${eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}>`;
const tint = p => `--ground:${p.colors.ground};--ink:${p.colors.ink};--soft:${p.colors.soft}`;

/* ---------- pages ---------- */

const icon = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>';
const header = home => `<header class="top">
<a class="name" href="${href('/')}">${esc(site.title)}</a>${home ? `<p class="tagline">${esc(site.tagline)}</p>` : ''}
<nav aria-label="Main"><a href="${href('/about/')}">About</a><button type="button" id="find" aria-label="Search poems">${icon}</button></nav>
</header>`;
const searchBox = `<dialog id="search" aria-label="Search poems"><form method="dialog"><input id="q" type="search" placeholder="Search titles and lines" aria-label="Search titles and lines" autocomplete="off"><button>Close</button></form><ul id="hits"></ul><p id="none" hidden>No poem contains that. Try a single word, like “ocean”.</p></dialog>`;

const tile = p => `<li style="${tint(p)}"><a href="${href(p.url)}">${img(p, '(max-width:620px) 100vw, (max-width:1000px) 50vw, 33vw')}<span class="cap"><time datetime="${p.date}">${niceDate(p.date)}</time><strong>${esc(p.title)}</strong><i>${line(p.stanzas[0].slice(0, 2).join(' '))}</i></span></a></li>`;
const grid = ps => `<ul class="grid">${ps.map(tile).join('\n')}</ul>`;

function home(poems) {
  const [p, ...rest] = poems;
  return `<a class="lead" style="${tint(p)}" href="${href(p.url)}">${img(p, '100vw', true)}<span class="cap"><time datetime="${p.date}">${niceDate(p.date)}</time><strong>${esc(p.title)}</strong><i>${p.stanzas[0].slice(0, 4).map(l => `<span>${line(l)}</span>`).join('')}</i></span></a>
<h1 class="hide">${esc(site.title)}</h1>${grid(rest)}`;
}
const span = (l, cls = '') => `<span${cls ? ` class="${cls}"` : ''}>${line(l)}</span>`;
const heading = p => `<h1>${esc(p.title)}</h1><p class="when"><time datetime="${p.date}">${niceDate(p.date)}</time></p>`;
const tagLine = p => p.tags.length ? `<p class="tags">Tagged ${p.tags.map(t => `<a href="${href(`/tag/${slugify(t)}/`)}">${esc(t)}</a>`).join(', ')}</p>` : '';

const HERO = '(min-aspect-ratio:11/10) and (min-width:640px) 60vw, 100vw';

// Poems with a page of their own. Chosen with "layout:" in the poem's header.
const layouts = {
  // Pseudorandom Dimensions: the flower is cut into as many pieces as the poem has counted to.
  count(p, attrs) {
    const cuts = [2, 3, 4, 12, 24], words = ['two', 'three', 'four', 'twelve', 'twenty-four'];
    const stanza = s => `<div class="verse"><p>${span(s[0].replace(/\*/g, ''), 'num')}\n${s.slice(1).map(l => span(l)).join('\n')}</p></div>`;
    return `<article class="count"><div class="poem" ${attrs}><figure class="hero">${img(p, HERO, true)}</figure>
<div class="page">${heading(p)}${stanza(p.stanzas[0])}</div></div>
${p.stanzas.slice(1).map((s, i) => `<section class="n${cuts[i]}"><img src="${single ? '' : '/'}img/daisy-${cuts[i]}.webp" alt="The daisy cut into ${words[i]} pieces" width="1000" height="1000"${i ? ' loading="lazy"' : ''}>${stanza(s)}</section>`).join('\n')}
${tagLine(p)}</article>`;
  },
  // Tenacity: the poem stands in the dark where the eagle is looking.
  gaze(p, attrs) {
    const last = p.stanzas.length - 1;
    return `<article class="poem gaze" ${attrs}><div class="stage"><div class="head">${heading(p)}</div><figure>${img(p, '(min-width:900px) 76vw, 100vw', true)}</figure></div>
<div class="verse">${p.stanzas.map((s, i) => `<p${i === last ? ' class="end"' : ''}>${s.map((l, j) => span(l, i < last && !j ? 'open' : '')).join('\n')}</p>`).join('\n')}</div>${tagLine(p)}</article>`;
  },
};


function poem(p, newer, older) {
  const attrs = `${newer ? `data-prev="${href(newer.url)}" ` : ''}${older ? `data-next="${href(older.url)}" ` : ''}style="--ar:${(p.w / p.h).toFixed(4)}"`;
  if (p.layout && !layouts[p.layout]) throw new Error(`content/${p.slug}.md: no layout called "${p.layout}"`);
  if (p.layout) return layouts[p.layout](p, attrs);
  return `<article class="poem" ${attrs}><figure class="hero">${img(p, HERO, true)}</figure>
<div class="page"><h1>${esc(p.title)}</h1><p class="when"><time datetime="${p.date}">${niceDate(p.date)}</time>${p.place ? `<span>${esc(p.place)}</span>` : ''}</p>
${verse(p)}
${p.tags.length ? `<p class="tags">Tagged ${p.tags.map(t => `<a href="${href(`/tag/${slugify(t)}/`)}">${esc(t)}</a>`).join(', ')}</p>` : ''}</div></article>`;
}
const about = p => `<article class="lake">${img(p, '(max-width:620px) 250vw, 100vw', true)}<div><h1>About</h1><p>${esc(site.about)}</p></div></article>`;
const tagPage = (t, ps) => `<div class="tagged"><h1>${esc(t)}</h1></div>${grid(ps)}`;

const shell = ({ title, desc, body, url, colors, image, type = 'website' }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${site.url}${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="${type}"><meta property="og:url" content="${site.url}${url}">
${image ? `<meta property="og:image" content="${site.url}/img/${image}-share.jpg"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/oswald-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
</head>
<body${url === '/' ? ' class="home"' : ''}${colors ? ` style="${tint({ colors })}"` : ''}>
${header(url === '/')}
<main>${body}</main>
${searchBox}
<script src="/site.js" defer></script>
</body>
</html>
`;

async function write(rel, text) {
  const f = path.join(OUT, rel);
  await fs.mkdir(path.dirname(f), { recursive: true });
  if (base && /\.(html|css|js)$/.test(rel)) text = text
    .replace(/((?:href|src|srcset|data-prev|data-next)="|url\(|fetch\(')\//g, `$1${base}/`).replace(/(\dw, )\//g, `$1${base}/`);
  await fs.writeFile(f, text);
}

/* ---------- build ---------- */

await fs.rm(OUT, { recursive: true, force: true });
const files = (await fs.readdir(at('content'))).filter(f => f.endsWith('.md'));
const poems = await Promise.all(files.map(async f => parse(f, await fs.readFile(at('content', f), 'utf8'))));
poems.sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);
for (const p of poems) await photo(p);

const tags = new Map();
for (const p of poems) for (const t of p.tags) tags.set(t, [...(tags.get(t) || []), p]);
const cover = poems.find(p => p.slug === 'liminality') || poems[0];
const index = poems.map(p => ({ t: p.title, d: niceDate(p.date), u: base + p.url, x: p.stanzas.flat().map(plain).join('\n') }));

await write('index.html', shell({ title: site.title, desc: site.tagline, url: '/', body: home(poems), image: poems[0].slug }));
await Promise.all(poems.map((p, i) => write(p.url + 'index.html', shell({
  title: `${p.title} – ${site.title}`, desc: p.stanzas[0].map(plain).join(' '), url: p.url, colors: p.colors, image: p.slug, type: 'article',
  body: poem(p, poems[i - 1], poems[i + 1]),
}))));
await write('about/index.html', shell({ title: `About – ${site.title}`, desc: site.about, url: '/about/', colors: cover.colors, image: cover.slug, body: about(cover) }));
for (const [t, ps] of tags) await write(`tag/${slugify(t)}/index.html`, shell({ title: `${t} – ${site.title}`, desc: `Poems tagged ${t}`, url: `/tag/${slugify(t)}/`, body: tagPage(t, ps) }));
await write('404.html', shell({ title: `Page not found – ${site.title}`, desc: '', url: '/404.html', colors: cover.colors, body: `<div class="page lost"><h1>Page not found</h1><div class="verse prose"><p>There is no poem at this address. <a href="/">See all the poems</a>.</p></div></div>` }));
await write('search.json', JSON.stringify(index));

await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/about/', ...poems.map(p => p.url)].map(u => `<url><loc>${site.url}${u}</loc></url>`).join('')}</urlset>`);
await write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site.url}/sitemap.xml\n`);
await write('icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path fill="#1c3a44" d="M0 0h32v32H0z"/><circle cx="21" cy="10" r="4" fill="#f3c45f"/><path fill="#dfe9ea" d="m0 26 11-14 8 10 4-4 9 8v6H0z"/></svg>`);
for (const f of ['style.css', 'site.js']) await write(f, await fs.readFile(at('src', f), 'utf8'));
for (const f of await fs.readdir(at('layouts'))) await fs.copyFile(at('layouts', f), path.join(OUT, 'img', f));
await fs.cp(at('fonts'), path.join(OUT, 'fonts'), { recursive: true });
console.log(`Built ${poems.length} poems into dist/`);
if (site.url.includes('example.com')) console.log('Reminder: set your real address in site.config.mjs before publishing.');

if (process.argv.includes('--single')) {
  single = true;
  const b64 = async f => (await fs.readFile(f)).toString('base64');
  let css = await fs.readFile(at('src', 'style.css'), 'utf8');
  for (const f of await fs.readdir(at('fonts'))) css = css.replace(`/fonts/${f}`, `data:font/woff2;base64,${await b64(at('fonts', f))}`);
  const photos = {};
  for (const p of poems) photos[p.slug] = 'data:image/webp;base64,' + await b64(path.join(OUT, 'img', `${p.slug}-1280.webp`));
  const view = (id, title, body, colors) => `<template id="v-${id}" data-title="${esc(title)}" data-tint="${colors ? tint({ colors }) : ''}">${body}</template>`;
  const js = await fs.readFile(at('src', 'site.js'), 'utf8');
  await fs.writeFile(at('preview.html'), `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(site.title)}</title>
<meta name="claude:search" content="A photography and poetry blog: a mosaic of nature photographs, each opening a poem set on a ground colour drawn from its own photo. Browse the grid, read a poem, step to the next, or search lines and titles.">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head><body>
${header(true)}<main></main>${searchBox}
${view('home', site.title, home(poems))}
${poems.map((p, i) => view(p.slug, p.title, poem(p, poems[i - 1], poems[i + 1]), p.colors)).join('\n')}
${view('about', 'About', about(cover), cover.colors)}
${[...tags].map(([t, ps]) => view(slugify(t), t, tagPage(t, ps))).join('\n')}
<script>window.INDEX=${JSON.stringify(index.map(x => ({ ...x, u: href(x.u) }))).replaceAll('<', '\\u003c')};
{const P=${JSON.stringify(photos)};
const show=()=>{const v=document.getElementById('v-'+(location.hash.slice(1)||'home'))||document.getElementById('v-home');
const m=document.querySelector('main');m.replaceChildren(v.content.cloneNode(true));document.body.style.cssText=v.dataset.tint;document.body.className=v.id==='v-home'?'home':'';
m.querySelectorAll('img[data-p]').forEach(i=>{i.src=P[i.dataset.p];const f=i.dataset.full;if(f){const n=new Image();n.onload=()=>i.src=f;n.src=f}});scrollTo(0,0)};
addEventListener('hashchange',show);show()}</script>
<script>${js}</script></body></html>`);
  console.log('Wrote preview.html');
}
