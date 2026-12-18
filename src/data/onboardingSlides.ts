export type OnboardingSlideItem = {
  id: string;
  screenLabel: string;
  screenshotUrl: string;
  /** Kullanıcı tarafından sağlanacak başlık alanı (boş bırakıldı) */
  headline: string;
  /** Kullanıcı tarafından sağlanacak açıklama alanı (boş bırakıldı) */
  description: string;
};

export const ONBOARDING_INTRO_VIDEO_URL = "";

export const ONBOARDING_SLIDES: OnboardingSlideItem[] = [
  {
    id: "home",
    screenLabel: "Ana Sayfa",
    screenshotUrl: "./assets/screenshots/home.jpg",
    headline: "",
    description: "",
  },
  {
    id: "live-tv",
    screenLabel: "Canlı TV",
    screenshotUrl: "./assets/screenshots/live-tv.jpg",
    headline: "",
    description: "",
  },
  {
    id: "movies",
    screenLabel: "Filmler",
    screenshotUrl: "./assets/screenshots/movies.jpg",
    headline: "",
    description: "",
  },
  {
    id: "series",
    screenLabel: "Diziler",
    screenshotUrl: "./assets/screenshots/series.jpg",
    headline: "",
    description: "",
  },
  {
    id: "tgtv",
    screenLabel: "TG TV Kanalları",
    screenshotUrl: "./assets/screenshots/tgtv.jpg",
    headline: "",
    description: "",
  },
  {
    id: "packages",
    screenLabel: "Paketler",
    screenshotUrl: "./assets/screenshots/packages.jpg",
    headline: "",
    description: "",
  },
];
