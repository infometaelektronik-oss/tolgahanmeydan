import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { extractStrictYouTubeId } from "./youtube-resolver.server.ts";
import {
  applyPackageUpdatesToCustomers,
  createCustomer,
  deleteCustomer,
  deletePackage,
  ensureDefaultPackages,
  savePackage,
} from "./customers.server.ts";
import { TV_PROGRAM_EPISODES } from "../data/tvProgramEpisodes.ts";

test("extractStrictYouTubeId handles all YouTube URL formats and rejects non-YouTube inputs", () => {
  assert.equal(extractStrictYouTubeId("zSWdZVtXT7E"), "zSWdZVtXT7E");
  assert.equal(extractStrictYouTubeId("https://www.youtube.com/watch?v=zSWdZVtXT7E&t=12s"), "zSWdZVtXT7E");
  assert.equal(extractStrictYouTubeId("https://youtu.be/Ye8StW8rQ-k?si=abc"), "Ye8StW8rQ-k");
  assert.equal(extractStrictYouTubeId("https://www.youtube.com/embed/u6yJ46x4G8Q?autoplay=1"), "u6yJ46x4G8Q");
  assert.equal(extractStrictYouTubeId("https://www.youtube.com/shorts/AbCdEf12345"), "AbCdEf12345");
  assert.equal(extractStrictYouTubeId("https://www.youtube.com/live/XyZ_9876543"), "XyZ_9876543");
  assert.equal(extractStrictYouTubeId("https://cdn.example.com/live/channel.m3u8"), null);
  assert.equal(extractStrictYouTubeId("javascript:alert(1)"), null);
  assert.equal(extractStrictYouTubeId(""), null);
});

test("customer packages support flexible create, edit, custom sub-categories, sync to customers, and delete", async () => {
  await ensureDefaultPackages();
  const suffix = Date.now().toString().slice(-6);
  const pkgName = `Özel Şampiyon Paketi ${suffix}`;
  const updatedName = `Süper Şampiyon Paketi ${suffix}`;

  let createdPkgId: number | null = null;
  let createdCustomerId: number | null = null;

  try {
    const created = await savePackage({
      name: pkgName,
      description: "Müşteriye özel hazırlanmış paket",
      durationDays: 90,
      priceLabel: "₺599 / 3 Ay",
      allowedCategories: ["Live TV", "Movies", "Series"],
      allowedSubCategories: ["Ulusal", "Spor", "Özel Müşteri Listesi"],
      allowedFeatures: ["live-tv", "movies", "series", "4k-uhd"],
      maxDevices: 3,
      isActive: true,
    });
    createdPkgId = created.id;
    assert.ok(created.id > 0);
    assert.ok(created.slug.startsWith("ozel-sampiyon-paketi"));
    assert.equal(created.allowedSubCategories.includes("Özel Müşteri Listesi"), true);

    const cust = await createCustomer({
      fullName: `Test Müşteri ${suffix}`,
      packageName: pkgName,
      durationDays: 30,
      allowedCategories: ["Live TV"],
      allowedSubCategories: ["Ulusal"],
      allowedFeatures: ["live-tv"],
      maxDevices: 1,
    });
    createdCustomerId = cust.id;

    const updated = await savePackage({
      id: created.id,
      name: updatedName,
      previousName: pkgName,
      description: "Güncellenen VIP paket",
      durationDays: 30,
      unlimited: true,
      priceLabel: "∞ Sınırsız VIP",
      allowedCategories: ["Live TV", "Movies", "Series", "TV Programs"],
      allowedSubCategories: ["Ulusal", "Spor", "Belgesel", "Özel Müşteri Listesi"],
      allowedFeatures: ["live-tv", "movies", "series", "ai-assistant", "4k-uhd"],
      maxDevices: 6,
      isActive: true,
      applyToExistingCustomers: true,
    });
    assert.equal(updated.durationDays, 36500);
    assert.equal(updated.maxDevices, 6);

    const syncedCount = await applyPackageUpdatesToCustomers(updated.id, pkgName);
    assert.ok(syncedCount >= 1);

    const deleted = await deletePackage(created.id);
    assert.equal(deleted, true);
    createdPkgId = null;

    const listAfter = await ensureDefaultPackages();
    assert.equal(
      listAfter.some((p) => p.name === updatedName),
      false,
      "Deleted package must remain deleted after ensureDefaultPackages()",
    );
  } finally {
    if (createdCustomerId !== null) {
      await deleteCustomer(createdCustomerId).catch(() => {});
    }
    if (createdPkgId !== null) {
      await deletePackage(createdPkgId).catch(() => {});
    }
  }
});

test("preserves 8-platform packaging, HashRouter, Vite ./ base, and empty onboarding copy slots", () => {
  const onboardingSrc = fs.readFileSync(path.resolve(process.cwd(), "src/data/onboardingSlides.ts"), "utf8");
  assert.equal(onboardingSrc.includes('headline: ""'), true);
  assert.equal(onboardingSrc.includes('description: ""'), true);

  const viteCfg = fs.readFileSync(path.resolve(process.cwd(), "vite.config.ts"), "utf8");
  assert.equal(viteCfg.includes('base: "./"'), true);

  const routerSrc = fs.readFileSync(path.resolve(process.cwd(), "src/router.tsx"), "utf8");
  assert.equal(routerSrc.includes("createHashHistory"), true);

  const workflow = fs.readFileSync(
    path.resolve(process.cwd(), ".github/workflows/build-all-platforms.yml"),
    "utf8",
  );
  assert.equal(workflow.includes("windows-latest"), true);
  assert.equal(workflow.includes("macos-latest"), true);
  assert.equal(workflow.includes("ubuntu-latest"), true);

  assert.ok(Object.keys(TV_PROGRAM_EPISODES).length >= 20, "Expected >= 20 curated TV programs in tvProgramEpisodes.ts");
  const seriesJson = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "src/data/seriesEpisodesFull.json"), "utf8"),
  );
  assert.ok(Object.keys(seriesJson).length >= 60, "Expected >= 60 curated series in seriesEpisodesFull.json");
});
