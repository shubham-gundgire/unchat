const fs = require('fs');
const path = require('path');
const net = require('net');
const dns = require('dns').promises;
const cheerio = require('cheerio');

// ---- Reading a document into ordered parts ----
//
// Every format comes out the same way: a list of parts in reading order (the
// pages of a PDF, the slides of a deck, the sections of a Word or text file),
// each with its text, plus the pictures found and the part each one sits in.

const MAX_PARTS = Number(process.env.MAX_DOCUMENT_PAGES) || 600;
const MAX_IMAGES = Number(process.env.MAX_DOCUMENT_IMAGES) || 40;
const MIN_IMAGE_SIDE = Number(process.env.MIN_DOCUMENT_IMAGE_PX) || 140;
const OCR_MAX_PAGES = Number(process.env.OCR_MAX_PAGES) || 60;
const SECTION_CHARS = 3200;

const tidy = (text) =>
  String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Runs jobs a few at a time, keeping their order. */
async function inBatches(items, size, job) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

/**
 * Lines printed on most pages (a running title, a page number) say nothing
 * about the page and pollute every search. Only the first two and last two
 * lines of a page are looked at, and a line is dropped only when the same line
 * (digits aside) opens or closes at least three pages in ten.
 */
function stripRunningLines(pages) {
  if (pages.length < 6) return pages;
  const keyOf = (line) => line.trim().replace(/\d+/g, '#').toLowerCase();
  const counts = new Map();
  const edges = (text) => {
    const lines = text.split('\n').filter((l) => l.trim());
    return [...lines.slice(0, 2), ...lines.slice(-2)];
  };
  for (const p of pages) {
    for (const k of new Set(edges(p.text).map(keyOf))) {
      if (k.length >= 2 && k.length <= 90) counts.set(k, (counts.get(k) || 0) + 1);
    }
  }
  const running = new Set([...counts].filter(([, n]) => n >= Math.max(4, pages.length * 0.3)).map(([k]) => k));
  if (running.size === 0) return pages;
  return pages.map((p) => {
    const lines = p.text.split('\n');
    const live = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
    const edge = new Set([...live.slice(0, 2), ...live.slice(-2)]);
    return { ...p, text: tidy(lines.filter((l, i) => !(edge.has(i) && running.has(keyOf(l)))).join('\n')) };
  });
}

/** A picture, made small enough to store and to show: JPEG on white, longest side 1400. */
async function normalisePicture(bytes) {
  const { loadImage, createCanvas } = require('@napi-rs/canvas');
  const img = await loadImage(Buffer.from(bytes));
  if (!img.width || !img.height) throw new Error('empty picture');
  const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  // A picture that is one flat colour (a rule, a background block) is not content.
  const probe = ctx.getImageData(0, 0, w, h).data;
  let min = 255;
  let max = 0;
  const step = Math.max(4, Math.floor(probe.length / 4 / 4000) * 4);
  for (let i = 0; i < probe.length; i += step) {
    const lum = (probe[i] + probe[i + 1] + probe[i + 2]) / 3;
    if (lum < min) min = lum;
    if (lum > max) max = lum;
  }
  if (max - min < 12) throw new Error('flat picture');
  return { buffer: canvas.toBuffer('image/jpeg', 86), mime: 'image/jpeg', width: w, height: h, sourceWidth: img.width, sourceHeight: img.height };
}

/** Keeps pictures worth showing: big enough, not a strip, each one once. */
async function collectPictures(raw) {
  const crypto = require('crypto');
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (out.length >= MAX_IMAGES) break;
    try {
      const hash = crypto.createHash('sha1').update(item.bytes).digest('hex');
      if (seen.has(hash)) continue;
      seen.add(hash);
      const pic = await normalisePicture(item.bytes);
      if (pic.sourceWidth < MIN_IMAGE_SIDE || pic.sourceHeight < MIN_IMAGE_SIDE) continue;
      const ratio = pic.width / pic.height;
      if (ratio > 6 || ratio < 1 / 6) continue;
      out.push({ page: item.page, ...pic });
    } catch {
      // A format the server cannot draw (EMF, a broken stream): leave it out.
    }
  }
  return out;
}

async function extractPdf(filePath, { ocrPage } = {}) {
  const { PDFParse } = require('pdf-parse');
  const parser = new PDFParse({ data: fs.readFileSync(filePath) });
  try {
    const result = await parser.getText();
    const total = result.total || (result.pages || []).length;
    let pages = (result.pages || []).slice(0, MAX_PARTS).map((p) => ({ n: p.num, title: '', text: tidy(p.text) }));

    // A page with no text layer is a scan or a full-page figure: read it by sight.
    const blank = pages.filter((p) => p.text.length < 30).map((p) => p.n);
    let readBySight = 0;
    const scans = new Set();
    if (blank.length > 0 && ocrPage) {
      const todo = blank.slice(0, OCR_MAX_PAGES);
      await inBatches(todo, 4, async (n) => {
        try {
          const shot = await parser.getScreenshot({ partial: [n], scale: 1.6, imageBuffer: true, imageDataUrl: false });
          const data = shot.pages?.[0]?.data;
          if (!data) return;
          const text = tidy(await ocrPage(Buffer.from(data), n));
          if (text) {
            pages.find((p) => p.n === n).text = text;
            readBySight += 1;
            scans.add(n);
          }
        } catch (err) {
          console.warn(`[extract] page ${n} could not be read by sight: ${err.message}`);
        }
      });
    }
    pages = stripRunningLines(pages);

    let raw = [];
    try {
      const found = await parser.getImage({ imageThreshold: MIN_IMAGE_SIDE, imageBuffer: true, imageDataUrl: false });
      for (const p of found.pages || []) {
        if (p.pageNumber > MAX_PARTS) break;
        // The picture on a scanned page is the page itself, already read.
        if (scans.has(p.pageNumber)) continue;
        for (const img of p.images || []) if (img.data) raw.push({ page: p.pageNumber, bytes: img.data });
      }
    } catch (err) {
      console.warn('[extract] pictures could not be read:', err.message);
      raw = [];
    }
    // Embedded pictures arrive as raw pixels; give each a real image encoding.
    const encoded = [];
    for (const item of raw.slice(0, MAX_IMAGES * 3)) {
      try {
        encoded.push({ page: item.page, bytes: await pixelsToPng(item, parser) });
      } catch {
        // Not drawable.
      }
    }
    return {
      format: 'pdf',
      unit: 'page',
      totalParts: total,
      pages,
      images: await collectPictures(encoded),
      readBySight,
      unreadPages: Math.max(0, blank.length - readBySight),
    };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

/** pdf-parse hands back either an encoded picture or bare pixels; return encoded bytes. */
async function pixelsToPng(item) {
  const bytes = Buffer.from(item.bytes);
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (isPng || isJpeg) return bytes;
  throw new Error('unknown picture encoding');
}

/** Splits long running text into parts at paragraph breaks. */
function splitBySize(text, size = SECTION_CHARS) {
  const paras = tidy(text).split(/\n{2,}/);
  const parts = [];
  let current = '';
  for (const para of paras) {
    if (current && current.length + para.length > size) {
      parts.push(current);
      current = '';
    }
    if (para.length > size * 1.5) {
      for (let i = 0; i < para.length; i += size) parts.push(para.slice(i, i + size));
      continue;
    }
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Text with markdown-style headings ("# ", "## ") becomes one part per
 * heading; a part that is still long is split by size and keeps its heading.
 */
function sectionsFromMarked(text) {
  const lines = tidy(text).split('\n');
  const blocks = [];
  let current = { title: '', lines: [] };
  for (const line of lines) {
    const m = /^(#{1,3})\s+(.{2,140})$/.exec(line.trim());
    if (m) {
      if (current.lines.join('').trim()) blocks.push(current);
      current = { title: m[2].replace(/[#*_`]+/g, '').trim(), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join('').trim()) blocks.push(current);
  const pages = [];
  for (const b of blocks) {
    for (const part of splitBySize(b.lines.join('\n'))) {
      pages.push({ n: pages.length + 1, title: b.title, text: part });
      if (pages.length >= MAX_PARTS) return pages;
    }
  }
  return pages;
}

async function extractDocx(filePath) {
  const mammoth = require('mammoth');
  const raw = [];
  const { value: html } = await mammoth.convertToHtml(
    { path: filePath },
    {
      convertImage: mammoth.images.imgElement(async (image) => {
        const bytes = await image.read();
        raw.push({ bytes });
        return { src: `forma-picture:${raw.length - 1}` };
      }),
    }
  );
  const $ = cheerio.load(html);
  const lines = [];
  const pictureLine = new Map(); // picture index -> line index
  const walk = (el) => {
    const tag = (el.tagName || '').toLowerCase();
    const $el = $(el);
    $el.find('img').each((_, img) => {
      const m = /^forma-picture:(\d+)$/.exec($(img).attr('src') || '');
      if (m) pictureLine.set(Number(m[1]), lines.length);
    });
    if (/^h[1-6]$/.test(tag)) {
      const t = $el.text().replace(/\s+/g, ' ').trim();
      if (t) lines.push(`${'#'.repeat(Math.min(3, Number(tag[1])))} ${t}`, '');
    } else if (tag === 'table') {
      $el.find('tr').each((_, tr) => {
        const cells = $(tr).find('th, td').map((__, c) => $(c).text().replace(/\s+/g, ' ').trim()).get();
        if (cells.some(Boolean)) lines.push(`| ${cells.join(' | ')} |`);
      });
      lines.push('');
    } else if (tag === 'ul' || tag === 'ol') {
      $el.children('li').each((i, li) => {
        const t = $(li).text().replace(/\s+/g, ' ').trim();
        if (t) lines.push(`${tag === 'ol' ? `${i + 1}.` : '-'} ${t}`);
      });
      lines.push('');
    } else if (tag === 'p') {
      const t = $el.text().replace(/\s+/g, ' ').trim();
      if (t) lines.push(t, '');
    } else {
      $el.children().each((_, child) => walk(child));
    }
  };
  $('body').children().each((_, el) => walk(el));

  // Mark where each picture sits so it lands in the right part after splitting.
  const marked = [...lines];
  // Last position first, so an insertion never moves a position still to be used.
  for (const [index, at] of [...pictureLine].sort((x, y) => y[1] - x[1] || y[0] - x[0])) {
    marked.splice(Math.min(at, marked.length), 0, `\u0001PIC${index}\u0001`);
  }
  const pages = sectionsFromMarked(marked.join('\n'));
  const pending = [];
  for (const p of pages) {
    p.text = p.text.replace(/\u0001PIC(\d+)\u0001\n?/g, (_, i) => {
      pending.push({ page: p.n, bytes: raw[Number(i)].bytes });
      return '';
    });
    p.text = tidy(p.text);
  }
  return {
    format: 'docx',
    unit: 'section',
    totalParts: pages.length,
    pages: pages.filter((p) => p.text),
    images: await collectPictures(pending),
  };
}

async function extractPptx(filePath) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
  const read = async (name) => (zip.file(name) ? zip.file(name).async('string') : null);
  const xml = (text) => cheerio.load(text || '', { xmlMode: true });
  const relsOf = async (file) => {
    const dir = path.posix.dirname(file);
    const text = await read(`${dir}/_rels/${path.posix.basename(file)}.rels`);
    const out = [];
    if (!text) return out;
    const $ = xml(text);
    $('Relationship').each((_, r) => {
      const target = $(r).attr('Target') || '';
      out.push({
        id: $(r).attr('Id'),
        type: $(r).attr('Type') || '',
        target: target.startsWith('/') ? target.slice(1) : path.posix.normalize(`${dir}/${target}`),
      });
    });
    return out;
  };

  // The order slides are shown in, not the order their files were created in.
  const presRels = await relsOf('ppt/presentation.xml');
  const $pres = xml(await read('ppt/presentation.xml'));
  let slideFiles = [];
  $pres('p\\:sldId').each((_, el) => {
    const rel = presRels.find((r) => r.id === $pres(el).attr('r:id'));
    if (rel) slideFiles.push(rel.target);
  });
  if (slideFiles.length === 0) {
    slideFiles = Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  }

  const shapeText = ($, el) =>
    $(el)
      .find('a\\:p')
      .map((_, p) => $(p).find('a\\:t').map((__, t) => $(t).text()).get().join(''))
      .get()
      .map((t) => t.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

  const pages = [];
  const pending = [];
  for (const file of slideFiles.slice(0, MAX_PARTS)) {
    const n = pages.length + 1;
    const $ = xml(await read(file));
    let title = '';
    const body = [];
    $('p\\:sp').each((_, sp) => {
      const kind = $(sp).find('p\\:nvSpPr p\\:nvPr p\\:ph').attr('type') || '';
      const text = shapeText($, sp);
      if (text.length === 0) return;
      if ((kind === 'title' || kind === 'ctrTitle') && !title) title = text.join(' ');
      else if (kind === 'sldNum' || kind === 'dt' || kind === 'ftr') return;
      else body.push(text.map((t) => (text.length > 1 ? `- ${t}` : t)).join('\n'));
    });
    // A slide made without a title box: its first short line is its title.
    if (!title && body.length > 0 && !body[0].includes('\n') && body[0].length <= 110) title = body.shift();
    $('a\\:tbl').each((_, tbl) => {
      const rows = [];
      $(tbl).find('a\\:tr').each((__, tr) => {
        const cells = $(tr).find('a\\:tc').map((___, tc) => shapeText($, tc).join(' ')).get();
        rows.push(`| ${cells.join(' | ')} |`);
      });
      body.push(rows.join('\n'));
    });
    const rels = await relsOf(file);
    const notesRel = rels.find((r) => r.type.endsWith('/notesSlide'));
    if (notesRel) {
      const $n = xml(await read(notesRel.target));
      const notes = [];
      $n('p\\:sp').each((_, sp) => {
        if ($n(sp).find('p\\:nvPr p\\:ph').attr('type') === 'body') notes.push(...shapeText($n, sp));
      });
      if (notes.length) body.push(`Speaker notes: ${notes.join(' ')}`);
    }
    for (const r of rels.filter((x) => x.type.endsWith('/image'))) {
      const entry = zip.file(r.target);
      if (entry) pending.push({ page: n, bytes: await entry.async('nodebuffer') });
    }
    pages.push({ n, title: title.slice(0, 140), text: tidy([title ? `# ${title}` : '', ...body].filter(Boolean).join('\n\n')) });
  }
  return { format: 'pptx', unit: 'slide', totalParts: slideFiles.length, pages, images: await collectPictures(pending) };
}

function extractPlain(text) {
  const pages = sectionsFromMarked(text);
  return { format: 'text', unit: 'section', totalParts: pages.length, pages, images: [] };
}

/**
 * Reads a file into ordered parts.
 * Returns { format, unit, totalParts, pages: [{n, title, text}], images: [{page, buffer, mime, width, height}] }.
 * opts.ocrPage(pngBuffer, pageNumber) -> text, used for pages that have no text layer.
 */
async function extractDocument(filePath, mimeType, originalName, opts = {}) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf' || mimeType === 'application/pdf') return extractPdf(filePath, opts);
  if (ext === '.docx') return extractDocx(filePath);
  if (ext === '.pptx') return extractPptx(filePath);
  return extractPlain(fs.readFileSync(filePath, 'utf8'));
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80')) {
    return true;
  }
  const clean = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  }
  return false;
}

async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are allowed');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0'
  ) {
    throw new Error('Local or private network URLs are not allowed');
  }

  const resolved = await dns.lookup(host, { all: true });
  for (const addr of resolved) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Private IP addresses are blocked for security');
    }
  }

  return parsed.toString();
}

async function fetchAndExtractUrl(rawUrl) {
  const safeUrl = await assertSafePublicUrl(rawUrl);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(safeUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'UNCHAT/1.0 (+https://github.com/openui)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
      redirect: 'follow',
    });

    if (!res.ok) {
      throw new Error(`Failed to fetch URL (HTTP ${res.status})`);
    }

    const html = await res.text();
    const $ = cheerio.load(html);

    // Strip non-content elements
    $('script, style, noscript, iframe, svg, nav, footer, aside, .mw-editsection, .navbox').remove();

    const title =
      $('h1').first().text().trim() ||
      $('title').first().text().trim() ||
      new URL(safeUrl).hostname;

    // Extract clean text paragraphs & headings
    const blocks = [];
    const mainRoot = $('main, article, #mw-content-text, body').first();

    mainRoot.find('h1, h2, h3, p, li, tr').each((_, el) => {
      const tag = el.tagName?.toLowerCase();
      if (tag === 'tr') {
        const cells = $(el)
          .find('th, td')
          .map((__, cell) => $(cell).text().replace(/\s+/g, ' ').trim())
          .get()
          .filter(Boolean);
        if (cells.length >= 2) {
          blocks.push(`| ${cells.join(' | ')} |`);
        }
        return;
      }
      const txt = $(el).text().replace(/\s+/g, ' ').trim();
      if (txt.length > 15) {
        if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
          blocks.push(`\n## ${txt}`);
        } else {
          blocks.push(txt);
        }
      }
    });

    const text = blocks.join('\n').slice(0, 65000);

    return {
      url: safeUrl,
      title: title.slice(0, 120),
      text: text || $('body').text().replace(/\s+/g, ' ').trim().slice(0, 40000),
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  extractDocument,
  extractPlain,
  inBatches,
  fetchAndExtractUrl,
  assertSafePublicUrl,
};
