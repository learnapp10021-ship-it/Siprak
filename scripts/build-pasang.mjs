// Menggabungkan seluruh SQL menjadi SATU berkas pemasangan untuk plant baru: supabase/pasang-plant-baru.sql
//   npm run build:pasang        tulis ulang berkas
//   npm run check:pasang        gagal bila berkas belum diperbarui
import { readFileSync, writeFileSync } from 'node:fs'
const F = ['bagian/01-inti.sql', 'migrasi-monitoring.sql', 'migrasi-monitoring-dok.sql', 'migrasi-monitoring-alasan.sql', 'migrasi-penyimpanan.sql',
  'migrasi-wa-fonnte.sql', 'migrasi-impor-master-cepat.sql', 'migrasi-akun-pin.sql', 'migrasi-kunci-akses.sql', 'bagian/99-admin.sql']
const OUT = new URL('../supabase/pasang-plant-baru.sql', import.meta.url)
const kepala = `-- PASANG PLANT BARU: NRB (Nota Request Barang)
-- Tempel SELURUH isi berkas ini di Supabase > SQL Editor pada project BARU yang masih kosong, lalu tekan Run. Aman diulang.
-- Panduan lengkap: PASANG-PLANT-BARU.md
-- Berkas ini dibuat otomatis (npm run build:pasang). Jangan diedit langsung; ubah sumbernya di folder supabase/.
`
const isi = kepala + F.map(f => `\n-- >>>>> ${f}\n` + readFileSync(new URL('../supabase/' + f, import.meta.url), 'utf8').trimEnd() + '\n').join('')
if (process.argv.includes('--check')) {
  let lama = ''
  try { lama = readFileSync(OUT, 'utf8') } catch { /* belum ada */ }
  if (lama !== isi) { console.error('supabase/pasang-plant-baru.sql belum diperbarui. Jalankan: npm run build:pasang'); process.exit(1) }
  console.log('supabase/pasang-plant-baru.sql sudah terbaru.')
} else { writeFileSync(OUT, isi); console.log(`Tulis supabase/pasang-plant-baru.sql (${isi.split('\n').length} baris)`) }
