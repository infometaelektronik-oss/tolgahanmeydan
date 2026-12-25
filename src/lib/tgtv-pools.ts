import type { TGChannelId } from "./tg-tv-channels.ts";

export type BreakTrailer = {
  title: string;
  streamUrl: string;
  posterUrl?: string;
  durationSeconds: number;
};

export type ChannelPoolEntry = {
  title: string;
  description: string;
  stream_url: string;
  backup_url?: string;
  poster_url: string;
  durationHours: number;
};

export const TG_BRAND_LOGO = "/assets/aistudio/Neon_Krom_TG_NEXORA_Logosu_33dc864a.png";
export const BREAK_DURATION_MS = 120_000;

export const YERLI_SINEMA_BREAK_POOL: BreakTrailer[] = [
  {
    title: "G.O.R.A. — Yerli Sinema Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=pAEKFiaDW0Q",
    posterUrl: "/assets/posters/tr-film-gora.jpg",
    durationSeconds: 30,
  },
  {
    title: "Hokkabaz — Yerli Sinema Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=d5N_tbdMNCQ",
    posterUrl: "/assets/posters/tr-film-hokkabaz.jpg",
    durationSeconds: 30,
  },
  {
    title: "Organize İşler — Türk Sineması Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=RdKMrwIh5PY",
    posterUrl: "/assets/posters/tr-film-organize-isler.jpg",
    durationSeconds: 30,
  },
  {
    title: "Ölümlü Dünya — Sinema Kuşağı Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=XFaL90oIN5o",
    posterUrl: "/assets/posters/tr-film-olumlu-dunya.jpg",
    durationSeconds: 30,
  },
  {
    title: "Babam ve Oğlum — Özel Film Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=_hBUgycpATk",
    posterUrl: "/assets/posters/tr-film-babam-ve-oglum.jpg",
    durationSeconds: 30,
  },
  {
    title: "Vizontele — Yerli Sinema Klasiği",
    streamUrl: "https://www.youtube.com/watch?v=UdFhgigP-Kg",
    posterUrl: "/assets/posters/tr-film-vizontele.jpg",
    durationSeconds: 30,
  },
  {
    title: "Ayla — Özel Gösterim Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=0Fl6TAyNJNQ",
    posterUrl: "/assets/posters/tr-film-ayla.jpg",
    durationSeconds: 30,
  },
  {
    title: "Nefes: Vatan Sağolsun — Sinema Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=nIhe80yqbm8",
    posterUrl: "/assets/posters/tr-film-nefes.jpg",
    durationSeconds: 30,
  },
];

export const YESILCAM_BREAK_POOL: BreakTrailer[] = [
  {
    title: "Hababam Sınıfı — Yeşilçam Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=hf2-8MRPGu8",
    posterUrl: "/assets/posters/tr-film-hababam-sinifi.jpg",
    durationSeconds: 30,
  },
  {
    title: "Tosun Paşa — Yeşilçam Klasiği Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=ZvXzoYwm-GU",
    posterUrl: "/assets/posters/tr-film-tosun-pasa.jpg",
    durationSeconds: 30,
  },
  {
    title: "Süt Kardeşler — Yeşilçam Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=KRy20M7uQM4",
    posterUrl: "/assets/posters/tr-film-sut-kardesler.jpg",
    durationSeconds: 30,
  },
  {
    title: "Şabanoğlu Şaban — Yeşilçam Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=ZDoLID8feBU",
    posterUrl: "/assets/posters/tr-film-sabano-saban.jpg",
    durationSeconds: 30,
  },
  {
    title: "Neşeli Günler — Yeşilçam Klasiği",
    streamUrl: "https://www.youtube.com/watch?v=lxeKZU0VsyY",
    posterUrl: "/assets/posters/tr-film-neseli-gunler.jpg",
    durationSeconds: 30,
  },
  {
    title: "Kibar Feyzo — Yeşilçam Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=stOXnCPxOws",
    posterUrl: "/assets/posters/tr-film-kibar-feyzo.jpg",
    durationSeconds: 30,
  },
  {
    title: "Çöpçüler Kralı — Yeşilçam Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=xs9XUjHvZsM",
    posterUrl: "/assets/posters/tr-film-copculer-krali.jpg",
    durationSeconds: 30,
  },
  {
    title: "Şekerpare — Yeşilçam Klasiği",
    streamUrl: "https://www.youtube.com/watch?v=Z36c3fDqvJY",
    posterUrl: "/assets/posters/tr-film-sekerpare.jpg",
    durationSeconds: 30,
  },
];

export const YABANCI_SINEMA_BREAK_POOL: BreakTrailer[] = [
  {
    title: "Interstellar — Sinema Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=zSWdZVtXT7E",
    posterUrl: "/assets/posters/movie-interstellar.jpg",
    durationSeconds: 30,
  },
  {
    title: "The Dark Knight — Prime Time Fragmanı",
    streamUrl: "https://www.youtube.com/watch?v=EXeTwQWrcwY",
    posterUrl: "/assets/posters/movie-the-dark-knight.jpg",
    durationSeconds: 30,
  },
  {
    title: "Inception — Haftanın Filmi Tanıtımı",
    streamUrl: "https://www.youtube.com/watch?v=YoHD9XEInc0",
    posterUrl: "/assets/posters/movie-inception.jpg",
    durationSeconds: 30,
  },
  {
    title: "Gladiator — Epik Sinema Kuşağı",
    streamUrl: "https://www.youtube.com/watch?v=owK1qxDselE",
    posterUrl: "/assets/posters/movie-gladiator.jpg",
    durationSeconds: 30,
  },
];

export const TRAILER_BREAK_POOL: BreakTrailer[] = [
  ...YABANCI_SINEMA_BREAK_POOL,
  YERLI_SINEMA_BREAK_POOL[0],
  YERLI_SINEMA_BREAK_POOL[2],
  YERLI_SINEMA_BREAK_POOL[6],
  YESILCAM_BREAK_POOL[0],
];

export const KIDS_BREAK_POOL: BreakTrailer[] = [
  {
    title: "Rafadan Tayfa — Çocuk Kuşağı",
    streamUrl: "https://www.youtube.com/watch?v=s97iHdJKId8",
    posterUrl: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
    durationSeconds: 30,
  },
  {
    title: "Pepee — Eğitici Şarkılar",
    streamUrl: "https://www.youtube.com/watch?v=QNcuxXA4x-U",
    posterUrl: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
    durationSeconds: 30,
  },
  {
    title: "İbi — Macera Zamanı",
    streamUrl: "https://www.youtube.com/watch?v=RRQD7rUu4f4",
    posterUrl: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
    durationSeconds: 30,
  },
];

export function getChannelPool(channelId: TGChannelId): ChannelPoolEntry[] {
  if (channelId === "tgtv-sinema") {
    return [
      {
        title: "The General (1926) — Restorasyonlu 720p HD",
        description: "Buster Keaton'ın sinema tarihine damga vuran efsanevi aksiyon ve komedi klasiği.",
        stream_url: "https://archive.org/download/TheGeneral1926/The_General_1926_720p.mp4",
        poster_url: "/assets/posters/movie-the-general.jpg",
        durationHours: 1.5,
      },
      {
        title: "The Stranger (1946) — Orson Welles",
        description: "Orson Welles başrolde: Savaş sonrası bir kasabada nefes kesen gerilim ve gizem.",
        stream_url: "https://archive.org/download/the_stranger_1946/the_stranger_1946.mp4",
        poster_url: "/assets/posters/movie-the-stranger.jpg",
        durationHours: 1.75,
      },
      {
        title: "The 39 Steps (1935) — Alfred Hitchcock",
        description: "Alfred Hitchcock'un gerilim ve casusluk sinemasının başyapıtlarından biri.",
        stream_url: "https://archive.org/download/the_39_steps_1935/the_39_steps_1935.mp4",
        poster_url: "/assets/posters/movie-39-steps.jpg",
        durationHours: 1.5,
      },
      {
        title: "His Girl Friday (1940) — Howard Hawks",
        description: "Cary Grant ve Rosalind Russell ile gazetecilik dünyasından hızlı tempolu klasik komedi.",
        stream_url: "https://archive.org/download/HisGirlFriday1940/seqhisgirlfridayfull1d.mp4",
        poster_url: "/assets/posters/movie-his-girl-friday.jpg",
        durationHours: 1.75,
      },
      {
        title: "Cyrano de Bergerac (1950) — Oscar Ödüllü",
        description: "José Ferrer'e Oscar kazandıran unutulmaz klasik aşk ve onur draması.",
        stream_url: "https://archive.org/download/CyranoDeBergerac1950/Cyrano%20de%20Bergerac%20(1950).mp4",
        poster_url: "/assets/posters/movie-cyrano.jpg",
        durationHours: 2,
      },
      {
        title: "Sherlock Holmes and the Secret Weapon",
        description: "Basil Rathbone başrolde: Ünlü dedektifin II. Dünya Savaşı gizemini çözme mücadelesi.",
        stream_url: "https://archive.org/download/SherlockHolmesAndTheSecretWeapon/SherlockHolmesAndTheSecretWeapon1943.mp4",
        poster_url: "/assets/posters/movie-sherlock-holmes.jpg",
        durationHours: 1.5,
      },
    ];
  }

  if (channelId === "tgtv-sinema2") {
    return [
      {
        title: "G.O.R.A. (Bilim Kurgu Komedi)",
        description: "Cem Yılmaz klasiği: Halı tüccarı Arif'in uzaydaki komik ve macera dolu mücadelesi.",
        stream_url: "https://www.youtube.com/watch?v=pAEKFiaDW0Q",
        poster_url: "/assets/posters/tr-film-gora.jpg",
        durationHours: 2,
      },
      {
        title: "Hokkabaz (Cem Yılmaz — BKM)",
        description: "İskender ve Maradona'nın çıktığı turne yolculuğunda yaşanan komik ve duygusal olaylar.",
        stream_url: "https://www.youtube.com/watch?v=d5N_tbdMNCQ",
        poster_url: "/assets/posters/tr-film-hokkabaz.jpg",
        durationHours: 2,
      },
      {
        title: "Organize İşler (BKM — Full HD)",
        description: "Asım Noyan ve ekibinin İstanbul sokaklarındaki dolandırıcılık ve aksiyon dolu serüveni.",
        stream_url: "https://www.youtube.com/watch?v=RdKMrwIh5PY",
        poster_url: "/assets/posters/tr-film-organize-isler.jpg",
        durationHours: 2,
      },
      {
        title: "Ölümlü Dünya (Yerli Aksiyon Komedi)",
        description: "Nesillerdir kiralık katillik yapan Mermer Ailesi'nin örgütle olan nefes kesen komedisi.",
        stream_url: "https://www.youtube.com/watch?v=XFaL90oIN5o",
        poster_url: "/assets/posters/tr-film-olumlu-dunya.jpg",
        durationHours: 2,
      },
      {
        title: "Babam ve Oğlum (Yerli Dram Başyapıtı)",
        description: "Çağan Irmak'ın yönettiği, üç kuşağın acı ve sevgi dolu buluşma hikayesi.",
        stream_url: "https://www.youtube.com/watch?v=_hBUgycpATk",
        poster_url: "/assets/posters/tr-film-babam-ve-oglum.jpg",
        durationHours: 2.25,
      },
      {
        title: "Vizontele (Yerli Sinema Klasiği)",
        description: "Yılmaz Erdoğan ve Demet Akbağ ile televizyonun bir Anadolu kasabasına gelişi.",
        stream_url: "https://www.youtube.com/watch?v=UdFhgigP-Kg",
        poster_url: "/assets/posters/tr-film-vizontele.jpg",
        durationHours: 2,
      },
      {
        title: "Ayla (Tarihi Yerli Sinema)",
        description: "Kore Savaşı'nda Süleyman Astsubay ile küçük Ayla'nın dünyayı ağlatan gerçek hikayesi.",
        stream_url: "https://www.youtube.com/watch?v=0Fl6TAyNJNQ",
        poster_url: "/assets/posters/tr-film-ayla.jpg",
        durationHours: 2,
      },
      {
        title: "Nefes: Vatan Sağolsun",
        description: "Sınır karakolundaki askerlerin zorlu coğrafyadaki vatan savunması.",
        stream_url: "https://www.youtube.com/watch?v=nIhe80yqbm8",
        poster_url: "/assets/posters/tr-film-nefes.jpg",
        durationHours: 2,
      },
    ];
  }

  if (channelId === "tgtv-yesilcam") {
    return [
      {
        title: "Yeşilçam Klasikleri: Hababam Sınıfı",
        description: "Münir Özkul, Adile Naşit ve Kemal Sunal ile Özel Çamlıca Lisesi efsanesi.",
        stream_url: "https://www.youtube.com/watch?v=hf2-8MRPGu8",
        poster_url: "/assets/posters/tr-film-hababam-sinifi.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Tosun Paşa",
        description: "Tellioğulları ve Seferoğulları'nın Yeşil Vadi uğruna komedi dolu mücadelesi.",
        stream_url: "https://www.youtube.com/watch?v=ZvXzoYwm-GU",
        poster_url: "/assets/posters/tr-film-tosun-pasa.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Süt Kardeşler",
        description: "Şaban ve Ramazan'ın Gulyabani macerası ve unutulmaz komedi.",
        stream_url: "https://www.youtube.com/watch?v=KRy20M7uQM4",
        poster_url: "/assets/posters/tr-film-sut-kardesler.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Şabanoğlu Şaban",
        description: "Nazar Boncuğu hırsızının peşindeki sakar dedektifler.",
        stream_url: "https://www.youtube.com/watch?v=ZDoLID8feBU",
        poster_url: "/assets/posters/tr-film-sabano-saban.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Neşeli Günler",
        description: "Turşunun sirkeyle mi yoksa limonla mı yapıldığı kavgası.",
        stream_url: "https://www.youtube.com/watch?v=lxeKZU0VsyY",
        poster_url: "/assets/posters/tr-film-neseli-gunler.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Kibar Feyzo",
        description: "Maho Ağa ve Feyzo'nun hak ve adalet arayışı.",
        stream_url: "https://www.youtube.com/watch?v=stOXnCPxOws",
        poster_url: "/assets/posters/tr-film-kibar-feyzo.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Çöpçüler Kralı",
        description: "Apti Şakrak, Zabıta Şakir ve Hacer'in unutulmaz mahalle hikayesi.",
        stream_url: "https://www.youtube.com/watch?v=xs9XUjHvZsM",
        poster_url: "/assets/posters/tr-film-copculer-krali.jpg",
        durationHours: 1.75,
      },
      {
        title: "Yeşilçam Klasikleri: Şekerpare",
        description: "Ziver Bey ve Komiser Şener Şen ile İstanbul komedisi.",
        stream_url: "https://www.youtube.com/watch?v=Z36c3fDqvJY",
        poster_url: "/assets/posters/tr-film-sekerpare.jpg",
        durationHours: 1.75,
      },
    ];
  }

  if (channelId === "tgtv-yerli") {
    return [
      {
        title: "Eşref Rüya: Güncel Kuşak",
        description: "Çağatay Ulusoy ve Demet Özdemir ile İstanbul yeraltı dünyası ve büyük bir aşk hikayesi.",
        stream_url: "https://www.youtube.com/watch?v=IWZr0PdZfSM",
        poster_url: "/assets/posters/tr-dizi-esref-ruya.jpg",
        durationHours: 2.25,
      },
      {
        title: "Uzak Şehir: Güncel Kuşak",
        description: "Mardin Midyat topraklarında Albora Ailesi ve Alya'nın nefes kesen dramı.",
        stream_url: "https://www.youtube.com/watch?v=oIoxzb43JV4",
        poster_url: "/assets/posters/tr-dizi-uzak-sehir.jpg",
        durationHours: 2.25,
      },
      {
        title: "Kızılcık Şerbeti: Güncel Kuşak",
        description: "İki farklı kültürden gelen ailenin çocuklarının evliliğiyle başlayan fırtınalı olaylar.",
        stream_url: "https://www.youtube.com/watch?v=X_yBRarj8lE",
        poster_url: "/assets/posters/tr-dizi-kizilcik-serbeti.jpg",
        durationHours: 2.25,
      },
      {
        title: "Yalı Çapkını: Özel Kuşak",
        description: "Antep'ten İstanbul'a uzanan Korhan Ailesi ve Ferit ile Seyran'ın fırtınalı aşkı.",
        stream_url: "https://www.youtube.com/watch?v=VIBJ4yExWrM",
        poster_url: "/assets/posters/tr-dizi-yali-capkini.jpg",
        durationHours: 2.25,
      },
      {
        title: "İnci Taneleri: Azem Yücedağ",
        description: "Yılmaz Erdoğan kaleminden Azem Yücedağ ve Dilber'in duygu yüklü hikayesi.",
        stream_url: "https://www.youtube.com/watch?v=_WnhZhZGPLE",
        poster_url: "/assets/posters/tr-dizi-inci-taneleri.jpg",
        durationHours: 2.25,
      },
      {
        title: "Kurtlar Vadisi: Efsane Kuşak",
        description: "Polat Alemdar ve Süleyman Çakır'ın Vadi'deki büyük savaşı.",
        stream_url: "https://www.youtube.com/watch?v=DkAHxvoA2Q8",
        poster_url: "/assets/posters/tr-dizi-kurtlar-vadisi.jpg",
        durationHours: 2,
      },
      {
        title: "Ezel: İntikam Başlıyor",
        description: "Her ihanet sevgiyle başlar. Ezel Bayraktar ve Ramiz Dayı efsanesi.",
        stream_url: "https://www.youtube.com/watch?v=FSo8aRocl9w",
        poster_url: "/assets/posters/tr-dizi-ezel.jpg",
        durationHours: 2,
      },
      {
        title: "Çukur: Koçovalı Hanedanı",
        description: "Çukur evimiz, İdris babamız. Yamaç ve Vartolu'nun mahalleyi koruma mücadelesi.",
        stream_url: "https://www.youtube.com/watch?v=dQIT3XjiOI4",
        poster_url: "/assets/posters/tr-dizi-cukur.jpg",
        durationHours: 2,
      },
      {
        title: "İçerde: Kardeşlerin Mücadelesi",
        description: "Sarp ve Mert'in Kebapçı Celal'in gölgesindeki nefes kesen mücadelesi.",
        stream_url: "https://www.youtube.com/watch?v=g9ye2PbZzaQ",
        poster_url: "/assets/posters/tr-dizi-icerde.jpg",
        durationHours: 2,
      },
    ];
  }

  if (channelId === "tgtv-spor") {
    return [
      {
        title: "Süper Lig Teknik Analiz: Derbi ve Haftanın Maçları",
        description: "Kocaelispor - Fenerbahçe ve Galatasaray - Samsunspor maçlarının detaylı teknik analizi.",
        stream_url: "https://www.youtube.com/watch?v=PjLvcA_UNuM",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 1.5,
      },
      {
        title: "beIN Teknik: Derbinin Taktik Şifreleri & Maç Analizi",
        description: "Beşiktaş - Galatasaray derbisinin taktik dizilişleri ve saha içi performans incelemesi.",
        stream_url: "https://www.youtube.com/watch?v=JzBsk8hl6WU",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Haftanın Özeti: Süper Lig Şampiyonluk Yarışı",
        description: "Ümit Özat ve Emirhan Avcı ile haftanın maç değerlendirmeleri ve puan durumu analizi.",
        stream_url: "https://www.youtube.com/watch?v=HDg_S0qWjq4",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 2,
      },
      {
        title: "Telegol Derbi Özel: Maç Sonu Tartışma ve Analiz",
        description: "Beşiktaş - Galatasaray derbisinin tüm pozisyonları ve stüdyo yorumları.",
        stream_url: "https://www.youtube.com/watch?v=Se5zIq0uh_I",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 2,
      },
      {
        title: "Teknik Analiz: Derbinin Tartışmalı Pozisyonları",
        description: "Hakem kararları, VAR incelemeleri ve maçın kırılma anları.",
        stream_url: "https://www.youtube.com/watch?v=krNjDa32oI4",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 1,
      },
      {
        title: "Hedef Süper Lig: Trendyol 1. Lig Haftalık İnceleme",
        description: "Ertuğrul Arslan ile 1. Lig haftanın maç özetleri ve teknik değerlendirme.",
        stream_url: "https://www.youtube.com/watch?v=3u8ougSZm1A",
        poster_url: "/assets/tgtv-logos/tgtv-spor-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-eglence") {
    return [
      {
        title: "Güldür Güldür Show — Özel Skeçler",
        description: "Ali Sunal ve dev komedi kadrosuyla kahkaha garantili televizyon programı.",
        stream_url: "https://www.youtube.com/watch?v=5BSG-5VmSqM",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2,
      },
      {
        title: "Çok Güzel Hareketler 2 — Tek Parça",
        description: "Yılmaz Erdoğan yönetimindeki BKM Mutfak ekibinin en sevilen sahne skeçleri.",
        stream_url: "https://www.youtube.com/watch?v=-WTqOUCSBVA",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2,
      },
      {
        title: "MasterChef Türkiye — Büyük Şeflerin Yarışı",
        description: "Heyecan dolu dokunulmazlık oyunları ve lezzet düelloları.",
        stream_url: "https://www.youtube.com/watch?v=Zkh0yGCTlug",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2.25,
      },
      {
        title: "Kim Milyoner Olmak İster? — Yarışma Kuşağı",
        description: "Türkiye'nin en sevilen bilgi ve kültür yarışmasından özel bölümler.",
        stream_url: "https://www.youtube.com/watch?v=oXeU118-ros",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Müge Anlı ile Tatlı Sert — Özel Dosyalar",
        description: "Türkiye'nin en çok izlenen gündüz kuşağı araştırma ve sosyal sorumluluk programı.",
        stream_url: "https://www.youtube.com/watch?v=Q64pqDKsnDg",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2.5,
      },
      {
        title: "Esra Erol'da — Gündüz Kuşağı",
        description: "Ailelerin buluşma ve yüzleşme noktası, canlı yayın kuşağı.",
        stream_url: "https://www.youtube.com/watch?v=LJLHHzRhF1c",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2,
      },
      {
        title: "Zuhal Topal'la Yemekteyiz — Haftanın Finali",
        description: "Beş iddialı yarışmacının mutfaktaki hünerleri ve puanlama heyecanı.",
        stream_url: "https://www.youtube.com/watch?v=oIlR9kdh4iA",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2,
      },
      {
        title: "Survivor Türkiye — Ada Konseyi & Parkur",
        description: "Zorlu ada mücadelesi, ödül oyunları ve nefes kesen eleme geceleri.",
        stream_url: "https://www.youtube.com/watch?v=TKrPYPfNjI4",
        poster_url: "/assets/tgtv-logos/tgtv-eglence-orig.png",
        durationHours: 2.5,
      },
    ];
  }

  if (channelId === "tgtv-cocuk") {
    return [
      {
        title: "Kral Şakir: Ünlü Aksiyon Yıldızı ve Dahası (Maraton)",
        description: "Şakir, Remzi ve Necati ile kahkaha dolu uzun metrajlı çizgi film kuşağı.",
        stream_url: "https://www.youtube.com/watch?v=wyNs537gBXw",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 1.25,
      },
      {
        title: "Rafadan Tayfa: Mahalle Maceraları",
        description: "Akın, Hayri, Mert ve Kamil'in neşeli ve eğitici çocuk çizgi dizi kuşağı.",
        stream_url: "https://www.youtube.com/watch?v=s97iHdJKId8",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Pırıl: 1 Saatlik Matematik ve Macera Kuşağı",
        description: "TRT Çocuk'un sevilen kahramanı Pırıl ile eğlenceli bilgi ve macera bölümleri.",
        stream_url: "https://www.youtube.com/watch?v=7VHuaZn_vtE",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 1,
      },
      {
        title: "Maşa ile Koca Ayı: 1. Sezon Tüm Bölümler",
        description: "Yaramaz Maşa ve sevimli dostu Koca Ayı'nın Türkçe tüm maceraları.",
        stream_url: "https://www.youtube.com/watch?v=runwYcZKb48",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 2.5,
      },
      {
        title: "Pepee: Eğitici Şarkılar ve Oyunlar",
        description: "Sevilen yerli çizgi karakter Pepee ile renkler, sayılar ve aile sevgisi.",
        stream_url: "https://www.youtube.com/watch?v=QNcuxXA4x-U",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 1.5,
      },
      {
        title: "İbi: Sonsuzluk Oteli — Bilim ve Macera",
        description: "Matematik ve mantık bulmacalarıyla dolu TRT Çocuk klasiği.",
        stream_url: "https://www.youtube.com/watch?v=RRQD7rUu4f4",
        poster_url: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Big Buck Bunny: 4K 3D Animasyon Kuşağı",
        description: "Çocuklar ve aileler için sevimli orman dostlarının yüksek çözünürlüklü 3D animasyon filmi.",
        stream_url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
        poster_url: "/assets/posters/movie-big-buck-bunny.jpg",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-belgesel") {
    return [
      {
        title: "TRT Belgesel: Ormanın Sırrı — Karakulak",
        description: "Anadolu yaban hayatının gizemli kedisi karakulağın doğadaki yaşam mücadelesi.",
        stream_url: "https://www.youtube.com/watch?v=F5NNEExZXjQ",
        poster_url: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
        durationHours: 1,
      },
      {
        title: "Our Planet: Coastal Seas (Doğa Belgeseli)",
        description: "Dünya denizlerinin ve mercan resiflerinin büyüleyici belgesel bölümü.",
        stream_url: "https://www.youtube.com/watch?v=r9PeYPHdpNo",
        poster_url: "/assets/posters/series-netflix-our-planet.jpg",
        durationHours: 1,
      },
      {
        title: "TRT Belgesel: Gezegenin Kara Kutusu — Antarktika",
        description: "Türk bilim heyetinin Antarktika buzullarındaki iklim ve yaşam araştırmaları.",
        stream_url: "https://www.youtube.com/watch?v=pUeLhNWkZsE",
        poster_url: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
        durationHours: 1,
      },
      {
        title: "TRT Belgesel: Savaşın Efsaneleri — Otlukbeli Savaşı",
        description: "Fatih Sultan Mehmet ve Uzun Hasan arasındaki tarihi savaşın belgesel anlatımı.",
        stream_url: "https://www.youtube.com/watch?v=mNzSXMNGjNc",
        poster_url: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
        durationHours: 1,
      },
      {
        title: "TRT Belgesel: Anadolu İnsanı — Birlik",
        description: "Anadolu'nun köklü geleneklerini, emeğini ve insan hikayelerini anlatan özel yapım.",
        stream_url: "https://www.youtube.com/watch?v=p8jd_N9eZmc",
        poster_url: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
        durationHours: 1,
      },
      {
        title: "TRT Belgesel: Ailenin Yeni Üyesi — Gaziantep",
        description: "Gaziantep'in tarihi dokusu, zanaatları ve misafirperverliği üzerine belgesel.",
        stream_url: "https://www.youtube.com/watch?v=J8MwVezgb0M",
        poster_url: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-muzik") {
    return [
      {
        title: "Çok Akustik: Kubat & Öykü Gürman Özel Konser",
        description: "Türküler ve sevilen şarkıların samimi akustik canlı performansları.",
        stream_url: "https://www.youtube.com/watch?v=UEIsQxHZAa8",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 2,
      },
      {
        title: "Sertab Erener: Otobiyografi Konseri (Tam Kayıt)",
        description: "Sertab Erener'in unutulmaz şarkılarıyla sahne aldığı tam konser kaydı.",
        stream_url: "https://www.youtube.com/watch?v=cz_pNZfdz-E",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 1.75,
      },
      {
        title: "Tarkan: Volkswagen Arena İstanbul Konseri",
        description: "Megastar Tarkan'ın hit şarkılarından oluşan 90 dakikalık canlı konser şöleni.",
        stream_url: "https://www.youtube.com/watch?v=ycpTNlw50U8",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Duman: KüçükÇiftlik Park Canlı Konseri",
        description: "Türkçe rock müziğin efsane grubundan tam konser performansı.",
        stream_url: "https://www.youtube.com/watch?v=IViKQdGGXs4",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 1.75,
      },
      {
        title: "Çok Akustik: Fırat Tanış ile Şarkılar ve Hikayeler",
        description: "Ercan Saatçi ve Fırat Tanış'tan akustik performanslar ve sohbet.",
        stream_url: "https://www.youtube.com/watch?v=ehCj-bBNoqU",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Çok Akustik Seçkisi: En Sevilen Performanslar",
        description: "Zirvedeki akustik düetler ve Türkçe klasikleşmiş parçalar.",
        stream_url: "https://www.youtube.com/watch?v=QaZxxaOiLEs",
        poster_url: "/assets/tgtv-logos/tgtv-muzik-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-haber") {
    return [
      {
        title: "32. Gün Arşivi: 12 Mart Belgeseli — Yakın Tarih Özel",
        description: "Mehmet Ali Birand imzalı Türkiye yakın siyasi tarihinin efsane belgesel serisi.",
        stream_url: "https://www.youtube.com/watch?v=UcCKCx5G0dM",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 2,
      },
      {
        title: "Teke Tek Özel: Bilimin Tarihi ve Dünya Gündemi",
        description: "Bilim tarihi, küresel dönüşüm ve Türkiye'nin geleceği üzerine kapsamlı analiz.",
        stream_url: "https://www.youtube.com/watch?v=TAIOSG0HfbE",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 2,
      },
      {
        title: "Ekonomik Krizler ve Dünya Ekonomisi Analizi",
        description: "Küresel piyasalar, enflasyon dinamikleri ve ekonomi politikalarının derin analizi.",
        stream_url: "https://www.youtube.com/watch?v=Tv8C-kin80U",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 1,
      },
      {
        title: "32. Gün Arşivi: Karaoğlan — Siyasi Tarih Dosyası",
        description: "Türkiye siyasetine yön veren dönüm noktaları ve arşiv görüntüleri.",
        stream_url: "https://www.youtube.com/watch?v=jcyARktdQ1A",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 1,
      },
      {
        title: "Teke Tek Bilim: Bilim Kurgu ve Bilimsellik",
        description: "Prof. Dr. Celal Şengör ve Fatih Altaylı ile teknoloji ve gelecek perspektifi.",
        stream_url: "https://www.youtube.com/watch?v=GxQBiyI9HMc",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 2,
      },
      {
        title: "Gündem Özel: Türkiye ve Dünyanın Ekonomi Politiği",
        description: "Prof. Harun Öztürkler ile güncel ekonomi ve dış politika değerlendirmesi.",
        stream_url: "https://www.youtube.com/watch?v=fEzLI9us1Eg",
        poster_url: "/assets/tgtv-logos/tgtv-haber-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-dini") {
    return [
      {
        title: "Diyanet: Bilim ve Medeniyet — Peygamberlerin İzinde",
        description: "İslam medeniyetinin ilim mirası, ahlak ilkeleri ve gönüllere dokunan sohbetler.",
        stream_url: "https://www.youtube.com/watch?v=a47L87WvLw8",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Yeni Güne Merhaba: İslam'da Eğitim ve İlim Rehberliği",
        description: "Değerler eğitimi, manevi olgunluk ve toplumsal dayanışma sohbeti.",
        stream_url: "https://www.youtube.com/watch?v=_ISOs1SwRvc",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Hacı Bayram Kürsüsünden: Her Zorlukla Bir Kolaylık Vardır",
        description: "Burhan İşliyen ile tefsir, sabır ve şükür üzerine Cuma kürsüsü vaazı.",
        stream_url: "https://www.youtube.com/watch?v=fKdSzutJAH4",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1,
      },
      {
        title: "Hacı Bayram Kürsüsünden: Amel ve Sorumluluk Bilinci",
        description: "Kul hakkı, iyilik ve ahiret bilinci üzerine derin dini sohbet.",
        stream_url: "https://www.youtube.com/watch?v=8MItKvo_D_4",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1,
      },
      {
        title: "Sohbet Tadında: Şükür ve Bereket İklimi",
        description: "Gündelik hayatta şükür, aile huzuru ve bereket üzerine manevi sohbet.",
        stream_url: "https://www.youtube.com/watch?v=nuQH29SyFT8",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1,
      },
      {
        title: "Sohbet Tadında: Cuma Bereketi ve Kardeşlik",
        description: "Cuma gününün fazileti ve manevi değerlerimiz üzerine özel bölüm.",
        stream_url: "https://www.youtube.com/watch?v=0THqYTWCjLc",
        poster_url: "/assets/tgtv-logos/tgtv-dini-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-yasam") {
    return [
      {
        title: "Çok Gezenti: İtalya — Floransa Kültür & Yaşam Rehberi",
        description: "Rönesans'ın kalbi Floransa sokakları, mimarisi ve İtalyan yaşam tarzı.",
        stream_url: "https://www.youtube.com/watch?v=kajx0tA4Fm4",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1,
      },
      {
        title: "Çok Gezenti: Bulgaristan — Filibe & Pazarcık",
        description: "Balkan coğrafyasında tarih, kültür ve seyahat notları.",
        stream_url: "https://www.youtube.com/watch?v=LNVNCxegXIc",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1,
      },
      {
        title: "Çok Gezenti: Fransa — Toulouse & Bordeaux",
        description: "Güney Fransa şehirlerinin mimarisi, kültürü ve şehir yaşamı.",
        stream_url: "https://www.youtube.com/watch?v=S6s0npJBVNs",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1,
      },
      {
        title: "Çok Gezenti: Almanya — Heidelberg & Wiesbaden",
        description: "Romantik Almanya kasabaları, üniversite kültürü ve doğa rotaları.",
        stream_url: "https://www.youtube.com/watch?v=Ng9POmjFlkc",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1.25,
      },
      {
        title: "Çok Gezenti: Japonya — Fuji Dağı & Tokyo",
        description: "Uzak Doğu'da gelenek ve modern teknolojinin buluştuğu yaşam hikayeleri.",
        stream_url: "https://www.youtube.com/watch?v=nZ02vEfvYPY",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1,
      },
      {
        title: "Çok Gezenti: Ege ve Akdeniz Lezzet & Yaşam Rotaları",
        description: "Akdeniz kıyı kültüründen renkli gezi ve iyi yaşam öyküleri.",
        stream_url: "https://www.youtube.com/watch?v=YFa5Ha9O9Bw",
        poster_url: "/assets/tgtv-logos/tgtv-yasam-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-yemek") {
    return [
      {
        title: "Arda'nın Mutfağı: Zeytinyağlı Sarma & Kıyır Poğaça",
        description: "Şef Arda Türkmen'den Türk mutfağının klasik lezzetleri ve püf noktaları.",
        stream_url: "https://www.youtube.com/watch?v=K1mkZD_b6U0",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
      {
        title: "Turgay Başyayla ile Lezzet Yolculuğu: Gaziantep Sofrası",
        description: "Gastronomi kenti Gaziantep'in tescilli yöresel yemekleri ve ustaların sırları.",
        stream_url: "https://www.youtube.com/watch?v=_VdipV0cniU",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
      {
        title: "Arda'nın Mutfağı: Pastırmalı Kiş ve Portakallı Muhallebi",
        description: "Evde kolayca hazırlayabileceğiniz özel menüler ve şef tarifleri.",
        stream_url: "https://www.youtube.com/watch?v=mAdlB1lQINg",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
      {
        title: "Refika'nın Mutfağı: Ev Yapımı Lazanya ve Fırın Sırları",
        description: "Refika Birgül ile pratik mutfak teknikleri ve lezzetli tarifler.",
        stream_url: "https://www.youtube.com/watch?v=8qaUDxVqIPA",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
      {
        title: "Bir Aş Hikayesi: Anadolu Kebap Kültürü (TRT Belgesel)",
        description: "Anadolu'nun yüzyıllık ocakbaşı ve kebap ustalığının belgesel anlatımı.",
        stream_url: "https://www.youtube.com/watch?v=R5lHrXjU_yo",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
      {
        title: "Arda'nın Mutfağı: Patlıcan Dizme, Nohutlu Pilav & Fincan Tatlısı",
        description: "Geleneksel Anadolu ev yemekleriyle donatılmış tam sofra menüsü.",
        stream_url: "https://www.youtube.com/watch?v=d7_vLC28o1g",
        poster_url: "/assets/tgtv-logos/tgtv-yemek-orig.png",
        durationHours: 1,
      },
    ];
  }

  if (channelId === "tgtv-egitim") {
    return [
      {
        title: "Evrim Ağacı: Büyük Patlama Gerçek mi? Evren Nasıl Başladı?",
        description: "Astrofizik, kozmoloji ve evrenin başlangıcı üzerine kapsamlı bilim dersi.",
        stream_url: "https://www.youtube.com/watch?v=aD0_HKcg-H4",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.5,
      },
      {
        title: "Evrim Ağacı: Çoklu Evrenler ve Kuantum Fiziği",
        description: "Modern fiziğin temelleri, dalga-parçacık ikiliği ve çoklu evren teorileri.",
        stream_url: "https://www.youtube.com/watch?v=5_QfU-Aduz0",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.5,
      },
      {
        title: "Evrim Ağacı: Dönen Karadelikler ve Uzay-Zaman",
        description: "Görelilik teorisi, karadelikler ve uzay-zaman geometrisi anlatımı.",
        stream_url: "https://www.youtube.com/watch?v=ezdlRmZnzY8",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.5,
      },
      {
        title: "Sıfırdan Python Programlama Tam Kursu (8 Saat)",
        description: "Yeni başlayanlar için Python programlama, veri yapıları ve uygulamalı kodlama dersi.",
        stream_url: "https://www.youtube.com/watch?v=0KQp2v5vrV8",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.5,
      },
      {
        title: "Yapay Zeka 90 Yıllık Problemi Nasıl Çözdü?",
        description: "Modern yapay zeka sistemleri, bilimsel keşifler ve teknoloji analizi.",
        stream_url: "https://www.youtube.com/watch?v=nyP2Fbd80K4",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.25,
      },
      {
        title: "Sıfırdan İngilizce Akademi Eğitimi: Ders 1",
        description: "Temel İngilizce gramer, telaffuz ve günlük konuşma becerileri dersi.",
        stream_url: "https://www.youtube.com/watch?v=UTznzOTSGoo",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1,
      },
      {
        title: "Khan Academy Türkçe: Vektörel ve Skaler Büyüklükler (Fizik)",
        description: "YKS, LGS ve üniversite düzeyi analitik fizik ve vektör dersleri.",
        stream_url: "https://www.youtube.com/watch?v=KQD5jI3R32g",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1,
      },
      {
        title: "TRT EBA Akademi: LGS Matematik Soru Çözümleri",
        description: "TRT EBA resmi sınav hazırlık ve problem çözme ders kuşağı.",
        stream_url: "https://www.youtube.com/watch?v=oSWptwGr-yw",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1,
      },
      {
        title: "Khan Academy Türkçe: Türev ve Kalkülüs Dersleri",
        description: "Türev alma mantığı, eğim ve anlık değişim oranı konu anlatımı.",
        stream_url: "https://www.youtube.com/watch?v=HZ36_c8R0BI",
        poster_url: "/assets/aistudio/image_50ac06d0.png",
        durationHours: 1.25,
      },
    ];
  }

  if (channelId === "tgtv-oyun") {
    return [
      {
        title: "PUBG MOBILE Dünya Şampiyonası: PMGC Büyük Kapışma",
        description: "PMGC dünya finalleri, takım taktikleri ve turnuvanın en kritik anları.",
        stream_url: "https://www.youtube.com/watch?v=L3cHIxDQUI8",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1.5,
      },
      {
        title: "PUBG MOBILE Esports: PMGC En İyi 5 Oyuncu Özel",
        description: "Dünya şampiyonasında öne çıkan efsane oyuncular ve turnuva analizleri.",
        stream_url: "https://www.youtube.com/watch?v=1TU2Jxwk8rE",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1,
      },
      {
        title: "Ersin Yekin ile PUBG Mobile Özel Maç",
        description: "Türk YouTuber Ersin Yekin'den heyecan dolu PUBG Mobile karşılaşması.",
        stream_url: "https://www.youtube.com/watch?v=UFgKOMY9zi4",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1.25,
      },
      {
        title: "Ersin Yekin — PUBG Mobile Duo vs Squad Mücadelesi",
        description: "Yüksek kill rekorları ve stratejik PUBG Mobile aksiyonu.",
        stream_url: "https://www.youtube.com/watch?v=eQGQnQriKFU",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1,
      },
      {
        title: "PUBG Mobile Efsane Challenge — Ersin Yekin",
        description: "Ersin Yekin ile zorlu PUBG Mobile görevleri ve turnuva atmosferi.",
        stream_url: "https://www.youtube.com/watch?v=__eSgDdV_HE",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1,
      },
      {
        title: "PUBG MOBILE Türkiye Turnuva & Güncelleme Kuşağı",
        description: "PUBG MOBILE Türkiye resmi topluluk turnuvaları ve en iyi klipler.",
        stream_url: "https://www.youtube.com/watch?v=CjveBGA4j40",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1.25,
      },
      {
        title: "Mithrain — Türkçe Oyun Serisi Maratonu",
        description: "Popüler Türk YouTuber Mithrain'den kesintisiz hikaye ve aksiyon oynanışı.",
        stream_url: "https://www.youtube.com/watch?v=lpk74OifLrs",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1.5,
      },
      {
        title: "Mithrain — Takım Oyunu ve Taktiksel Aksiyon",
        description: "Mithrain ile aksiyon dolu bölümler ve stratejik oynanış anları.",
        stream_url: "https://www.youtube.com/watch?v=t1XYD8mtoTU",
        poster_url: "/assets/tgtv-logos/tgtv-oyun-orig.png",
        durationHours: 1.5,
      },
    ];
  }

  return [
    {
      title: "Prime Time Sinema: G.O.R.A.",
      description: "Cem Yılmaz klasiği bilim kurgu komedi başyapıtı.",
      stream_url: "https://www.youtube.com/watch?v=pAEKFiaDW0Q",
      poster_url: "/assets/posters/tr-film-gora.jpg",
      durationHours: 2,
    },
    {
      title: "Efsane Dizi: Kurtlar Vadisi",
      description: "Kurtlar Vadisi HD kalitesiyle TG NexoRA TV ekranlarında.",
      stream_url: "https://www.youtube.com/watch?v=DkAHxvoA2Q8",
      poster_url: "/assets/posters/tr-dizi-kurtlar-vadisi.jpg",
      durationHours: 2,
    },
    {
      title: "Yerli Klasik: Hababam Sınıfı",
      description: "Efsane kadro Hababam Sınıfı ile aile boyu nostalji.",
      stream_url: "https://www.youtube.com/watch?v=hf2-8MRPGu8",
      poster_url: "/assets/posters/tr-film-hababam-sinifi.jpg",
      durationHours: 2,
    },
    {
      title: "Gece Dizisi: Ezel",
      description: "Her ihanet sevgiyle başlar — Ezel Bayraktar özel kuşağı.",
      stream_url: "https://www.youtube.com/watch?v=FSo8aRocl9w",
      poster_url: "/assets/posters/tr-dizi-ezel.jpg",
      durationHours: 2,
    },
    {
      title: "Sinema Gecesi: Vizontele",
      description: "Anadolu kasabasında sinema ve hayat dolu kahkaha şöleni.",
      stream_url: "https://www.youtube.com/watch?v=UdFhgigP-Kg",
      poster_url: "/assets/posters/tr-film-vizontele.jpg",
      durationHours: 2,
    },
    {
      title: "Duygu Kuşağı: Babam ve Oğlum",
      description: "Türk sinemasının unutulmaz dram klasiği TG NexoRA TV ekranlarında.",
      stream_url: "https://www.youtube.com/watch?v=_hBUgycpATk",
      poster_url: "/assets/posters/tr-film-babam-ve-oglum.jpg",
      durationHours: 2,
    },
  ];
}

export function getBreakPoolForChannel(channelId?: TGChannelId): BreakTrailer[] {
  if (channelId === "tgtv-cocuk") return KIDS_BREAK_POOL;
  if (channelId === "tgtv-sinema2") return YERLI_SINEMA_BREAK_POOL;
  if (channelId === "tgtv-yesilcam") return YESILCAM_BREAK_POOL;
  if (channelId === "tgtv-sinema") return YABANCI_SINEMA_BREAK_POOL;
  return TRAILER_BREAK_POOL;
}

export function buildBreakTrailers(slotIndex: number, channelId?: TGChannelId): BreakTrailer[] {
  const pool = getBreakPoolForChannel(channelId);
  const result: BreakTrailer[] = [];
  for (let i = 0; i < 4; i++) {
    result.push(pool[(slotIndex * 3 + i) % pool.length]);
  }
  return result;
}

export function generateScheduleRowsForChannel(channelId: TGChannelId, baseNow: Date = new Date()) {
  const nowIso = baseNow.toISOString();
  const pool = getChannelPool(channelId);
  const top = new Date(baseNow.getTime() - 2 * 3600_000);
  top.setMinutes(0, 0, 0);
  let cursor = top.getTime();
  const rows: any[] = [];
  const targetEnd = baseNow.getTime() + 48 * 3600_000;
  let idx = 0;
  const stamp = Date.now();

  while (cursor < targetEnd) {
    const it = pool[idx % pool.length];
    const durationMs = Math.round(it.durationHours * 3600_000);
    const progStartAt = new Date(cursor).toISOString();
    const progEndAt = new Date(cursor + durationMs).toISOString();

    rows.push({
      id: `${channelId}-${stamp}-${idx}`,
      channel_id: channelId,
      title: it.title,
      description: it.description,
      stream_url: it.stream_url,
      backup_url: it.backup_url,
      poster_url: it.poster_url,
      start_at: progStartAt,
      end_at: progEndAt,
      is_break: false,
      created_at: nowIso,
    });

    cursor += durationMs;

    if (cursor < targetEnd) {
      const breakTrailers = buildBreakTrailers(idx, channelId);
      const breakStartAt = new Date(cursor).toISOString();
      const breakEndAt = new Date(cursor + BREAK_DURATION_MS).toISOString();
      rows.push({
        id: `${channelId}-${stamp}-${idx}-break`,
        channel_id: channelId,
        title: "Reklam & Fragman Kuşağı",
        description: `2 dakikalık ara kuşağı: ${breakTrailers.map((t) => t.title.split("—")[0].trim()).join(" · ")}`,
        stream_url: breakTrailers[0].streamUrl,
        poster_url: breakTrailers[0].posterUrl || TG_BRAND_LOGO,
        start_at: breakStartAt,
        end_at: breakEndAt,
        is_break: true,
        break_trailers: breakTrailers,
        created_at: nowIso,
      });
      cursor += BREAK_DURATION_MS;
    }

    idx++;
  }

  return rows;
}
