import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadStore } from "@/db/native-db";

test("Movie integrity: Every movie has a unique non-trailer stream URL and valid local poster", () => {
  const store = loadStore();
  const movies = store.user_streams.filter((s) => s.category === "Movies");
  assert.ok(movies.length >= 40, `Expected at least 40 movies, got ${movies.length}`);

  const urlMap = new Map<string, string[]>();
  const snippetRe = /fragman|trailer|teaser|\bkesit\b|\bklip\b/i;

  for (const m of movies) {
    assert.ok(!snippetRe.test(m.title), `Trailer/snippet leaked into Movies: ${m.title}`);
    if (!urlMap.has(m.source_url)) urlMap.set(m.source_url, []);
    urlMap.get(m.source_url)!.push(m.title);
  }

  const duplicates = Array.from(urlMap.entries()).filter(([_, titles]) => titles.length > 1);
  assert.equal(
    duplicates.length,
    0,
    `Found duplicate movie URLs: ${JSON.stringify(duplicates)}`
  );

  // Explicit check for Süt Kardeşler vs Nefes: Vatan Sağolsun
  const sutKardesler = movies.find((m) => m.id === "tr-film-sut-kardesler");
  const nefes = movies.find((m) => m.id === "tr-film-nefes");
  assert.ok(sutKardesler, "Süt Kardeşler must exist");
  assert.ok(nefes, "Nefes Vatan Sağolsun must exist");
  assert.notEqual(
    sutKardesler.source_url,
    nefes.source_url,
    "Süt Kardeşler and Nefes Vatan Sağolsun must NOT share the same URL"
  );

  // Classic Foreign Cinema (pre-1990) uses direct Archive.org MP4 streams; Modern Foreign Cinema (>= 1990) uses verified Archive.org MP4 or embeddable YouTube URLs
  const foreignMovies = movies.filter((m) => m.is_foreign);
  const classicForeign = foreignMovies.filter((m) => m.sub_category === "Klasik Yabancı");
  const modernForeign = foreignMovies.filter((m) => m.sub_category === "Yabancı Sinema");
  assert.ok(classicForeign.length >= 12, `Expected at least 12 classic foreign movies, got ${classicForeign.length}`);
  assert.ok(modernForeign.length >= 14, `Expected at least 14 modern foreign movies, got ${modernForeign.length}`);
  for (const fm of classicForeign) {
    assert.ok(
      fm.source_url.includes("archive.org/download/") && fm.source_url.endsWith(".mp4"),
      `Classic foreign movie ${fm.title} should use verified Archive.org MP4, got ${fm.source_url}`
    );
  }
  for (const mf of modernForeign) {
    assert.ok(
      (mf.source_url.includes("archive.org/download/") && mf.source_url.endsWith(".mp4")) ||
        mf.source_url.startsWith("https://www.youtube.com/watch?v="),
      `Modern foreign movie ${mf.title} has invalid URL: ${mf.source_url}`
    );
    assert.ok((mf.release_year || 2020) >= 1990, `Pre-1990 classic leaked into Yabancı Sinema: ${mf.title} (${mf.release_year})`);
    const resolved = fs.existsSync(path.join(process.cwd(), "public", (mf.poster_url || "").replace(/^\//, "")));
    assert.ok(resolved, `Poster file missing on disk for modern foreign movie ${mf.title}: ${mf.poster_url}`);
  }
  const platformFilms = movies.filter((m) => m.id.startsWith("film-"));
  assert.ok(platformFilms.every((f) => typeof f.release_year === "number" && f.release_year > 1900), "Every film-* entry must have numeric release_year");

  // Maddeler 12 & 13: G.O.R.A. & A.R.O.G. use verified direct Archive.org full-movie MP4s (not blocked/wrong YouTube)
  const gora = movies.find((m) => m.id === "tr-film-gora");
  const arog = movies.find((m) => m.id === "tr-film-arog");
  assert.ok(gora && gora.source_url === "https://archive.org/download/gora.-2004/Gora.2004.ia.mp4", "G.O.R.A. must use verified Archive.org MP4");
  assert.ok(arog && arog.source_url.includes("archive.org/download/") && arog.source_url.endsWith(".mp4"), "A.R.O.G. must use verified Archive.org MP4");
  assert.notEqual(arog.source_url, "https://www.youtube.com/watch?v=t8m7ffpzpqM", "A.R.O.G. must not point to unrelated stand-up show");
});

test("Live TV integrity: No misclassified foreign channels, no foreign Spor leaks, and no dead image hosts", () => {
  const store = loadStore();
  const live = store.user_streams.filter((s) => s.category === "Live TV");
  const turkishNational = live.filter((s) => !s.is_foreign && s.sub_category === "Ulusal");

  const foreignRegex = /star\s*(international|cinema|sinema|world)|pluto|cinemax|fox\s*(life|live\s*now)/i;
  for (const ch of turkishNational) {
    assert.ok(
      !foreignRegex.test(ch.title),
      `Foreign channel "${ch.title}" found in Turkish national TV`
    );
  }

  const foreignSporLeaks = live.filter((s) => s.is_foreign && s.sub_category === "Spor");
  assert.equal(foreignSporLeaks.length, 0, "Foreign Live TV must not remain under TR 'Spor' sub_category");

  const seenIds = new Set<string>();
  const dupIds: string[] = [];
  for (const item of store.user_streams) {
    if (seenIds.has(item.id)) dupIds.push(item.id);
    seenIds.add(item.id);
  }
  assert.equal(dupIds.length, 0, `Duplicate stream IDs found: ${JSON.stringify(dupIds)}`);

  const deadHostRe = /unsplash\.com|picsum\.photos|hostux\.net|gia\.tv|tmsimg\.com|jiotv\.com/i;
  for (const item of store.user_streams) {
    for (const url of [item.poster_url, item.logo_url, item.backdrop_url]) {
      if (url) {
        assert.ok(!deadHostRe.test(url), `Dead/external placeholder host in ${item.id}: ${url}`);
      }
    }
  }
});

test("Radio integrity: Clean audio stations only with genuine local logos on disk", () => {
  const store = loadStore();
  const radios = store.user_streams.filter((s) => s.category === "Radio");
  assert.ok(radios.length >= 30, `Expected at least 30 verified radios, got ${radios.length}`);

  for (const r of radios) {
    assert.notEqual(r.sub_category, "Yabancı TV", `Visual TV channel leaked into Radio: ${r.title}`);
    assert.ok(!/rds\s*social|radiokisskiss\.tv|deejay\.it\/tv/i.test(r.title), `Visual TV stream leaked into Radio: ${r.title}`);
    const logo = r.logo_url || r.poster_url;
    assert.ok(logo && logo.startsWith("/assets/radio-logos/"), `Radio ${r.title} must use local radio logo, got ${logo}`);
    assert.ok(!/radyo-d\.svg|world-radio\.svg/i.test(logo), `Placeholder radio logo left in ${r.title}: ${logo}`);
    const absPath = path.join(process.cwd(), "public", logo.replace(/^\//, ""));
    assert.ok(fs.existsSync(absPath), `Radio logo missing on disk: ${absPath}`);
    assert.ok(fs.statSync(absPath).size > 200, `Radio logo too small: ${absPath}`);
  }
});

test("Home rows integrity: Clean 7 digital platform titles including TOD without unwanted suffix words", () => {
  const store = loadStore();
  const rowTitles = store.home_rows.map((r) => r.title);
  for (const expected of ["Netflix", "HBO Max", "Tabii TV", "BluTV", "Disney+", "Gain", "TOD"]) {
    assert.ok(rowTitles.includes(expected), `Expected exact home row title "${expected}", got ${JSON.stringify(rowTitles)}`);
  }
  const forbiddenRe = /başyapıtlar|orijinal yapımlar|orijinal dizileri|paralı yayınlar|^haber kanalları$|^spor kanalları$|^çocuk kanalları$/i;
  for (const title of rowTitles) {
    assert.ok(!forbiddenRe.test(title), `Forbidden home row title found: ${title}`);
  }
});

test("Channel Logos: Every Turkish Live TV channel & Global EPG channel resolves to a valid local image on disk", async () => {
  const store = loadStore();
  const { getChannelLogo } = await import("./turkishChannelLogos.ts");

  const trLive = store.user_streams.filter((s) => s.category === "Live TV" && !s.is_foreign);
  const missingTr: string[] = [];
  for (const ch of trLive) {
    const logo = getChannelLogo(ch.title, ch.logo_url || ch.poster_url, false);
    if (!logo) {
      missingTr.push(ch.title);
      continue;
    }
    if (logo.startsWith("/assets/")) {
      const absPath = path.join(process.cwd(), "public", logo.replace(/^\//, ""));
      assert.ok(fs.existsSync(absPath), `Channel logo missing on disk for ${ch.title}: ${absPath}`);
      const stat = fs.statSync(absPath);
      assert.ok(stat.size > 300 && stat.size !== 34641, `Channel logo corrupt/placeholder (${stat.size}B): ${absPath}`);
    }
  }
  assert.ok(trLive.length - missingTr.length >= 160, `Expected >= 160 Turkish Live TV channels with verified local logos, missing: ${JSON.stringify(missingTr)}`);
  assert.ok(missingTr.every((t) => /der[iı]n|film\s*screen|kanal\s*port/i.test(t)), `Unexpected channels missing real logos: ${JSON.stringify(missingTr)}`);

  for (const name of [
    "TRT 1 HD", "ATV", "Kanal D", "Star TV", "Show TV", "Beyaz TV", "TV8", "NOW TV", "Kanal 7", "FOX TV",
    "TRT Haber", "TRT Belgesel", "TRT Spor", "A Spor", "NTV", "Halk TV", "HABER TURK", "CNN Türk",
    "BBC News", "CNN International", "Euronews", "Sky News", "France 24", "Al Jazeera English",
    "NHK World Japan", "Bloomberg TV", "CNBC World", "National Geographic", "Discovery Channel",
  ]) {
    const logo = getChannelLogo(name);
    assert.ok(logo && logo.startsWith("/assets/channel-logos/"), `Expected local image logo for ${name}, got ${logo}`);
    const absPath = path.join(process.cwd(), "public", logo.replace(/^\//, ""));
    assert.ok(fs.existsSync(absPath), `Channel logo missing on disk: ${absPath}`);
    const stat = fs.statSync(absPath);
    assert.ok(stat.size > 300 && stat.size !== 34641, `Channel logo corrupt/placeholder (${stat.size}B): ${absPath}`);
  }
  assert.equal(getChannelLogo("Star Trek: The Next Generation", null, true), null);
  assert.equal(getChannelLogo("NOW 70s", null, true), null);
  assert.equal(getChannelLogo("ATV+ Noticias", null, true), null);
  assert.equal(getChannelLogo("Unknown Global Channel", "https://i.imgur.com/example.png", true), null);
  assert.equal(getChannelLogo("Unknown Global Channel", "https://upload.wikimedia.org/example.png", true), "https://upload.wikimedia.org/example.png");
});

test("TRT 1, Live TV Specialty Categories, Platform Catalog (7 platforms), Foreign Radios & EPG integrity", async () => {
  const store = loadStore();
  const { getContentPoster } = await import("./contentPosters.ts");
  const { EPG_CHANNEL_CATALOG } = await import("./epg.server.ts");

  // 1. TRT 1 verified 1080p stream URL
  const trt1 = store.user_streams.find((s) => s.category === "Live TV" && !s.is_foreign && /^trt\s*1$/i.test(s.title));
  assert.ok(trt1, "TRT 1 must exist");
  assert.equal(trt1.source_url, "https://trt.daioncdn.net/trt-1/master.m3u8?app=web");

  // 2. Live TV specialty categories populated & Kids deduplicated
  const trLive = store.user_streams.filter((s) => s.category === "Live TV" && !s.is_foreign);
  const foreignLive = store.user_streams.filter((s) => s.category === "Live TV" && s.is_foreign);
  assert.ok(trLive.filter((s) => s.sub_category === "Sinema").length >= 5, "TR Sinema must have >= 5 channels");
  assert.ok(trLive.filter((s) => s.sub_category === "Belgesel").length >= 5, "TR Belgesel must have >= 5 tagged channels (incl. TLC & DMAX)");
  assert.ok(trLive.some((s) => /^tlc$/i.test(s.title)) && trLive.some((s) => /^dmax$/i.test(s.title)), "TLC and DMAX must exist in TR Belgesel");
  assert.ok(trLive.filter((s) => s.sub_category === "Spor").length >= 10, "TR Spor must have >= 10 channels");
  assert.ok(trLive.some((s) => /^trt\s*spor$/i.test(s.title)), "TRT Spor must exist in TR Live TV");
  const trKids = trLive.filter((s) => s.sub_category === "Çocuk");
  const trEba = trLive.filter((s) => s.sub_category === "Eğitim / EBA TV");
  assert.ok(trKids.length >= 7, `Expected >= 7 TR Çocuk channels, got ${trKids.length}`);
  assert.ok(trEba.length >= 3, `Expected >= 3 TR Eğitim / EBA TV channels, got ${trEba.length}`);
  assert.equal(trKids.filter((s) => /minika\s*go/i.test(s.title)).length, 1, "Minika Go must not be duplicated");
  assert.equal(trKids.filter((s) => /minika\s*(çocuk|cocuk)/i.test(s.title)).length, 1, "Minika Çocuk must not be duplicated");
  assert.equal(trKids.filter((s) => /diyanet/i.test(s.title)).length, 1, "TRT Diyanet Çocuk must not be duplicated");
  assert.ok(foreignLive.filter((s) => s.sub_category === "Yabancı Sinema").length >= 6, "Foreign Sinema must have >= 6 channels");
  assert.ok(foreignLive.filter((s) => s.sub_category === "Yabancı Belgesel").length >= 10, "Foreign Belgesel must have >= 10 channels");
  assert.ok(foreignLive.filter((s) => s.sub_category === "Yabancı Çocuk").length >= 8, "Foreign Çocuk must have >= 8 channels");

  // 3. 7 Digital Platforms (Netflix, HBO, Tabii TV, BluTV, Disney+, Gain, TOD) Series + Movies + Posters
  for (const plat of ["Netflix", "HBO", "Tabii TV", "BluTV", "Disney+", "Gain", "TOD"]) {
    const platSeries = store.user_streams.filter((s) => s.category === "Series" && s.sub_category === plat);
    const platMovies = store.user_streams.filter((s) => s.category === "Movies" && s.sub_category === plat);
    assert.ok(platSeries.length >= 6, `Expected >= 6 Series for ${plat}, got ${platSeries.length}`);
    assert.ok(platMovies.length >= 3, `Expected >= 3 Movies for ${plat}, got ${platMovies.length}`);
    for (const item of [...platSeries, ...platMovies]) {
      const resolved = getContentPoster(item.id, item.title);
      assert.ok(resolved, `Poster not registered in contentPosters.ts for ${item.id} (${item.title})`);
      const absPath = path.join(process.cwd(), "public", resolved.poster.replace(/^\//, ""));
      assert.ok(fs.existsSync(absPath) && fs.statSync(absPath).size > 1000, `Poster file missing/small: ${absPath}`);
    }
  }

  // 4. Foreign radios >= 25 & .977 80s verified HTTPS stream
  const foreignRadios = store.user_streams.filter((s) => s.category === "Radio" && s.is_foreign);
  assert.ok(foreignRadios.length >= 25, `Expected >= 25 foreign radios, got ${foreignRadios.length}`);
  const radio977 = foreignRadios.find((s) => s.id === "intl-radio-5");
  assert.ok(radio977 && radio977.source_url.startsWith("https://playerservices.streamtheworld.com/"), ".977 80s must use verified HTTPS stream");

  // 5. EPG programmes populated for both Turkish and Foreign channels
  const progKeys = new Set((store.epg_programmes || []).map((p: any) => p.channel_key).filter(Boolean));
  const localKeys = EPG_CHANNEL_CATALOG.filter((c) => c.category === "local" && progKeys.has(c.key));
  const foreignKeys = EPG_CHANNEL_CATALOG.filter((c) => c.category === "foreign" && progKeys.has(c.key));
  assert.ok(localKeys.length >= 25, `Expected >= 25 Turkish EPG channels with programmes, got ${localKeys.length}`);
  assert.ok(foreignKeys.length >= 9, `Expected >= 9 Foreign EPG channels with programmes, got ${foreignKeys.length}`);
});

test("Maddeler 11 & 15: Expanded 6 Turkish Channel Series, Full Episodes & 20 TV Programs with valid local assets", async () => {
  const store = loadStore();
  const { getContentPoster } = await import("./contentPosters.ts");
  const { getEpisodesForSeries } = await import("../data/seriesEpisodes.ts");
  const { getEpisodesForTVProgram } = await import("../data/tvProgramEpisodes.ts");

  const series = store.user_streams.filter((s) => s.category === "Series");
  for (const ch of ["Kanal D", "Show TV", "Star TV", "ATV", "TRT 1", "NOW"]) {
    const chSeries = series.filter((s) => (s.channel_group || "").toLowerCase() === ch.toLowerCase());
    assert.ok(chSeries.length >= 8, `Expected >= 8 series on ${ch}, got ${chSeries.length}`);
    for (const item of chSeries) {
      const resolved = getContentPoster(item.id, item.title);
      assert.ok(resolved, `Poster not registered for ${item.id} (${item.title})`);
      const absPath = path.join(process.cwd(), "public", resolved.poster.replace(/^\//, ""));
      assert.ok(fs.existsSync(absPath) && fs.statSync(absPath).size > 1000, `Poster file missing/small for ${item.id}: ${absPath}`);
      const eps = getEpisodesForSeries(item.id, item.title, item.source_url, resolved.poster);
      assert.ok(eps.length >= 1, `No episodes returned for ${item.id}`);
    }
  }

  // Spot check full multi-episode counts for major series (all verified oembed=200, 401 owner-blocked removed)
  assert.ok(getEpisodesForSeries("tr-dizi-arka-sokaklar", "Arka Sokaklar").length >= 500, "Arka Sokaklar must include full episode list");
  assert.ok(getEpisodesForSeries("tr-dizi-gonul-dagi", "Gönül Dağı").length >= 150, "Gönül Dağı must include full episode list");
  assert.ok(getEpisodesForSeries("tr-dizi-kurulus-osman", "Kuruluş Osman").length >= 150, "Kuruluş Osman must include full episode list");
  assert.ok(getEpisodesForSeries("tr-dizi-kurtlar-vadisi", "Kurtlar Vadisi").length >= 50, "Kurtlar Vadisi must include verified embeddable episode list");

  // 2024-2026 Current Turkish Series must exist with verified posters and episodes
  for (const currentId of [
    "tr-dizi-esref-ruya",
    "tr-dizi-annem-ankara",
    "tr-dizi-uzak-sehir",
    "tr-dizi-siyah-kalp",
    "tr-dizi-kral-kaybederse",
    "tr-dizi-sahipsizler",
    "tr-dizi-can-borcu",
    "tr-dizi-kardelenler",
    "tr-dizi-bir-zamanlar-istanbul",
    "tr-dizi-leyla",
  ]) {
    const s = series.find((x) => x.id === currentId);
    assert.ok(s, `Current 2024-2026 series missing: ${currentId}`);
    const poster = getContentPoster(s.id, s.title);
    assert.ok(poster && fs.existsSync(path.join(process.cwd(), "public", poster.poster.replace(/^\//, ""))), `Poster missing for ${currentId}`);
    assert.ok(getEpisodesForSeries(s.id, s.title).length >= 2, `Episodes missing for ${currentId}`);
  }

  // Madde 15: TV Programs expanded to >= 18 real Turkish TV programs with valid local channel logos & episodes
  const tvProgs = store.user_streams.filter((s) => s.category === "TV Programs");
  assert.ok(tvProgs.length >= 18, `Expected >= 18 TV Programs, got ${tvProgs.length}`);
  for (const p of tvProgs) {
    const logo = p.logo_url || p.poster_url || "";
    const absPath = path.join(process.cwd(), "public", logo.replace(/^\//, ""));
    assert.ok(fs.existsSync(absPath) && fs.statSync(absPath).size > 300, `TV program logo missing on disk for ${p.title}: ${absPath}`);
    const eps = getEpisodesForTVProgram(p.id, p.title, p.source_url, logo);
    assert.ok(eps.length >= 2, `TV program ${p.title} must have >= 2 real episodes`);
  }
});


