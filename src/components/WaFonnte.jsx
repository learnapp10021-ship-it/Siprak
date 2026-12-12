import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { wa as waApi } from '../lib/api'
import { Pill } from './ui'
import { tafsirHasil } from '../lib/wa'
import { tglJam } from '../lib/utils'

const tunda = ms => new Promise(r => setTimeout(r, ms))

// Pengaturan notifikasi WhatsApp (Fonnte) untuk Admin Warehouse, di menu Pengguna.
// Token dikirim ke server saja dan tidak pernah dibaca kembali (hanya 4 karakter terakhir untuk memastikan token mana yang tersimpan).
export function WaFonnte({ api = waApi, jeda = 1500 }) {
  const { setUi, toast } = useApp()
  const [cfg, setCfg] = useState(null)
  const [err, setErr] = useState('')
  const [tok, setTok] = useState('')
  const [aktif, setAktif] = useState(false)
  const [templ, setTempl] = useState('')
  const [busy, setBusy] = useState(false)
  const [no, setNo] = useState('')
  const [uji, setUji] = useState(null) // { s, t }
  const [log, setLog] = useState([])
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, []) // true lagi saat dipasang ulang

  const muat = useCallback(async () => {
    if (!api) return
    try {
      const c = await api.get()
      if (!alive.current) return
      setCfg(c); setAktif(!!c.aktif); setTempl(c.templ || ''); setErr('')
      api.log(8).then(l => alive.current && setLog(Array.isArray(l) ? l : [])).catch(() => {})
    } catch (e) {
      if (alive.current) setErr(pesan(e))
    }
  }, [api])
  useEffect(() => { muat() }, [muat])

  if (!api) return null

  const simpan = async (extra = {}) => {
    setBusy(true); setErr('')
    try {
      await api.set({ token: tok, aktif, templ, ...extra })
      if (!alive.current) return
      setTok('')
      toast(extra.hapusToken ? 'Token dihapus. Notifikasi WhatsApp nonaktif.' : 'Pengaturan WhatsApp disimpan.')
      await muat()
    } catch (e) {
      if (alive.current) setErr(pesan(e))
    }
    if (alive.current) setBusy(false)
  }

  const kirimUji = async () => {
    setBusy(true); setErr(''); setUji({ s: 'tunggu', t: 'Mengirim…' })
    try {
      const r = await api.test(no)
      let h = null
      for (let i = 0; i < 6; i++) {
        h = await api.hasil(r.req_id)
        if (tafsirHasil(h).s != 'tunggu') break
        await tunda(jeda)
        if (!alive.current) return
      }
      if (!alive.current) return
      const t = tafsirHasil(h)
      setUji(t.s == 'tunggu' ? { s: 'tunggu', t: 'Pesan sudah diantre. Balasan Fonnte belum masuk; cek WhatsApp sebentar lagi atau lihat Riwayat.' } : t)
      api.log(8).then(l => alive.current && setLog(Array.isArray(l) ? l : [])).catch(() => {})
    } catch (e) {
      if (alive.current) { setUji(null); setErr(pesan(e)) }
    }
    if (alive.current) setBusy(false)
  }

  const status = !cfg ? null : !cfg.token_set ? ['t-warn', 'Token belum diisi'] : cfg.aktif ? ['t-ok', 'Aktif'] : ['t-gray', 'Nonaktif']
  const pen = cfg ? cfg.penerima || [] : []
  const siap = pen.filter(p => p.ok).length
  const berubah = cfg && (tok.trim() !== '' || aktif !== !!cfg.aktif || templ !== (cfg.templ || ''))

  return (
    <details className="row wa-cfg">
      <summary>Notifikasi WhatsApp (Fonnte) {status ? <Pill t={status[0]}>{status[1]}</Pill> : null}</summary>
      <p className="mut">
        Saat laporan kedatangan QAD disimpan, Admin Dept di tiap departemen otomatis dikirimi WhatsApp berisi barang yang datang.
        Nomor WA tiap admin diatur di daftar pengguna di bawah (ketuk nama, isi Nomor WhatsApp).
      </p>
      {err ? <div className="login-err" role="alert">{err}</div> : null}
      {!cfg && !err ? <p className="mut" role="status">Memuat…</p> : null}
      {cfg ? (
        <>
          {cfg.pg_net === false ? <div className="qad-banner t-warn" role="alert">Ekstensi pg_net belum aktif di Supabase. Aktifkan di Database &gt; Extensions &gt; pg_net, lalu muat ulang halaman ini.</div> : null}
          <ol className="wa-steps">
            <li>Di akun Fonnte, hubungkan nomor WhatsApp pengirim (menu Device sampai statusnya Connected), lalu salin <b>Token</b> device itu.</li>
            <li>Tempel token di bawah, centang <b>Kirim notifikasi</b>, tekan <b>Simpan</b>.</li>
            <li>Kirim <b>pesan uji</b> ke nomor Anda untuk memastikan berhasil.</li>
          </ol>
          <div className="f">
            <label>Token Fonnte
              <input type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={tok} onChange={e => setTok(e.target.value)}
                placeholder={cfg.token_set ? `Tersimpan (berakhiran ${cfg.token_tail}). Kosongkan bila tidak diganti` : 'Tempel token dari akun Fonnte'} />
            </label>
            <label className="chk">
              <input type="checkbox" checked={aktif} onChange={e => setAktif(e.target.checked)} disabled={!cfg.token_set && tok.trim() === ''} />
              Kirim notifikasi saat kedatangan diimpor
            </label>
            <details>
              <summary>Ubah isi pesan (opsional)</summary>
              <label>Templat pesan
                <textarea rows={7} value={templ} onChange={e => setTempl(e.target.value)} placeholder={cfg.templ_default} maxLength={1500} />
              </label>
              <p className="mut">Kosongkan untuk memakai pesan bawaan. Bisa memakai: <code>{'{dept}'}</code> <code>{'{tanggal}'}</code> <code>{'{daftar}'}</code> (daftar barang) <code>{'{jumlah}'}</code> (jumlah item).</p>
              {templ ? <button type="button" className="btn alt" onClick={() => setTempl('')}>Pakai pesan bawaan</button> : null}
            </details>
          </div>
          <div className="acts">
            <button type="button" className="btn grow" disabled={busy || !berubah} onClick={() => simpan()}>{busy ? 'Memproses…' : 'Simpan'}</button>
            {cfg.token_set ? <button type="button" className="btn alt" disabled={busy} onClick={() => simpan({ hapusToken: true, token: '', aktif: false })}>Hapus token</button> : null}
          </div>

          <h3 className="wa-h">Pesan uji</h3>
          <div className="f">
            <label>Nomor WhatsApp tujuan
              <input type="tel" inputMode="tel" value={no} onChange={e => setNo(e.target.value)} placeholder="081234567890" />
            </label>
          </div>
          <div className="acts">
            <button type="button" className="btn alt" disabled={busy || !cfg.token_set || !no.trim()} onClick={kirimUji}>Kirim pesan uji</button>
          </div>
          {!cfg.token_set ? <p className="mut">Simpan token dulu sebelum mengirim pesan uji.</p> : null}
          {uji ? <div className={'qad-banner ' + (uji.s == 'ok' ? 't-ok' : uji.s == 'gagal' ? 't-bad' : 't-warn')} role="status">{uji.t}</div> : null}

          <h3 className="wa-h">Penerima (Admin Dept) · {siap} dari {pen.length} siap</h3>
          {pen.length ? pen.map(p => (
            <div key={p.id} className="wa-pen">
              <span><b>{p.n}</b> <small className="mut">{p.dept}</small></span>
              {p.ok ? <Pill t="t-ok">Siap</Pill> : <button type="button" className="chip" onClick={() => setUi({ eu: p.id, self: false })}>Isi nomor WA</button>}
            </div>
          )) : <p className="mut">Belum ada pengguna dengan peran Admin Dept.</p>}

          {log.length ? (
            <>
              <h3 className="wa-h">Riwayat pengiriman</h3>
              {log.map(l => {
                const t = l.ket == 'Dikirim ke Fonnte' || l.ket == 'Pesan uji' ? (l.galat || l.status ? tafsirHasil({ ada: true, status: l.status, body: l.body, galat: l.galat }) : { s: 'tunggu', t: 'Menunggu balasan' }) : { s: 'gagal', t: l.ket }
                return (
                  <div key={l.id} className="wa-pen">
                    <span><b>{l.dept}</b> <small className="mut">{tglJam(l.at)}{l.n_item ? ` · ${l.n_item} item` : ''}</small></span>
                    <Pill t={t.s == 'ok' ? 't-ok' : t.s == 'gagal' ? 't-bad' : 't-gray'}>{t.s == 'ok' ? 'Terkirim' : t.s == 'gagal' ? 'Gagal' : 'Diproses'}</Pill>
                  </div>
                )
              })}
            </>
          ) : null}
        </>
      ) : null}
    </details>
  )
}

const pesan = e => {
  const m = String((e && e.message) || e || '')
  return /nrb_wa_|schema cache|does not exist|wa_cfg/i.test(m) ? 'Database belum diperbarui. Jalankan supabase/migrasi-wa-fonnte.sql di Supabase > SQL Editor.' : m || 'Gagal.'
}
