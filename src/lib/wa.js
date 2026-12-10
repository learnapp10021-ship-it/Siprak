// Notifikasi WhatsApp (Fonnte): helper tampilan. Pengiriman dan token ada di server (supabase/migrasi-wa-fonnte.sql).

// Balasan Fonnte (hasil nrb_wa_hasil) -> { s: 'tunggu'|'ok'|'gagal', t: teks untuk pengguna }
export function tafsirHasil(h) {
  if (!h || !h.ada) return { s: 'tunggu', t: 'Menunggu balasan Fonnte…' }
  if (h.galat) return { s: 'gagal', t: 'Gagal terhubung ke Fonnte: ' + h.galat }
  let j = null
  try { j = JSON.parse(h.body || '') } catch { /* bukan JSON */ }
  if (h.status == 200 && j && j.status !== false) return { s: 'ok', t: 'Fonnte menerima pesan. Cek WhatsApp di nomor tujuan.' }
  const alasan = (j && (j.reason || j.detail)) || String(h.body || '').slice(0, 120) || 'HTTP ' + h.status
  return { s: 'gagal', t: 'Fonnte menolak: ' + alasan }
}

// Hasil nrb_wa_kedatangan -> { teks, galat } untuk toast setelah unggahan kedatangan disimpan. null bila tidak perlu pesan.
export function ringkasKirim(r) {
  if (!r || r.dilewati) return null
  const tanpa = Array.isArray(r.tanpa_penerima) ? r.tanpa_penerima : []
  const bagian = []
  if (r.kirim > 0) bagian.push(`Notifikasi WhatsApp dikirim ke ${r.penerima} admin dept (${r.kirim} dept).`)
  if (r.gagal > 0) bagian.push(`${r.gagal} dept gagal dikirim, akan dicoba lagi pada unggahan berikutnya.`)
  if (tanpa.length) bagian.push(`Belum ada Admin Dept dengan nomor WA di: ${tanpa.join(', ')}.`)
  if (!bagian.length) return null
  return { teks: bagian.join(' '), galat: r.gagal > 0 || (tanpa.length > 0 && !(r.kirim > 0)) }
}
