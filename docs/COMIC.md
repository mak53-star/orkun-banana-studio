# Comic: yerel görsel üretimi kanıtı

Tarih: 2026-12-25

## Sonuç
Çalışıyor. Referans resim + İngilizce sahne metni, laptopta FLUX.2 klein 4B ile yeni görsele dönüşüyor.
Bulut API'si, ücret ve indirme yok. Banana Studio koduna ve AI Playground dosyalarına dokunulmadı.

## Çalıştırma
**Önce AI Playground'u kapat** (penceredeki X). Açıkken bellek yetmeyebilir.

PowerShell'de, proje klasöründe (`orkun-banana-studio`):

```powershell
node scripts/comic-test-generate.mjs --ref "C:\yol\resim.png" --prompt "the same character reading a book in a cafe"
```

İsteğe bağlı `--seed 42` (aynı sayı, aynı girdilerle benzer sonuç).

| Ne | Nerede |
|---|---|
| Görseller | `Belgeler\BananaStudio-Comic\output` |
| Süre ve maliyet kaydı | `Belgeler\BananaStudio-Comic\runs.jsonl` |
| Hata olursa günlük | `Belgeler\BananaStudio-Comic\comfyui-last-run.log` |

AI Playground başka yere kuruluysa `AIPG_DIR` ortam değişkeni ile gösterilir.

## Süreler (1024x1024, 4 adım, Intel Arc 140T)
Her çalıştırma sunucuyu baştan açar ve modelleri yeniden yükler.

| Deneme | Üretim (model yükleme dahil) | Toplam |
|---|---|---|
| 1 | 102,9 sn | 122,1 sn |
| 2 | 78,2 sn | 92,4 sn |
| 3 | 85,5 sn | 99,6 sn |

Görsel başına kabaca **1,5-2 dakika**. Sunucu açık tutulup art arda üretilirse kısalması beklenir (ölçülmedi).

## Neden AI Playground'un kendi ComfyUI'si kullanılmadı
AI Playground çalışırken ComfyUI 127.0.0.1:49000'da duruyor ama `401 unauthorized` dönüyor
(yalnızca `/queue` açık). `custom_nodes/aipg-auth/middleware.py` her açılışta yeni bir anahtar istiyor;
bu bilinçli bir güvenlik kilidi ve aşılmadı. (Not: AI Playground bu anahtarı kendi günlük dosyasına
düz yazı olarak yazıyor. Script onu kullanmıyor.)

Script bunun yerine aynı kurulumun Python ortamı ve modelleriyle **ayrı, geçici** bir ComfyUI açar ve
iş bitince kapatır.

- Geçici sunucunun parolası yok: çalıştığı sürece bu bilgisayardaki başka programlar istek gönderebilir.
  Yalnızca 127.0.0.1'de dinler, rastgele port kullanır.
- AI Playground güncellenip klasör ya da model adları değişirse script bozulabilir.

## İş akışı
AI Playground'daki "Edit by Prompt 2" ayarının tek referans resimli sade hâli:
`flux-2-klein-4b` + `qwen_3_4b_fp4_flux2` + `flux2-vae`, 4 adım, cfg 1, güvenlik filtresi açık (eşik 0,5).
Filtre takılırsa çıktı 512x512 siyah görsel olur.

## Gözlemler
- Çizgi karakter testinde yüz, gözlük, sakal ve kazak korundu (ilk iki görsel gözle kontrol edildi).
- Referansın arka planındaki eşyalar (lamba, kitaplık) yeni sahneye sızabiliyor. Comic için düz arka planlı
  karakter referansı ya da metinde yeni arka planın net tarifi denenmeli.
- Script tek referans resim alıyor; AI Playground ayarı dörde kadar destekliyor.

## Tutarlılık denemesi (4 kare, 2026-12-25)
Yöntem: önce karakterin düz beyaz arka planlı tam boy referansı üretildi (seed 100), sonra bu tek
referanstan 4 sahne üretildi (seed 201-204): yatakta uyanma, otobüse koşma, ofis masası, kanepede kedi.
Dosyalar `output\comic_00005_.png` (referans) ve `comic_00006_` – `00009_`. Kare başına 85-93 sn.

- **Korunan:** saç, yuvarlak gözlük, lacivert kazak, ayakkabı, genel yüz; yandan görünüşte de.
- **Kayan:** sakal bazı karelerde keçi sakaldan kalın sakala dönüyor (1. ve 4. kare); 1. karede
  gölgeleme daha ayrıntılı ve pantolon yeşile çalıyor.
- **Arka plan:** metinde mekân tarif edilmezse beyaz kalıyor (3. kare, "ofis" yazılmadı).
- Düz arka planlı referans, eski arka plan eşyalarının sızmasını bu denemede önledi.

Sonraki iyileştirme fikri: her metne sabit karakter tarifi ("short goatee, no full beard") ve
sabit tarz cümlesi eklemek. Denenmedi.

## Model lisansları (2026-12-25'te model sayfalarından kontrol edildi)
| Model | Lisans | Kaynak |
|---|---|---|
| FLUX.2 klein 4B | Apache 2.0, ticari kullanım açıkça yazıyor | https://huggingface.co/black-forest-labs/FLUX.2-klein-4B |
| Qwen3 4B (metin kodlayıcı) | Apache 2.0 (sayfa etiketi) | https://huggingface.co/Qwen/Qwen3-4B |
| FLUX.2 VAE | Apache 2.0 (BFL'nin FLUX.2 README'si) | https://github.com/black-forest-labs/flux2 |
| NSFW filtresi (ViT) | Apache 2.0 (sayfa etiketi) | https://huggingface.co/AdamCodd/vit-base-nsfw-detector |

Dikkat: FLUX.2 klein **9B** ve FLUX.2 dev ticari olmayan lisanslıdır, kullanılmayacak. FLUX.1 Kontext dev de öyle.
Satıştan önce lisanslar yeniden kontrol edilmeli.
