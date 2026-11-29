# Shelfbound Sources

My source repo for Shelfbound. Add it in the app under **Browse → Add repository** with:

```
https://reaffirmed.github.io/shelfbound-sources/
```

| Source | Kind | Rating | Notes |
| --- | --- | --- | --- |
| Weeb Central | Manga, manhwa, manhua | Mature | Adult series only show when Settings → Show sources rated up to is Explicit. On app 0.4 and later, search by genre (include or leave out), anime adaptation and order |
| Archive of Our Own | Fic | Explicit | Needs Settings → Show sources rated up to set to Explicit. One request every 3 seconds. Sign in under Settings → Accounts for restricted works, your bookmarks, Marked for Later, history and subscriptions, and Mark for Later, Subscribe and Kudos on a work's page. On app 0.4 and later, the Filters screen matches AO3's own search: fandoms, characters, relationships and tags (with AO3's suggestions, include or leave out), warnings, categories, word, kudos and hits ranges, dates, title, author and 24 languages |
| NovelFire | Web and light novels | Mature | Text reader. Title search, or leave the search box empty to use the filters: genres (include or leave out), tags with NovelFire's suggestions, status, original language, chapter count, reader rating and sort. Adult genres only show when Settings → Show sources rated up to is Explicit. A long novel's chapter list loads 100 chapters a page, so the first open takes a while |
| WuxiaClick | Web novels | Mature | Text reader. Title search, or leave the search box empty to use the filters: genres and tags (include or leave out, match all or any), status, original language, minimum chapters, reader rating, last updated and order. Adult genres only show when Settings → Show sources rated up to is Explicit. The chapter list loads 100 chapters a page |
| NovelCool | Web and light novels | Mature | Text reader. Title search, and Popular, Freshly updated and Completed lists. Only NovelCool's novels show here; its comics are in NovelCool Manga |
| NovelCool Manga | Manga, manhwa, manhua | Mature | The comics on NovelCool, with the same search and lists. Chapters load six pages per request |
| Atsumaru | Manga, manhwa, manhua | Mature | Title search, or leave the search box empty to use the filters: genres and tags (with Atsumaru's suggestions, include or leave out), type, status, chapter count, official translations and order. Several groups often upload the same chapter, and each upload shows with its group's name. Adult series only show when Settings → Show sources rated up to is Explicit |

More sources are in a second repo, [shelfbound-sources-extra](https://github.com/reaffirmed/shelfbound-sources-extra).
Add it the same way to get them.

## How publishing works

Every push to `main` runs `.github/workflows/publish.yml`: it runs the offline tests, builds and signs
`dist/` with the key in the `SHELF_SIGNING_KEY` secret, and publishes it to GitHub Pages. The app
checks the repo when you open Browse and offers **Update** for any source whose version went up.

To change a source: edit `sources/<name>/main.js`, bump `version` in its `manifest.json`, push.

To add a source: add `sources/<name>/manifest.json` and `main.js` (see
`examples/repo-template/README.md` in the app repo for the API), plus tests in `test/`.

## Local commands

```sh
npm install
npm test                                                     # offline, against test/fixtures/
npm run run-source -- sources/weebcentral search "solo leveling" 1   # live
npm run build                                                # needs signing.key or $SHELF_SIGNING_KEY
```

`tools/shelf-repo` is a copy of the app repo's `sdk/shelf-repo`.

## The signing key

The app pins the repo's public key the first time you add it. Keep `signing.key` out of git
(it's in `.gitignore`) and only in the `SHELF_SIGNING_KEY` secret. If the key changes, the app
refuses the repo until you remove it and add it again.

## Weeb Central notes

The source reads the HTML fragments the site's own front end loads:
`/search/data`, `/series/<ID>`, `/series/<ID>/full-chapter-list` and
`/chapters/<ID>/images?reading_style=long_strip`. Page images come from rotating mirror hosts
(`*.planeptune.us`, `*.lastation.us`, `*.lowee.us`, `*.leanbox.us`, `*.compsci88.com`). If chapters
stop loading because a new mirror appears, add its domain to `sources/weebcentral/manifest.json`
and bump the version.

## NovelFire notes

Plain server-rendered pages: `/search?keyword=` for title search, `/search-adv` for the
filters (NovelFire can't combine the two), `/book/<slug>`, `/book/<slug>/chapters?page=N`
and `/book/<slug>/chapter-<n>`. The site answers 429 after roughly 30 pages a minute, so
the source spaces requests 1.5 seconds apart and asks again after a 429 (the app waits
before the retry). Tags are looked up by name through `/ajax/getTags`, the same lookup the
site's search form uses.

## WuxiaClick notes

The site is built with Next.js, and each page carries the data it was rendered from in
`<script id="__NEXT_DATA__">`. The source reads that JSON from `/search/<query>`, `/browse`
(the filters, as `genre=`, `xgenre=`, `tag=`, `xtag=`, `status=`, `lang=`, `minch=`, `rating=`,
`updated=` and `order_by=`), `/novel/<slug>` (with `?page=N` for the table of contents) and
`/chapter/<slug>-<number>`. Tags are matched by name, turned into the site's slugs. Covers are on
`cdn.wuxiaworld.eu`.

## NovelCool notes

NovelCool mixes novels and comics, so `sources/novelcool` and `sources/novelcool-manga` run the same
`main.js` with a different `KIND` on its first line (a test checks that the rest matches; copy
the file across after a change and bump both versions). Pages are `/search/?name=…&page=N.html`,
`/category/<list>.html` and `<list>_N.html`, `/novel/<Slug>.html` and `/chapter/<Name>/<ID>/`.
NovelCool gives browser User-Agents chapter links that go through ad redirectors and gives apps
plain ones; if the series page still only has redirectors, the source reads the chapter menu on
the newest chapter's page. Manga pages are read six at a time (`<ID>-6-N.html`) and the images
come from `*.movietop.cc` with links that expire, so a chapter downloaded long ago may need
downloading again. The site's genre filters didn't change its results when tried, so the source
only offers title search and the lists.

## Atsumaru notes

Atsumaru's pages are behind a Cloudflare check, but the JSON its front end uses isn't. The source
searches the site's Typesense index at `/collections/manga/documents/search` with the same
settings as the site's search box and builds `filter_by` from the filters (only comics; adult
series only for Explicit). Lists use `/api/home2/recentlyUpdated` and Typesense sorts, the series
page `/api/manga/page?id=`, chapters `/api/manga/allChapters?mangaId=` (every group's uploads, with
group names from the series page's `scanlators`) and pages `/api/read/chapter`. Images are on
`cdn.atsu.moe`. Tag names are looked up in `/api/explore/availableFilters`. If Cloudflare answers
a plain 403 instead of a check, the source asks for **Verify in browser**. Atsumaru's novels are
left out.

## Sites that aren't here

Kagane (kagane.moe) and MangaDot (mangadot.net) list `Claude-User` under `Disallow: /` in their
robots.txt, which asks AI assistants not to fetch their pages, so they weren't looked at or added.

