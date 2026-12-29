import { useCallback, useEffect, useState } from 'react'
import SKRIP from '../../spreadsheet/Salinan.gs?raw'
import { PLANT, SUPABASE_KEY, SUPABASE_URL } from '../config'
import { useApp } from '../store'
import { lalu, minsAgo, tglJam } from '../lib/utils'
import { Confirm, Pill, copyText } from './ui'

export const LEMBAR = ['Request', 'Kedatangan', 'Serah terima', 'Monitoring', 'Katalog', 'Pemohon', 'Pengguna']
// Tautan Spreadsheet -> ID file. Kosong = buat file baru; null = tautannya salah.
export const idFile = t => {
  const s = String(t || '').trim()
  if (!s) return ''
  const m = s.match(/^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/)
  return m ? m[1] : null
}
export const buatSkrip = ({ kunci, file = '', lembar = LEMBAR, url = SUPABASE_URL, key = SUPABASE_KEY }) =>
  Object.entries({ __KUNCI__: kunci, __URL_DB__: url, __KEY_DB__: key, __FILE__: file, __PILIHAN__: lembar.join(',') }).reduce((s, [a, b]) => s.replace(a, () => b), SKRIP)

// Tiap plant mengatur Spreadsheet-nya sendiri: pilih isi dan file tujuan, lalu aplikasi membuatkan skrip yang siap tempel.
export function SalinanSheet({ api }) {
  const { toast } = useApp()
  const [d, setD] = useState(undefined) // undefined = memuat, null = belum dipasang di database
  const [err, setErr] = useState('')
  const [atur, setAtur] = useState(false)
  const [link, setLink] = useState('')
  const [pilih, setPilih] = useState(LEMBAR)
  const [skrip, setSkrip] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => api.salinan('info').then(x => { setD(x); setErr('') }, e => { setErr(e.message); setD({}) }), [api])
  useEffect(() => { load() }, [load])

  const file = idFile(link)
  const buat = async () => {
    setBusy(true)
    try {
      const r = await api.salinan('buat')
      setSkrip(buatSkrip({ kunci: r.kunci, file, lembar: pilih }))
      load()
    } catch (e) { toast(e.message, true) }
    setBusy(false)
  }
  const putus = async () => {
    try { setD(await api.salinan('putus')); setSkrip(''); setAtur(false); toast('Salinan otomatis dihentikan. File Spreadsheet tidak dihapus.') } catch (e) { toast(e.message, true) }
  }
  if (d === undefined) return null
  const gagal = d?.terakhir && d.status != 'Berhasil'
  const macet = d?.terakhir && minsAgo(d.terakhir) > 180 // jadwalnya tiap jam
  return (
    <div className="row sto-card sal">
      <div className="sto-top">
        <b>Salinan ke Spreadsheet{PLANT ? ' ' + PLANT : ''}</b>
        {d?.ada ? <Pill t={gagal ? 't-bad' : macet || !d.terakhir ? 't-warn' : 't-ok'}>{gagal ? 'Gagal' : macet ? 'Terhenti' : d.terakhir ? 'Aktif' : 'Belum aktif'}</Pill> : null}
      </div>
      {err ? <p className="t-bad-tx" role="alert">{err}</p> : null}
      {d === null ? <p className="mut">Belum tersedia di database ini. Jalankan supabase/pasang-3-plant.sql di Supabase &gt; SQL Editor.</p> : null}
      {d?.ada && d.terakhir ? <p className="mut">Terakhir disalin {tglJam(d.terakhir)} ({lalu(minsAgo(d.terakhir))}).{gagal ? ' ' + d.status : ''}{macet && !gagal ? ' Buka project Apps Script-nya, lalu jalankan lagi fungsi pasang.' : ''}</p> : null}
      {d && !d.ada ? <p className="mut">Data plant ini disalin otomatis tiap jam ke Google Spreadsheet milik Anda, sekaligus menjadi arsip. Perlu dipasang sekali, di laptop.</p> : null}
      {d?.ada && !d.terakhir && !skrip ? <p className="mut">Skrip sudah dibuat {tglJam(d.dibuat)}, tetapi belum pernah berjalan. Skrip hilang? Buat lagi di bawah.</p> : null}

      {d && atur && !skrip ? (
        <div className="f">
          <label>Tautan Spreadsheet tujuan (opsional)
            <input value={link} onChange={e => setLink(e.target.value)} placeholder="Kosongkan untuk dibuatkan file baru" inputMode="url" aria-invalid={file === null ? 'true' : undefined} />
            {file === null ? <small className="t-bad-tx">Tautan harus berawalan https://docs.google.com/spreadsheets/d/</small> : null}
          </label>
          <fieldset className="sal-l"><legend>Yang disalin</legend>
            {LEMBAR.map(l => <label className="chk" key={l}><input type="checkbox" checked={pilih.includes(l)} onChange={e => setPilih(p => LEMBAR.filter(x => (x == l ? e.target.checked : p.includes(x))))} />{l}</label>)}
          </fieldset>
          {d.ada ? <p className="mut">Skrip lama langsung berhenti begitu skrip baru dibuat.</p> : null}
        </div>
      ) : null}
      {skrip ? (
        <>
          <ol className="sal-s">
            <li>Salin skrip dengan tombol di bawah. Skrip hanya tampil sekali.</li>
            <li>Buka <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> dengan akun Google plant ini, hapus isinya, lalu tempel.</li>
            <li>Tekan Simpan, pilih fungsi <b>pasang</b>, tekan <b>Run</b>, lalu beri izin.</li>
          </ol>
          <p className="mut">Skrip berisi kunci untuk membaca data plant ini, jadi jangan dibagikan. Yang dibagikan cukup file Spreadsheet-nya.</p>
        </>
      ) : null}
      {d ? (
        <div className="acts">
          {skrip ? <button className="btn" onClick={() => copyText(skrip, toast)}>Salin skrip</button>
            : atur ? <button className="btn" onClick={buat} disabled={busy || file === null || !pilih.length}>{busy ? 'Membuat…' : 'Buat skrip'}</button>
              : <button className={'btn' + (d.ada ? ' alt' : '')} onClick={() => setAtur(true)}>{d.ada ? 'Atur ulang' : 'Hubungkan Spreadsheet'}</button>}
          {d.ada && d.url && !atur ? <a className="btn alt" href={d.url} target="_blank" rel="noreferrer">Buka Spreadsheet</a> : null}
          {atur ? <button className="btn alt" onClick={() => { setAtur(false); setSkrip(''); load() }}>{skrip ? 'Selesai' : 'Batal'}</button> : null}
          {d.ada && !atur ? <Confirm className="btn bad" onConfirm={putus}>Hentikan</Confirm> : null}
        </div>
      ) : null}
    </div>
  )
}
