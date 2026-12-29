import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { sys } from '../lib/api'
import { Hd, Pill } from '../components/ui'
import { tglJam, lalu, minsAgo } from '../lib/utils'
import { SalinanSheet } from '../components/SalinanSheet'
import { fmtBytes, statusOf, unduhBackup } from '../lib/storage'

const LABEL = { ok: ['t-ok', 'Aman'], warn: ['t-warn', 'Perlu diperhatikan'], bad: ['t-bad', 'Hampir penuh'] }
const pesanGalat = e => {
  const m = String((e && e.message) || e || '')
  return /nrb_db_usage|nrb_backup_now|schema cache|does not exist/i.test(m)
    ? 'Database belum diperbarui. Jalankan supabase/migrasi-penyimpanan.sql di Supabase > SQL Editor.'
    : m || 'Gagal.'
}

// Menu Penyimpanan (admin): sisa penyimpanan database, ukuran per tabel, dan backup.
export function VSys({ api = sys }) {
  const { toast } = useApp()
  const [st, setSt] = useState({ k: api ? 'load' : 'off', u: null, err: '' })
  const [busy, setBusy] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const load = useCallback(async () => {
    if (!api) return
    setSt(s => ({ ...s, k: 'load' }))
    try {
      const u = await api.usage()
      if (alive.current) setSt({ k: 'ok', u, err: '' })
    } catch (e) {
      if (alive.current) setSt(s => ({ ...s, k: 'err', err: pesanGalat(e) }))
    }
  }, [api])
  useEffect(() => { load() }, [load])

  const snap = async () => {
    setBusy('snap')
    try {
      const r = await api.backupNow()
      if (r && r.ok) toast(`Snapshot tersimpan: ${r.tabel} tabel, ${r.baris} baris.`)
      else if (r && r.dilewati == 'penuh') toast('Snapshot dilewati: database sudah hampir penuh. Unduh backup Excel dulu, lalu kurangi data.', true)
      else toast('Snapshot dilewati.')
    } catch (e) {
      toast(pesanGalat(e), true)
    }
    if (alive.current) { setBusy(''); load() }
  }
  const unduh = async () => {
    setBusy('dl')
    try {
      const r = await unduhBackup(api)
      toast(`Backup diunduh: ${r.nama} (${r.tabel} tabel, ${r.baris} baris).`)
    } catch (e) {
      toast(pesanGalat(e), true)
    }
    if (alive.current) setBusy('')
  }

  if (st.k == 'off') return <><Hd t="Penyimpanan" /><p className="mut">Hanya tersedia bila aplikasi terhubung ke Supabase.</p></>
  const u = st.u
  const s = u ? statusOf(u) : null
  const [tone, lbl] = s ? LABEL[s.level] : ['t-gray', 'Memuat']
  return (
    <>
      <Hd t="Penyimpanan" s="Sisa ruang database, backup, dan salinan Spreadsheet." />
      {st.err ? <div className="login-err" role="alert">{st.err}</div> : null}
      {u ? (
        <div className="row sto-card">
          <div className="sto-top">
            <b>{fmtBytes(u.bytes)} <span className="mut">dari {fmtBytes(u.limit)}</span></b>
            <Pill t={tone}>{lbl}</Pill>
          </div>
          <div className={'sto-bar ' + s.level} role="progressbar" aria-label="Penyimpanan database terpakai" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.pct))}>
            <i style={{ width: Math.min(100, s.pct) + '%' }} />
          </div>
          <p className="sto-sisa"><b>Sisa {fmtBytes(s.sisa)}</b> · {s.pctText} terpakai</p>
          {s.level == 'bad' ? <p className="mut">Segera tindak: unduh backup di bawah, lalu kurangi data. Saat sisa di bawah 5%, snapshot di database dilewati agar tidak memenuhi sisa ruang.</p> : null}
          {s.level == 'warn' ? <p className="mut">Mulai terisi. Pantau ukuran tabel di bawah untuk melihat bagian yang paling besar.</p> : null}
        </div>
      ) : st.k == 'load' ? <p className="mut" role="status">Memuat…</p> : null}

      {u ? (
        <details className="row" open>
          <summary>Ukuran per tabel</summary>
          <ul className="sto-list">
            {(u.tables || []).map(t => (
              <li key={t.t}><span>{t.t}</span><span className="mut">{fmtBytes(t.bytes)}{t.rows ? ` · ±${Number(t.rows).toLocaleString('id-ID')} baris` : ''}</span></li>
            ))}
            {u.lain > 0 ? <li><span>Sistem dan lainnya</span><span className="mut">{fmtBytes(u.lain)}</span></li> : null}
          </ul>
        </details>
      ) : null}

      <div className="row sto-card">
        <b>Backup</b>
        <p className="mut">
          Snapshot di database: {u && u.last_backup ? <>terakhir {tglJam(u.last_backup)} ({lalu(minsAgo(u.last_backup))}), {u.backups} tersimpan, memakai {fmtBytes(u.backup_bytes)}</> : 'belum ada'}.
          Dibuat otomatis tiap hari 03:00 WIB (bila pg_cron aktif), disimpan 7 hari. Isi: pengguna, request, barang, konsolidasi, SRL, kedatangan, serah terima, pengingat.
        </p>
        <p className="mut">Snapshot berada di database yang sama, jadi bukan pengganti salinan di luar. Unduh backup Excel secara berkala; saat penyimpanan merah, unduhan dibuat otomatis di perangkat admin yang membuka aplikasi.</p>
        <div className="acts">
          <button className="btn" onClick={unduh} disabled={!!busy || !api}>{busy == 'dl' ? 'Menyiapkan…' : 'Unduh backup (Excel)'}</button>
          <button className="btn alt" onClick={snap} disabled={!!busy || !api}>{busy == 'snap' ? 'Menyimpan…' : 'Snapshot sekarang'}</button>
          <button className="btn alt" onClick={load} disabled={st.k == 'load' || !!busy}>Muat ulang</button>
        </div>
      </div>
      {api?.salinan ? <SalinanSheet api={api} /> : null}
    </>
  )
}
