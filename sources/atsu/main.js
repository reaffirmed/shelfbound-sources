// Atsumaru (atsu.moe): manga, manhwa and manhua. The site is a single-page app, and this
// source uses the same JSON its front end loads:
//
//   search    /collections/manga/documents/search?q=…&filter_by=…   the site's Typesense index
//   lists     /api/home2/<list>?offset=…&limit=…                    the home page's rows
//   series    /api/manga/page?id=<ID>                               mangaPage
//   chapters  /api/manga/allChapters?mangaId=<ID>                    every group's uploads
//   pages     /api/read/chapter?mangaId=<ID>&chapterId=<ID>          readChapter.pages
//
// Series and chapter IDs are the site's short IDs ("oZOG5"). Covers and pages are served
// from cdn.atsu.moe. Atsumaru also has novels; this source only lists comics. Adult series
// only show when the person allows explicit sources.

const BASE = "https://atsu.moe";
const CDN = "https://cdn.atsu.moe/static/";
const PAGE_SIZE = 24;

// From /api/explore/availableFilters. The adult ones only show when the person allows explicit sources.
const GENRES = [
  ["39", "Action"], ["37", "Adventure"], ["180", "Boys Love"], ["6", "Comedy"], ["31", "Drama"],
  ["36", "Fantasy"], ["4", "Girls Love"], ["45", "Historical"], ["44", "Horror"], ["29", "Martial Arts"],
  ["32", "Mystery"], ["18", "Psychological"], ["9", "Romance"], ["1", "Sci-Fi"], ["7", "Slice of Life"],
  ["22", "Supernatural"], ["19", "Thriller"], ["5", "Tragedy"],
];
const ADULT_GENRES = [["46", "Adult"], ["10", "Hentai"], ["41", "Smut"]];
const TYPES = [["Manga", "Manga"], ["Manwha", "Manhwa"], ["Manhua", "Manhua"], ["OEL", "OEL"], ["Other", "Other"]];
const STATUSES = [["Ongoing", "Ongoing"], ["Completed", "Completed"], ["Hiatus", "Hiatus"], ["Canceled", "Canceled"]];
const SORTS = [
  ["views:desc", "Popularity"],
  ["trending:desc", "Trending"],
  ["mbRating:desc", "Top rated"],
  ["dateAdded:desc", "Recently added"],
  ["releaseDate:desc", "Release date"],
  ["title:asc", "Title A to Z"],
];

const LISTINGS = [
  { id: "recentlyUpdated", title: "Freshly updated", subtitle: "Newest chapters first", list: "recentlyUpdated" },
  { id: "trending", title: "Trending", subtitle: "What people are reading now", sort: "trending:desc" },
  { id: "popular", title: "Popular", subtitle: "Most read", sort: "views:desc" },
  { id: "topRated", title: "Top rated", subtitle: "Highest rated first", sort: "mbRating:desc" },
  { id: "recentlyAdded", title: "New on Atsumaru", subtitle: "Recently added series", sort: "dateAdded:desc" },
];

// Typesense settings copied from the site's own search box.
const QUERY_BY = "title,englishTitle,otherNames,authors,acronyms";
const FIELDS = "id,title,englishTitle,authors,poster,posterSmall,posterMedium,type,medium,isAdult,status,year,mbRating,popularity,dateAdded,chapterCount";

const opts = (pairs) => pairs.map(([id, label]) => ({ id, label }));
const quote = (v) => "`" + String(v).replace(/`/g, "\\`") + "`";
const escapeHTML = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function adultAllowed() {
  return host.settings.get("maxRating") === "explicit";
}

function fullFilters() {
  return (host.filterTypes || []).includes("tags");
}

async function getJSON(url) {
  const res = await host.fetch({ url, headers: { Accept: "application/json", Referer: BASE + "/" } });
  if (res.status === 404) throw new Error("Atsumaru doesn't have that any more.");
  // Cloudflare sometimes answers a plain 403 instead of a challenge page. Passing the
  // check in the app's browser once gives the cookie that lets these requests through.
  if (res.status === 403 && /cloudflare/i.test(String((res.headers && res.headers.server) || ""))) {
    host.needsBrowserVerification(BASE + "/");
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`Atsumaru answered ${res.status}.`);
  try {
    return JSON.parse(res.body);
  } catch {
    throw new Error("Atsumaru sent something this source can't read.");
  }
}

function image(path) {
  if (!path) return undefined;
  const p = typeof path === "string" ? path : path.mediumImage || path.image;
  if (!p) return undefined;
  if (/^https?:\/\//.test(p)) return p;
  return CDN + p.replace(/^\/?(static\/)?/, "");
}

function formatFor(type) {
  switch (String(type || "").toLowerCase()) {
    case "manga": return "manga";
    case "manhua": return "manhua";
    case "oel": case "other": return "comic";
    default: return "manhwa";
  }
}

const TYPE_LABEL = { Manwha: "Manhwa" };

function card(d) {
  return {
    id: d.id,
    title: d.englishTitle || d.title,
    authors: Array.isArray(d.authors) ? d.authors.map((a) => (typeof a === "string" ? a : a.name)).filter(Boolean) : [],
    coverURL: image(d.posterMedium || d.mediumImage || d.poster || d.image),
    format: formatFor(d.type),
    rating: d.isAdult ? "Explicit" : undefined,
    tags: [TYPE_LABEL[d.type] || d.type, d.status].filter(Boolean),
    chapterCount: d.chapterCount != null ? String(d.chapterCount) : undefined,
  };
}

// Tags are looked up by name in the site's own filter list, fetched once per run.
let filterList = null;
async function availableTags() {
  if (!filterList) filterList = await getJSON(`${BASE}/api/explore/availableFilters`);
  return (filterList.tags || []).filter((t) => adultAllowed() || !t.adult);
}

async function tagIDs(names) {
  if (!names || !names.length) return [];
  const tags = await availableTags();
  const ids = [];
  for (const name of names) {
    const want = String(name).trim().toLowerCase();
    const t = tags.find((x) => x.name.toLowerCase() === want) || tags.find((x) => x.name.toLowerCase().startsWith(want));
    if (t) ids.push(String(t.id));
  }
  return ids;
}

function genreID(v) {
  const all = GENRES.concat(ADULT_GENRES);
  const hit = all.find(([id, name]) => id === String(v) || name.toLowerCase() === String(v).toLowerCase());
  return hit ? hit[0] : null;
}

async function filterBy(f, searching) {
  const parts = ["hidden:!=true", "medium:=[`Comic`]"];
  for (const g of (f.genres || []).map(genreID).filter(Boolean)) parts.push(`genreIds:=${quote(g)}`);
  const xg = (f["genres.exclude"] || []).map(genreID).filter(Boolean);
  if (xg.length) parts.push(`genreIds:!=[${xg.map(quote).join(",")}]`);
  for (const t of await tagIDs(f.tags)) parts.push(`tagIds:=${quote(t)}`);
  const xt = await tagIDs(f["tags.exclude"]);
  if (xt.length) parts.push(`tagIds:!=[${xt.map(quote).join(",")}]`);
  if (f.types && f.types.length) {
    // The site spells Manhwa both ways in its data.
    const types = f.types.flatMap((t) => (t === "Manwha" ? ["Manwha", "Manhwa"] : [t]));
    parts.push(`type:=[${types.map(quote).join(",")}]`);
  }
  if (f.status && f.status.length) parts.push(`status:=[${f.status.map(quote).join(",")}]`);
  const [min, max] = (f.chapters || []).map((v) => (/^\d+$/.test(String(v || "")) ? Number(v) : 0));
  if (min > 0) parts.push(`chapterCount:>=${min}`);
  if (max > 0) parts.push(`chapterCount:<=${max}`);
  if (f.official && f.official[0] === "true") parts.push("officialTranslation:=true");
  if (!adultAllowed()) parts.push("isAdult:=false");
  return parts.join(" && ");
}

async function typesense(query, page, f) {
  const q = String(query ?? "").trim();
  const params = [
    ["q", q || "*"],
    ["query_by", QUERY_BY],
    ["query_by_weights", "4,3,2,2,1"],
    ["num_typos", "4,3,2,1,0"],
    ["prefix", "true,true,true,true,false"],
    ["include_fields", FIELDS],
    ["filter_by", await filterBy(f, !!q)],
    ["page", String(page || 1)],
    ["per_page", String(PAGE_SIZE)],
  ];
  if (q) params.push(["infix", "off,off,fallback,off,off"]);
  else params.push(["sort_by", (f.sort && f.sort[0]) || "views:desc"]);
  const url = `${BASE}/collections/manga/documents/search?` +
    params.map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
  const json = await getJSON(url);
  const hits = (json.hits || []).map((h) => h.document).filter(Boolean);
  return { results: hits.map(card), hasMore: (json.page || 1) * PAGE_SIZE < (json.found || 0) };
}

async function home(list, page) {
  const offset = ((page || 1) - 1) * PAGE_SIZE;
  const json = await getJSON(`${BASE}/api/home2/${list}?offset=${offset}&limit=${PAGE_SIZE}&mediums=Comic`);
  const items = json.items || [];
  return { results: items.map(card), hasMore: items.length >= PAGE_SIZE };
}

async function mangaPage(id) {
  const json = await getJSON(`${BASE}/api/manga/page?id=${encodeURIComponent(id)}`);
  if (!json.mangaPage) throw new Error("Atsumaru doesn't have that series any more.");
  return json.mangaPage;
}

globalThis.source = {
  async getListings() {
    return LISTINGS.map(({ id, title, subtitle }) => ({ id, title, subtitle }));
  },

  async getListing(id, page) {
    const l = LISTINGS.find((x) => x.id === id) || LISTINGS[0];
    if (l.list) return home(l.list, page);
    return typesense("", page, { sort: [l.sort] });
  },

  async getFilters() {
    const genres = adultAllowed() ? GENRES.concat(ADULT_GENRES).sort((a, b) => a[1].localeCompare(b[1])) : GENRES;
    const sort = { id: "sort", label: "Sort by", type: "select", default: ["views:desc"], options: opts(SORTS) };
    const types = { id: "types", label: "Type", type: "multi", options: opts(TYPES) };
    const status = { id: "status", label: "Status", type: "multi", options: opts(STATUSES) };
    if (!fullFilters()) return [sort, types, status, { id: "genres", label: "Genres", type: "multi", options: opts(genres) }];
    return [
      { ...sort, group: "Sort" },
      { ...types, group: "Series" },
      { ...status, group: "Series" },
      { id: "chapters", label: "Chapters", type: "range", group: "Series", placeholder: "chapters" },
      { id: "official", label: "Officially translated", type: "toggle", group: "Series" },
      {
        id: "genres", label: "Genres", type: "tags", group: "Genres and tags", excludable: true, workField: "tags",
        options: genres.map(([, name]) => ({ id: name, label: name })),
      },
      {
        id: "tags", label: "Tags", type: "tags", group: "Genres and tags", excludable: true, suggests: true,
        placeholder: "Start typing a tag, like Regression",
      },
    ];
  },

  async suggest(filterID, text) {
    const term = String(text || "").trim().toLowerCase();
    if (filterID !== "tags" || term.length < 2) return [];
    const tags = await availableTags();
    return tags
      .filter((t) => t.name.toLowerCase().includes(term))
      .sort((a, b) => (b.safeCount || 0) + (b.adultCount || 0) - (a.safeCount || 0) - (a.adultCount || 0))
      .slice(0, 20)
      .map((t) => ({ id: t.name, label: t.name }));
  },

  async search(query, page, filters) {
    return typesense(query, page, filters || {});
  },

  async getWork(id) {
    const m = await mangaPage(id);
    const authors = (m.authors || []).filter((a) => a.type !== "Artist").map((a) => a.name);
    const artists = (m.authors || []).filter((a) => a.type === "Artist").map((a) => a.name);
    const synopsis = String(m.synopsis || "").split(/\n+/).map((p) => p.trim()).filter((p) => p && p !== "---");
    const genres = (m.genres || []).map((g) => g.name);
    const tags = (m.tags || []).filter((t) => !t.isSpoiler).map((t) => t.name);
    return {
      id: m.id,
      title: m.englishTitle || m.title,
      authors: authors.length ? authors : artists,
      coverURL: image(m.poster),
      summaryHTML: synopsis.length ? synopsis.map((p) => `<p>${escapeHTML(p)}</p>`).join("") : undefined,
      url: `${BASE}/manga/${m.id}`,
      format: formatFor(m.type),
      rating: m.isAdult ? "Explicit" : undefined,
      categories: genres.length ? genres : undefined,
      tags,
      status: m.status || undefined,
      chapterCount: m.totalChapterCount != null ? String(m.totalChapterCount) : undefined,
      hits: m.views != null ? String(m.views) : undefined,
      publishedAt: m.released ? new Date(m.released).toISOString() : undefined,
      releaseGroup: (m.scanlators || []).map((s) => s.name).join(", ") || undefined,
    };
  },

  async getChapters(id) {
    const [page, all] = [await mangaPage(id), await getJSON(`${BASE}/api/manga/allChapters?mangaId=${encodeURIComponent(id)}`)];
    const groups = Object.fromEntries((page.scanlators || []).map((s) => [s.id, s.name]));
    return (all.chapters || [])
      .map((c) => ({
        id: c.id,
        title: c.title || `Chapter ${c.number}`,
        number: typeof c.number === "number" ? c.number : undefined,
        publishedAt: c.createdAt ? new Date(c.createdAt).toISOString() : undefined,
        group: groups[c.scanlationMangaId] || undefined,
        order: c.index,
      }))
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || (a.order ?? 0) - (b.order ?? 0) || String(a.publishedAt).localeCompare(String(b.publishedAt)))
      .map(({ order, ...c }) => c);
  },

  async getChapterContent(id, chapterId) {
    const json = await getJSON(`${BASE}/api/read/chapter?mangaId=${encodeURIComponent(id)}&chapterId=${encodeURIComponent(chapterId)}`);
    const pages = ((json.readChapter && json.readChapter.pages) || [])
      .slice()
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .map((p) => image(p.image))
      .filter(Boolean);
    if (!pages.length) throw new Error("Atsumaru has no pages for this chapter.");
    return { type: "images", pages };
  },

  idFromURL(url) {
    const m = String(url).match(/^https?:\/\/(?:www\.)?atsu\.moe\/manga\/([A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  },
};
