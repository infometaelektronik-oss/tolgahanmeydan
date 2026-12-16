# TG NexoRA TV Çoklu Platform Derleme & Dağıtım Rehberi

Bu proje tek bir kod tabanından **8 hedef platform** için otomatik derleme üretecek şekilde yapılandırılmıştır:

- **Masaüstü:** Windows (`.exe` NSIS + Portable), macOS (`.dmg` Universal + `.zip`), Linux (`.AppImage` + `.deb`)
- **Mobil & OTT Box:** Android Telefon/Tablet + Android TV / Mi Box / Shield (`.apk` Leanback TV manifestli)
- **Smart TV:** Samsung TizenOS (`.wgt`) & LG webOS (`.ipk`)
- **Web / PWA:** Chrome, Edge, Safari üzerinden doğrudan kurulabilir Workbox PWA

## GitHub Üzerinden Tek Tıkla Tüm Platformları Derleme

1. Projeyi kendi GitHub deponuza gönderin (`git push`).
2. GitHub deponuzda **Actions** sekmesini açıp **Build All Platforms (Desktop, Android/TV, Smart TV)** iş akışını manuel çalıştırabilir veya sürüm etiketi (`git tag v2.0.0 && git push origin v2.0.0`) atarak tüm kurulum dosyalarının otomatik **GitHub Releases** sekmesine yüklenmesini sağlayabilirsiniz.
3. TG NexoRA TV Yönetim Stüdyosu → **GitHub & Çoklu Platform** bölümüne GitHub depo adınızı (`kullanici/depo-adi`) girdiğinizde `/indir` tanıtım sayfanızdaki indirme butonları otomatik olarak bu gerçek dosyalara bağlanır.
