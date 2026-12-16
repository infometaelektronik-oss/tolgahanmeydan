export type TGChannelId =
  | "tgtv-hd"
  | "tgtv-sinema"
  | "tgtv-sinema2"
  | "tgtv-yesilcam"
  | "tgtv-yerli"
  | "tgtv-spor"
  | "tgtv-eglence"
  | "tgtv-cocuk"
  | "tgtv-belgesel"
  | "tgtv-egitim"
  | "tgtv-muzik"
  | "tgtv-haber"
  | "tgtv-dini"
  | "tgtv-yasam"
  | "tgtv-yemek"
  | "tgtv-oyun";

export interface TGChannelInfo {
  id: TGChannelId;
  name: string;
  badge: string;
  number: number;
  description: string;
  genre: string;
  color: string;
  fallbackStreamUrl: string;
  logoUrl: string;
}

export const TG_CHANNELS: TGChannelInfo[] = [
  {
    id: "tgtv-hd",
    name: "TG TV HD",
    badge: "GENEL KUŞAK",
    number: 101,
    description: "TG TV HD Ana Kanal: En popüler Türk filmleri, güncel diziler ve eğlence programları.",
    genre: "Genel",
    color: "from-purple-600 to-indigo-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=pAEKFiaDW0Q",
    logoUrl: "/assets/tgtv-logos/tgtv-genel-orig.png",
  },
  {
    id: "tgtv-sinema",
    name: "TG TV SİNEMA",
    badge: "DÜNYA & KLASİK SİNEMA",
    number: 102,
    description: "7/24 Kesintisiz Dünya sineması başyapıtları ve restore edilmiş uzun metrajlı filmler.",
    genre: "Sinema",
    color: "from-amber-600 to-red-600",
    fallbackStreamUrl: "https://archive.org/download/TheGeneral1926/The_General_1926_720p.mp4",
    logoUrl: "/assets/tgtv-logos/tgtv-sinema-orig.png",
  },
  {
    id: "tgtv-sinema2",
    name: "TG TV YERLİ SİNEMA",
    badge: "TÜRK SİNEMASI",
    number: 103,
    description: "7/24 Seçkin Türk Sineması yapımları, ödüllü yerli filmler ve Türk gişe komedileri.",
    genre: "Yerli Sinema",
    color: "from-rose-600 to-red-800",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=UdFhgigP-Kg",
    logoUrl: "/assets/tgtv-logos/tgtv-yerli-sinema-orig.png",
  },
  {
    id: "tgtv-yesilcam",
    name: "TG TV YEŞİLÇAM",
    badge: "YEŞİLÇAM KLASİKLERİ",
    number: 104,
    description: "Kemal Sunal, Şener Şen, Münir Özkul ve Adile Naşit ile efsane nostalji Yeşilçam sineması.",
    genre: "Yeşilçam Klasikleri",
    color: "from-emerald-600 to-green-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=KRy20M7uQM4",
    logoUrl: "/assets/tgtv-logos/tgtv-yesilcam-orig.png",
  },
  {
    id: "tgtv-yerli",
    name: "TG TV DİZİ",
    badge: "GÜNCEL & EFSANE DİZİLER",
    number: 105,
    description: "Eşref Rüya, Uzak Şehir, Kızılcık Şerbeti, Bahar, Kurtlar Vadisi, Ezel ve Çukur kuşağı.",
    genre: "Yerli Dizi",
    color: "from-blue-600 to-cyan-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=IWZr0PdZfSM",
    logoUrl: "/assets/tgtv-logos/tgtv-dizi-orig.png",
  },
  {
    id: "tgtv-spor",
    name: "TG TV SPOR",
    badge: "MAÇ ÖZETİ & ANALİZ",
    number: 106,
    description: "Haftanın Süper Lig ve Avrupa maç özetleri, teknik analizler ve derbi özel tartışma programları.",
    genre: "Spor",
    color: "from-amber-500 to-yellow-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=PjLvcA_UNuM",
    logoUrl: "/assets/tgtv-logos/tgtv-spor-orig.png",
  },
  {
    id: "tgtv-eglence",
    name: "TG TV EĞLENCE",
    badge: "TELEVİZYON PROGRAMLARI",
    number: 107,
    description: "Müge Anlı, Esra Erol, MasterChef, Güldür Güldür Show, Survivor ve popüler televizyon programları.",
    genre: "Eğlence",
    color: "from-fuchsia-600 to-pink-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=5BSG-5VmSqM",
    logoUrl: "/assets/tgtv-logos/tgtv-eglence-orig.png",
  },
  {
    id: "tgtv-cocuk",
    name: "TG TV ÇOCUK",
    badge: "ÇİZGİ DİZİ & ANİMASYON",
    number: 108,
    description: "Kral Şakir, Rafadan Tayfa, Pırıl, Niloya, Pepee, İbi ve Maşa ile Koca Ayı eğitici animasyon akışı.",
    genre: "Çocuk",
    color: "from-orange-500 to-amber-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=wyNs537gBXw",
    logoUrl: "/assets/tgtv-logos/tgtv-cocuk-orig.png",
  },
  {
    id: "tgtv-belgesel",
    name: "TG TV BELGESEL",
    badge: "DOĞA & TARİH & BİLİM",
    number: 109,
    description: "TRT Belgesel, Our Planet doğa, tarih, bilim ve vahşi yaşam belgeselleri kuşağı.",
    genre: "Belgesel",
    color: "from-teal-600 to-emerald-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=F5NNEExZXjQ",
    logoUrl: "/assets/tgtv-logos/tgtv-belgesel-orig.png",
  },
  {
    id: "tgtv-egitim",
    name: "TG TV EĞİTİM",
    badge: "AKADEMİ & BİLİM & EBA",
    number: 110,
    description: "7/24 Bilim, uzay, tarih, yazılım geliştirme, Khan Academy ve EBA ders anlatım kuşağı.",
    genre: "Eğitim",
    color: "from-cyan-500 to-sky-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=aD0_HKcg-H4",
    logoUrl: "/assets/aistudio/image_50ac06d0.png",
  },
  {
    id: "tgtv-muzik",
    name: "TG TV MÜZİK",
    badge: "AKUSTİK & KONSER",
    number: 111,
    description: "Çok Akustik performanslar, Türkçe pop ve rock konser kayıtları ile kesintisiz müzik kuşağı.",
    genre: "Müzik",
    color: "from-pink-600 to-rose-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=UEIsQxHZAa8",
    logoUrl: "/assets/tgtv-logos/tgtv-muzik-orig.png",
  },
  {
    id: "tgtv-haber",
    name: "TG TV HABER",
    badge: "GÜNDEM & ANALİZ",
    number: 112,
    description: "32. Gün belgeselleri, Teke Tek Bilim, yakın tarih ve ekonomi-gündem analiz programları.",
    genre: "Haber",
    color: "from-sky-600 to-blue-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=UcCKCx5G0dM",
    logoUrl: "/assets/tgtv-logos/tgtv-haber-orig.png",
  },
  {
    id: "tgtv-dini",
    name: "TG TV DİNİ",
    badge: "MANEVİYAT & SOHBET",
    number: 113,
    description: "Diyanet sohbet programları, Cuma kürsüsü vaazları, hadis dersleri ve maneviyat kuşağı.",
    genre: "Dini",
    color: "from-cyan-600 to-teal-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=a47L87WvLw8",
    logoUrl: "/assets/tgtv-logos/tgtv-dini-orig.png",
  },
  {
    id: "tgtv-yasam",
    name: "TG TV YAŞAM",
    badge: "SAĞLIK & GEZİ",
    number: 114,
    description: "Çok Gezenti seyahat belgeselleri, dünya şehirleri, kültür keşifleri ve iyi yaşam rehberi.",
    genre: "Yaşam",
    color: "from-fuchsia-500 to-purple-600",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=kajx0tA4Fm4",
    logoUrl: "/assets/tgtv-logos/tgtv-yasam-orig.png",
  },
  {
    id: "tgtv-yemek",
    name: "TG TV YEMEK",
    badge: "GASTRONOMİ & TARİFLER",
    number: 115,
    description: "Arda'nın Mutfağı, Refika'nın Mutfağı ve Anadolu Lezzet Yolculuğu yemek programları.",
    genre: "Yemek",
    color: "from-amber-600 to-orange-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=K1mkZD_b6U0",
    logoUrl: "/assets/tgtv-logos/tgtv-yemek-orig.png",
  },
  {
    id: "tgtv-oyun",
    name: "TG TV OYUN",
    badge: "PUBG MOBILE & YOUTUBER",
    number: 116,
    description: "PUBG Mobile Dünya Şampiyonası turnuvaları, Ersin Yekin, Mithrain ve sevilen Türk oyun YouTuber'ları kuşağı.",
    genre: "Oyun",
    color: "from-blue-600 to-indigo-700",
    fallbackStreamUrl: "https://www.youtube.com/watch?v=L3cHIxDQUI8",
    logoUrl: "/assets/tgtv-logos/tgtv-oyun-orig.png",
  },
];
