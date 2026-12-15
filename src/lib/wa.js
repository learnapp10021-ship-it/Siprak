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
  if (r.gagal > 0) bagian.push(`${r.gagal} dept gagal dikirim, akan dicoba lagi pada pencatatan atau unggahan kedatangan berikutnya.`)
  if (tanpa.length) bagian.push(`Belum ada Admin Dept dengan nomor WA di: ${tanpa.join(', ')}.`)
  if (!bagian.length) return null
  return { teks: bagian.join(' '), galat: r.gagal > 0 || (tanpa.length > 0 && !(r.kirim > 0)) }
}

// Minta server mengirim WhatsApp ke Admin Dept untuk kedatangan yang baru tersimpan (impor QAD maupun pencatatan manual).
// Server hanya mengirim baris kedatangan yang belum pernah diberitahukan, jadi aman dipanggil berulang: tidak ada pesan ganda.
// Kegagalan tidak pernah membatalkan data yang sudah tersimpan; hanya diberi tahu lewat toast.
// tunda = milidetik minimum sejak `sejak` sebelum toast tampil (supaya pesan "tersimpan" sempat terbaca lebih dulu).
export async function kirimNotifKedatangan(notify, toast, { tunda = 0, sejak = Date.now() } = {}) {
  if (!notify || !notify.kedatangan) return
  const tampil = (teks, galat) => {
    const sisa = tunda - (Date.now() - sejak)
    if (sisa > 0) setTimeout(() => toast(teks, galat), sisa)
    else toast(teks, galat)
  }
  try {
    const m = ringkasKirim(await notify.kedatangan())
    if (m) tampil(m.teks, m.galat ? true : undefined)
  } catch (e) {
    // Migrasi WhatsApp belum dijalankan = fitur belum dipakai: jangan ganggu Admin Warehouse dengan galat
    if (/nrb_wa_kedatangan|schema cache|does not exist/i.test(String((e && e.message) || e))) return
    tampil('Kedatangan tersimpan, tetapi notifikasi WhatsApp gagal: ' + ((e && e.message) || e), true)
  }
}
