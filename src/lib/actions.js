import { D, TODAY, addDays, nowStr, sum, wa, nextId, minsAgo, cleanMaster, isBaru, cleanPemohon, pmAktif, pmKey, samaDept, kunciSrl, kunciKode } from './utils'

// Setiap aksi: (sel, d, ...args) => { err } | { ok } | undefined
// `d` adalah draft immer / salinan data (boleh dimutasi), `sel` selector atas data yang sama.
// Jika mengembalikan { err }, perubahan dibuang.
//
// Aksi ini dipakai dua kali dengan kode yang sama:
//  - di browser (validasi cepat sebelum kirim, dan mode demo lokal)
//  - di server Google Apps Script, di dalam LockService, atas data TERBARU dari spreadsheet.
// Karena itu semua pemeriksaan status ("sudah diproses orang lain?") harus ada di sini.

// Awalan catatan request yang dibuat langsung oleh Admin Dept (jejak bahwa tidak lewat atasan)
export const CAT_LANGSUNG = 'Dibuat langsung oleh Admin Dept'

const setR = (d, id, s) => {
  d.R.find(r => r.id == id).st = s
  d.I.filter(i => i.req == id).forEach(i => {
    if (!['Ditolak', 'Dibatalkan'].includes(i.status)) i.status = s
  })
}

// Dua entri identik dalam rentang ini dianggap input ganda (klik ulang, dua admin menginput hal yang sama)
const DUP_MENIT = 2

export const TIPE = ['Local', 'Import']
export const URGENT = ['Non Urgent', 'Urgent']
const rap = v => String(v == null ? '' : v).trim().replace(/\s+/g, ' ')

// Galat per kolom untuk satu baris barang. Satu-satunya sumber aturan baris;
// dipakai server (lewat checkLines) dan layar Buat request (untuk menandai kolom yang salah).
// Item baru (x.baru): belum ada article number, jadi nama + satuan diisi manual dan dianggap non buffer.
export const lineErrors = (sel, x) => {
  const e = {}
  const m = !x.baru && x.kode && sel.mi(x.kode)
  if (x.baru) {
    if (rap(x.nama).length < 3) e.nama = 'Isi nama barang (minimal 3 huruf).'
    if (!rap(x.um)) e.um = 'Isi satuan (UM), mis. PC.'
  } else if (!m) return { kode: 'Pilih barang di setiap baris.' }
  const nm = x.baru ? rap(x.nama) || 'Barang baru' : m.n
  if (!(+x.qty > 0) || !isFinite(+x.qty)) e.qty = 'Jumlah harus lebih dari 0.'
  // Tgl butuh bebas diubah (mis. lebih cepat dari lead time normal); hanya tidak boleh sebelum hari ini. Lead time jadi saran/peringatan di layar.
  if (!x.datang || x.datang < TODAY) e.datang = `${nm}: tgl butuh tidak boleh sebelum hari ini (${D(TODAY)}).`
  if ((x.baru || m.buf == '0') && !x.pakai) e.pakai = `${nm}: tgl pakai wajib untuk barang non buffer.`
  else if (x.pakai && x.pakai < x.datang) e.pakai = `${nm}: tgl pakai tidak boleh sebelum tgl butuh.`
  if (x.tipe && !TIPE.includes(x.tipe)) e.tipe = 'Pilih Local atau Import.'
  if (x.urgent && !URGENT.includes(x.urgent)) e.urgent = 'Pilih Urgent atau Non Urgent.'
  if (rap(x.spek).length > 120) e.spek = 'Spek/Type maksimal 120 huruf.'
  if (rap(x.mesin).length > 100) e.mesin = 'Pengguna/Mesin maksimal 100 huruf.'
  if (rap(x.ket).length > 300) e.ket = 'Keterangan maksimal 300 huruf.'
  return e
}

const FIELDS_ERR = ['kode', 'nama', 'um', 'qty', 'datang', 'pakai', 'tipe', 'urgent', 'spek', 'mesin', 'ket']
// Validasi baris barang (dipakai saat simpan dan saat Ajukan draft). Mengembalikan pesan galat pertama atau ''.
const checkLines = (sel, lines) => {
  for (const x of lines) {
    const e = lineErrors(sel, x)
    const k = FIELDS_ERR.find(f => e[f])
    if (k) return e[k]
  }
  return ''
}

// Item baru -> baris master sementara NEW-0001, dst. Nama + spek yang sama memakai kode sementara yang sama (tidak ganda).
const kodeBaru = (d, x) => {
  const n = rap(x.nama).toUpperCase()
  const sp = rap(x.spek).toUpperCase()
  const ada = d.M.find(m => isBaru(m.k) && rap(m.n).toUpperCase() == n && rap(m.spek).toUpperCase() == sp)
  if (ada) return ada.k
  let mx = 0
  d.M.forEach(m => { if (isBaru(m.k)) mx = Math.max(mx, parseInt(String(m.k).slice(4), 10)) })
  const k = 'NEW-' + String(mx + 1).padStart(4, '0')
  d.M.push({ k, n: rap(x.nama), sat: rap(x.um), buf: '0', kons: '0', lead: '0', cls: '', spek: rap(x.spek) })
  return k
}

const sidik = ls => ls.map(x => [x.kode, +x.qty, x.datang, x.pakai || '', x.tipe || 'Local', x.urgent || 'Non Urgent', rap(x.spek), rap(x.mesin), rap(x.ket)].join('~')).sort().join('|')

// ID login dari nama depan: "Budi Hartono" -> budi, lalu budi2, budi3 bila sudah dipakai
export function idBaru(d, nama) {
  const dasar = String(nama || '').toLowerCase().normalize('NFKD').split(/\s+/).map(x => x.replace(/[^a-z0-9]/g, '')).find(Boolean)?.slice(0, 30) || 'user'
  const ada = new Set(d.U.map(u => String(u.id).toLowerCase()))
  let id = dasar
  for (let k = 2; ada.has(id); k++) id = dasar + k
  return id
}

export const actions = {
  saveUser(sel, d, f) {
    const { mode, self, id, n, rawWa, email, role, boss, dept, active, me, baseV } = f
    const w = wa(rawWa)
    if (!n) return { err: 'Isi nama.' }
    if (rawWa && !w) return { err: 'Nomor WhatsApp tidak valid. Contoh: 081234567890.' }
    if (boss && !d.U.find(x => x.id == boss)) return { err: 'Atasan yang dipilih tidak ditemukan.' }
    if (mode == 'new') {
      // ID login dibuat otomatis dari nama depan (orang masuk dengan memilih nama, jadi ID tidak perlu dihafal)
      const e = String(id || email || '').trim().toLowerCase() || idBaru(d, n)
      if (!/^[a-z0-9][a-z0-9._-]{0,39}$/.test(e)) return { err: 'ID login hanya boleh huruf, angka, titik, atau strip.' }
      if (d.U.find(u => String(u.id).toLowerCase() == e)) return { err: 'ID login sudah dipakai. Pilih yang lain.' }
      if (!w) return { err: 'Nomor WhatsApp wajib diisi untuk pengguna baru.' }
      if (role == 'User' && !boss) return { err: 'Pilih atasan untuk user, supaya request bisa disetujui.' }
      const dp = me.role == 'Admin Warehouse' ? dept : me.dept
      if (!dp) return { err: 'Isi departemen.' }
      d.U.push({ id: e, n, dept: dp, role, boss: boss || '' })
      d.HP[e] = w
      return { ok: 'Pengguna ditambahkan.' }
    }
    if (!self && role == 'User' && !boss) return { err: 'Pilih atasan untuk user, supaya request bisa disetujui.' }
    const u = d.U.find(x => x.id == id)
    if (!u) return { err: 'Pengguna tidak ditemukan.' }
    // Jangan menimpa perubahan orang lain: versi baris harus sama dengan yang dilihat pengguna
    if (baseV !== undefined && String(u._v == null ? '' : u._v) !== String(baseV == null ? '' : baseV))
      return { err: 'Data pengguna ini baru saja diubah orang lain. Tutup lalu buka lagi untuk melihat data terbaru.' }
    u.n = n
    if (w) d.HP[u.id] = w
    else delete d.HP[u.id]
    if (!self) {
      u.role = role
      u.boss = boss || ''
      if (dept) u.dept = dept
      if (active !== undefined) u.off = !active
    }
    return { ok: 'Perubahan disimpan.' }
  },

  saveRequest(sel, d, { status, lines, me, pemohon }) {
    // Admin Dept: request langsung disetujui dan masuk Pool ERO. Peran lain tidak boleh melewati atasan.
    const langsung = status == 'Disetujui'
    if (langsung ? me.role != 'Admin Dept' : !['Draft', 'Menunggu Approval'].includes(status)) return { err: 'Status request tidak valid.' }
    if (!Array.isArray(lines) || !lines.length) return { err: 'Tambahkan minimal satu barang.' }
    if (lines.length > 50) return { err: 'Maksimal 50 barang per request.' }
    if (me.off) return { err: 'Akun nonaktif tidak bisa membuat request.' }
    if (status == 'Menunggu Approval' && !me.boss)
      return { err: 'Akun Anda belum punya atasan. Simpan sebagai draft dan hubungi admin departemen.' }
    // Pemohon: wajib bila departemen sudah punya data pemohon. Dept tanpa satu pun pemohon (belum disiapkan) tetap bisa
    // membuat request atas nama akunnya, supaya rilis tidak macet sebelum nama diimpor. Kosong = pemilik akun.
    const pid = String(pemohon == null ? '' : pemohon).trim()
    const pmDept = (d.PM || []).filter(p => samaDept(p.dept, me.dept))
    if (pid) {
      const p = pmDept.find(x => x.id == pid)
      if (!p) return { err: 'Pemohon yang dipilih tidak ditemukan. Pilih lagi dari daftar.' }
      if (!pmAktif(p)) return { err: `Pemohon ${p.n} sudah nonaktif. Pilih pemohon lain.` }
    } else if (pmDept.length) return { err: 'Pilih pemohon.' }
    const bad = checkLines(sel, lines)
    if (bad) return { err: bad }
    // Penjaga duplikat: request identik dari orang yang sama dalam beberapa menit terakhir
    // Item baru: buat kode sementara dulu supaya pengecekan ganda memakai kode yang sama
    const ls = lines.map(x => (x.baru ? { ...x, kode: kodeBaru(d, x) } : x))
    const fp = sidik(ls)
    const kembar = d.R.find(
      r => r.by == me.id && (r.pemohon || '') == pid && r.st == status && minsAgo(r.at) <= DUP_MENIT && sidik(d.I.filter(i => i.req == r.id)) == fp
    )
    if (kembar) return { err: `Request yang sama${pid ? ' untuk pemohon yang sama' : ''} sudah tersimpan sebagai ${kembar.id} beberapa saat lalu. Tidak dibuat ganda.` }

    const id = nextId(d.R, 'RQ-')
    d.R.push({ id, by: me.id, pemohon: pid, tgl: TODAY, st: status, cat: langsung ? `${CAT_LANGSUNG} ${me.n}, tanpa persetujuan atasan` : '', at: nowStr() })
    ls.forEach(x =>
      d.I.push({
        id: nextId(d.I, 'ITM-'), req: id, kode: x.kode, qty: String(+x.qty), datang: x.datang,
        pakai: x.pakai || '', status: langsung ? 'Approved' : status, appr: langsung ? nowStr() : '', kon: '', tahan: '', alasan: '',
        tipe: x.tipe || 'Local', urgent: x.urgent || 'Non Urgent', spek: rap(x.spek), mesin: rap(x.mesin), ket: rap(x.ket),
      })
    )
    if (langsung) return { ok: `${id} tersimpan. ${ls.length} barang siap diproses di Buat ERO.` }
    return { ok: (status == 'Draft' ? 'Draft disimpan' : 'Diajukan ke atasan') + ' sebagai ' + id + '.' }
  },

  ajukan(sel, d, id) {
    const r = sel.RQ(id)
    if (!r) return { err: 'Request tidak ditemukan.' }
    if (r.st != 'Draft') return { err: `Request ${id} sudah tidak berstatus draft (sekarang: ${r.st}).` }
    if (!sel.user(r.by)?.boss) return { err: 'Akun Anda belum punya atasan. Hubungi admin departemen.' }
    const bad = checkLines(sel, d.I.filter(i => i.req == id))
    if (bad) return { err: bad + ' Buat ulang request dengan tanggal yang baru.' }
    setR(d, id, 'Menunggu Approval')
    return { ok: 'Diajukan ke atasan.' }
  },
  batal(sel, d, id) {
    const r = sel.RQ(id)
    if (!r) return { err: 'Request tidak ditemukan.' }
    // Request langsung Admin Dept boleh dibatalkan pembuatnya selama belum satu pun barangnya masuk SRL
    const bebas = r.st == 'Disetujui' && sel.user(r.by)?.role == 'Admin Dept' && d.I.filter(i => i.req == id).every(i => i.status == 'Approved' && !i.kon)
    if (!bebas && !['Draft', 'Menunggu Approval'].includes(r.st))
      return { err: `Request ${id} tidak bisa dibatalkan lagi (sekarang: ${r.st}).` }
    setR(d, id, 'Dibatalkan')
    return { ok: 'Request dibatalkan.' }
  },

  setuju(sel, d, id) {
    const r = sel.RQ(id)
    if (!r) return { err: 'Request tidak ditemukan.' }
    if (r.st != 'Menunggu Approval') return { err: `Request ${id} sudah diproses (sekarang: ${r.st}).` }
    r.st = 'Disetujui'
    d.I.filter(i => i.req == id).forEach(i => {
      i.status = 'Approved'
      i.appr = nowStr()
    })
    const dp = sel.user(r.by).dept
    const ad = d.U.find(u => u.role == 'Admin Dept' && u.dept == dp && !u.off)
    return {
      ok: ad
        ? `Disetujui. Diteruskan ke ${ad.n} (Admin ${dp}).`
        : `Disetujui, tapi belum ada Admin Dept aktif di ${dp}. Hubungi Admin Warehouse.`,
    }
  },
  // ids (opsional): hanya request yang tadi terlihat di layar, supaya request baru yang masuk
  // setelah layar dimuat tidak ikut disetujui tanpa dilihat.
  setujuAll(sel, d, meId, ids) {
    const l = d.R.filter(
      r => r.st == 'Menunggu Approval' && sel.user(r.by)?.boss == meId && (!Array.isArray(ids) || ids.includes(r.id))
    )
    if (!l.length) return { err: 'Tidak ada request yang menunggu (mungkin sudah diproses).' }
    l.forEach(r => {
      r.st = 'Disetujui'
      d.I.filter(i => i.req == r.id).forEach(i => {
        i.status = 'Approved'
        i.appr = nowStr()
      })
    })
    return { ok: l.length + ' request disetujui dan diteruskan ke admin departemen.' }
  },
  tolak(sel, d, id, catatan) {
    if (!catatan) return { err: 'Isi catatan sebelum menolak.' }
    const r = sel.RQ(id)
    if (!r) return { err: 'Request tidak ditemukan.' }
    if (r.st != 'Menunggu Approval') return { err: `Request ${id} sudah diproses (sekarang: ${r.st}).` }
    r.cat = catatan
    setR(d, id, 'Ditolak')
    return { ok: 'Ditolak.' }
  },

  tahan(sel, d, id, alasan) {
    if (!alasan) return { err: 'Isi alasan menahan.' }
    const i = d.I.find(x => x.id == id)
    if (!i) return { err: 'Barang tidak ditemukan.' }
    if (i.status != 'Approved' || i.kon) return { err: 'Barang ini sudah tidak ada di pool (sudah diproses ke ERO).' }
    if (i.tahan) return { err: 'Barang ini sudah ditahan.' }
    i.tahan = 'Y'
    i.alasan = alasan
    return { ok: 'Ditahan.' }
  },
  lepas(sel, d, id) {
    const i = d.I.find(x => x.id == id)
    if (!i) return { err: 'Barang tidak ditemukan.' }
    if (i.status != 'Approved' || i.kon) return { err: 'Barang sudah diproses ke ERO. Muat ulang halaman.' }
    if (!i.tahan) return { err: 'Barang ini sudah tidak ditahan.' }
    i.tahan = ''
    i.alasan = ''
    return { ok: 'Tahan dilepas.' }
  },

  // ids (opsional): barang yang tadi terlihat siap diproses. Jika salah satunya sudah ditahan atau
  // diproses orang lain, seluruh simpan ditolak agar SRL tidak berisi barang yang tidak dilihat admin.
  simpanSrl(sel, d, { no, est, ro, me, ids }) {
    const dept = me.dept
    let p = sel.poolOf(dept)
    if (!no) return { err: 'Isi nomor SRL dari ERO.' }
    if (d.L.find(l => String(l.no).trim().toUpperCase() == String(no).trim().toUpperCase()))
      return { err: 'Nomor SRL ini sudah pernah disimpan.' }
    if (Array.isArray(ids)) {
      const ada = new Set(p.map(i => i.id))
      if (ids.some(x => !ada.has(x)))
        return { err: 'Daftar pool berubah (ada barang yang baru ditahan atau sudah diproses). Periksa daftar terbaru lalu simpan lagi.' }
      p = p.filter(i => ids.includes(i.id))
    }
    if (!p.length) return { err: 'Tidak ada request yang siap diproses.' }
    d.L.push({ no, dept, est: est || '', ro: String(ro || '').trim() })
    const g = {}
    p.forEach(i => (g[i.kode] = g[i.kode] || []).push(i))
    Object.entries(g).forEach(([k, a]) => {
      const id = nextId(d.K, 'KON-')
      d.K.push({ id, dept, by: me.id, kode: k, tahap: 'Validasi Warehouse', srl: no, ero: String(sum(a, i => i.qty)), tutup: '0', alasan: '' })
      a.forEach(i => {
        i.status = 'Validasi Warehouse'
        i.kon = id
        i.alasan = ''
      })
    })
    return { ok: `${p.length} request masuk ${no}. Menunggu validasi Admin Warehouse.` }
  },

  // Barang yang ada di laporan Pra RO tetapi belum tercatat: Admin Dept memilih pemiliknya dan mengisi alasan.
  // Barangnya sudah ada di ERO, jadi langsung masuk SRL tanpa persetujuan ulang, dengan jejak di catatan request.
  // `ada` = jumlah kode ini di SRL menurut layar pengisi; bila sudah berubah, ditolak supaya tidak tercatat ganda.
  susulan(sel, d, { srl, kode, nama, um, qty, ada, pemilik, alasan, me }) {
    const l = d.L.find(x => kunciSrl(x.no) == kunciSrl(srl) && x.dept == me.dept)
    if (!l) return { err: 'SRL ini tidak ada di departemen Anda.' }
    const n = Number(qty)
    if (!(n > 0)) return { err: 'Isi jumlah barang.' }
    const why = String(alasan || '').trim()
    if (!why) return { err: 'Isi alasan kenapa barang ini belum tercatat.' }
    if (why.length > 200) return { err: 'Alasan maksimal 200 huruf.' }
    // Pemilik: nama pemohon bila departemen punya daftarnya; bila tidak, akun User
    const pmDept = (d.PM || []).filter(p => samaDept(p.dept, me.dept))
    const users = d.U.filter(u => u.role == 'User' && u.dept == me.dept && !u.off)
    let by = ''
    let pemohon = ''
    if (pmDept.length) {
      const p = pmDept.find(x => x.id == pemilik && pmAktif(x))
      if (!p) return { err: 'Pilih pemohon.' }
      pemohon = p.id
      const lalu = [...d.R].reverse().find(r => r.pemohon == p.id)
      by = (lalu && lalu.by) || (users[0] && users[0].id) || me.id // tanpa akun User: tercatat atas akun Admin Dept
    } else by = users.find(u => u.id == pemilik)?.id || (!users.length && pemilik == me.id ? me.id : '')
    if (!by) return { err: 'Pilih pemilik request.' }

    // Tanpa kode di laporan: pakai item baru bernama sama bila sudah ada, supaya pengecekan ganda tetap berlaku
    let k0 = kunciKode(kode) || kunciKode(d.M.find(x => isBaru(x.k) && kunciKode(x.n) == kunciKode(nama))?.k)
    const kons = d.K.filter(k => kunciSrl(k.srl) == kunciSrl(l.no) && k.tahap != 'Dikeluarkan' && kunciKode(k.kode) == k0)
    const punya = sum(kons, k => sel.total(k))
    if (punya !== Number(ada || 0)) return { err: 'Data SRL ini sudah berubah (mungkin sudah dicatat admin lain). Periksa daftar terbaru.' }

    let m = k0 ? d.M.find(x => kunciKode(x.k) == k0) : null
    if (!m) {
      const nm = String(nama || '').trim()
      if (!nm) return { err: 'Nama barang kosong di laporan.' }
      if (k0) d.M.push((m = { k: k0, n: nm, sat: String(um || '').trim() || 'Pcs', buf: '0', kons: '0', lead: '0', cls: '', spek: '' }))
      else {
        const baru = kodeBaru(d, { nama: nm, um: String(um || '').trim() || 'Pcs', spek: '' })
        m = d.M.find(x => x.k == baru)
      }
    }
    k0 = m.k

    const rid = nextId(d.R, 'RQ-')
    d.R.push({ id: rid, by, pemohon, tgl: TODAY, st: 'Disetujui', cat: `Susulan Pra RO ${l.no}: ${why} (dicatat ${me.n}, ${D(TODAY)})`, at: nowStr() })
    let k = kons.find(x => x.tahap == 'Sudah di ERO')
    if (!k) d.K.push((k = { id: nextId(d.K, 'KON-'), dept: me.dept, by: me.id, kode: k0, tahap: 'Sudah di ERO', srl: l.no, ero: '0', tutup: '0', alasan: '' }))
    k.ero = String(+k.ero + n)
    d.I.push({
      id: nextId(d.I, 'ITM-'), req: rid, kode: k.kode, qty: String(n), datang: TODAY, pakai: '', status: 'Sudah di ERO', appr: nowStr(), kon: k.id,
      tahan: '', alasan: '', tipe: 'Local', urgent: 'Non Urgent', spek: '', mesin: '', ket: '',
    })
    return { ok: `${m.n} tercatat sebagai ${rid} di ${l.no}.` }
  },

  // No. RO boleh disusulkan atau diperbaiki kapan saja; kosong = hapus
  setRoSrl(sel, d, { no, ro }) {
    const l = d.L.find(x => x.no == no)
    if (!l) return { err: 'SRL tidak ditemukan.' }
    l.ro = String(ro || '').trim()
    return { ok: l.ro ? `No. RO ${l.ro} disimpan di ${no}.` : `No. RO di ${no} dikosongkan.` }
  },

  // Estimasi datang SRL boleh diubah kapan saja oleh Admin Dept pemilik SRL (mis. jadwal supplier bergeser); kosong = hapus
  setEstSrl(sel, d, { no, est }) {
    const l = d.L.find(x => x.no == no)
    if (!l) return { err: 'SRL tidak ditemukan.' }
    const e = String(est || '').trim()
    if (e && !/^\d{4}-\d{2}-\d{2}$/.test(e)) return { err: 'Tanggal estimasi tidak valid.' }
    l.est = e
    return { ok: e ? `Estimasi datang ${no} diubah ke ${D(e)}.` : `Estimasi datang ${no} dikosongkan.` }
  },

  tutup(sel, d, id, alasan) {
    if (!alasan) return { err: 'Isi alasan menutup sisa.' }
    const k = d.K.find(x => x.id == id)
    if (!k) return { err: 'Konsolidasi tidak ditemukan.' }
    if (k.tahap != 'Sudah di ERO') return { err: 'Konsolidasi ini belum/tidak aktif di ERO. Muat ulang halaman.' }
    const s = sel.sisa(k)
    if (!(s > 0)) return { err: 'Tidak ada sisa untuk ditutup (sudah datang semua atau sudah ditutup).' }
    k.alasan = alasan
    k.tutup = String(+k.tutup + s)
    return { ok: 'Sisa ditutup.' }
  },

  datang(sel, d, { id, q, l, cat, by }) {
    const k = sel.KN(id)
    if (!k) return { err: 'Konsolidasi tidak ditemukan.' }
    if (k.tahap != 'Sudah di ERO') return { err: 'SRL ini belum divalidasi. Kedatangan belum bisa dicatat.' }
    if (!(q > 0) && !(l > 0)) return { err: 'Isi Qty datang.' }
    if (q < 0 || l < 0) return { err: 'Qty tidak boleh negatif.' }
    if (q > sel.sisa(k)) return { err: 'Qty datang melebihi sisa (' + sel.sisa(k) + ').' }
    if (l > 0 && !cat) return { err: 'Isi catatan untuk kelebihan.' }
    const kembar = d.KD.find(
      x => x.kon == id && +x.qty == +q && +x.lebih == +l && minsAgo(x.at) <= DUP_MENIT
    )
    if (kembar) return { err: 'Kedatangan yang sama baru saja dicatat. Tidak dicatat ganda. Periksa jumlah datang terbaru.' }
    d.KD.push({ id: nextId(d.KD, 'KD-'), kon: id, qty: String(q), lebih: String(l), by, cat, tgl: TODAY, at: nowStr() })
    return { ok: 'Kedatangan dicatat.' }
  },
  datangAll(sel, d, no, by) {
    const a = d.K.filter(k => k.srl == no && k.tahap == 'Sudah di ERO' && sel.sisa(k) > 0)
    if (!a.length) return { err: 'Tidak ada sisa untuk dicatat (mungkin sudah dicatat orang lain).' }
    a.forEach(k =>
      d.KD.push({ id: nextId(d.KD, 'KD-'), kon: k.id, qty: String(sel.sisa(k)), lebih: '0', by, cat: '', tgl: TODAY, at: nowStr() })
    )
    return { ok: a.length + ' barang dicatat datang sesuai jumlah di ' + no + '.' }
  },

  serah(sel, d, id, q) {
    const i = d.I.find(x => x.id == id)
    if (!i) return { err: 'Barang tidak ditemukan.' }
    if (i.status != 'Sudah di ERO') return { err: 'Barang ini belum berstatus Sudah di ERO.' }
    const mx = sel.siap(i)
    if (!(q > 0) || q > mx) return { err: 'Qty harus antara 1 dan ' + mx + '. (Mungkin sudah diserahkan oleh admin lain.)' }
    const kembar = d.SR.find(x => x.item == id && +x.qty == +q && minsAgo(x.at) <= DUP_MENIT)
    if (kembar) return { err: 'Serah terima yang sama baru saja dicatat. Tidak dicatat ganda.' }
    d.SR.push({ id: nextId(d.SR, 'SR-'), item: id, qty: String(q), to: sel.pemohonId(sel.RQ(i.req)), tgl: TODAY, at: nowStr() })
    return { ok: 'Diserahkan.' }
  },

  saveMaster(sel, d, { mode, f }) {
    const r = cleanMaster(f)
    if (r.err) return { err: r.err + '.' }
    const { err, ...row } = r
    const ex = d.M.find(m => m.k == row.k)
    if (mode == 'new') {
      if (ex) return { err: 'Kode ' + row.k + ' sudah ada.' }
      d.M.push(row)
      return { ok: 'Item ditambahkan.' }
    }
    if (!ex) return { err: 'Item tidak ditemukan.' }
    Object.assign(ex, row)
    return { ok: 'Item disimpan.' }
  },
  importMaster(sel, d, rows) {
    if (!Array.isArray(rows) || rows.length > 3000) return { err: 'Impor maksimal 3000 baris sekali jalan.' }
    // Baris yang sudah ditandai bermasalah oleh klien dibuang, sisanya dibersihkan ulang di server (server otoritatif)
    const ok = rows.filter(r => r && !r.err).map(cleanMaster).filter(r => !r.err)
    const skip = rows.length - ok.length
    if (!ok.length) return { err: 'Tidak ada baris yang valid.' }
    let baru = 0
    let ubah = 0
    let sama = 0
    // Waktu stock diperbarui (ditampilkan di menu Stock). Hanya baris baru/berubah dan SATU baris penanda (baris pertama file)
    // yang diberi stempel, supaya impor ulang berisi data sama tidak menulis ribuan baris ke database (satu UPDATE per baris).
    const at = nowStr()
    const BEDA = ['n', 'sat', 'buf', 'kons', 'lead', 'cls', 'stok', 'dept']
    const str = v => String(v ?? '')
    // Kunci pembanding sama dengan pembersihan impor (spasi dipangkas, huruf besar, spasi dalam jadi '-'), sehingga item lama yang
    // tersimpan dengan format berbeda (mis. 'abc 7') tetap dikenali dan diperbarui, bukan dibuatkan duplikat 'ABC-7'.
    const nk = k => String(k ?? '').trim().toUpperCase().replace(/\s+/g, '-')
    const idx = new Map(d.M.map(m => [nk(m.k), m])) // pencarian O(1); d.M.find per baris lambat untuk master ribuan baris
    ok.forEach((r, i) => {
      const { err, ...row } = r
      const ex = idx.get(nk(row.k))
      if (ex) delete row.k // kode item lama dipertahankan apa adanya (kunci database tidak diganti)
      if (ex) {
        if (BEDA.some(c => c in row && str(ex[c]) !== str(row[c]))) { Object.assign(ex, row, { at }); ubah++ } else { sama++; if (i === 0) ex.at = at }
      } else {
        const n = { ...row, at }
        d.M.push(n)
        idx.set(nk(row.k), d.M[d.M.length - 1])
        baru++
      }
    })
    return { ok: `${baru} item baru, ${ubah} item diperbarui.` + (sama ? ` ${sama} item tidak berubah.` : '') + (skip ? ` ${skip} baris tidak valid dilewati.` : '') }
  },

  // Admin Warehouse mengisi article number untuk item baru (kode sementara NEW-xxxx). Semua request dan SRL yang memakai
  // kode sementara ikut berganti. Bila article sudah ada di master, item sementara digabung ke item itu.
  isiArticle(sel, d, f) {
    const { from, to } = f || {}
    const ex = d.M.find(m => m.k == from)
    if (!ex || !isBaru(ex.k)) return { err: 'Item sementara tidak ditemukan atau sudah punya article number.' }
    const kode = String(to || '').trim().toUpperCase().replace(/\s+/g, '-')
    if (!kode) return { err: 'Isi article number.' }
    if (isBaru(kode)) return { err: 'Article number tidak boleh memakai kode sementara NEW-xxxx.' }
    const ganti = () => {
      d.I.forEach(i => { if (i.kode == from) i.kode = kode })
      d.K.forEach(k => { if (k.kode == from) k.kode = kode })
    }
    const tgt = d.M.find(m => m.k == kode)
    if (tgt) {
      ganti()
      d.M.splice(d.M.indexOf(ex), 1)
      return { ok: `Digabung ke item ${kode} (${tgt.n}).` }
    }
    const r = cleanMaster({ k: kode, n: f.n || ex.n, sat: f.sat || ex.sat, buf: f.buf ?? ex.buf, kons: f.kons ?? ex.kons, lead: f.lead ?? ex.lead, cls: f.cls ?? ex.cls })
    if (r.err) return { err: r.err + '.' }
    const { err, ...row } = r
    Object.assign(ex, row)
    ganti()
    return { ok: `Article number ${kode} tersimpan. Request terkait ikut diperbarui.` }
  },

  // Admin Warehouse memeriksa SRL dari Admin Dept: barang yang tidak sesuai dikeluarkan (kembali ke Pool), sisanya divalidasi.
  keluarkan(sel, d, { ids, alasan, by }) {
    if (!alasan) return { err: 'Isi alasan mengeluarkan barang.' }
    const kons = new Set()
    let n = 0
    let srl = ''
    ;(ids || []).forEach(id => {
      const i = d.I.find(x => x.id == id)
      if (!i || i.status != 'Validasi Warehouse') return
      const k = d.K.find(x => x.id == i.kon)
      srl = k?.srl || srl
      kons.add(i.kon)
      i.status = 'Approved'
      i.kon = ''
      i.tahan = ''
      i.alasan = `Dikeluarkan Warehouse (${by}) dari ${srl}: ${alasan}`
      n++
    })
    if (!n) return { err: 'Barang tidak ditemukan atau sudah divalidasi.' }
    kons.forEach(kid => {
      const k = d.K.find(x => x.id == kid)
      const rest = d.I.filter(x => x.kon == kid && x.status == 'Validasi Warehouse')
      if (rest.length) k.ero = String(sum(rest, x => x.qty))
      else {
        k.tahap = 'Dikeluarkan'
        k.ero = '0'
        k.alasan = alasan
      }
    })
    return { ok: `${n} barang dikeluarkan dari ${srl} dan dikembalikan ke Pool Admin Dept.` }
  },
  validasiSrl(sel, d, no) {
    const ks = d.K.filter(k => k.srl == no && k.tahap == 'Validasi Warehouse')
    if (!ks.length) return { err: 'SRL ini tidak sedang menunggu validasi (mungkin sudah divalidasi admin lain).' }
    let n = 0
    ks.forEach(k => {
      k.tahap = 'Sudah di ERO'
      d.I.filter(i => i.kon == k.id && i.status == 'Validasi Warehouse').forEach(i => {
        i.status = 'Sudah di ERO'
        n++
      })
    })
    return { ok: `${no} divalidasi: ${ks.length} barang (${n} permintaan) menunggu kedatangan.` }
  },

  // Validasi otomatis untuk barang yang sudah dipastikan sama dengan laporan Monitoring (lihat pilahValidasi di cocok.js).
  // Barang yang sudah divalidasi, dikeluarkan, atau jumlahnya berubah sejak dicocokkan dilewati tanpa galat (mis. dua admin membuka aplikasi bersamaan).
  validasiOtomatis(sel, d, list) {
    const srl = new Set()
    let n = 0
    ;(Array.isArray(list) ? list : []).forEach(({ id, total }) => {
      const k = d.K.find(x => x.id == id)
      if (!k || k.tahap != 'Validasi Warehouse' || !(total > 0) || sel.total(k) !== +total) return
      k.tahap = 'Sudah di ERO'
      d.I.filter(i => i.kon == k.id && i.status == 'Validasi Warehouse').forEach(i => { i.status = 'Sudah di ERO' })
      srl.add(k.srl)
      n++
    })
    return { ok: n ? `${n} barang di ${srl.size > 2 ? srl.size + ' SRL' : [...srl].map(x => (/^SRL/i.test(x) ? x : 'SRL ' + x)).join(' dan ')} cocok dengan laporan Monitoring, divalidasi otomatis.` : '' }
  },

  // qtys (opsional) = { [idBarang]: jumlah } untuk serah terima sebagian; tanpa itu, semua yang siap diserahkan.
  // Jumlah tidak pernah melebihi yang siap; baris yang tidak valid dilewati, sisanya tetap diproses.
  serahAll(sel, d, ids, qtys) {
    let n = 0
    const to = new Set() // nama penerima (pemohon), bukan akun
    ;(ids || []).forEach(id => {
      const i = d.I.find(x => x.id == id)
      const mx = i && i.status == 'Sudah di ERO' ? sel.siap(i) : 0
      const want = qtys && qtys[id] != null ? +qtys[id] : mx
      const q = Math.min(mx, want)
      if (!(q > 0)) return
      const r = sel.RQ(i.req)
      to.add(sel.pemohonName(r))
      d.SR.push({ id: nextId(d.SR, 'SR-'), item: id, qty: String(q), to: sel.pemohonId(r), tgl: TODAY, at: nowStr() })
      n++
    })
    if (!n) return { err: 'Tidak ada barang yang siap diserahkan (mungkin sudah diserahkan admin lain).' }
    return { ok: n + ' barang diserahkan ke ' + [...to].join(', ') + '.' }
  },
  // ---- Pemohon: daftar orang yang butuh barang, dikelola Admin Dept untuk departemennya ----
  // mode 'new': { id, n }. mode 'edit': { id, n? (ganti nama), aktif? (true/false) }. ID tidak bisa diubah.
  savePemohon(sel, d, { mode, id, n, aktif, me }) {
    if (!me || !me.dept) return { err: 'Akun Anda belum punya departemen.' }
    if (!d.PM) d.PM = []
    if (mode == 'new') {
      const c = cleanPemohon({ id, n })
      if (c.err) return { err: c.err + '.' }
      if (d.PM.find(p => pmKey(p.id) == pmKey(c.id))) return { err: `ID ${c.id} sudah dipakai pemohon lain.` }
      if (d.U.find(u => pmKey(u.id) == pmKey(c.id))) return { err: `ID ${c.id} sudah dipakai akun pengguna. Pakai ID lain.` }
      d.PM.push({ id: c.id, n: c.n, dept: me.dept, aktif: '1' })
      return { ok: 'Pemohon ditambahkan.' }
    }
    const p = d.PM.find(x => x.id == id)
    if (!p || !samaDept(p.dept, me.dept)) return { err: 'Pemohon tidak ditemukan.' }
    if (n !== undefined) {
      const c = cleanPemohon({ id: p.id, n })
      if (c.err) return { err: c.err + '.' }
      p.n = c.n
    }
    if (aktif !== undefined) p.aktif = aktif ? '1' : '0'
    return { ok: aktif === undefined ? 'Perubahan disimpan.' : aktif ? `${p.n} diaktifkan.` : `${p.n} dinonaktifkan. Request lama tetap menampilkan namanya.` }
  },
  // rows: [{ id, n }]. ID baru ditambahkan; ID yang sudah ada diperbarui namanya dan diaktifkan kembali bila nonaktif.
  importPemohon(sel, d, rows, me) {
    if (!me || !me.dept) return { err: 'Akun Anda belum punya departemen.' }
    if (!Array.isArray(rows) || rows.length > 3000) return { err: 'Impor maksimal 3000 baris sekali jalan.' }
    if (!d.PM) d.PM = []
    const idx = new Map(d.PM.map(p => [pmKey(p.id), p]))
    const users = new Set(d.U.map(u => pmKey(u.id)))
    const seen = new Set()
    let baru = 0
    let ubah = 0
    let aktif = 0
    let sama = 0
    let skip = 0
    rows.forEach(r0 => {
      const c = cleanPemohon(r0 || {})
      const k = pmKey(c.id)
      if (c.err || seen.has(k)) { skip++; return } // baris bermasalah atau ID ganda di berkas: yang pertama dipakai
      seen.add(k)
      const ex = idx.get(k)
      if (ex) {
        if (!samaDept(ex.dept, me.dept)) { skip++; return } // milik departemen lain
        let beda = false
        if (ex.n !== c.n) { ex.n = c.n; ubah++; beda = true }
        if (!pmAktif(ex)) { ex.aktif = '1'; aktif++; beda = true }
        if (!beda) sama++
        return
      }
      if (users.has(k)) { skip++; return } // sama dengan ID akun pengguna
      d.PM.push({ id: c.id, n: c.n, dept: me.dept, aktif: '1' })
      idx.set(k, d.PM[d.PM.length - 1])
      baru++
    })
    if (!baru && !ubah && !aktif && !sama) return { err: 'Tidak ada baris yang valid.' }
    return {
      ok: `${baru} pemohon baru, ${ubah} nama diperbarui.` + (aktif ? ` ${aktif} diaktifkan kembali.` : '') + (sama ? ` ${sama} tidak berubah.` : '') + (skip ? ` ${skip} baris dilewati (bermasalah, ganda, atau ID sudah dipakai).` : ''),
    }
  },
  // Hanya pemohon yang belum pernah dipakai. Yang sudah dipakai request atau serah terima hanya boleh dinonaktifkan.
  hapusPemohon(sel, d, { id, me }) {
    if (!me || !me.dept) return { err: 'Akun Anda belum punya departemen.' }
    const p = (d.PM || []).find(x => x.id == id)
    if (!p || !samaDept(p.dept, me.dept)) return { err: 'Pemohon tidak ditemukan.' }
    if (d.R.some(r => r.pemohon == id) || d.SR.some(s => s.to == id))
      return { err: `${p.n} sudah dipakai request atau serah terima, jadi tidak bisa dihapus. Nonaktifkan saja.` }
    d.PM.splice(d.PM.indexOf(p), 1)
    return { ok: `${p.n} dihapus.` }
  },
  // Isi nama pemohon pada request lama (dibuat sebelum ada pilihan pemohon). Hanya yang masih kosong; yang sudah terisi tidak diubah.
  isiPemohon(sel, d, { ids, pemohon, me }) {
    if (!me || !me.dept) return { err: 'Akun Anda belum punya departemen.' }
    const p = (d.PM || []).find(x => x.id == pemohon)
    if (!p || !samaDept(p.dept, me.dept)) return { err: 'Pemohon tidak ditemukan. Pilih lagi dari daftar.' }
    if (!pmAktif(p)) return { err: `${p.n} sudah nonaktif. Pilih pemohon lain.` }
    const list = [...new Set(ids || [])]
    if (!list.length) return { err: 'Pilih request yang akan diisi.' }
    if (list.length > 500) return { err: 'Maksimal 500 request sekali isi.' }
    let n = 0
    for (const id of list) {
      const r = d.R.find(x => x.id == id)
      if (!r || r.pemohon) continue
      const u = d.U.find(x => x.id == r.by)
      if (!u || !samaDept(u.dept, me.dept)) continue
      r.pemohon = p.id
      n++
    }
    if (!n) return { err: 'Tidak ada request yang bisa diisi. Mungkin sudah terisi atau bukan departemen Anda.' }
    return { ok: `${n} request diisi pemohon ${p.n}.` }
  },
  // Pengingat untuk banyak barang sekaligus (satu pesan WA ke satu penerima): satu panggilan, bukan satu per barang.
  ingatAll(sel, d, ids, by) {
    ;(ids || []).forEach(id => {
      if (!d.I.find(x => x.id == id)) return
      if (d.RM.find(x => x.item == id && x.by == by && minsAgo(x.at) <= 1)) return
      d.RM.push({ id: nextId(d.RM, 'RM-'), item: id, by, at: nowStr() })
    })
  },
  ingat(sel, d, id, by) {
    if (!d.I.find(x => x.id == id)) return { err: 'Barang tidak ditemukan.' }
    // pengingat berulang dari orang yang sama dalam 1 menit tidak dicatat ganda (tanpa pesan)
    if (d.RM.find(x => x.item == id && x.by == by && minsAgo(x.at) <= 1)) return
    d.RM.push({ id: nextId(d.RM, 'RM-'), item: id, by, at: nowStr() })
  },
}
