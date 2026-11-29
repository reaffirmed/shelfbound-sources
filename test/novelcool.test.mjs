import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSource } from "../tools/shelf-repo/lib/runner.mjs";

// Offline tests against trimmed copies of NovelCool pages saved in November 2026. The same
// code runs as two sources, NovelCool (novels) and NovelCool Manga, which differ only in the
// KIND line at the top of main.js. When the site changes, save fresh pages into
// fixtures/novelcool, fix sources/novelcool/main.js and copy it to sources/novelcool-manga.

const here = path.dirname(fileURLToPath(import.meta.url));
const novels = path.join(here, "../sources/novelcool");
const manga = path.join(here, "../sources/novelcool-manga");
const fixture = (name) => readFile(path.join(here, "fixtures", "novelcool", name), "utf8");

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

test("the two sources run the same code apart from their kind", async () => {
  const a = (await readFile(path.join(novels, "main.js"), "utf8")).split("\n").slice(1).join("\n");
  const b = (await readFile(path.join(manga, "main.js"), "utf8")).split("\n").slice(1).join("\n");
  assert.equal(a, b, "copy sources/novelcool/main.js to sources/novelcool-manga/main.js and keep its first line");
});

test("search keeps only the source's own kind of series", async () => {
  const routes = [[/\/search\/\?name=/, await fixture("search.html")]];
  const n = fakeFetch(routes);
  const novelPage = await (await loadSource(novels, { fetchImpl: n })).call("search", "shadow", 2);
  assert.equal(n.calls[0].url, "https://www.novelcool.com/search/?name=shadow&page=2.html");
  assert.equal(novelPage.hasMore, true);
  assert.deepEqual(novelPage.results.map((r) => r.id), ["Shadow-of-the-Sky", "Heaven-39-s-Shadow"]);
  const [sky] = novelPage.results;
  assert.equal(sky.title, "Shadow Of The Sky");
  assert.equal(sky.coverURL, "https://img.novelcool.com/logo/201612/1/Shadow_of_the_Sky5351.jpg");
  assert.equal(sky.format, "novel");
  assert.deepEqual(sky.tags, ["Action", "Adventure"]);
  assert.match(sky.blurb, /^The world is split into Yin and Yang/);

  const mangaPage = await (await loadSource(manga, { fetchImpl: fakeFetch(routes) })).call("search", "shadow", 1);
  assert.equal(mangaPage.results.length, 2);
  assert.equal(mangaPage.results.some((r) => r.id === "Shadow-of-the-Sky"), false);
});

test("lists page with _N, and an empty search shows Popular", async () => {
  const fetchImpl = fakeFetch([[/\/category\//, await fixture("listing.html")]]);
  const { call } = await loadSource(manga, { fetchImpl });
  await call("getListing", "completed", 2);
  await call("getListing", "latest", 1);
  await call("search", "", 1);
  assert.deepEqual(fetchImpl.calls.map((c) => c.url), [
    "https://www.novelcool.com/category/completed_2.html",
    "https://www.novelcool.com/category/latest.html",
    "https://www.novelcool.com/category/popular.html",
  ]);
});

test("series page", async () => {
  const fetchImpl = fakeFetch([[/\/novel\/Shadow-of-the-Sky\.html$/, await fixture("series-novel.html")]]);
  const { call } = await loadSource(novels, { fetchImpl });
  const work = await call("getWork", "Shadow-of-the-Sky");
  assert.equal(work.title, "Shadow Of The Sky");
  assert.deepEqual(work.authors, ["Xiao Ding", "萧鼎"]);
  assert.equal(work.coverURL, "https://img.novelcool.com/logo/201612/1/Shadow_of_the_Sky5351.jpg");
  assert.match(work.summaryHTML, /^<p>The world is split into Yin and Yang and is made up by the 5 elements\.<\/p><p>On the ancient/);
  assert.equal(work.status, "Ongoing");
  assert.deepEqual(work.tags, ["Action", "Adventure"]);
  assert.equal(work.url, "https://www.novelcool.com/novel/Shadow-of-the-Sky.html");
});

test("chapters come oldest first from the series page", async () => {
  const fetchImpl = fakeFetch([[/\/novel\/Nano-Machine\.html$/, await fixture("series-manga.html")]]);
  const { call } = await loadSource(manga, { fetchImpl });
  const chapters = await call("getChapters", "Nano-Machine");
  assert.deepEqual(chapters.map((c) => c.id), ["Chapter/13515995", "Ch-1/13515998", "Ch-338/14968938", "Ch-339/14977471"]);
  assert.equal(chapters[1].title, "Ch. 1");
  assert.equal(chapters[1].number, 1);
  assert.equal(chapters[3].number, 339);
  assert.equal(chapters[3].publishedAt, "2026-11-20");
});

test("when the series page only has ad redirector links, the chapter menu is used", async () => {
  const fetchImpl = fakeFetch([
    [/\/novel\/Nano-Machine\.html$/, await fixture("series-redirects.html")],
    [/\/chapter\/Ch-339\/14977471\.html$/, await fixture("manga-page1.html")],
  ]);
  const { call } = await loadSource(manga, { fetchImpl });
  const chapters = await call("getChapters", "Nano-Machine");
  assert.equal(fetchImpl.calls.some((c) => /\/go\/rds/.test(c.url)), false);
  assert.deepEqual(chapters.map((c) => c.id), ["Chapter/13515995", "Ch-1/13515998", "Ch-338/14968938", "Ch-339/14977471"]);
  assert.equal(chapters[3].publishedAt, "2026-11-20");
});

test("novel chapters are the text between the start and end marks", async () => {
  const fetchImpl = fakeFetch([[/\/chapter\/Shadow-of-the-Sky-Chapter-1\/176935\/$/, await fixture("chapter-novel.html")]]);
  const { call } = await loadSource(novels, { fetchImpl });
  const content = await call("getChapterContent", "Shadow-of-the-Sky", "Shadow-of-the-Sky-Chapter-1/176935");
  assert.equal(content.type, "text");
  assert.match(content.html, /^<p>TY Chapter 1: Mist Barren Lost\sValley<\/p>/);
  assert.match(content.html, /<p>…<\/p>/);
  for (const junk of ["<script", "chapter-end-mark", "sharethis", "Report", "fontSize"]) {
    assert.equal(content.html.includes(junk), false, junk);
  }
});

test("manga chapters read every page of six images", async () => {
  const fetchImpl = fakeFetch([
    [/13515998-6-1\.html$/, await fixture("manga-page1.html")],
    [/13515998-6-\d\.html$/, await fixture("manga-page5.html")],
  ]);
  const { call } = await loadSource(manga, { fetchImpl });
  const content = await call("getChapterContent", "Nano-Machine", "Ch-1/13515998");
  assert.deepEqual(fetchImpl.calls.map((c) => c.url.replace(/.*\//, "")), [1, 2, 3, 4, 5].map((n) => `13515998-6-${n}.html`));
  assert.equal(content.type, "images");
  assert.equal(content.pages.length, 5);
  assert.match(content.pages[0].url, /^https:\/\/en\d+\.movietop\.cc\/comics\/.+\.webp\?acc=.+&exp=\d+$/);
  assert.deepEqual(content.pages[0].headers, { Referer: "https://www.novelcool.com/" });
});

test("links to a series give its slug", async () => {
  const { call } = await loadSource(novels, { fetchImpl: fakeFetch([]) });
  assert.equal(await call("idFromURL", "https://www.novelcool.com/novel/Nano-Machine.html"), "Nano-Machine");
  assert.equal(await call("idFromURL", "https://www.novelcool.com/chapter/Ch-1/13515998/"), null);
});
