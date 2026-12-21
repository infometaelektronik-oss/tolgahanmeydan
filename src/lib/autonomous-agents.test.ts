import test from "node:test";
import assert from "node:assert/strict";
import { runSafeAutonomousPass } from "./autonomous-agents.server.ts";

test("runSafeAutonomousPass never mutates working categories, titles, posters, or home_rows", () => {
  const streams = [
    {
      id: "m1",
      title: "FilmBox Live like Gecko) foo, Safari/537.36.0.0",
      category: "Movies",
      sub_category: "Sinema",
      channel_group: "Sinema",
      source_url: "https://example.com/live/filmbox.m3u8",
      poster_url: null,
      logo_url: null,
      is_active: true,
      status: "active",
      manual_lock: false,
      failure_count: 0,
    },
    {
      id: "r1",
      title: "Kral FM",
      category: "Radio",
      sub_category: "Pop",
      channel_group: "Pop",
      source_url: "https://example.com/radio/kral.m3u8",
      is_active: true,
      status: "active",
      manual_lock: false,
      failure_count: 0,
    },
    {
      id: "p1",
      title: "MasterChef Türkiye",
      category: "TV Programs",
      sub_category: "Yarışma",
      channel_group: "Yarışma",
      source_url: "https://www.youtube.com/watch?v=abc",
      is_active: true,
      status: "active",
      manual_lock: false,
      failure_count: 0,
    },
    {
      id: "l1",
      title: "Dizi Belgesel Örneği",
      category: "Movies",
      sub_category: "Belgesel",
      source_url: "https://example.com/movie.mp4",
      is_active: true,
      status: "active",
      manual_lock: false,
      failure_count: 0,
    },
  ];
  const homeRows = [{ id: "row1", title: "Öne Çıkanlar", max_items: 12 }];

  const result = runSafeAutonomousPass(streams, homeRows, "2026-12-21T00:00:00.000Z");

  assert.equal(result.rescuedCount, 0);
  assert.equal(result.touchedStreams.length, 0);
  assert.equal(streams[0].category, "Movies");
  assert.equal(streams[0].title, "FilmBox Live like Gecko) foo, Safari/537.36.0.0");
  assert.equal(streams[0].poster_url, null);
  assert.equal(streams[1].category, "Radio");
  assert.equal(streams[1].is_active, true);
  assert.equal(streams[2].category, "TV Programs");
  assert.equal(streams[2].is_active, true);
  assert.equal(streams[3].category, "Movies");
  assert.equal(homeRows[0].max_items, 12);

  assert.ok(result.categoryAdvisories >= 1);
  assert.ok(result.titleAdvisories >= 1);
  assert.ok(result.posterAdvisories >= 1);
  assert.ok(result.homeRowAdvisories === 1);
  assert.ok(result.recommendations.length >= 3);
});

test("runSafeAutonomousPass respects manual_lock and rescues only unlocked false quarantines", () => {
  const streams = [
    {
      id: "locked-lq",
      title: "Kilitli Kanal",
      category: "Live TV",
      is_active: false,
      status: "quarantined",
      quarantine_reason: "low_quality_480p",
      manual_lock: true,
      failure_count: 1,
    },
    {
      id: "unlocked-lq",
      title: "Anadolu Sinema",
      category: "Live TV",
      is_active: false,
      status: "quarantined",
      quarantine_reason: "low_quality_478p",
      manual_lock: false,
      failure_count: 2,
    },
    {
      id: "unlocked-dead-transient",
      title: "Tek Hatalı Yayın",
      category: "Radio",
      is_active: true,
      status: "dead",
      quarantine_reason: null,
      manual_lock: false,
      failure_count: 1,
    },
    {
      id: "manual-q",
      title: "Manuel Karantina",
      category: "Live TV",
      is_active: false,
      status: "quarantined",
      quarantine_reason: "manual",
      manual_lock: false,
      failure_count: 5,
    },
  ];

  const result = runSafeAutonomousPass(streams, [], "2026-12-21T00:00:00.000Z");

  assert.equal(result.rescuedCount, 2);
  assert.equal(streams[0].is_active, false, "manual_lock stream must never be modified");
  assert.equal(streams[0].quarantine_reason, "low_quality_480p");
  assert.equal(streams[1].is_active, true, "low_quality quarantine should be rescued");
  assert.equal(streams[1].quarantine_reason, null);
  assert.equal(streams[1].failure_count, 0);
  assert.equal(streams[2].status, "degraded", "single-failure dead flag should reset to degraded");
  assert.equal(streams[2].is_active, true);
  assert.equal(streams[3].is_active, false, "manual quarantine must remain untouched");
  assert.equal(streams[3].quarantine_reason, "manual");
});
