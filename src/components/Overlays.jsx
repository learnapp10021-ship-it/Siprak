import { PLANT } from '../config'
import { useState } from 'react'
import { TABS, useApp } from '../store'
import { Pill, copyText } from './ui'
import { Dialog } from './Dialog'
import { D, TODAY, days, dayDiff, disp } from '../lib/utils'
import { DEPTS } from '../config'
import { setPin } from '../lib/api'
import { idBaru } from '../lib/actions'
import { ThemeSwitch } from './ThemeSwitch'
import { UkuranSwitch } from './UkuranSwitch'

const age = w => (w >= 7 ? 't-bad' : w >= 3 ? 't-warn' : 't-gray')

export function Drawer({ cnt }) {
  const { ui, setUi, me, logout } = useApp()
  const tabs = TABS[me.role]
  const close = () => setUi({ menu: false })
  return (
    <>
      <div className="scrim" onClick={close} />
      <Dialog as="aside" className="drawer" label="Menu">
        <div className="dh"><b>{me.n}</b><small>{me.role}, {me.dept}{PLANT ? ', ' + PLANT : ''}</small></div>
        {tabs.map(t => (
          <button key={t[0]} className="mi" aria-current={t[0] == ui.tab ? 'true' : undefined} onClick={() => setUi({ tab: t[0], menu: false, eu: null })}>
            {t[1]}{cnt[t[0]] ? ' (' + cnt[t[0]] + ')' : ''}
          </button>
        ))}
        <div className="mi-tema"><span>Tema tampilan</span><ThemeSwitch inline /></div>
        <div className="mi-tema"><span>Ukuran huruf</span><UkuranSwitch terang /></div>
        <button className="mi" onClick={() => setUi({ help: true, menu: false })}>Cara pakai</button>
        <button className="mi" onClick={() => setUi({ eu: me.id, self: true, menu: false })}>Profil saya</button>
        <button className="mi mi-out" onClick={logout}>Keluar</button>
      </Dialog>
    </>
  )
}

// PIN 3-6 angka; aturan yang sama ditegakkan di database (nrb_akun_tulis)
export const PIN_OK = /^\d{3,6}$/
const MUDAH = ['123', '321', '1234', '4321', '12345', '54321', '123456', '654321']
export const pinAcak = () => { for (;;) { const p = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000).padStart(3, '0'); if (!/^(.)\1+$/.test(p) && !MUDAH.includes(p)) return p } }

export function UserSheet({ pin: simpanPin = setPin }) {
  const { db, ui, setUi, me, act, toast } = useApp()
  const nw = ui.eu == 'new'
  const wh = me.role == 'Admin Warehouse'
  const u = nw ? { n: '', id: '', role: 'User', boss: '', dept: wh ? ui.ud || DEPTS[0] : me.dept } : db.U.find(x => x.id == ui.eu)
  const deps = [...new Set([...DEPTS, 'Warehouse', u.dept].filter(Boolean))] // departemen yang dilayani (nilai lama pengguna lama tetap bisa dilihat)
  const roles = wh ? ['User', 'Atasan', 'Admin Dept', 'Admin Warehouse', 'Spv Warehouse'] : ['User', 'Atasan', 'Admin Dept']
  const bos = db.U.filter(x => x.role == 'Atasan' && x.id != u.id && (wh || x.dept == u.dept))
  const ttl = ui.self ? 'Profil saya' : nw ? 'Tambah pengguna' : 'Ubah pengguna'
  const [f, setF] = useState({ p: nw && simpanPin ? pinAcak() : '', n: u.n, e: u.id, w: disp(db.HP[u.id]), r: u.role, b: u.boss || (nw && bos.length == 1 ? bos[0].id : ''), d: u.dept, a: !u.off })
  const set = (k, v) => setF(s => ({ ...s, [k]: v }))
  // Pengguna baru: departemen mengikuti role (tim warehouse selalu Warehouse), tetap bisa diubah
  const gantiRole = r => setF(s => {
    const w = x => /Warehouse$/.test(x)
    return { ...s, r, d: nw && w(r) != w(s.r) ? (w(r) ? 'Warehouse' : DEPTS[0]) : s.d }
  })
  const [jadi, setJadi] = useState(false)
  const close = () => setUi({ eu: null, self: false })
  const save = async () => {
    if (simpanPin && f.p && !PIN_OK.test(f.p)) { toast('PIN harus 3 sampai 6 angka.', true); return }
    if (simpanPin && nw && !f.p) { toast('Isi PIN 3 sampai 6 angka untuk pengguna baru.', true); return }
    if (!f.n.trim()) { toast('Isi nama.', true); return }
    if (!ui.self && f.r == 'User' && !f.b) { toast(bos.length ? 'Pilih atasan untuk User.' : 'Belum ada Atasan di departemen ini. Tambahkan Atasan dulu.', true); return }
    const id = nw ? idBaru(db, f.n) : u.id
    const ok = await act('saveUser', {
      mode: nw ? 'new' : 'edit', self: ui.self, id, n: f.n.trim(), rawWa: f.w.trim(),
      role: f.r, boss: f.r == 'User' ? f.b : u.boss || '', dept: wh ? f.d.trim() : undefined,
      active: nw || ui.self || u.id == ui.me ? undefined : f.a, me,
      // versi baris yang sedang dilihat: jika orang lain sudah mengubahnya, simpan ditolak (tidak menimpa)
      baseV: nw ? undefined : u._v,
    })
    if (!ok) return
    if (simpanPin && f.p) {
      const r = await simpanPin(id, f.p)
      if (!r.ok) { toast(`Data ${f.n.trim()} tersimpan, tetapi PIN belum: ${/PIN harus 6 angka/.test(r.err) ? 'database masih meminta 6 angka. Isi PIN 6 angka, atau jalankan pasang-3-plant.sql terbaru.' : r.err}`, true); if (nw) setUi({ eu: id }); return }
      if (!ui.self) { setJadi(true); return } // PIN tidak bisa dilihat lagi: tampilkan sampai ditutup sendiri
      toast('PIN Anda sudah diganti.')
    }
    close()
  }
  if (jadi) return (
    <>
      <div className="scrim" />
      <Dialog label="PIN login">
        <h2>PIN login {f.n.trim()}</h2>
        <p className="pin-besar" aria-label={'PIN ' + f.p.split('').join(' ')}>{f.p}</p>
        <p className="mut">Catat dan berikan ke {f.n.trim()} sekarang. Setelah ditutup, PIN tidak bisa dilihat lagi, hanya bisa diganti.</p>
        <div className="acts">
          <button className="btn alt grow" onClick={() => copyText(`NRB ${location.origin}${location.pathname}\nNama: ${f.n.trim()}\nPIN: ${f.p}`, toast)}>Salin untuk dikirim</button>
          <button className="btn grow" onClick={close}>Selesai</button>
        </div>
      </Dialog>
    </>
  )
  return (
    <>
      <div className="scrim" onClick={close} />
      <Dialog label={ttl}>
        <h2>{ttl}</h2>
        <div className="f">
          <label>Nama<input value={f.n} onChange={e => set('n', e.target.value)} /></label>
          {simpanPin ? (
            <label>{nw ? 'PIN login (3 sampai 6 angka)' : 'PIN baru (kosongkan kalau tidak diganti)'}
              <span className="pin-b">
                <input inputMode="numeric" autoComplete="off" maxLength={6} value={f.p} placeholder="3 sampai 6 angka" onChange={e => set('p', e.target.value.replace(/\D/g, ''))} />
                <button type="button" className="btn alt" onClick={() => set('p', pinAcak())}>Acak</button>
              </span>
            </label>
          ) : null}
          <label>No. WhatsApp (opsional, untuk pengingat)<input inputMode="tel" value={f.w} onChange={e => set('w', e.target.value)} placeholder="08xxxxxxxxxx" /></label>
          {!ui.self && (
            <>
              <div className="grid">
                <label>Role
                  <select value={f.r} onChange={e => gantiRole(e.target.value)}>{roles.map(r => <option key={r}>{r}</option>)}</select>
                </label>
                {f.r == 'User' && bos.length ? (
                  <label>Atasan yang menyetujui
                    <select value={f.b} onChange={e => set('b', e.target.value)}>
                      <option value="">Pilih atasan</option>
                      {bos.map(b => <option key={b.id} value={b.id}>{b.n}</option>)}
                    </select>
                  </label>
                ) : null}
              </div>
              {f.r == 'User' && !bos.length ? (
                <p className="usr-info" role="note">User butuh Atasan untuk menyetujui request, dan departemen ini belum punya. <button type="button" className="lnk" onClick={() => set('r', 'Atasan')}>Buat sebagai Atasan</button></p>
              ) : null}
              {wh && (
                <label>Departemen
                  <input list="dl" value={f.d} onChange={e => set('d', e.target.value)} placeholder="Pilih atau ketik departemen baru" />
                  <datalist id="dl">{deps.map(x => <option key={x} value={x} />)}</datalist>
                </label>
              )}
              {!nw && (
                <label className="chk">
                  <input type="checkbox" checked={f.a} disabled={u.id == ui.me} onChange={e => set('a', e.target.checked)} />Pengguna aktif
                </label>
              )}
            </>
          )}
        </div>
        <div className="acts">
          <button className="btn alt grow" onClick={close}>Batal</button>
          <button className="btn grow" onClick={save}>Simpan</button>
        </div>
      </Dialog>
    </>
  )
}

export function PicSheet() {
  const { db, sel, ui, setUi } = useApp()
  // ui.dpic = id pemohon (atau id akun bila request tanpa pemohon)
  const pmh = (db.PM || []).find(p => p.id == ui.dpic)
  const u = pmh ? { id: pmh.id, n: pmh.n, dept: pmh.dept, boss: '' } : sel.user(ui.dpic)
  if (!u) return null
  const a = db.I.filter(i => i.status == 'Sudah di ERO' && sel.siap(i) > 0 && sel.pemohonId(sel.RQ(i.req)) == u.id)
    .map(i => ({ i, m: sel.mi(i.kode), b: sel.siap(i), w: days(sel.lastArrival(i.kon) || TODAY), rm: sel.reminders(i.id) }))
    .sort((x, y) => y.w - x.w)
  const mx = a.length ? Math.max(...a.map(x => x.w)) : 0
  const close = () => setUi({ dpic: null })
  return (
    <>
      <div className="scrim" onClick={close} />
      <Dialog label={'Barang ' + u.n}>
        <h2>{pmh || !sel.tanpaPemohon({ by: u.id, pemohon: '' }) ? u.n : u.n + ' (pemohon belum diisi)'}</h2>
        <small className="mut">{u.dept}{u.boss ? ', atasan ' + sel.nm(u.boss) : ''}{sel.waPemohon(u.id) ? ', WA ' + disp(sel.waPemohon(u.id)) : ''}</small>
        <div className="between" style={{ marginTop: 10 }}>
          <Pill t="t-info">{a.length} barang belum diambil</Pill>
          {a.length ? <Pill t={age(mx)}>Terlama {mx} hari</Pill> : null}
        </div>
        <h3>Barang menunggu (ketuk untuk detail)</h3>
        {a.length ? a.map(x => (
          <button key={x.i.id} className="urow" onClick={() => setUi({ di: x.i.id })}>
            <span><b>{x.m.n}</b><br /><small className="mut">{x.b} {x.m.sat}, {x.i.req}, {x.rm.length ? 'diingatkan ' + x.rm.length + ' kali' : 'belum diingatkan'}</small></span>
            <span><Pill t={age(x.w)}>{x.w} hari</Pill></span>
          </button>
        )) : <small className="mut">Semua barang sudah diambil.</small>}
        <div className="acts"><button className="btn grow" onClick={close}>Tutup</button></div>
      </Dialog>
    </>
  )
}

const Dl = ({ a }) => <dl className="dl">{a.map((x, n) => [<dt key={'t' + n}>{x[0]}</dt>, <dd key={'d' + n}>{x[1]}</dd>])}</dl>
const Tl = ({ a, e }) => a.length
  ? <ul className="tl">{a.map((x, n) => <li key={n}><span>{x[0]}</span><span>{x[1]}</span></li>)}</ul>
  : <small className="mut">{e}</small>

export function DetailSheet() {
  const { db, sel, ui, setUi } = useApp()
  const i = db.I.find(x => x.id == ui.di)
  if (!i) return null
  const m = sel.mi(i.kode), r = sel.RQ(i.req), u = sel.user(r.by), k = sel.KN(i.kon)
  const kd = db.KD.filter(d => d.kon == i.kon).sort((a, b) => (a.tgl < b.tgl ? -1 : 1))
  const rm = sel.reminders(i.id)
  const sr = db.SR.filter(s => s.item == i.id)
  const b = sel.siap(i)
  const first = kd[0]?.tgl
  const last = kd.length ? kd[kd.length - 1].tgl : ''
  const w = days(last || TODAY)
  const ap = (i.appr || '').slice(0, 10)
  const s = k ? sel.SRLof(k.srl) : null
  const close = () => setUi({ di: null })
  return (
    <>
      <div className="scrim" onClick={close} />
      <Dialog label={'Detail ' + m.n}>
        <h2>{m.n}</h2>
        <small className="mut">{m.k}, {i.id}, {r.id}</small>
        <div className="between" style={{ marginTop: 10 }}>
          {!kd.length || b <= 0 ? <Pill t={sel.st(i)[1]}>{sel.st(i)[2]}</Pill> : <>
          <Pill t={age(w)}>Di gudang {w} hari</Pill>
          <Pill t={rm.length ? 't-info' : w >= 3 ? 't-bad' : 't-gray'}>{rm.length ? 'Diingatkan ' + rm.length + ' kali' : 'Belum diingatkan'}</Pill></>}
        </div>
        <h3>Jumlah</h3>
        <Dl a={[['Dipesan', i.qty + ' ' + m.sat], ['Jatah yang sudah datang', sel.berhak(i) + ' ' + m.sat], ['Sudah diambil', sel.diambil(i) + ' ' + m.sat], [<b>Siap diambil</b>, <b>{b} {m.sat}</b>]]} />
        <h3>Pemohon</h3>
        <Dl a={[['Nama', sel.pemohonName(r)], ...(r.pemohon ? [['Akun pengaju', u.n]] : []), ['Departemen', u.dept], ['Atasan', u.boss ? sel.nm(u.boss) : '-'], ['Request', r.id + ', dibuat ' + D(r.tgl)]]} />
        <h3>Tanggal dan lead time</h3>
        <Dl a={[
          ['Disetujui', ap ? D(ap) : '-'], ['Diminta datang', D(i.datang)], ['Dipakai', i.pakai ? D(i.pakai) : '-'],
          ['Datang pertama', first ? D(first) : '-'], ['Datang terakhir', last ? D(last) : '-'],
          ['Lead time kedatangan', ap && first ? dayDiff(ap, first) + ' hari' : '-'],
          ['SRL', k ? k.srl + (s ? ', estimasi ' + D(s.est) : '') : '-'],
        ]} />
        <h3>Riwayat kedatangan SRL</h3>
        <Tl a={kd.map(d => [D(d.tgl), d.qty + ' ' + m.sat + (+d.lebih > 0 ? ', lebih ' + d.lebih : '') + ', oleh ' + sel.nm(d.by)])} e="Belum ada barang datang." />
        <h3>Riwayat pengingat</h3>
        <Tl a={rm.map(x => [D(x.at) + ' ' + x.at.slice(11, 16), sel.nm(x.by)])} e="Belum pernah diingatkan. Pengingat dikirim oleh Admin Warehouse." />
        <h3>Riwayat pengambilan</h3>
        <Tl a={sr.map(x => [x.tgl ? D(x.tgl) : '-', x.qty + ' ' + m.sat + ' oleh ' + sel.toName(x.to)])} e="Belum ada yang diambil." />
        <div className="acts"><button className="btn grow" onClick={close}>Tutup</button></div>
      </Dialog>
    </>
  )
}

const HELP = {
  'Spv Warehouse': ['<b>Dashboard</b>: pantau barang yang sudah sampai tapi belum diambil, urut dari yang paling lama.', 'Lihat sudah berapa kali diingatkan. Pengingat dikirim oleh Admin Warehouse, bukan Anda.', 'Pilih periode (minggu ini, minggu lalu, 4 minggu) untuk OPR, lalu <b>Cetak atau simpan PDF</b>.'],
  User: ['Buka <b>Buat request</b>, pilih <b>Pemohon</b>, pilih barang, isi jumlah dan tanggal.', 'Tekan <b>Ajukan ke atasan</b>, atau <b>Simpan draft</b> kalau belum siap.', 'Pantau status tiap barang di <b>Request saya</b>. Request yang sudah selesai pindah ke <b>Histori</b> (buka lewat menu samping).', 'Saat statusnya <b>Telah tiba</b>, ambil barang di Warehouse.'],
  Atasan: ['Buka <b>Persetujuan</b> untuk melihat request tim Anda.', 'Tekan <b>Setujui</b>, atau <b>Tolak</b> dengan catatan.', 'Banyak request sekaligus? Tekan <b>Setujui semua</b>.', 'Pantau semua request tim di <b>Tim saya</b>.'],
  'Admin Dept': ['<b>Buat request</b>: pilih pemohon, isi barang, lalu <b>Simpan, lanjut ke ERO</b>. Tidak perlu persetujuan atasan. Salah isi? Batalkan di <b>Semua request</b> selama belum masuk SRL.', '<b>Buat ERO</b>: centang request, input article dan qty ke ERO, lalu simpan nomor SRL di sini. SRL lalu divalidasi Admin Warehouse; barang yang dikeluarkan kembali ke Pool.', '<b>SRL</b>: pantau barang yang sudah datang. Tutup sisa jika supplier tidak mengirim.', '<b>Di warehouse</b>: cek status barang yang sudah tiba, milik siapa, dan sudah berapa lama; tab Sudah diambil menunjukkan siapa yang mengambil dan kapan.', '<b>Semua request</b>: cari request departemen Anda.', '<b>Pemohon</b>: tambah, ubah nama, atau nonaktifkan pemohon; banyak nama sekaligus lewat <b>Impor banyak</b> (tempel kolom ID dan Nama dari Excel). Pemohon dipilih di form request; yang nonaktif tidak muncul di pilihan.', '<b>Pengguna</b>: kelola akun dan nomor WhatsApp.'],
  'Admin Warehouse': ['<b>Validasi SRL</b>: barang yang sama persis dengan laporan Monitoring (No. SRL, kode, jumlah, satuan) divalidasi otomatis. Periksa hanya yang tersisa: barang yang tidak sesuai bisa <b>dikeluarkan</b> (wajib alasan, kembali ke Pool Admin Dept), lalu tekan <b>Validasi SRL</b>.', '<b>Kedatangan</b>: pilih SRL (cari, filter, atau tombol ‹ ›), lalu catat barang yang tiba. Lengkap semua? Tekan <b>Semua datang sesuai jumlah</b>.', '<b>Serah terima</b>: barang dikelompokkan per pemohon (cari dengan nama). Tekan <b>Serahkan semua</b> untuk satu penerima, atau kirim pengingat WA.', '<b>Pengingat</b>: daftar pemohon yang barangnya belum diambil lebih dari 1 minggu (batas bisa diubah). Kirim lewat WhatsApp atau catat manual; setiap pengingat tersimpan di <b>Riwayat pengingat</b>.', '<b>Katalog</b>: lihat stok, tambah atau ubah barang (kode, satuan, lead time, buffer). Data asli bisa ditempel dari Excel lewat <b>Impor dari Excel</b>.', '<b>Pengguna</b>: kelola akun dan nomor WhatsApp.'],
}

export function HelpSheet() {
  const { me, setUi } = useApp()
  const close = () => setUi({ help: false })
  return (
    <>
      <div className="scrim" onClick={close} />
      <Dialog label="Cara pakai">
        <h2>Cara pakai</h2>
        <ol style={{ paddingLeft: 20, margin: '0 0 14px', display: 'grid', gap: 8 }}>
          {/* teks bantuan statis milik aplikasi (bukan input pengguna) */}
          {HELP[me.role].map((s, n) => <li key={n} dangerouslySetInnerHTML={{ __html: s }} />)}
        </ol>
        <div className="acts"><button className="btn grow" onClick={close}>Mengerti</button></div>
      </Dialog>
    </>
  )
}
