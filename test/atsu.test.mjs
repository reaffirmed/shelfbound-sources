import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSource } from "../tools/shelf-repo/lib/runner.mjs";

// Offline tests against trimmed copies of Atsumaru's JSON saved in November 2026. When the
// site changes, save fresh answers into fixtures/atsu and fix sources/atsu/main.js.

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "../sources/atsu");
const fixture = (name) => readFile(path.join(here, "fixtures", "atsu", name), "utf8");

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    for (const [pattern, body, status = 200, headers = []] of routes) {
      if (pattern.test(url)) return { status, url, headers, text: async () => body };
    }
    return { status: 404, url, headers: [], text: async () => "404 Not Found" };
  };
  impl.calls = calls;
  return impl;
}

const filterOf = (url) => new URL(url).searchParams.get("filter_by");

test("title search asks the site's Typesense index the way its search box does", async () => {
  const fetchImpl = fakeFetch([[/\/collections\/manga\/documents\/search/, await fixture("search.json")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const page = await call("search", "solo leveling", 1, {});

  const url = new URL(fetchImpl.calls[0].url);
  assert.equal(url.searchParams.get("q"), "solo leveling");
  assert.equal(url.searchParams.get("query_by"), "title,englishTitle,otherNames,authors,acronyms");
  assert.equal(url.searchParams.get("sort_by"), null);
  assert.equal(url.searchParams.get("infix"), "off,off,fallback,off,off");
  assert.equal(filterOf(fetchImpl.calls[0].url), "hidden:!=true && medium:=[`Comic`] && isAdult:=false");
  assert.equal(page.hasMore, true);
  const [first] = page.results;
  assert.equal(first.id, "oZOG5");
  assert.equal(first.title, "Solo Leveling");
  assert.equal(first.format, "manhwa");
  assert.deepEqual(first.tags, ["Manhwa", "Completed"]);
  assert.equal(first.coverURL, "https://cdn.atsu.moe/static/posters/cGoOe70KFmmEBe4m-medium.avif");
});

test("filters become a Typesense filter, with tag names looked up", async () => {
  const fetchImpl = fakeFetch([
    [/\/api\/explore\/availableFilters/, await fixture("filters.json")],
    [/\/collections\/manga\/documents\/search/, await fixture("search.json")],
  ]);
  const { call } = await loadSource(dir, { fetchImpl });
  await call("search", "", 2, {
    genres: ["Romance"], "genres.exclude": ["Comedy", "Horror"], tags: ["Regressor Protagonist"],
    "tags.exclude": ["Age Regression"], types: ["Manwha", "Manga"], status: ["Completed"],
    chapters: ["50", "300"], official: ["true"], sort: ["trending:desc"],
  });

  const search = fetchImpl.calls.find((c) => c.url.includes("/collections/"));
  const url = new URL(search.url);
  assert.equal(url.searchParams.get("q"), "*");
  assert.equal(url.searchParams.get("sort_by"), "trending:desc");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(
    filterOf(search.url),
    "hidden:!=true && medium:=[`Comic`] && genreIds:=`9` && genreIds:!=[`6`,`44`] && tagIds:=`3495`" +
      " && tagIds:!=[`748`] && type:=[`Manwha`,`Manhwa`,`Manga`] && status:=[`Completed`]" +
      " && chapterCount:>=50 && chapterCount:<=300 && officialTranslation:=true && isAdult:=false",
  );
});

test("explicit lets adult series and genres through", async () => {
  const fetchImpl = fakeFetch([[/\/collections\//, await fixture("search.json")]]);
  const { call } = await loadSource(dir, { fetchImpl, settings: { maxRating: "explicit" } });
  await call("search", "x", 1, {});
  assert.equal(filterOf(fetchImpl.calls[0].url), "hidden:!=true && medium:=[`Comic`]");
  const names = (await call("getFilters")).find((f) => f.id === "genres").options.map((o) => o.label);
  assert.equal(names.includes("Hentai"), true);

  const safe = await loadSource(dir, { fetchImpl: fakeFetch([]) });
  const safeNames = (await safe.call("getFilters")).find((f) => f.id === "genres").options.map((o) => o.label);
  assert.equal(safeNames.includes("Hentai"), false);
});

test("tag suggestions leave out adult-only tags unless explicit", async () => {
  const fetchImpl = fakeFetch([[/\/api\/explore\/availableFilters/, await fixture("filters.json")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const regress = await call("suggest", "tags", "regress");
  assert.equal(regress.length, 6);
  assert.deepEqual(await call("suggest", "tags", "prostitution"), []);
});

test("freshly updated comes from the home page's list", async () => {
  const fetchImpl = fakeFetch([[/\/api\/home2\/recentlyUpdated/, await fixture("home.json")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const page = await call("getListing", "recentlyUpdated", 2);
  assert.equal(fetchImpl.calls[0].url, "https://atsu.moe/api/home2/recentlyUpdated?offset=24&limit=24&mediums=Comic");
  assert.equal(page.results.length, 2);
  assert.equal(page.hasMore, false);
  assert.match(page.results[0].coverURL, /^https:\/\/cdn\.atsu\.moe\/static\/posters\/.+-medium\.avif$/);
});

test("series page", async () => {
  const fetchImpl = fakeFetch([[/\/api\/manga\/page\?id=oZOG5$/, await fixture("page.json")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const work = await call("getWork", "oZOG5");

  assert.equal(work.title, "Solo Leveling");
  assert.deepEqual(work.authors, ["Chu-Gong"]);
  assert.equal(work.coverURL, "https://cdn.atsu.moe/static/posters/cGoOe70KFmmEBe4m-medium.avif");
  assert.match(work.summaryHTML, /^<p>In a world where awakened beings/);
  assert.equal(work.summaryHTML.includes("<p>---</p>"), false);
  assert.equal(work.status, "Completed");
  assert.equal(work.format, "manhwa");
  assert.deepEqual(work.categories, ["Action", "Adventure", "Drama", "Fantasy", "Tragedy"]);
  assert.equal(work.tags.includes("Big Twist"), false, "spoiler tags stay hidden");
  assert.equal(work.url, "https://atsu.moe/manga/oZOG5");
});

test("chapters list every group's upload, oldest first, with the group's name", async () => {
  const fetchImpl = fakeFetch([
    [/\/api\/manga\/page\?id=oZOG5$/, await fixture("page.json")],
    [/\/api\/manga\/allChapters\?mangaId=oZOG5$/, await fixture("allChapters.json")],
  ]);
  const { call } = await loadSource(dir, { fetchImpl });
  const chapters = await call("getChapters", "oZOG5");

  assert.equal(chapters.length, 7);
  assert.equal(chapters[0].id, "EEokDDLd");
  assert.equal(chapters[0].number, 1);
  assert.equal(chapters[0].group, "Alpha");
  assert.deepEqual(new Set(chapters.slice(1).map((c) => c.number)), new Set([200]));
  assert.equal(chapters.find((c) => c.id === "K5EJkA").group, "Vortex");
  assert.match(chapters[0].publishedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("pages come back in reading order from the image server", async () => {
  const fetchImpl = fakeFetch([[/\/api\/read\/chapter\?mangaId=oZOG5&chapterId=K5EJkA$/, await fixture("read.json")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const content = await call("getChapterContent", "oZOG5", "K5EJkA");
  assert.equal(content.type, "images");
  assert.deepEqual(content.pages, [
    "https://cdn.atsu.moe/static/pages/K5EJkA/8022bc5eb4a3bf8f.avif",
    "https://cdn.atsu.moe/static/pages/K5EJkA/d22589a305115b98.avif",
    "https://cdn.atsu.moe/static/pages/K5EJkA/b48c025de67c89cb.avif",
  ]);
});

test("a Cloudflare block asks for the browser check", async () => {
  const fetchImpl = fakeFetch([[/./, "<html>Sorry, you have been blocked</html>", 403, [["server", "cloudflare"]]]]);
  const { call } = await loadSource(dir, { fetchImpl });
  await assert.rejects(call("getWork", "oZOG5"), (e) => e.name === "BrowserVerificationNeeded" || /verif/i.test(e.message));
});

test("links to a series give its ID", async () => {
  const { call } = await loadSource(dir, { fetchImpl: fakeFetch([]) });
  assert.equal(await call("idFromURL", "https://atsu.moe/manga/oZOG5"), "oZOG5");
  assert.equal(await call("idFromURL", "https://atsu.moe/read/oZOG5/K5EJkA"), null);
});
