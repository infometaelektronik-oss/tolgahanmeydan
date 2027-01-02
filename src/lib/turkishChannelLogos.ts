/**
 * Official and verified local logo directory for Turkish TV channels.
 * All core channels map to locally cached official broadcaster logos under `/assets/channel-logos/*`
 * for 100% 200 OK offline/online reliability without external CDN breakage.
 */

const VERIFIED_LOGOS: { match: RegExp; logo: string }[] = [
  // 1. National Mainstream Top Channels
  { match: /^trt\s*1\b/i, logo: "/assets/channel-logos/trt-1.png" },
  { match: /^atv(\s+(avrupa|alanya|hd|t[uü]rkiye))?(\s*[\(\[]|\s*$)/i, logo: "/assets/channel-logos/atv.png" },
  { match: /^kanal\s*d\b/i, logo: "/assets/channel-logos/kanal-d.png" },
  { match: /^euro\s*d\b/i, logo: "/assets/channel-logos/kanal-d.png" },
  { match: /^star(\s*(tv|hd|avrupa))*(\s*[\(\[]|\s*$)/i, logo: "/assets/channel-logos/star-tv.png" },
  { match: /^show(\s*(tv|t[uü]rk|max|hd))*(\s*[\(\[]|\s*$)/i, logo: "/assets/channel-logos/show-tv.png" },
  { match: /^beyaz(\s*tv)?\b/i, logo: "/assets/channel-logos/beyaz-tv.png" },
  { match: /^tv\s*8\.5\b/i, logo: "/assets/channel-logos/tv85.png" },
  { match: /^tv\s*8(\s*hd|\s*int|\b)/i, logo: "/assets/channel-logos/tv8.png" },
  { match: /^(now|fox)(\s*(tv|hd|[sş]imdi|canl[iı]\s*yay[iı]n))*(\s*[\(\[]|\s*$)/i, logo: "/assets/channel-logos/now-tv.png" },
  { match: /^kanal\s*7\b/i, logo: "/assets/channel-logos/kanal-7.png" },

  // 2. TRT Family
  { match: /^trt\s*2\b/i, logo: "/assets/channel-logos/trt-2.png" },
  { match: /^trt\s*haber\b/i, logo: "/assets/channel-logos/trt-haber.png" },
  { match: /^trt\s*spor\s*(yıldız|yildiz|2)\b/i, logo: "/assets/channel-logos/trt-spor-yildiz.png" },
  { match: /^trt\s*spor\b/i, logo: "/assets/channel-logos/trt-spor.png" },
  { match: /^trt\s*(çocuk|cocuk)\s*diyanet\b/i, logo: "/assets/channel-logos/trt-diyanet.png" },
  { match: /^trt\s*(çocuk|cocuk)\b/i, logo: "/assets/channel-logos/trt-cocuk.png" },
  { match: /^trt\s*diyanet(\s*(çocuk|cocuk))?\b/i, logo: "/assets/channel-logos/trt-diyanet.png" },
  { match: /^diyanet\s*tv\b/i, logo: "/assets/channel-logos/trt-diyanet.png" },
  { match: /^trt\s*belgesel\b/i, logo: "/assets/channel-logos/trt-belgesel.png" },
  { match: /^trt\s*(müzik|muzik)\b/i, logo: "/assets/channel-logos/trt-muzik.png" },
  { match: /^trt\s*(türk|turk)\b/i, logo: "/assets/channel-logos/trt-turk.png" },
  { match: /^trt\s*avaz\b/i, logo: "/assets/channel-logos/trt-avaz.png" },
  { match: /^trt\s*world\b/i, logo: "/assets/channel-logos/trt-world.png" },
  { match: /^trt\s*arabi\b/i, logo: "/assets/channel-logos/trt-arabi.png" },
  { match: /^trt\s*(kurd[iî]|6)(?=$|[\s\(\[])/i, logo: "/assets/channel-logos/trt-kurdi.png" },

  // 3. News & Economy Channels
  { match: /^ntv\b/i, logo: "/assets/channel-logos/ntv.png" },
  { match: /^(haber\s*t[uü]rk|habert[uü]rk)(tv)?\b/i, logo: "/assets/channel-logos/haberturk.png" },
  { match: /^cnn\s*(türk|turk)\b/i, logo: "/assets/channel-logos/cnn-turk.png" },
  { match: /^(sözcü|sozcu|szc)\b/i, logo: "/assets/channel-logos/sozcu.png" },
  { match: /^halk\s*tv\b/i, logo: "/assets/channel-logos/halk-tv.png" },
  { match: /^tele\s*1\b/i, logo: "/assets/channel-logos/tele1.png" },
  { match: /^tv\s*100\b/i, logo: "/assets/channel-logos/tv100.png" },
  { match: /^haber\s*global\b/i, logo: "/assets/channel-logos/haber-global.png" },
  { match: /^a\s*haber(hd)?\b/i, logo: "/assets/channel-logos/a-haber.png" },
  { match: /^tgrt\s*belgesel\b/i, logo: "/assets/channel-logos/tgrt-belgesel.png" },
  { match: /^tgrt(haber)?\b/i, logo: "/assets/channel-logos/tgrt-haber.png" },
  { match: /^(tv\s*24|tr\s*24|24(\s*tv)?)(?=$|[\s\(\[])/i, logo: "/assets/channel-logos/tv24.png" },
  { match: /^(tv\s*360|360(\s*tv)?)\b/i, logo: "/assets/channel-logos/tv360.png" },
  { match: /^(beng[uü]\s*t[uü]rk|benguturk)/i, logo: "/assets/channel-logos/bengu-turk.png" },
  { match: /^flash\b/i, logo: "/assets/channel-logos/flash-haber.png" },
  { match: /^(ekotürk|ekoturk)\b/i, logo: "/assets/channel-logos/ekoturk.png" },
  { match: /^bloomberg\s*ht\b/i, logo: "/assets/channel-logos/bloomberg-ht.png" },
  { match: /^(ülke|ulke)\s*tv\b/i, logo: "/assets/channel-logos/ulke-tv.png" },
  { match: /^a\s*para\b/i, logo: "/assets/channel-logos/a-para.png" },
  { match: /^dha\b/i, logo: "/assets/channel-logos/dha.png" },

  // 4. Entertainment, Cinema & Thematic
  { match: /^teve\s*2\b/i, logo: "/assets/channel-logos/teve2.png" },
  { match: /^a2(\s*tv)?\b/i, logo: "/assets/channel-logos/a2.png" },
  { match: /^tlc\b/i, logo: "/assets/channel-logos/tlc.png" },
  { match: /^dmax\b/i, logo: "/assets/channel-logos/dmax.png" },
  { match: /^cnbc-?e\b/i, logo: "/assets/channel-logos/cnbc-e.png" },
  { match: /^semerkand\b/i, logo: "/assets/channel-logos/semerkand.png" },
  { match: /^dost(\s*tv)?\b/i, logo: "/assets/channel-logos/dost-tv.jpg" },
  { match: /^tabii(\s*tv)?\b/i, logo: "/assets/channel-logos/tabii-tv.png" },
  { match: /^cine\s*1\b/i, logo: "/assets/channel-logos/cine-1.png" },
  { match: /^tv\s*4\b/i, logo: "/assets/channel-logos/tv4.png" },
  { match: /^bbc\s*first\b/i, logo: "/assets/channel-logos/bbc-first.png" },
  { match: /^meltem\s*tv\b/i, logo: "/assets/channel-logos/meltem-tv.png" },

  // 4b. Cinema Channels (Custom Uncropped Artwork)
  { match: /^vizon\s*action\b/i, logo: "/assets/aistudio/01_Vizon_Action_767f9fcb.png" },
  { match: /^omaro\s*klam(\s*tv)?\b/i, logo: "/assets/aistudio/16_Omaro_Klam_TV_a5a907bb.png" },
  { match: /^klam\s*tv\s*2\b/i, logo: "/assets/aistudio/10_Klam_TV_2_b6611b19.png" },
  { match: /^klam\s*tv\b/i, logo: "/assets/aistudio/02_Klam_TV_9a583a57.png" },
  { match: /^sony\s*t[uü]rk\b/i, logo: "/assets/aistudio/03_Sony_Turk_0fe68bf6.png" },
  { match: /^movie\s*vizyon\b/i, logo: "/assets/aistudio/04_Movie_Vizyon_4207f28c.png" },
  { match: /^vizon\s*komedi\b/i, logo: "/assets/aistudio/05_Vizon_Komedi_519f2d73.png" },
  { match: /^movie\s*yerli\b/i, logo: "/assets/aistudio/06_Movie_Yerli_a3d90e24.png" },
  { match: /^vizon\s*dizi\b/i, logo: "/assets/aistudio/07_Vizon_Dizi_c6fe4d90.png" },
  { match: /^sony\s*sinema\b/i, logo: "/assets/aistudio/09_Sony_Sinema_3abc173b.png" },
  { match: /^vizon\s*aile\b/i, logo: "/assets/aistudio/11_Vizon_Aile_25f295a6.png" },
  { match: /^vizon\s*prime\b/i, logo: "/assets/aistudio/12_Vizon_Prime_5adb8cb1.png" },
  { match: /^vizon\s*west\b/i, logo: "/assets/aistudio/13_Vizon_West_4d1807bf.png" },
  { match: /^movie\s*platin\b/i, logo: "/assets/aistudio/14_Movie_Platin_e1028a78.png" },
  { match: /^vizon\s*gold\b/i, logo: "/assets/aistudio/15_Vizon_Gold_e663b04b.png" },
  { match: /^vizon(\s*4k|\s*hd)?$/i, logo: "/assets/aistudio/08_Vizon_46d0177b.png" },
  { match: /^[şs]aban\s*tv\b/i, logo: "/assets/aistudio/17_Saban_TV_fb550cb2.png" },

  // 5. Sports
  { match: /^a\s*spor\b/i, logo: "/assets/channel-logos/a-spor.png" },
  { match: /^ht\s*spor\b/i, logo: "/assets/channel-logos/ht-spor.png" },
  { match: /^tivibu\s*spor\b/i, logo: "/assets/channel-logos/tivibu-spor.png" },
  { match: /^s\s*sport(\s*2)?\b/i, logo: "/assets/channel-logos/s-sport.png" },
  { match: /^fb\s*tv\b/i, logo: "/assets/channel-logos/fb-tv.png" },
  { match: /^gs\s*tv\b/i, logo: "/assets/channel-logos/gs-tv.png" },
  { match: /^bjk\s*tv\b/i, logo: "/assets/channel-logos/bjk-tv.jpg" },
  { match: /^sports\s*tv\b/i, logo: "/assets/channel-logos/sports-tv.png" },
  { match: /^tjk\s*tv\b/i, logo: "/assets/channel-logos/tjk-tv.png" },
  { match: /^bein\s*sports\b/i, logo: "/assets/channel-logos/bein-sports-1.png" },
  { match: /^eurosport\b/i, logo: "/assets/channel-logos/eurosport-1.png" },

  // 6. Music & Verified Turkish Radio Logos
  { match: /^power\s*türk|^power\s*turk/i, logo: "/assets/channel-logos/powerturk.png" },
  { match: /^power\s*pop\b/i, logo: "/assets/radio-logos/tr-radio-powerturk-fm.png" },
  { match: /^power\s*(fm|love|dance)\b/i, logo: "/assets/radio-logos/tr-radio-power-fm.png" },
  { match: /^power\s*tv\b/i, logo: "/assets/channel-logos/power-tv.png" },
  { match: /^(gen[çc]\s*)?kral(\s*tv|\s*pop|\s*fm|\s*t[uü]rk)?\b/i, logo: "/assets/radio-logos/tr-radio-kral-fm.png" },
  { match: /^alem\s*fm\b/i, logo: "/assets/radio-logos/tr-radio-alem-fm.png" },
  { match: /^best\s*fm\b/i, logo: "/assets/radio-logos/tr-radio-best-fm.png" },
  { match: /^joy\s*t[uü]rk\b/i, logo: "/assets/radio-logos/tr-radio-joy-turk.png" },
  { match: /^joy\s*fm\b/i, logo: "/assets/radio-logos/tr-radio-joy-fm.png" },
  { match: /^radyo\s*turkuvaz\b/i, logo: "/assets/radio-logos/tr-radio-radyo-turkuvaz.png" },
  { match: /^show\s*radyo\b/i, logo: "/assets/radio-logos/tr-radio-show-radyo.jpg" },
  { match: /^trt\s*radyo\s*haber\b/i, logo: "/assets/radio-logos/tr-radio-trt-haber.jpg" },
  { match: /^trt\s*radyo\s*kurd[iî]\b/i, logo: "/assets/channel-logos/trt-kurdi.png" },
  { match: /^trt\s*(radyo\s*1|fm)\b/i, logo: "/assets/channel-logos/trt-1.png" },
  { match: /^trt\s*t[uü]rk[uü]\b/i, logo: "/assets/channel-logos/trt-turk.png" },
  { match: /^ntv\s*radyo\b/i, logo: "/assets/channel-logos/ntv.png" },
  { match: /^(?:number\s*(?:one|1)|nr\s*1)\s*damar\b/i, logo: "/assets/channel-logos/nr1-damar.png" },
  { match: /^(?:number\s*(?:one|1)|nr\s*1)\s*dance\b/i, logo: "/assets/channel-logos/nr1-dance.png" },
  { match: /^(?:number\s*(?:one|1)|nr\s*1)\s*(aşk|ask)\b/i, logo: "/assets/channel-logos/nr1-ask.png" },
  { match: /^(?:number\s*(?:one|1)|nr\s*1)\b/i, logo: "/assets/channel-logos/nr1.png" },
  { match: /^dream(\s*tv|\s*türk|\s*turk)?\b/i, logo: "/assets/channel-logos/dream-turk.png" },
  { match: /^med\s*m[uü]zik\b/i, logo: "/assets/channel-logos/med-muzik.png" },

  // 7. Kids & Education
  { match: /^minika\s*(çocuk|cocuk)\b/i, logo: "/assets/channel-logos/minika-cocuk.png" },
  { match: /^minika\s*go\b/i, logo: "/assets/channel-logos/minika-go.png" },
  { match: /^cartoon\s*network\b/i, logo: "/assets/channel-logos/cartoon-network.png" },
  { match: /^spacetoon\b/i, logo: "/assets/channel-logos/spacetoon.png" },
  { match: /^zarok\b/i, logo: "/assets/channel-logos/zarok-tv.png" },
  { match: /^trt\s*eba\s*ilkokul\b/i, logo: "/assets/channel-logos/eba-tv-ilkokul.png" },
  { match: /^trt\s*eba\s*ortaokul\b/i, logo: "/assets/channel-logos/eba-tv-ortaokul.png" },
  { match: /^trt\s*eba\s*lise\b/i, logo: "/assets/channel-logos/eba-tv-lise.png" },
  { match: /^trt\s*eba\s*akademi\b/i, logo: "/assets/channel-logos/trt-eba-akademi.png" },
  { match: /^satran[çc]\s*tv\b/i, logo: "/assets/channel-logos/satranc-tv.png" },
  { match: /^khan\s*academy\s*t[uü]rk[çc]e\b/i, logo: "/assets/channel-logos/khan-academy-tr.png" },
  { match: /^t[uü]b[iı]tak\s*bilim\b/i, logo: "/assets/channel-logos/tubitak-bilim-genc.png" },
  { match: /^evrim\s*a[gğ]ac[iı]\b/i, logo: "/assets/channel-logos/evrim-agaci-tv.png" },
  { match: /^odt[uü]\s*a[çc][iı]k\s*ders\b/i, logo: "/assets/channel-logos/odtu-acik-ders.png" },
  { match: /^btk\s*akademi\b/i, logo: "/assets/channel-logos/btk-akademi.png" },
  { match: /^bar[iı][sş]\s*[oö]zcan\b/i, logo: "/assets/channel-logos/baris-ozcan-tv.png" },
  { match: /^tarih\s*&\s*medeniyet\s*akademi\b/i, logo: "/assets/channel-logos/tarih-akademi-tv.png" },
  { match: /^[iİ]ngilizce\s*e[gğ]itim\s*tv\b/i, logo: "/assets/channel-logos/ingilizce-egitim-tv.png" },
  { match: /^trt\s*3\b/i, logo: "/assets/channel-logos/trt-3.png" },

  // 8. Regional & Extra Turkish Broadcasters
  { match: /^vav\s*tv\b/i, logo: "/assets/channel-logos/vav-tv.png" },
  { match: /^aksu\s*tv\b/i, logo: "/assets/channel-logos/aksu-tv.png" },
  { match: /^edessa\s*tv\b/i, logo: "/assets/channel-logos/edessa-tv.png" },
  { match: /^kanal\s*12\b/i, logo: "/assets/channel-logos/kanal-12.png" },
  { match: /^kanal\s*15\b/i, logo: "/assets/channel-logos/kanal-15.png" },
  { match: /^kanal\s*58\b/i, logo: "/assets/channel-logos/kanal-58.png" },
  { match: /^laleg[uü]l\s*tv\b/i, logo: "/assets/channel-logos/lalegul-tv.png" },
  { match: /^mercan\s*tv\b/i, logo: "/assets/channel-logos/mercan-tv.png" },
  { match: /^tv\s*264\b/i, logo: "/assets/channel-logos/tv264.png" },
  { match: /^kanal\s*3\b/i, logo: "/assets/channel-logos/kanal-3.png" },
  { match: /^kanal\s*v\b/i, logo: "/assets/channel-logos/kanal-v.png" },
  { match: /^kocaeli\s*tv\b/i, logo: "/assets/channel-logos/kocaeli-tv.png" },
  { match: /^yol\s*tv\b/i, logo: "/assets/channel-logos/yol-tv.png" },
  { match: /^kanal\s*23\b/i, logo: "/assets/channel-logos/kanal-23.png" },
  { match: /^tv\s*den\b/i, logo: "/assets/channel-logos/tv-den.png" },
  { match: /^tivi\s*6\b/i, logo: "/assets/channel-logos/tivi6.png" },
  { match: /^kanal\s*26\b/i, logo: "/assets/channel-logos/kanal-26.png" },
  { match: /^es\s*tv\b/i, logo: "/assets/channel-logos/es-tv.png" },
  { match: /^brtv\b/i, logo: "/assets/channel-logos/brtv.png" },
  { match: /^kanal\s*f[iı]rat\b/i, logo: "/assets/channel-logos/kanal-firat.png" },
  { match: /^tempo\s*tv\b/i, logo: "/assets/channel-logos/tempo-tv.png" },
  { match: /^diyar\s*tv\b/i, logo: "/assets/channel-logos/diyar-tv.png" },
  { match: /^mavi\s*karadeniz\b|^mavikaradeniz\b/i, logo: "/assets/channel-logos/mavi-karadeniz.png" },
  { match: /^[çc]ift[çc]i\s*tv\b/i, logo: "/assets/channel-logos/ciftci-tv.png" },
  { match: /^erzurum\s*web\s*tv\b/i, logo: "/assets/channel-logos/erzurum-web-tv.png" },
  { match: /^rehber\s*tv\b/i, logo: "/assets/channel-logos/rehber-tv.png" },
  { match: /^ordu\s*bel\s*tv\b/i, logo: "/assets/channel-logos/ordu-bel-tv.png" },
  { match: /^ktv\s*konya\b/i, logo: "/assets/channel-logos/ktv-konya.png" },
  { match: /^tokat\s*tv\b/i, logo: "/assets/channel-logos/tokat-tv.png" },
  { match: /^tv\s*41\b/i, logo: "/assets/channel-logos/tv41.png" },
  { match: /^tv\s*42\b/i, logo: "/assets/channel-logos/tv42.png" },
  { match: /^fortuna\s*tv\b/i, logo: "/assets/channel-logos/fortuna-tv.png" },
  { match: /^sat-?7\s*t[uü]rk\b/i, logo: "/assets/channel-logos/sat7-turk.png" },
  { match: /^kent\s*t[uü]rk\s*tv\b/i, logo: "/assets/channel-logos/kent-turk.png" },
  { match: /^ton\s*tv\b/i, logo: "/assets/channel-logos/ton-tv.png" },
  { match: /^er\s*tv\b/i, logo: "/assets/channel-logos/er-tv.png" },
  { match: /^sun\s*rtv\b/i, logo: "/assets/channel-logos/sun-rtv.png" },
  { match: /^kay\s*tv\b/i, logo: "/assets/channel-logos/kay-tv.png" },
  { match: /^aras\s*tv\b/i, logo: "/assets/channel-logos/aras-tv.png" },
  { match: /^urfa\s*nat[iı]k\s*tv\b/i, logo: "/assets/channel-logos/urfa-natik.png" },
  { match: /^haber\s*61(\s*tv)?\b/i, logo: "/assets/channel-logos/haber61.png" },
  { match: /^gurbet\s*24(\s*tv)?\b/i, logo: "/assets/channel-logos/gurbet24.png" },
  { match: /^(?:[iİ]zmir\s*)?time\s*35(\s*tv)?\b/i, logo: "/assets/channel-logos/izmir-time35.png" },
  { match: /^alanya\s*posta(\s*tv)?\b/i, logo: "/assets/channel-logos/alanya-posta.png" },
  { match: /^kanal\s*avrupa\b/i, logo: "/assets/channel-logos/kanal-avrupa.png" },
  { match: /^(?:konya\s*)?olay\s*tv\b/i, logo: "/assets/channel-logos/konya-olay.png" },
  { match: /^bursa\s*as\s*tv\b/i, logo: "/assets/channel-logos/bursa-as-tv.png" },
  { match: /^finans\s*t[uü]rk\s*tv\b/i, logo: "/assets/channel-logos/finans-turk.png" },
  { match: /^tbmm(\s*meclis)?\s*tv\b/i, logo: "/assets/channel-logos/tbmm-tv.png" },
  { match: /^van\s*65\s*tv\b/i, logo: "/assets/channel-logos/van-65-tv.png" },
  { match: /^sercem\s*tv\b/i, logo: "/assets/channel-logos/sercem-tv.jpg" },
  { match: /^anadolu\s*net(\s*tv)?\b/i, logo: "/assets/channel-logos/anadolu-net-tv.png" },
  { match: /^[iİ]lke\s*tv\b/i, logo: "/assets/channel-logos/ilke-tv.png" },
  { match: /^alanya\s*atv\b/i, logo: "/assets/channel-logos/alanya-atv.svg" },
  { match: /^anadolu\s*sinema\b/i, logo: "/assets/channel-logos/anadolu-sinema.svg" },
  { match: /^vizon\s*show\b/i, logo: "/assets/channel-logos/vizon-show.svg" },
  { match: /^vizon\s*wild\b/i, logo: "/assets/channel-logos/vizon-wild.svg" },
  { match: /^vizon\s*spor\b/i, logo: "/assets/channel-logos/vizon-spor.svg" },
  { match: /^filmbox\s*premier\b/i, logo: "/assets/channel-logos/filmbox-premier.svg" },
  { match: /^bbc\s*life\b/i, logo: "/assets/channel-logos/bbc-life.svg" },
  { match: /^gold\s*medya(\s*tv)?\b/i, logo: "/assets/channel-logos/gold-medya-tv.svg" },
  { match: /^rize\s*t[uü]rk\b/i, logo: "/assets/channel-logos/rize-turk.svg" },
  { match: /^trabzon\s*b[uü]y[uü]k[şs]ehir(\s*tv)?\b/i, logo: "/assets/channel-logos/trabzon-buyuksehir-tv.svg" },
  { match: /^cine\s*6(\s*tv)?\b/i, logo: "/assets/channel-logos/cine-6-tv.svg" },
  { match: /^kdc(\s*tv)?\b/i, logo: "/assets/channel-logos/kdc-tv.svg" },
  { match: /^haber\s*caddesi\b/i, logo: "/assets/channel-logos/haber-caddesi.svg" },
  { match: /^em6(\s*tv)?\b/i, logo: "/assets/channel-logos/em6-tv.svg" },
  { match: /^sony\s*mutfak\b/i, logo: "/assets/channel-logos/sony-mutfak.svg" },
  { match: /^movie\s*action\b/i, logo: "/assets/channel-logos/movie-action.svg" },
  { match: /^sony\s*pembe\b/i, logo: "/assets/channel-logos/sony-pembe.svg" },
  { match: /^vrt(\s*hd)?\b/i, logo: "/assets/channel-logos/vrt-hd.svg" },
  { match: /^kanal\s*19\b/i, logo: "/assets/channel-logos/kanal-19.svg" },
  { match: /^kanal\s*34\b/i, logo: "/assets/channel-logos/kanal-34.svg" },
  { match: /^kanal\s*53\b/i, logo: "/assets/channel-logos/kanal-53.svg" },
  { match: /^br[uü]ksel\s*t[uü]rk\b/i, logo: "/assets/channel-logos/bruksel-turk.svg" },
  { match: /^dizi\s*tv\b/i, logo: "/assets/channel-logos/dizi-tv.svg" },

  // 9. Global EPG Channels
];

const GLOBAL_VERIFIED_LOGOS: { match: RegExp; logo: string }[] = [
  { match: /^bbc\s*(world\s*)?news\b/i, logo: "/assets/channel-logos/bbc-news.png" },
  { match: /^cnn\s*international\b/i, logo: "/assets/channel-logos/cnn-int.png" },
  { match: /^euronews\b/i, logo: "/assets/channel-logos/euronews.png" },
  { match: /^(deutsche\s*welle|dw(\s*tv|\s*news|\s*\(dw\))?)\b/i, logo: "/assets/channel-logos/dw-tv.png" },
  { match: /^sky\s*news\b/i, logo: "/assets/channel-logos/sky-news.png" },
  { match: /^france\s*24\b/i, logo: "/assets/channel-logos/france-24.png" },
  { match: /^al\s*jazeera\b/i, logo: "/assets/channel-logos/al-jazeera.png" },
  { match: /^nhk\s*world\b/i, logo: "/assets/channel-logos/nhk-world.png" },
  { match: /^bloomberg\s*tv\b/i, logo: "/assets/channel-logos/bloomberg-tv.png" },
  { match: /^cnbc\s*world\b/i, logo: "/assets/channel-logos/cnbc-world.png" },
  { match: /^national\s*geographic\b|^nat\s*geo\b/i, logo: "/assets/channel-logos/nat-geo.png" },
  { match: /^discovery\s*channel\b/i, logo: "/assets/channel-logos/discovery.png" },
];

const BROKEN_LOGO_DOMAINS = [
  "imgur.com",
  "kablowebtv.com",
  "unsplash.com",
  "picsum.photos",
  "hostux.pics",
  "gia.tv",
  "tmsimg.com",
  "jiotv",
  "static.wikia.nocookie.net",
  "opengraph.githubassets.com",
  "githubassets.com",
  "puhutv_logo_300x300.jpg",
  "/captured/",
];

/**
 * Returns a verified local channel logo if available, or filters out known dead/geo-blocked hosts
 * (including imgur.com which serves region-block placeholders in UK) so valid external broadcaster logos render cleanly.
 * When `isForeign` is true, Turkish local broadcaster rules are skipped so foreign channels never show Turkish logos.
 */
export function getChannelLogo(channelTitle: string, existingPoster?: string | null, isForeign?: boolean): string | null {
  const t = (channelTitle || "").trim().toLowerCase().replace(/\u0307/g, "");

  // 1. Check global EPG channels (apply cleanly regardless of origin)
  for (const item of GLOBAL_VERIFIED_LOGOS) {
    if (item.match.test(t)) {
      return item.logo;
    }
  }

  // 2. Check verified Turkish national & thematic TV logos (only for Turkish channels)
  if (!isForeign) {
    for (const item of VERIFIED_LOGOS) {
      if (item.match.test(t)) {
        return item.logo;
      }
    }
  }

  // 3. Keep valid existing poster only if it is NOT a known dead placeholder host, captured screenshot, GitHub preview, or "NONE"
  if (existingPoster) {
    const lower = existingPoster.trim().toLowerCase();
    const isLocalBadgeSvg = lower.startsWith("/assets/channel-logos/") && lower.endsWith(".svg") && !/radyo-d\.svg|world-radio\.svg/i.test(lower);
    if (
      lower &&
      lower !== "none" &&
      (isLocalBadgeSvg || (!lower.endsWith(".svg") && !lower.includes(".svg?"))) &&
      !BROKEN_LOGO_DOMAINS.some((d) => lower.includes(d)) &&
      !/github\.com\/.*\/(blob|tree)\//i.test(lower) &&
      !(isForeign && lower.includes("/assets/channel-logos/"))
    ) {
      return existingPoster;
    }
  }

  return null;
}
