// Plant yang sedang dipakai di perangkat ini. Kode plant = nama schema di database; 'public' = plant asal.
// Dibaca sekali saat aplikasi dibuka. Ganti plant (hanya dari layar login) memuat ulang halaman, sehingga tidak ada data plant lain yang tersisa di memori.
const KEY = 'nrb.plant'
export const ASAL = 'public'
const sah = p => p && typeof p.kode === 'string' && /^[a-z][a-z0-9]{2,19}$/.test(p.kode)
const baca = () => {
  try { const p = JSON.parse(localStorage.getItem(KEY)); return sah(p) ? { kode: p.kode, nama: String(p.nama || '') } : null } catch { return null }
}
const kini = baca()
export const KODE = kini ? kini.kode : ASAL
export const NAMA = kini ? kini.nama : ''
export const simpanPlant = p => { try { localStorage.setItem(KEY, JSON.stringify({ kode: p.kode, nama: p.nama })) } catch { /* penyimpanan dinonaktifkan */ } }
export const gantiPlant = p => { simpanPlant(p); location.reload() }
// Kunci penyimpanan lokal per plant. Plant asal memakai nama lama supaya pengguna yang sudah masuk tidak terlempar keluar.
export const kunci = (k, kode = KODE) => (kode === ASAL ? k : k + '@' + kode)
// Daftar plant terakhir, supaya pilihan langsung tampil tanpa menggeser isi layar login.
export const daftarPlant = {
  baca: () => { try { const a = JSON.parse(localStorage.getItem(KEY + 's')); return Array.isArray(a) ? a.filter(p => p && p.kode && p.nama) : [] } catch { return [] } },
  simpan: a => { try { localStorage.setItem(KEY + 's', JSON.stringify(a)) } catch { /* abaikan */ } },
}
