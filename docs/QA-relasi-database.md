# QA relasi database NRB: skala dan keberlanjutan

Tanggal: 15 Des 2026. Cakupan: jalur Supabase (produksi). Database produksi **tidak dapat diakses** dari lingkungan pengembang, jadi temuan
berasal dari kode repo, replika Postgres (PGlite) yang dibangun dari skema yang diasumsikan aplikasi (`DEFAULT_COLS` di `src/lib/supa.js`),
dan data sintetis. Hal yang bergantung pada kondisi produksi ditandai **belum terverifikasi**; skrip untuk memverifikasinya sudah disiapkan.

## Ringkasan

1. **Relasi hanya dijaga aplikasi, bukan database.** Repo tidak memuat satu pun FOREIGN KEY, CHECK, atau definisi tabel inti. Penulisan dilakukan browser per tabel,
   sehingga data yang tidak konsisten bisa masuk (putus koneksi di tengah aksi, klien lama, edit manual). Validasi server (`rules.gs`) hanya ada di jalur Apps Script lama.
2. **Skema tidak bisa dibangun ulang dari repo.** Tabel inti dan fungsi produksi (`nrb_load`, `nrb_apply`, `nrb_upload_*`, `arsip_*`, `login_users`) hanya ada di database.
3. **Titik tersempit skala adalah unduhan data, bukan penyimpanan.** Tiap perubahan membuat semua klien mengunduh ulang semua tabel (kecuali master). Pada 3 tahun data itu 25 MB (1,9 MB gzip) per unduhan.
4. **Indeks tidak tertulis di repo.** Pada replika 1 tahun, indeks mempercepat update per id 7x dan pencarian anak 6x; selisihnya tumbuh linear dengan data.
5. Yang sudah sehat: penjaga versi `_v` (tidak menimpa perubahan orang lain), log transaksi `tx` yang idempoten, cache master, selector ber-indeks untuk render, sinkron ringan lewat `meta.ver`.

## Temuan

| # | Tingkat | Temuan | Bukti | Usulan |
|---|---|---|---|---|
| F1 | Tinggi | Tidak ada FK/CHECK; relasi dan status bebas diisi | `grep references/check` di `supabase/*.sql`: 0 FK; `qa-relasi.sql` mendeteksi 17 dari 17 jenis kerusakan yang disisipkan | Tahap 2 dan 3 |
| F2 | Tinggi | Pengguna login mana pun boleh menulis/menghapus tabel inti (RLS `using (true)`); peran ditegakkan di browser | `supabase/setup.sql` bagian 2; `SUPABASE.md` mengakuinya | Tahap 3 (tulis lewat RPC) |
| F3 | Tinggi | Struktur produksi tidak ada di repo (tidak bisa buat staging, tes, atau pulihkan) | tabel inti hanya `alter table ... add column` | Tahap 0: `ekspor-skema.sql` |
| F4 | Tinggi | **Belum terverifikasi:** indeks unik pada id. Penulisan baris baru mengandalkan galat unik database untuk mendeteksi id kembar (`applyIns` di `supa.js`); id dibuat klien (`nextId` = maks + 1). Tanpa indeks unik, dua admin bisa membuat id yang sama tanpa galat | `supa.js` baris 392-402; uji cek K01-K08 | Tahap 0 (cek S01) lalu Tahap 1 |
| F5 | Sedang | Semua kolom bertipe teks: qty, tanggal, status; pengurutan, rentang tanggal, dan agregasi harus lewat cast | `DEFAULT_COLS`; cek E05/E06 | Tahap 4 (kolom turunan) |
| F6 | Sedang | Kolom pengguna berisi nama (format lama) bisa tersisa di data produksi lama | cek N01; `migrate()` ada di backend, tidak ada padanan untuk Supabase | Tahap 2 |
| F7 | Sedang | Penulisan satu aksi tidak atomik (item, lalu konsolidasi, lalu SRL); putus di tengah meninggalkan data setengah jadi sampai klien yang sama mengirim ulang | `SUPABASE.md` "Batas"; cek R05, L01, T01 mendeteksinya | Tahap 3 (satu transaksi) |
| F8 | Sedang | Unduhan penuh tiap perubahan (lihat angka di bawah) | `scripts/qa-skala.mjs` | Tahap 4 (sinkron delta) |
| F9 | Rendah | Aksi memakai pencarian linear atas seluruh data di browser: `simpanSrl` 0,36 s (1 th) -> 2,0 s (5 th) | `scripts/qa-skala.mjs` | Tahap 4 |

## Angka skala (asumsi 6.000 request/tahun, 1,95 barang per request)

Klien (Node, data beku seperti state React):

| Data | Baris | JSON (gzip) | Parse | Render sim. | Aksi `datangAll` | Aksi `simpanSrl` |
|---|---|---|---|---|---|---|
| 1 tahun | 52.756 | 8,4 MB (0,7) | 96 ms | 40 ms | 182 ms | 363 ms |
| 3 tahun | 151.537 | 25,2 MB (1,9) | 126 ms | 50 ms | 316 ms | 994 ms |
| 5 tahun | 250.297 | 42,1 MB (3,1) | 245 ms | 71 ms | 564 ms | 1.972 ms |

Database (replika 1 tahun, PGlite WASM, lebih lambat dari Postgres sungguhan; baca sebagai perbandingan):

| | Tanpa indeks | Dengan indeks |
|---|---|---|
| Update per id + `_v` | 2,1 ms | 0,3 ms |
| Cari anak per konsolidasi (item / kedatangan) | 1,8 / 0,9 ms | 0,3 / 0,3 ms |
| Audit relasi penuh (`qa-relasi.sql`) | 35 s | 21 s |
| Ukuran | 6,3 MB | 10,3 MB |

Penyimpanan bukan kendala (sekitar 10 MB per tahun dengan indeks; paket Free 500 MB cukup puluhan tahun). **Unduhan adalah kendalanya.**
Perkiraan egress per bulan bila tiap perubahan memicu satu unduhan di tiap klien aktif (`pengguna x perubahan/jam x 8 jam x 22 hari x ukuran gzip`):

| Skenario | 1 tahun (0,7 MB) | 3 tahun (1,9 MB) | 5 tahun (3,1 MB) | Aktif 3 bulan saja (~0,18 MB) |
|---|---|---|---|---|
| Kecil: 10 pengguna, 30 perubahan/jam | 36 GB | 98 GB | 160 GB | 9 GB |
| Sedang: 30 pengguna, 100 perubahan/jam | 361 GB | 980 GB | 1,6 TB | 90 GB |

Ini batas atas kasar (polling 15 detik membatasi satu unduhan per klien per 15 detik). Bandingkan dengan kuota egress paket Supabase Anda (halaman Usage). Arsip rutin menurunkan angkanya 4 sampai 20 kali,
tetapi yang menghilangkan masalahnya adalah sinkron delta (Tahap 4).

## Rencana bertahap (urut risiko terendah)

**Tahap 0, hari ini, hanya baca**
- Jalankan `supabase/qa-relasi.sql` di SQL Editor dan kirim hasilnya. Cek `S01`/`S02` menjawab F4: apakah id sudah unik dan relasi sudah berindeks.
- Jalankan `supabase/ekspor-skema.sql`, simpan hasilnya sebagai `supabase/skema-produksi.sql` di repo (menutup F3).

**Tahap 1: indeks** (`supabase/usulan-indeks.sql`, diuji pada replika, idempoten). Syarat: cek K01-K08 bernilai 0. Tidak mengubah data atau perilaku aplikasi. Rollback: `drop index`.

**Tahap 2: bereskan data** yang ditandai KRITIS oleh `qa-relasi.sql` (nama di kolom pengguna, yatim, status tidak konsisten). Jadwalkan `qa-relasi.sql` mingguan, atau setiap sebelum deploy yang menyentuh skema.

**Tahap 3: penjaga di database** (perlu keputusan dan tinjauan fungsi produksi dari `skema-produksi.sql`)
- Satu fungsi RPC `nrb_apply` yang menerapkan seluruh perubahan sebuah aksi dalam **satu transaksi** (menutup F7).
- Penjaga relasi deferred (`supabase/usulan-relasi-deferred.sql`, rancangan teruji): diperiksa saat commit sehingga urutan tulis tidak masalah.
  Memasangnya sekarang menolak penulisan yang sah karena klien menulis per perintah (diuji di `qa-db.mjs` bagian 6).
- `CHECK ... NOT VALID` untuk daftar status dan format angka/tanggal, **setelah** memastikan fungsi produksi (`nrb_upload_*`, `arsip_*`) tidak menulis nilai di luar daftar.
- Cabut izin tulis langsung ke tabel inti dan tegakkan peran di RPC (menutup F2).

**Tahap 4: skala**
- Sinkron delta: tambah kolom `chg` (bigint dari sequence, diisi trigger) dan klien hanya meminta baris dengan `chg` lebih besar dari yang terakhir dimuat; hapus lewat tabel nisan atau Supabase Realtime.
- Kebijakan retensi: fitur Backup dan Arsip dipakai rutin, data aktif di aplikasi dibatasi 3 sampai 6 bulan.
- Kolom bertipe asli (`numeric`, `date`) lewat kolom turunan atau view, tanpa mengubah kolom teks yang dipakai klien (pola expand/contract).
- Aksi di browser: ganti pencarian linear dengan peta indeks (seperti `makeSel(db, { cache: true })`) atau pindahkan aksi berat ke RPC.

## Menjalankan ulang

```
npm run qa:db       # uji qa-relasi.sql, usulan indeks, rancangan penjaga relasi, dan ekspor skema pada replika (34 pemeriksaan)
npm run qa:skala    # ukuran, waktu klien 1/3/5 tahun   (--req 12000, --tahun 1,3 untuk skenario lain)
node scripts/qa-skala.mjs --tahun 1 --pg 1   # + query Postgres dengan dan tanpa indeks
```

## Batasan

- Angka skala memakai asumsi volume yang ada di `scripts/lib/data-skala.mjs`; ganti dengan volume nyata (jumlah request per bulan) agar tepat.
- PGlite adalah Postgres WASM: perilaku SQL sama, kecepatan absolut tidak. Latensi jaringan ke Supabase tidak diukur.
- Hak akses (RLS) dan fungsi produksi tidak diuji; hanya dibaca dari dokumentasi dan kode klien.
