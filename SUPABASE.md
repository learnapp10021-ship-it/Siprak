# NRB di Supabase (tanpa mode demo)

Aplikasi memakai Supabase bila `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` terisi. Build produksi **tanpa** database
menampilkan galat konfigurasi, bukan mode demo (demo hanya jika `VITE_ALLOW_DEMO=1`).

## Langkah (sekali, dikerjakan di akun Supabase Anda)
1. **SQL Editor**: jalankan `supabase/setup.sql` (menambah kolom `_v`/`tx`/`at` bila belum ada, mengaktifkan RLS: hanya pengguna login yang boleh akses).
2. **Akun login**: di komputer Anda jalankan
   `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=sb_secret_... node scripts/create-auth-users.mjs`
   Skrip membuat akun `<id>@login.siprak.app` + PIN acak 6 digit untuk tiap baris `users` dan mencetaknya sekali. Secret key hanya untuk skrip ini, jangan di `.env` berawalan `VITE_`.
3. **Authentication > Providers > Email**: matikan *Confirm email* dan *Allow new users to sign up* (akun hanya dibuat admin).
4. Isi secret GitHub `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`, lalu jalankan workflow deploy.
5. Data awal: isi tabel `users` (id, n, dept, role, boss, hp) dan `master`; selain itu aplikasi membuat baris sendiri.

## Cara kerja dan batasnya
- Login: ID + PIN (Supabase Auth). Identitas pelaku diambil dari sesi login, bukan dari klien; hak akses per peran memakai `src/lib/perm.js` (sama dengan server Apps Script).
- Tulis: tiap perubahan dijaga "nilai lama masih sama" (tidak menimpa perubahan orang lain, otomatis diulang), rencana tulis dicatat di tabel `tx` (PENDING lalu OK), kirim ulang dengan tx sama tidak menggandakan data.
- Batas: tanpa transaksi database, putus koneksi di tengah rencana menunggu klien yang sama mengirim ulang. RLS saat ini memercayai semua pengguna login; penegakan peran di database butuh fungsi Postgres (RPC), langkah lanjutan yang disarankan.
- Cakupan skema yang diasumsikan: nama kolom sama dengan sheet lama (lihat `SCHEMA` di `backend/src/server.gs`) dan tiap tabel punya `seq` identity. Belum dites ke database asli (server saya tidak bisa menjangkau Supabase); uji dulu dengan beberapa akun sebelum dipakai massal.

## Unggah laporan QAD (kedatangan) dan laporan pengeluaran per SRL (serah terima)

Hak akses: hanya **Admin Warehouse** (menu Kedatangan dan Serah terima). Server juga menolak peran lain; tombol di klien hanyalah kemudahan.

**Prinsip:** seluruh logika pencocokan, pembagian jatah, anti-ganda, dan penentuan status ada di **server** (fungsi Postgres). Klien hanya membaca file, mengirim baris, dan menampilkan hasil. Klien tidak pernah menulis langsung ke tabel `kedatangan` / `serahterima` dari unggahan. Logika lengkapnya ada di dokumen "NRB: Logika Kedatangan dan Serah Terima dari Laporan QAD".

Alur (sama untuk keduanya): pilih file → klien membaca dan memetakan kolom → `rpc` dengan `p_dry=true` (pratinjau, tidak menyimpan) → ringkasan + tabel per baris → tombol **Simpan** memanggil `rpc` dengan `p_dry=false` → data aplikasi dimuat ulang. Maksimal 3000 baris per unggahan (file lebih besar harus dibagi). Balikan server: `{ ringkas, baris[{status, alasan, ...}], disimpan }`.

| | Kedatangan | Serah terima |
|---|---|---|
| Fungsi | `nrb_upload_kedatangan(p_rows, p_dry)` | `nrb_upload_serah(p_rows, p_dry)` |
| File | Laporan QAD "Receipt PO Transactions" (.xlsx, sheet `Data`) | Laporan pengeluaran per SRL (.xls) |
| Baris dikirim | `ref, item, qty, tgl, po, line, receiver, sj, supplier, uom, site, desc` | `srl, kode, tgl, qty, desc` |
| `ref` | `Receiver\|Purchase Order\|Line` | - |
| Dilewati klien | baris tanpa Item Number | baris judul grup, SUB TOTAL, GRAND TOTAL, judul berulang (SRL atau Kode kosong) |
| Tidak dikirim | harga, kurs, mata uang | harga, jumlah, dept, crew |

Aturan pembaca file (`src/lib/qad.js`): `item`, `srl`, dan `kode` selalu **string** (tidak jadi angka ilmiah, nol di depan dipertahankan); tanggal menjadi `YYYY-MM-DD` tanpa pengaruh zona waktu (nomor seri Excel, ISO, dd/mm/yyyy, dd-Mon-yy); sheet `Data` dipilih untuk kedatangan, untuk serah terima dipakai sheet pertama yang memuat judul kolom.

Status dari server:
- Kedatangan: `dicatat`, `sebagian`, `menunggu_validasi`, `kelebihan`, `bukan_nrb`, `sudah_diproses`, `berbeda_dari_tercatat`, `tidak_valid`.
- Serah terima: `dicatat`, `sebagian`, `menunggu_kedatangan`, `belum_divalidasi`, `tidak_ditemukan`, `sudah_diproses`, `lebih_kecil_dari_tercatat`, `tidak_valid`.

**Syarat data agar cocok:**
- **Kode di master item harus sama persis dengan Item Number di QAD.**
- **Nomor SRL harus sama dengan nomor SRL dari ERO.**
Bila tidak sama, baris tampil sebagai `bukan_nrb` / `tidak_ditemukan` dan tidak tercatat.

Login: layar masuk memuat daftar nama dari `rpc login_users()` (boleh anon; hanya `id, n, dept, role` user aktif), lalu pengguna memasukkan PIN.

## Form request (mengikuti sheet ORDER) dan item baru tanpa article number

**Jalankan dulu `supabase/migrasi-form-order.sql`** di Supabase > SQL Editor (sekali; aman diulang). Tanpa itu, request ditolak dengan pesan "Database belum diperbarui" supaya isian tidak hilang diam-diam.

## Menu Stock + waktu stock diperbarui

Menu **Stock** (User, Atasan, Admin Dept, Spv Warehouse) menampilkan item hasil impor master secara hanya-lihat, dengan banner "Stock diperbarui: tanggal, jam". Admin Warehouse melihat banner yang sama di Master item dan di dialog Impor (peringatan bila impor terakhir belum lewat 6 jam; batas diatur `STOK_BARU_MENIT` di `src/components/StokWaktu.jsx`).

**Jalankan `supabase/migrasi-stock-waktu.sql`** di SQL Editor (sekali; aman diulang). Ia menambah kolom `master.at`, yang diisi otomatis tiap Impor master item. Tanpa itu, impor master ditolak dengan pesan "Database belum diperbarui".

Kolom baru (semua `text default ''`, aditif; tabel `request` tidak berubah):

| Tabel | Kolom lama | Kolom baru |
|---|---|---|
| `item` | seq, id, req, kode, qty, datang, pakai, status, appr, kon, tahan, alasan, _v, tx | `tipe`, `urgent`, `spek`, `mesin`, `ket` |
| `master` | seq, k, n, sat, buf, kons, lead, _v, tx | `cls`, `spek` |
| `request` | seq, id, by, tgl, st, cat, at, _v, tx | (tidak ada) |

Daftar ini dikunci oleh tes `src/test/migrasi-kolom.test.js` (migrasi harus aditif dan cocok dengan `DEFAULT_COLS` di `src/lib/supa.js` serta field yang ditulis aksi).

Field per baris barang: Type (Local/Import), Prioritas (Urgent/Non Urgent), Barang atau Item baru, Spek/Type, Jumlah, Tanggal butuh (`datang`), Tanggal pakai, Pengguna/Mesin, Keterangan detail. Tanpa Type/Prioritas, server memakai Local / Non Urgent.

**Buffer / non buffer** tidak dipilih user: diambil dari master. Master menyimpan Class (`cls`) dan menurunkan `buf`/`kons` darinya: `BUFFER STOCK*` = buffer; `KONSINYASI` = buffer + konsinyasi; lainnya (NO-BUFFER STOCK, JASA, dst) = non buffer. Tanggal pakai wajib untuk non buffer.

**Item baru** (centang "Item baru"): user mengisi nama, spek, satuan. Server membuat baris master sementara `NEW-0001`, `NEW-0002`, dst (non buffer, lead 0). Nama + spek yang sama memakai kode sementara yang sama. Item ini bisa diajukan, disetujui, dan diproses seperti biasa; ditandai "Item baru" dan muncul di bagian **Belum ada article number** pada menu Master item.

**Isi article:** Admin Warehouse membuka item itu di Master item, mengisi article number, lalu simpan (aksi `isiArticle`). Semua request dan konsolidasi yang memakai kode sementara ikut berganti. Bila article sudah ada di master, item sementara digabung ke item itu.

Catatan: unggahan QAD mencocokkan Item Number QAD, jadi item `NEW-xxxx` baru bisa tercatat setelah article number diisi. Backend Apps Script lama tidak ikut memakai kolom baru (hanya jalur Supabase).

Impor master mengenali judul kolom laporan Stock_Sparepart (Part No, Description, UOM, Class, Lead Days); maksimal 3000 baris sekali impor.

### Memeriksa migrasi di database

Setelah menjalankan `supabase/migrasi-form-order.sql`:

```sql
select table_name, column_name from information_schema.columns
where table_schema='public' and ((table_name='item' and column_name in ('tipe','urgent','spek','mesin','ket'))
   or (table_name='master' and column_name in ('cls','spek'))) order by 1,2;   -- harus 7 baris
```

Uji langsung memakai adaptor aplikasi (dari komputer yang bisa menjangkau Supabase; tidak pernah menghapus data):

```
npx vite-node scripts/uji-live-form-order.mjs -- --id user --pin 123            # cek kolom (hanya baca)
npx vite-node scripts/uji-live-form-order.mjs -- --id user --pin 123 --tulis    # + request uji: Draft, Ajukan, Batal
npx vite-node scripts/uji-live-form-order.mjs -- --id user --pin 123 --wh-id <id> --wh-pin <pin>   # + dry-run unggah QAD
```

Fungsi server yang memindahkan atau menyalin baris `item`/`master` (mis. `arsip_ambil`, `arsip_final`) perlu dicek: bila memakai `select *` / `insert ... select *` ke tabel arsip, tabel arsipnya harus punya kolom yang sama. Periksa dengan:

```sql
select proname from pg_proc where pronamespace='public'::regnamespace
  and proname in ('arsip_ambil','arsip_hapus','arsip_final','nrb_untuk_kon','nrb_upload_kedatangan','nrb_upload_serah')
  and prosrc ~* '(select\s+\*|row_to_json|to_jsonb|jsonb_populate|%rowtype)';
```

### Status migrasi form request

Diterapkan ke project `zwmdmtsuqazjoerplnec` (6 Des 2026) dengan nama migrasi `form_order_kolom_item_master`: tujuh kolom baru (`item.tipe, urgent, spek, mesin, ket`; `master.cls, spek`), semuanya `text default ''`. Data lama dan baris `tx='CONTOH'` tidak berubah.

Pemeriksaan sebelum menerapkan:
- `nrb_load` dan `arsip_ambil` memakai `to_jsonb(x) - 'seq'`, dan `nrb_apply` membaca kolom dari `information_schema`, jadi kolom baru ikut otomatis. Tidak ada fungsi server yang diubah.
- `nrb_in_run` / `nrb_out_run` (unggah QAD) bekerja di `qad_in`, `qad_out`, dan `konsolidasi`, bukan `item`/`master`.
- Hak tabel `authenticated` mencakup kolom baru; kebijakan RLS `item`/`master`/`request` berlaku per baris, bukan per kolom.

Uji alur dijalankan sebagai `user`, `atasan`, dan `irvan` dalam satu transaksi yang dibatalkan (tanpa data tersisa): simpan Draft dengan kolom baru + item `NEW-xxxx`, ajukan, setujui, isi article (kunci master berganti, item ikut berganti, master sementara hilang), dan dry-run `nrb_upload_kedatangan` / `nrb_upload_serah`. Semua lulus. Login lewat aplikasi (PIN) dan jalur PostgREST dari browser belum diuji langsung.

## Polling ringan dan cache master

Klien tidak lagi mengunduh semua tabel tiap polling. Tabel `meta` (id=1) punya `ver` (naik tiap ada perubahan di tabel mana pun) dan `mver` (naik hanya saat `master` berubah); keduanya dinaikkan trigger `nrb_bump_*` / `nrb_mver_*`.

- Tiap polling hanya membaca satu baris `meta` (sekitar 30 byte). `ver` sama dengan yang terakhir dimuat: tidak ada unduhan (`{ ok: true, same: true }`).
- `ver` berubah: semua tabel kecuali `master` dimuat ulang. `master` hanya diunduh bila `mver` berubah.
- Baris `master` disimpan di perangkat (IndexedDB, cadangan localStorage untuk data kecil) berkunci `mver` (`src/lib/masterCache.js`). Cache kosong, rusak, bentuk atau kolom tidak cocok, atau lebih dari 12 jam dianggap tidak ada, lalu klien mengunduh penuh. Cache hanya mempercepat; sumber kebenaran tetap database.
- Setelah klien sendiri menulis, snapshot yang dikembalikan `write` sudah terbaru, jadi polling berikutnya tidak mengunduh apa pun.
- Database lama tanpa tabel `meta` tetap jalan dengan mode lama (unduh penuh + hash).

Mengukur unduhan per polling dengan data sebesar produksi: `npx vite-node scripts/ukur-polling.mjs`.

## Menu Monitoring (impor laporan Pra RO oleh Admin Dept)

Menu **Monitoring** (dilihat **semua peran**, hanya-lihat; yang mengimpor hanya **Admin Dept**) menampilkan progres Pra RO dari laporan **Report Pra RO** (ekspor sistem ERO/EAM, .xls/.xlsx/.csv). Admin Dept memilih file lewat tombol **Impor laporan Pra RO**; daftar dikelompokkan per No. Pra RO dengan ringkasan Progress, filter (progress, Departemen RO, Source, pencarian), penanda "Lewat tgl butuh", dan rantai persetujuan per barang.

**Jalankan `supabase/migrasi-monitoring.sql`** di SQL Editor (sekali; aman diulang). Ia membuat tabel `monitor` dan fungsi `nrb_monitor_import`, `nrb_peran`, `nrb_dept_pengguna`. Tanpa itu, impor ditolak dengan pesan "Database belum diperbarui".

Hak akses ditegakkan di **database**, bukan hanya di tombol aplikasi:
- Tulis hanya lewat `nrb_monitor_import(p_rows, p_batch, p_last, p_replace)`; fungsi ini menolak selain `Admin Dept`. Klien tidak punya izin insert/update/delete langsung ke tabel `monitor`.
- Baca: kebijakan RLS mengizinkan semua pengguna login yang aktif (`nrb_peran() is not null`); pengguna nonaktif atau akun tanpa baris `users` ditolak. Peran dicari dari akun login (`<id>@login.siprak.app` -> `users.id` -> `users.role`; pengguna nonaktif ditolak).

Perilaku impor:
- Satu baris = satu baris barang. Kunci = `No. Pra RO | Kode Item | Nama Item` (kembar di satu file diberi `#2`, `#3`), jadi impor ulang memperbarui baris yang sama.
- Centang **Ganti data impor sebelumnya** (bawaan aktif): setelah semua bagian terkirim, baris hasil impor dept yang sama yang tidak ada di file terbaru dihapus (laporan Pra RO adalah potret penuh). Data dept lain tidak tersentuh. Bila impor berhenti di tengah, tidak ada yang dihapus.
- Maksimal 3000 baris per kiriman; file lebih besar dikirim bertahap dengan penanda `batch` yang sama.
- Kolom yang disimpan: Source, No. Pra RO, No. RO, Type, Departemen RO, Department SO, Progress, Urgent/Non, Pemohon, Tgl. Butuh, Tgl. Akhir, Qty, UM, Kode, Nama, Spek, Ket. Detail, User Request + Tgl. Buat, rantai persetujuan (SH, DH, Div, Chief, Admin Pooling, Pooling, SH Purch, Pricing, Buyer), dan penghitung RO EAM. Kolom harga/biaya (Unit Cost, Diskon, Purc Acct, Cost Center, dst) tidak disimpan.
- Pembaca file ada di `src/lib/monitor.js` (judul dua baris bergrup dikenali; "Tgl. Approve SH" yang muncul di dua grup dibedakan lewat grupnya). Tes: `src/test/monitor.test.jsx` (termasuk kecocokan kolom dengan migrasi SQL).

Belum diuji ke database Supabase asli (server pengembang tidak menjangkaunya): setelah menjalankan migrasi, uji impor dengan satu akun Admin Dept dan satu akun peran lain (harus ditolak).

## Notifikasi WhatsApp (Fonnte) saat kedatangan diimpor

Saat Admin Warehouse menekan **Simpan** pada unggahan kedatangan QAD, **atau mencatat kedatangan manual** (tombol *Catat datang* per barang dan *Semua datang sesuai jumlah* per SRL), aplikasi meminta server mengirim WhatsApp ke **Admin Dept** di tiap departemen: satu pesan per departemen berisi barang yang baru datang (maks. 15 baris, sisanya "dan N item lainnya"). Departemen ditentukan dari konsolidasi barang itu (`konsolidasi.dept`); penerima adalah semua Admin Dept **aktif** di departemen itu yang nomor WA-nya terisi (`users.hp`, diisi lewat menu Pengguna).

**Jalankan `supabase/migrasi-wa-fonnte.sql`** di SQL Editor (sekali; aman diulang). Ia membuat tabel `wa_cfg` (token + pengaturan) dan `wa_log`, serta fungsi `nrb_wa_*`. Perlu ekstensi **pg_net** (Database > Extensions; biasanya sudah aktif). Sebelum migrasi dijalankan, unggahan kedatangan tetap normal tanpa notifikasi.

**Cara mengatur (Admin Warehouse):** menu **Pengguna** > kartu **Notifikasi WhatsApp (Fonnte)**:
1. Di akun Fonnte, hubungkan nomor pengirim (Device, status Connected) dan salin **Token** device itu.
2. Tempel token, centang **Kirim notifikasi saat kedatangan diimpor**, tekan **Simpan**.
3. Isi nomor, tekan **Kirim pesan uji**. Hasil balasan Fonnte tampil di kartu (berhasil atau alasan penolakan).
Kartu itu juga menampilkan daftar Admin Dept dan siapa yang belum punya nomor WA (tombol **Isi nomor WA** langsung membuka form pengguna), riwayat pengiriman, dan isi pesan yang bisa diubah (`{dept}`, `{tanggal}`, `{daftar}`, `{jumlah}`).

Keamanan dan perilaku:
- Token disimpan di tabel `wa_cfg` yang **tidak bisa diakses klien** (RLS aktif tanpa kebijakan, izin dicabut). Pengiriman dilakukan dari database lewat `pg_net`, jadi token tidak pernah sampai ke browser. Token tidak dikembalikan ke klien; hanya 4 karakter terakhir ditampilkan.
- Semua fungsi pengaturan (`nrb_wa_get/set/test/hasil/log/kedatangan`) menolak selain peran `Admin Warehouse` (dicek di database).
- Penanda `wa_cfg.last_seq` mencatat baris kedatangan terakhir yang sudah diproses: memanggil ulang tidak mengirim dobel. Saat notifikasi **baru diaktifkan**, kedatangan yang sudah ada tidak dikirim ulang; kedatangan yang masuk saat notifikasi nonaktif juga tidak dikirim belakangan.
- Bila semua pengiriman gagal (mis. pg_net mati), penanda tidak maju dan akan dicoba lagi pada unggahan berikutnya. Departemen tanpa Admin Dept ber-nomor dicatat di riwayat dan diberitahukan lewat toast.
- Kegagalan notifikasi tidak membatalkan unggahan kedatangan (data sudah tersimpan lebih dulu).
- Pengiriman bersifat asinkron: "terkirim" berarti **Fonnte menerima pesan**; pengiriman akhir ke WhatsApp tergantung status device Fonnte.
- Pesan dikirim setelah unggahan kedatangan disimpan di aplikasi **dan** setelah pencatatan kedatangan manual berhasil. Pencatatan yang ditolak (mis. melebihi sisa) tidak memicu apa pun. Server hanya mengirim baris kedatangan yang belum pernah diberitahukan, jadi memanggilnya berkali-kali tidak membuat pesan ganda. Catatan: mencatat barang satu per satu berarti satu pesan per pencatatan; untuk banyak barang sekaligus pakai *Semua datang sesuai jumlah* (satu pesan per departemen). Pencatatan yang dilakukan lewat jalur lain (mis. langsung ke database) tidak memicu pesan; barisnya ikut terkirim pada pemicu berikutnya.
- Fungsi SQL diuji pada PostgreSQL 16 lokal (tiruan `auth.jwt()` dan `pg_net`); pengiriman ke Fonnte sungguhan belum diuji. Gunakan **Kirim pesan uji** setelah mengisi token.

## Penyimpanan database dan backup

Menu **Penyimpanan** (Admin Warehouse dan Admin Dept) menampilkan sisa ruang database (paket Free: 500 MB), ukuran per tabel (termasuk schema arsip/backup), dan tombol backup. Admin juga melihat **banner kuning** saat terpakai ≥ 70% dan **banner merah** saat ≥ 90%.

**Jalankan `supabase/migrasi-penyimpanan.sql`** di SQL Editor (sekali; aman diulang). Tanpa itu halaman menampilkan "Database belum diperbarui". Batas paket ada di fungsi `nrb_db_limit_bytes()` (ubah angkanya bila pindah ke Pro).

Backup:
- **Snapshot di database** (`backup.run`): tiap hari 03:00 WIB lewat pg_cron (aktifkan ekstensi `pg_cron` di Database > Extensions, lalu jalankan ulang berkas), atau tombol **Snapshot sekarang**. Isi: users, request, item, konsolidasi, srl, kedatangan, serahterima, pengingat (master tidak ikut: bisa diimpor ulang). Disimpan 7 hari, maksimal 14 snapshot. Dilewati bila database ≥ 95% penuh. Schema `backup` tertutup untuk klien dan API.
- **Unduh backup (Excel)**: satu sheet per tabel (termasuk master dan monitor). Ini salinan di luar Supabase. Saat penyimpanan **merah**, file ini diunduh otomatis di perangkat admin yang membuka aplikasi (paling sering sekali per 24 jam per perangkat).
- Snapshot memakai ruang database yang sama; jangan mengandalkannya saja.

Memulihkan satu tabel dari snapshot (jalankan manual di SQL Editor, setelah memeriksa isinya):

```sql
select at, tbl, n from backup.snap order by at desc, tbl;                       -- pilih snapshot
select data from backup.snap where tbl = 'item' order by at desc limit 1;        -- lihat isinya
-- contoh pulihkan baris yang terhapus (tabel item), tanpa menimpa baris yang masih ada:
insert into public.item
select x.* from backup.snap s, jsonb_populate_recordset(null::public.item, s.data) x
where s.tbl = 'item' and s.at = (select max(at) from backup.snap where tbl = 'item')
on conflict do nothing;
```

Diuji di PostgreSQL 16 lokal: hak akses (User biasa dan klien langsung ditolak), snapshot, jeda 1 jam, pemangkasan 7 hari / 14 snapshot, dan berhenti saat penuh. Belum diuji ke Supabase asli; pg_cron tidak tersedia di lingkungan uji.

Catatan: database produksi sudah punya fungsi `arsip_ambil`, `arsip_hapus`, `arsip_final` dan tabel arsip yang definisinya tidak ada di repo ini. Pemindahan data lama ke spreadsheet belum dibuat; perlu dilihat dulu apa yang dilakukan fungsi-fungsi itu.

## Monitoring: trace selisih laporan Pra RO dengan sistem

Kunci pencocokan: **No. Pra RO = No. SRL**, lalu kode barang (barang tanpa kode dicocokkan lewat nama item baru).

- Daftar Monitoring hanya menampilkan Pra RO yang punya request di sistem.
- Admin Dept melihat panel **Perlu tindakan**:

| Selisih | Tindak lanjut |
|---|---|
| Barang/jumlah ada di laporan, tidak di sistem | **Catat barang**: pilih pemohon + alasan. Langsung masuk SRL tanpa approval, catatan request diawali `Susulan Pra RO` |
| No. Pra RO tanpa SRL di sistem | Isi alasan |
| Barang di sistem (belum datang semua) tidak ada di laporan | Isi alasan |
| Jumlah sistem lebih besar dari laporan | Isi alasan (diminta lagi bila angkanya berubah) |

Selisih yang belum selesai hanya diberi peringatan; impor tetap bisa dilakukan.

Cakupan: SRL departemen Admin Dept yang melihat; "Pra RO tanpa SRL" hanya baris yang diimpor departemen itu. Laporan yang belum memuat suatu SRL tidak menghasilkan selisih untuk SRL itu.

**Jalankan `supabase/migrasi-monitoring-alasan.sql`** di SQL Editor (sekali; aman diulang). Alasan disimpan di `monitor_alasan` (riwayat di `monitor_alasan_log`), terpisah dari hasil impor. Tulis hanya lewat `nrb_monitor_alasan` (Admin Dept); baca juga hanya Admin Dept. Diuji di PostgreSQL 16 lokal, belum di Supabase asli. Tanpa migrasi ini, daftar Monitoring dan tombol **Catat barang** tetap jalan, hanya **Isi alasan** yang menampilkan "Database belum diperbarui".

## QA relasi database, skala, dan keberlanjutan

Laporan, angka, dan rencana bertahap: `docs/QA-relasi-database.md`. Berkas SQL: `supabase/qa-relasi.sql` (cek integritas, hanya baca), `supabase/ekspor-skema.sql` (ekspor struktur produksi ke repo),
`supabase/usulan-indeks.sql` (usulan tahap 1), `supabase/usulan-relasi-deferred.sql` (rancangan tahap 3, belum dipakai). Uji: `npm run qa:db`.

### Padanan penuh aturan rules.gs: `supabase/qa-relasi-aturan.sql`

Melengkapi `qa-relasi.sql` di atas. `qa-relasi.sql` kuat di sisi operasional dan struktur (indeks, FK, RLS, ukuran, kunci ganda, tx tertunda, nama lama), tetapi hanya memuat sebagian aturan `rules.gs`. `qa-relasi-aturan.sql` memuat **seluruh** aturan `rules.gs` (`REL` dan `vLinks_`). Pada data uji yang sama dengan enam kerusakan khusus (atasan = diri sendiri, pemohon request kosong, kedatangan sebelum SRL divalidasi, serah terima untuk barang yang belum di ERO, flag master bukan 0/1, nama pengguna kosong), `qa-relasi.sql` melaporkan 0 temuan dan `qa-relasi-aturan.sql` menangkap keenamnya. Jalankan keduanya.

**Cara pakai:** jalankan di SQL Editor (baca saja). **0 baris = bersih.** Tiap baris hasil = satu aturan yang dilanggar (`ERROR` atau `PERINGATAN`), jumlah baris, dan contoh kunci (maks. 5). Cakupan: kolom wajib/format/enum, 16 relasi antartabel, status barang vs tahap SRL, dept SRL vs konsolidasi, datang + ditutup <= total request, serah terima <= qty dan <= yang sudah datang, serta nomor SRL ganda setelah dirapikan.

**Bukti setara dengan rule engine:** `backend/test/qa-relasi-sql.mjs` memuat data seed yang sama ke PostgreSQL, menyuntikkan 1-3 kerusakan acak per percobaan (kosong, relasi putus, enum/tanggal/angka salah, baris dihapus, status tak konsisten, kedatangan/serah terima berlebih, atasan salah, dll.), lalu membandingkan baris yang ditandai `rules.gs` dan SQL ini. Hasil: seed bersih = 0 baris di keduanya; 1.300 data rusak acak (beberapa seed) menandai baris yang sama persis. Menjalankan ulang (butuh PostgreSQL dan psql lokal):

```
PGHOST=/tmp/pgs PGPORT=55432 PGUSER=postgres PGDATABASE=qa npx vite-node backend/test/qa-relasi-sql.mjs 300 1
```

Fuzz backend (`SEEDS=1,...,20 OPS=800 node backend/test/fuzz.mjs`) kini juga menjalankan aksi `susulan` (Catat barang susulan Pra RO): 16.000 operasi acak lulus tanpa pelanggaran. Pemeriksa penolakan di fuzz diperbaiki: penolakan boleh mengubah data hanya bila memulihkan transaksi yang ditinggalkan sebelumnya, dan semua tx menggantung harus sudah pulih sesudahnya.

**Yang tidak dapat dibuktikan dari repo:** isi tabel produksi, dan apakah fungsi `nrb_apply` di database menolak data yang melanggar aturan (definisinya tidak ada di repo). Hasil kedua SQL pada data nyata perlu dijalankan dan dibaca langsung.

## Migrasi 29 Des 2026 untuk database yang sudah berjalan

| Berkas | Guna | Kapan |
|---|---|---|
| `supabase/migrasi-akun-pin.sql` | Tambah pengguna dan ganti PIN langsung dari aplikasi | Segera; tidak mengubah data atau akun yang ada |
| `supabase/migrasi-kunci-akses.sql` | Hak akses per peran ditegakkan di database | Setelah backup, di luar jam sibuk |

Database plant baru (`supabase/pasang-plant-baru.sql`) sudah memuat keduanya.
