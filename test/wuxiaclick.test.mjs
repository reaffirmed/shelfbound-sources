import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSource } from "../tools/shelf-repo/lib/runner.mjs";

// Offline tests against trimmed copies of WuxiaClick pages saved in November 2026. The site
// is Next.js, so the fixtures keep only the __NEXT_DATA__ JSON each page was rendered from.
// When the site changes, save fresh pages into fixtures/ and fix sources/wuxiaclick/main.js.

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "../sources/wuxiaclick");
const fixture = (name) => readFile(path.join(here, "fixtures", "wuxiaclick", name), "utf8");

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    for (const [pattern, body] of routes) {
      if (pattern.test(url)) return { status: 200, url, headers: [], text: async () => body };
    }
    return { status: 404, url, headers: [], text: async () => "" };
  };
  impl.calls = calls;
  return impl;
}

test("title search reads the result JSON and its page count", async () => {
  const fetchImpl = fakeFetch([[/\/search\//, await fixture("search.html")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const page = await call("search", "shadow slave", 2, { genres: ["Action"] });

  assert.equal(fetchImpl.calls[0].url, "https://wuxia.click/search/shadow%20slave?page=2");
  assert.equal(page.hasMore, true);
  assert.equal(page.results.length, 2);
  const [first, second] = page.results;
  assert.equal(first.id, "shadow-slave");
  assert.equal(first.title, "Shadow Slave");
  assert.equal(first.coverURL, undefined);
  assert.equal(first.chapterCount, "3253");
  assert.deepEqual(first.tags, ["Ongoing"]);
  assert.equal(second.coverURL.startsWith("https://cdn.wuxiaworld.eu/covers/v1/"), true);
});

test("an empty search browses with every filter in the site's own URL form", async () => {
  const fetchImpl = fakeFetch([[/\/browse/, await fixture("browse.html")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const page = await call("search", "", 3, {
    genres: ["Martial Arts", "Fantasy"], "genres.exclude": ["Harem"], tags: ["Weak to Strong"],
    "tags.exclude": ["Female Protagonist"], match: ["any"], status: ["completed"], origin: ["kr"],
    chapters: ["300", ""], rating: ["4"], updated: ["30"], sort: ["new"],
  });

  assert.equal(
    fetchImpl.calls[0].url,
    "https://wuxia.click/browse?genre=martial-arts,fantasy&xgenre=harem&tag=weak-to-strong&xtag=female-protagonist" +
      "&match=any&status=completed&lang=kr&minch=300&rating=4&updated=30&order_by=new&page=3",
  );
  assert.equal(page.results.length, 2);
  assert.equal(page.hasMore, true);
});

test("lists use browse orders, and the default order stays out of the URL", async () => {
  const fetchImpl = fakeFetch([[/\/browse/, await fixture("browse.html")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const lists = await call("getListings");
  assert.equal(lists[0].id, "popular");
  await call("getListing", "popular", 1);
  await call("getListing", "completed", 2);
  assert.equal(fetchImpl.calls[0].url, "https://wuxia.click/browse");
  assert.equal(fetchImpl.calls[1].url, "https://wuxia.click/browse?status=completed&order_by=views&page=2");
});

test("adult genres only show for explicit", async () => {
  const { call } = await loadSource(dir, { fetchImpl: fakeFetch([]) });
  const names = (await call("getFilters")).find((f) => f.id === "genres").options.map((o) => o.label);
  assert.equal(names.includes("Smut"), false);
  const explicit = await loadSource(dir, { fetchImpl: fakeFetch([]), settings: { maxRating: "explicit" } });
  const all = (await explicit.call("getFilters")).find((f) => f.id === "genres").options.map((o) => o.label);
  assert.equal(all.includes("Smut"), true);
});

test("novel page", async () => {
  const fetchImpl = fakeFetch([[/\/novel\/the-earth-is-online$/, await fixture("novel.html")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const work = await call("getWork", "the-earth-is-online");

  assert.equal(work.title, "The Earth is Online");
  assert.deepEqual(work.authors, ["Mo Chen Huan"]);
  assert.equal(work.coverURL, "https://cdn.wuxiaworld.eu/covers/v1/146db653197fbfd8-240.webp");
  assert.match(work.summaryHTML, /^<p>Six months ago/);
  assert.equal(work.status, "Completed");
  assert.equal(work.chapterCount, "245");
  assert.equal(work.categories.includes("Action"), true);
  assert.equal(work.tags.length, 3);
  assert.equal(work.url, "https://wuxia.click/novel/the-earth-is-online");
});

test("chapters come from every page of the table of contents, oldest first", async () => {
  const fetchImpl = fakeFetch([
    [/\?page=2$/, await fixture("novel2.html")],
    [/\?page=3$/, await fixture("novel2.html")],
    [/\/novel\/the-earth-is-online$/, await fixture("novel.html")],
  ]);
  const { call } = await loadSource(dir, { fetchImpl });
  const chapters = await call("getChapters", "the-earth-is-online");

  assert.deepEqual(fetchImpl.calls.map((c) => c.url), [
    "https://wuxia.click/novel/the-earth-is-online",
    "https://wuxia.click/novel/the-earth-is-online?page=2",
    "https://wuxia.click/novel/the-earth-is-online?page=3",
  ]);
  assert.deepEqual(chapters.map((c) => c.id), ["1", "2", "101", "102"]);
  assert.equal(chapters[0].title, "Chapter 1");
  assert.equal(chapters[0].publishedAt, "2022-12-31T11:22:32.875Z");
});

test("chapter text is built from the paragraphs and escaped", async () => {
  const fetchImpl = fakeFetch([[/\/chapter\/the-earth-is-online-1$/, await fixture("chapter.html")]]);
  const { call } = await loadSource(dir, { fetchImpl });
  const content = await call("getChapterContent", "the-earth-is-online", "1");

  assert.equal(content.type, "text");
  assert.match(content.html, /^<p>Once the library opened its doors/);
  assert.match(content.html, /<p>Tang Mo said &lt;quietly&gt; &amp; left\.<\/p>$/);
});

test("links to a novel give its slug", async () => {
  const { call } = await loadSource(dir, { fetchImpl: fakeFetch([]) });
  assert.equal(await call("idFromURL", "https://wuxia.click/novel/shadow-slave?page=2#chapters"), "shadow-slave");
  assert.equal(await call("idFromURL", "https://wuxia.click/chapter/shadow-slave-1"), null);
});
