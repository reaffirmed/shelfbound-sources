const KIND = "novel"; // "novel" here, "manga" in sources/novelcool-manga/main.js. Nothing else differs.

// NovelCool (www.novelcool.com) carries web novels and manga side by side, so the same code
// runs as two sources: NovelCool for the novels (text) and NovelCool Manga for the comics
// (images). Each one only shows its own kind of series. Plain server-rendered pages:
//
//   search    /search/?name=…&page=N.html          .book-item cards, each marked Novel or Manga
//   lists     /category/<list>.html, <list>_N.html  same cards
//   series    /novel/<Slug>.html                    .bk-side-intro-most, .chp-item links (newest first)
//   novel     /chapter/<Name>/<ID>/                 the text between .chapter-start-mark and .chapter-end-mark
//   manga     /chapter/<Name>/<ID>-6-N.html          six img.manga_pic per page, a "1/5" page menu
//
// The series slug is its ID; the chapter path ("Ch-1/13515998") is the chapter ID. NovelCool
// hands browser User-Agents chapter links that bounce through ad redirectors, and plain ones
// to apps; if a series page still has only redirector links, the chapter list is read from the
// chapter menu on the newest chapter's page instead. Manga pages come from *.movietop.cc.

const BASE = "https://www.novelcool.com";
const PER_PAGE = 6;
const LABEL = KIND === "novel" ? "Novel" : "Manga";

const LISTINGS = [
  { id: "popular", title: "Popular", subtitle: "Most read on NovelCool" },
  { id: "latest", title: "Freshly updated", subtitle: "Newest chapters first" },
  { id: "completed", title: "Completed", subtitle: "Finished series" },
];

const decode = (s) =>
  String(s ?? "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
const escapeHTML = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function get(url) {
  const res = await host.fetch({ url, headers: { Referer: BASE + "/" } });
  if (res.status === 404) throw new Error("NovelCool doesn't have that page any more.");
  if (res.status < 200 || res.status >= 300) throw new Error(`NovelCool answered ${res.status}.`);
  return res.body;
}

function slugFrom(href) {
  const m = String(href ?? "").match(/novelcool\.com\/novel\/([^/?#]+?)\.html/);
  return m ? m[1] : null;
}

function chapterFrom(href) {
  const m = String(href ?? "").match(/novelcool\.com\/chapter\/([^/?#]+\/\d+)/);
  return m ? m[1] : null;
}

function card(item) {
  const html = item.outerHTML;
  const type = decode((host.select(html, ".book-type")[0] || {}).text);
  if (type && type !== LABEL) return null;
  const link = host.select(html, "a").find((a) => slugFrom(a.attrs.href));
  if (!link) return null;
  const img = host.select(html, ".book-pic img")[0];
  const pic = host.select(html, ".book-pic")[0];
  const name = host.select(html, ".book-info .book-name")[0];
  const tags = host.select(html, ".book-tag").map((t) => decode(t.text)).filter(Boolean);
  const summary = host.select(html, ".book-summary-content")[0];
  return {
    id: slugFrom(link.attrs.href),
    title: decode((pic && pic.attrs.title) || (name && name.text) || link.attrs.title),
    authors: [],
    coverURL: img ? img.attrs.cover_url || img.attrs.src : undefined,
    blurb: summary ? decode(summary.text) : undefined,
    format: KIND === "novel" ? "novel" : undefined,
    tags: tags.length ? tags : undefined,
  };
}

function results(html) {
  const seen = new Set();
  const list = host.select(html, ".category-book-list .book-item, .book-list .book-item")
    .map(card)
    .filter((r) => r && r.id && !seen.has(r.id) && seen.add(r.id));
  const hasMore = host.select(html, "a").some((a) => /^Next$/i.test(decode(a.text)));
  return { results: list, hasMore };
}

async function listing(id, page) {
  const l = LISTINGS.find((x) => x.id === id) || LISTINGS[0];
  const url = page > 1 ? `${BASE}/category/${l.id}_${page}.html` : `${BASE}/category/${l.id}.html`;
  return results(await get(url));
}

/** The chapter menu on a chapter page lists every chapter with a plain link, newest first. */
function menuChapters(html) {
  const select = host.select(html, "select").find((s) => /\/chapter\//.test(s.html));
  if (!select) return [];
  return host.select(select.outerHTML, "option")
    .map((o) => ({ id: chapterFrom(o.attrs.value), title: decode(o.text) }))
    .filter((c) => c.id);
}

function chapterNumber(title) {
  const m = String(title).match(/(?:ch(?:apter)?\.?\s*)(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : undefined;
}

function dateOf(text) {
  const t = Date.parse(decode(text));
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().slice(0, 10);
}

async function novelText(html) {
  const start = html.indexOf('class="chapter-start-mark"');
  if (start < 0) throw new Error("Couldn't find the chapter text on NovelCool.");
  let body = html.slice(html.indexOf(">", start) + 1);
  const ends = [body.indexOf("chapter-end-mark"), body.indexOf("auto_novel_ads"), body.indexOf('class="bookinfo-share"')].filter((i) => i >= 0);
  if (ends.length) body = body.slice(0, Math.min(...ends));
  body = body.slice(0, body.lastIndexOf("<") >= 0 ? body.lastIndexOf("<") : body.length);
  body = body
    .replace(/^\s*<\/p>/i, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<script[\s\S]*$/i, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/<ins[\s\S]*?<\/ins>/gi, "")
    .replace(/<div[^>]*>\s*<\/div>/gi, "")
    .trim();
  // The first line of text often sits outside any <p>.
  body = body.replace(/^([^<]+)/, (m) => (m.trim() ? `<p>${m.trim()}</p>` : ""));
  if (!body) throw new Error("This chapter is empty on NovelCool.");
  return body;
}

async function mangaPages(chapterId) {
  const first = await get(`${BASE}/chapter/${chapterId}-${PER_PAGE}-1.html`);
  const menus = host.select(first, "select").map((s) => host.select(s.outerHTML, "option"));
  const pager = menus.find((o) => o.length && /^\d+\/\d+$/.test(decode(o[0].text)));
  const count = pager ? Math.min(pager.length, 100) : 1;
  const htmls = [first];
  for (let n = 2; n <= count; n++) htmls.push(await get(`${BASE}/chapter/${chapterId}-${PER_PAGE}-${n}.html`));
  const pages = [];
  for (const html of htmls) {
    for (const img of host.select(html, "img.manga_pic")) {
      const src = decode(img.attrs.src || "");
      if (/^https?:\/\//.test(src) && !pages.some((p) => p.url === src)) pages.push({ url: src, headers: { Referer: BASE + "/" } });
    }
  }
  if (!pages.length) throw new Error("NovelCool has no pages for this chapter.");
  return pages;
}

globalThis.source = {
  async getListings() {
    return LISTINGS.map(({ id, title, subtitle }) => ({ id, title, subtitle }));
  },

  async getListing(id, page) {
    return listing(id, page || 1);
  },

  async search(query, page) {
    const q = String(query ?? "").trim();
    if (!q) return listing("popular", page || 1);
    return results(await get(`${BASE}/search/?name=${encodeURIComponent(q)}&page=${page || 1}.html`));
  },

  async getWork(id) {
    const html = await get(`${BASE}/novel/${encodeURIComponent(id)}.html`);
    const info = host.select(html, ".bk-side-intro-most")[0];
    if (!info) throw new Error("Couldn't read that series' page on NovelCool.");
    const title = host.select(info.outerHTML, "h1.bookinfo-title")[0];
    const authors = host.select(info.outerHTML, ".bookinfo-author a")
      .flatMap((a) => decode(a.attrs.title || a.text).split(","))
      .map((s) => s.trim()).filter(Boolean);
    const summary = host.select(html, ".bk-summary-txt")[0];
    const paragraphs = summary ? summary.html.replace(/<[^>]+>/g, "").split(/\n+/).map(decode).filter(Boolean) : [];
    const cates = host.select(info.outerHTML, ".bk-cate-item a").map((a) => decode(a.text)).filter(Boolean);
    const status = cates.find((c) => /^(ongoing|completed)$/i.test(c));
    const cover = host.select(html, "img.bookinfo-pic-img")[0];
    return {
      id,
      title: decode(title ? title.text : id),
      authors,
      coverURL: cover ? cover.attrs.src : undefined,
      summaryHTML: paragraphs.length ? paragraphs.map((p) => `<p>${escapeHTML(p)}</p>`).join("") : undefined,
      url: `${BASE}/novel/${id}.html`,
      format: KIND === "novel" ? "novel" : undefined,
      tags: cates.filter((c) => c !== status),
      status: status || undefined,
    };
  },

  async getChapters(id) {
    const html = await get(`${BASE}/novel/${encodeURIComponent(id)}.html`);
    let chapters = host.select(html, ".chp-item a").map((a) => {
      const title = decode((host.select(a.outerHTML, ".chapter-item-headtitle")[0] || {}).text || a.attrs.title);
      const time = host.select(a.outerHTML, ".chapter-item-time")[0];
      return { id: chapterFrom(a.attrs.href), title, publishedAt: time ? dateOf(time.text) : undefined };
    });
    if (chapters.length && chapters.every((c) => !c.id)) {
      // Redirector links: read the plain ones from the newest chapter's chapter menu.
      const direct = (html.match(/https:\/\/www\.novelcool\.com\/chapter\/[^"'\s<>]+/) || [])[0];
      const dates = chapters.map((c) => c.publishedAt);
      chapters = direct ? menuChapters(await get(direct)).map((c, i) => ({ ...c, publishedAt: dates[i] })) : [];
    }
    const seen = new Set();
    return chapters
      .filter((c) => c.id && !seen.has(c.id) && seen.add(c.id))
      .reverse()
      .map((c) => ({ ...c, number: chapterNumber(c.title) }));
  },

  async getChapterContent(id, chapterId) {
    if (KIND === "manga") return { type: "images", pages: await mangaPages(chapterId) };
    const html = await get(`${BASE}/chapter/${chapterId}/`);
    return { type: "text", html: await novelText(html) };
  },

  idFromURL(url) {
    return /^https?:\/\/(www\.)?novelcool\.com\//.test(url) ? slugFrom(url) : null;
  },
};
