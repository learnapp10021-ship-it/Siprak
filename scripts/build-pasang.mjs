// Menggabungkan SQL di folder supabase/ menjadi berkas siap tempel:
//   pasang-plant-baru.sql   satu plant di project Supabase baru yang kosong
//   pasang-3-plant.sql      plant tambahan (Ngoro, Gresik) di dalam database yang sudah berjalan
//   npm run build:pasang    tulis ulang;  npm run check:pasang  gagal bila belum diperbarui
import { readFileSync, writeFileSync } from 'node:fs'
const F = ['bagian/01-inti.sql', 'migrasi-monitoring.sql', 'migrasi-monitoring-dok.sql', 'migrasi-monitoring-alasan.sql', 'migrasi-penyimpanan.sql',
  'migrasi-wa-fonnte.sql', 'migrasi-impor-master-cepat.sql', 'migrasi-akun-pin.sql', 'migrasi-kunci-akses.sql', 'bagian/99-admin.sql']
const url = f => new URL('../supabase/' + f, import.meta.url)
const baca = f => readFileSync(url(f), 'utf8').trimEnd()
const bagian = f => `\n-- >>>>> ${f}\n${baca(f)}\n`

const kepala = `-- PASANG PLANT BARU: NRB (Nota Request Barang)
-- Tempel SELURUH isi berkas ini di Supabase > SQL Editor pada project BARU yang masih kosong, lalu tekan Run. Aman diulang.
-- Panduan lengkap: PASANG-PLANT-BARU.md
-- Berkas ini dibuat otomatis (npm run build:pasang). Jangan diedit langsung; ubah sumbernya di folder supabase/.
`

// Ubah skema satu plant (public) menjadi templat untuk schema mana pun. __PLANT__ diganti kode plant saat dipasang.
export function templat(sql) {
  const ganti = [
    [/lower\(split_part\(coalesce\(auth\.jwt\(\) ->> 'email', ''\), '@', 1\)\)/g, 'public.nrb_nama_akun()'],
    [/lower\(split_part\(auth\.jwt\(\) ->> 'email', '@', 1\)\)/g, 'public.nrb_nama_akun()'],
    [/lower\(btrim\(p_id\)\) \|\| '@login/g, "'__PLANT__.' || lower(btrim(p_id)) || '@login"],
    [/'nrb-backup-harian'/g, "'nrb-backup-harian-__PLANT__'"],
    [/schemaname = 'public'/g, "schemaname = '__PLANT__'"],
    [/when s = 'public'/g, "when s = '__PLANT__'"],
    [/search_path = public\b/g, 'search_path = __PLANT__'],
    [/(search_path = __PLANT__, )backup\b/g, '$1backup___PLANT__'],
    [/schema (if not exists )?backup\b/g, 'schema $1backup___PLANT__'],
    [/\bbackup\.(snap|run)\b/g, 'backup___PLANT__.$1'],
    [/\bpublic\./g, '__PLANT__.'],
  ]
  let s = sql.split('\n').filter(b => !/^\s*--/.test(b) && b.trim()).join('\n')
  for (const [a, b] of ganti) s = s.replace(a, b)
  const sisa = s.match(/split_part\([^\n]*jwt[^\n]*|'public'|\bbackup\.\w+/g)
  if (sisa) throw new Error('Masih menunjuk plant asal: ' + sisa.join(' ; '))
  return s
}
const NAMA_AKUN = `create or replace function __PLANT__.nrb_nama_akun() returns text
language sql stable set search_path = '' as $$
  select case when starts_with(e, '__PLANT__.') then substr(e, length('__PLANT__.') + 1) else '' end from (select lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 1)) as e) x
$$;
revoke all on function __PLANT__.nrb_nama_akun() from public, anon;
grant execute on function __PLANT__.nrb_nama_akun() to authenticated;
`
const multi = `-- PASANG 3 PLANT: Lemah Abang (sudah berjalan) + Ngoro + Gresik dalam satu database
-- Tempel SELURUH isi berkas ini di Supabase > SQL Editor pada project SIPRAK, lalu tekan Run. Aman diulang. Panduan: MULTI-PLANT.md
-- Semua berjalan sebagai satu kesatuan: bila ada satu bagian yang gagal, tidak ada yang berubah.
-- Berkas ini sudah memuat migrasi-akun-pin.sql dan migrasi-kunci-akses.sql, jadi keduanya tidak perlu dijalankan terpisah.
-- Dibuat otomatis (npm run build:pasang). Jangan diedit langsung.
begin;
` + bagian('migrasi-akun-pin.sql') + bagian('migrasi-kunci-akses.sql') +
  bagian('bagian/50-multi-plant.sql').replace('--@@ISI@@', () => NAMA_AKUN + F.map(f => templat(baca(f))).join('\n')).replace('\n-- 7) Hasil', '\ncommit;\n\n-- 7) Hasil')

const hasil = { 'pasang-plant-baru.sql': kepala + F.map(bagian).join(''), 'pasang-3-plant.sql': multi }
for (const [f, isi] of Object.entries(hasil)) {
  if (process.argv.includes('--check')) {
    let lama = ''
    try { lama = readFileSync(url(f), 'utf8') } catch { /* belum ada */ }
    if (lama !== isi) { console.error(`supabase/${f} belum diperbarui. Jalankan: npm run build:pasang`); process.exit(1) }
    console.log(`supabase/${f} sudah terbaru.`)
  } else { writeFileSync(url(f), isi); console.log(`Tulis supabase/${f} (${isi.split('\n').length} baris)`) }
}
