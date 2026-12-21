---
name: tg-nexora-guardrails
description: Strict operating rules for ALL AI agents in TG NexoRA TV — NEVER delete or touch working broadcasts/programs; ONLY verify and handle provably dead links with multi-probe proof, backup promotion, and blast-radius limits.
---

# TG NexoRA TV — AI Ajan Görev & Koruma Anayasası

Bu doküman sistemdeki **TÜM 11 yapay zeka ajanının** ve **7/24 otonom zamanlayıcının** uyması ZORUNLU olan kesin çalışma kurallarını tanımlar.

## 1. TEMEL KURAL (ASLA İHLAL EDİLEMEZ)
> **Çalışan yayınlar ve programlar DOKUNULMAZDIR.**
> Yapay zeka ajanları yalnızca **gerçekten çalışmadığı kanıtlanmış** yayınları denetler, yedek kaynak varsa kurtarır, yoksa önce karantinaya alır ve ancak 24 saat + çoklu doğrulama sonunda hâlâ kalıcı olarak ölü ise **geri dönüşümlü Çöp Kutusuna (`deleted_at`)** taşır.

## 2. DOKUNULMAZ ALANLAR (ASLA SİLİNMEZ, GİZLENMEZ, TAŞINMAZ)
- **Tüm çalışan yayınlar** (`Live TV` Türk + Yabancı, `Radio`, `Movies`, `Series`).
- **`TV Programs`** kategorisindeki tüm program kayıtları.
- **`TG NexoRA TV`** resmi ana kanalı (`tgtv-official-channel`) ve EPG / 7/24 yayın slotları.
- **`manual_lock: true`** olarak sabitlenmiş tüm yönetici kayıtları.
- **Müşteri hesapları, paketler, yönetici şifreleri / 2FA ve Cloud SQL ana tabloları.**

## 3. ÇALIŞMAYAN YAYIN DENETİM & TEMİZLİK PROTOKOLÜ (`dead-stream-guard.server.ts`)
1. **Çalışanlara bakılmaz:** Sağlıklı ve çalışan yayınlar temizlik listesine alınmaz.
2. **Önce yedek kontrolü:** Birincil link yanıt vermiyorsa önce yedek linkler (`backup_url` / `backup_urls`) denenir; çalışan yedek varsa yayın kurtarılır ve birincil link güncellenir.
3. **Geçici hatalar ASLA ölü sayılmaz:** Zaman aşımı (`timeout`), `403`, `429`, `451`, `5xx`, bölgesel engel veya ağ kopması **kalıcı hata değildir** — yayın korunur.
4. **Kalıcı hata şartı:** Yalnızca `404`, `410` veya DNS `ENOTFOUND` gibi kalıcı hatalarda ve en az **5 ardışık başarısız kontrolde** yayın önce karantinaya (`is_active: false`) alınır.
5. **Geri dönüşümlü silme:** Karantinadaki bir yayın **en az 24 saat** sonra ve **8+ ardışık başarısız kontrolde** hâlâ tamamen ölüyse yalnızca **30 gün geri alınabilir Çöp Kutusuna (`deleted_at`)** taşınır (kalıcı silme yalnızca yönetici onayıyla yapılır).
6. **Sigorta Limiti (Blast-Radius Breaker):** Tek bir taramada bir kategorinin en fazla **%5’i** ve toplamda en fazla **20 kayıt** işlem görebilir. Daha fazlası hata verirse **ağ/DNS kesintisi** varsayılır ve işlem derhal durdurulur.
7. **Açılışta Katalog Güvencesi:** Sunucu her açılışta önce **`hydrateStreamsFromSql()`** çalıştırarak Cloud SQL’deki tüm aktif yayınları (Radyo dahil) yerel veritabanına kayıpsız geri yükler.

## 4. GİZLİLİK
`NVIDIA_API_KEY`, `SQL_PASSWORD`, oturum token’ı ve şifreler asla loga, rapora veya istemci yanıtına yazılamaz.

## 5. ŞÜPHE DURUMUNDA
En küçük şüphede **yayını KORU**, silme veya kapatma; sadece raporla ve yönetici onayını bekle.
