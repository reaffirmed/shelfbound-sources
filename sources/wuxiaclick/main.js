// WuxiaClick (wuxia.click): translated Chinese, Korean and Japanese web novels. The site is
// built with Next.js and every page carries its data as JSON in <script id="__NEXT_DATA__">,
// so the source reads that instead of the markup:
//
//   title search  /search/<query>?page=N                        pageProps.result.items
//   browse        /browse?genre=…&xgenre=…&tag=…&order_by=…&page=N   pageProps.listing.items
//   novel         /novel/<slug>                                 pageProps.novel
//   chapters      /novel/<slug>?page=N                          pageProps.toc, 100 a page, oldest first
//   chapter       /chapter/<slug>-<number>                      pageProps.data.chapter.paragraphs
//
// The novel's slug is its ID and the chapter's number is the chapter ID. Title search can't be
// combined with the filters, so filters apply when the search box is empty. Covers come from
// cdn.wuxiaworld.eu.

const BASE = "https://wuxia.click";
const CDN = "https://cdn.wuxiaworld.eu/";

// From the site's browse page. The adult ones only show when the person allows explicit sources.
const GENRES = [
  ["action", "Action"], ["adventure", "Adventure"], ["comedy", "Comedy"], ["drama", "Drama"],
  ["fantasy", "Fantasy"], ["gender-bender", "Gender Bender"], ["harem", "Harem"], ["historical", "Historical"],
  ["horror", "Horror"], ["josei", "Josei"], ["martial-arts", "Martial Arts"], ["mecha", "Mecha"],
  ["mystery", "Mystery"], ["psychological", "Psychological"], ["romance", "Romance"], ["school-life", "School Life"],
  ["sci-fi", "Sci-fi"], ["seinen", "Seinen"], ["shoujo", "Shoujo"], ["shoujo-ai", "Shoujo Ai"],
  ["shounen", "Shounen"], ["shounen-ai", "Shounen Ai"], ["slice-of-life", "Slice of Life"], ["sports", "Sports"],
  ["supernatural", "Supernatural"], ["tragedy", "Tragedy"], ["wuxia", "Wuxia"], ["xianxia", "Xianxia"],
  ["xuanhuan", "Xuanhuan"], ["yaoi", "Yaoi"], ["yuri", "Yuri"], ["mtl", "Machine translated (MTL)"],
];
const ADULT_GENRES = [["adult", "Adult"], ["ecchi", "Ecchi"], ["mature", "Mature"], ["smut", "Smut"]];

const SORTS = [
  ["popular", "Popular this week"],
  ["monthly", "Popular this month"],
  ["views", "Most read"],
  ["trending", "Trending"],
  ["rating", "Rating"],
  ["latest", "Last updated"],
  ["new", "Newest"],
  ["chapters", "Most chapters"],
  ["name", "Title A to Z"],
];
const STATUSES = [["", "Any status"], ["ongoing", "Ongoing"], ["completed", "Completed"], ["hiatus", "Hiatus"], ["dropped", "Dropped"]];
const ORIGINS = [["", "Any language"], ["cn", "Chinese"], ["kr", "Korean"], ["jp", "Japanese"], ["en", "English"], ["id", "Indonesian"], ["other", "Other"]];
const MIN_RATINGS = [["", "Any rating"], ["3.5", "3.5 stars and up"], ["4", "4 stars and up"], ["4.5", "4.5 stars and up"]];
const UPDATED = [["", "Any time"], ["7", "Past week"], ["30", "Past month"], ["365", "Past year"]];

const LISTINGS = [
  { id: "popular", title: "Popular this week", subtitle: "Most read in the last seven days", sort: "popular" },
  { id: "latest", title: "Freshly updated", subtitle: "Newest chapters first", sort: "latest" },
  { id: "trending", title: "Trending", subtitle: "Climbing fastest right now", sort: "trending" },
  { id: "new", title: "New on WuxiaClick", subtitle: "Recently added novels", sort: "new" },
  { id: "views", title: "Best of all time", subtitle: "Most read ever", sort: "views" },
  { id: "completed", title: "Completed favourites", subtitle: "Finished novels, most read first", sort: "views", status: "completed" },
];

const opts = (pairs) => pairs.map(([id, label]) => ({ id, label }));
const escapeHTML = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const slugify = (s) => String(s ?? "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function adultAllowed() {
  return host.settings.get("maxRating") === "explicit";
}

function fullFilters() {
  return (host.filterTypes || []).includes("tags");
}

/** The JSON a Next.js page was rendered from. */
async function pageProps(url) {
  const res = await host.fetch({ url, headers: { Referer: BASE + "/" } });
  if (res.status === 404) throw new Error("WuxiaClick doesn't have that page any more.");
  if (res.status < 200 || res.status >= 300) throw new Error(`WuxiaClick answered ${res.status}.`);
  const m = String(res.body).match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("WuxiaClick sent a page this source can't read.");
  return JSON.parse(m[1]).props.pageProps;
}

function cover(n) {
  if (n.coverKey) return CDN + n.coverKey + "-240.webp";
  if (n.coverOriginal) return CDN + n.coverOriginal;
  return undefined;
}

const STATUS_LABEL = { ONGOING: "Ongoing", COMPLETED: "Completed", HIATUS: "Hiatus", DROPPED: "Dropped" };

function card(n) {
  return {
    id: n.slug,
    title: n.title,
    authors: n.authorName ? [n.authorName] : [],
    coverURL: cover(n),
    format: "novel",
    chapterCount: n.chapterCount != null ? String(n.chapterCount) : undefined,
    tags: [STATUS_LABEL[n.status], n.isMtl ? "MTL" : null].filter(Boolean),
    updatedAt: n.latestChapterAt || undefined,
  };
}

function results(block) {
  const items = (block && block.items) || [];
  return { results: items.map(card), hasMore: !!block && block.page < block.totalPages };
}

function browseURL(page, f) {
  const one = (id) => (f[id] && f[id][0]) || "";
  const list = (id) => (f[id] || []).map(slugify).filter(Boolean);
  const params = [];
  const add = (k, v) => v && params.push(k + "=" + encodeURIComponent(v).replace(/%2C/gi, ","));
  add("genre", list("genres").join(","));
  add("xgenre", list("genres.exclude").join(","));
  add("tag", list("tags").join(","));
  add("xtag", list("tags.exclude").join(","));
  if (one("match") === "any") add("match", "any");
  add("status", one("status"));
  add("lang", one("origin"));
  const [min] = f.chapters || [];
  if (/^\d+$/.test(String(min || ""))) add("minch", String(min));
  add("rating", one("rating"));
  add("updated", one("updated"));
  const sort = one("sort");
  if (sort && sort !== "popular") add("order_by", sort);
  if (page > 1) add("page", String(page));
  return BASE + "/browse" + (params.length ? "?" + params.join("&") : "");
}

async function browse(page, filters) {
  const props = await pageProps(browseURL(page, filters || {}));
  return results(props.listing);
}

globalThis.source = {
  async getListings() {
    return LISTINGS.map(({ id, title, subtitle }) => ({ id, title, subtitle }));
  },

  async getListing(id, page) {
    const l = LISTINGS.find((x) => x.id === id) || LISTINGS[0];
    return browse(page || 1, { sort: [l.sort], status: l.status ? [l.status] : [] });
  },

  async getFilters() {
    const genres = adultAllowed() ? GENRES.concat(ADULT_GENRES) : GENRES;
    const filters = [
      { id: "sort", label: "Order", type: "select", options: opts(SORTS), default: ["popular"] },
      { id: "status", label: "Status", type: "select", options: opts(STATUSES), default: [""] },
      { id: "origin", label: "Original language", type: "select", options: opts(ORIGINS), default: [""] },
      { id: "rating", label: "Reader rating", type: "select", options: opts(MIN_RATINGS), default: [""] },
      { id: "updated", label: "Updated", type: "select", options: opts(UPDATED), default: [""] },
    ];
    if (fullFilters()) {
      filters.push(
        { id: "genres", label: "Genres", type: "tags", options: opts(genres), excludable: true, group: "Genres and tags" },
        { id: "tags", label: "Tags", type: "tags", excludable: true, placeholder: "Weak to Strong", group: "Genres and tags", workField: "tags" },
        { id: "match", label: "Match", type: "select", options: opts([["all", "All of them"], ["any", "Any of them"]]), default: ["all"], group: "Genres and tags" },
        { id: "chapters", label: "Chapters", type: "range", placeholder: "chapters" },
      );
    } else {
      filters.push({ id: "genres", label: "Genres", type: "multi", options: opts(genres) });
    }
    return filters;
  },

  async search(query, page, filters) {
    const q = String(query ?? "").trim();
    if (!q) return browse(page || 1, filters);
    const url = `${BASE}/search/${encodeURIComponent(q)}` + (page > 1 ? `?page=${page}` : "");
    const props = await pageProps(url);
    return results(props.result);
  },

  async getWork(id) {
    const props = await pageProps(`${BASE}/novel/${encodeURIComponent(id)}`);
    const n = props.novel;
    if (!n) throw new Error("WuxiaClick doesn't have that novel any more.");
    const summary = String(n.description || "").split(/\n+/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${escapeHTML(p)}</p>`).join("");
    const genres = (n.genres || []).map((g) => g.name);
    return {
      id: n.slug,
      title: n.title,
      authors: n.author && n.author.name ? [n.author.name] : [],
      coverURL: cover(n),
      summaryHTML: summary || undefined,
      url: `${BASE}/novel/${n.slug}`,
      format: "novel",
      rating: n.isAdult ? "Mature" : undefined,
      categories: genres.length ? genres : undefined,
      tags: (n.tags || []).map((t) => t.name),
      chapterCount: n.chapterCount != null ? String(n.chapterCount) : undefined,
      status: STATUS_LABEL[n.status] || undefined,
      hits: n.viewsTotal != null ? String(n.viewsTotal) : undefined,
      publishedAt: n.createdAt || undefined,
      updatedAt: n.latestChapterAt || undefined,
      originalLanguage: n.originalLanguage || undefined,
    };
  },

  async getChapters(id) {
    const chapters = [];
    const seen = new Set();
    let toc = (await pageProps(`${BASE}/novel/${encodeURIComponent(id)}`)).toc;
    const pages = toc && toc.ranges ? toc.ranges.length : 1;
    for (let page = 1; toc; ) {
      for (const c of toc.items || []) {
        const key = String(c.number);
        if (seen.has(key)) continue;
        seen.add(key);
        chapters.push({ id: key, title: c.title || `Chapter ${key}`, number: Number(c.number), publishedAt: c.createdAt || undefined });
      }
      page += 1;
      if (page > pages) break;
      toc = (await pageProps(`${BASE}/novel/${encodeURIComponent(id)}?page=${page}`)).toc;
    }
    return chapters.sort((a, b) => a.number - b.number);
  },

  async getChapterContent(id, chapterId) {
    const props = await pageProps(`${BASE}/chapter/${encodeURIComponent(id)}-${encodeURIComponent(chapterId)}`);
    const chapter = props.data && props.data.chapter;
    if (!chapter) throw new Error("WuxiaClick doesn't have that chapter any more.");
    const html = (chapter.paragraphs || []).map((p) => `<p>${escapeHTML(p)}</p>`).join("\n");
    return { type: "text", html };
  },

  idFromURL(url) {
    const m = String(url).match(/^https?:\/\/(?:www\.)?wuxia\.click\/novel\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : null;
  },
};
