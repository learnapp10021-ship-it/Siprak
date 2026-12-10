import { useRef, useState } from 'react'
import { useApp, useStatus } from '../store'
import { qad, wa } from '../lib/api'
import { ringkasKirim } from '../lib/wa'
import { readQadFile, statusOf } from '../lib/qad'
import { Pill, useMore } from './ui'

// Unggah laporan QAD/ERO. Klien hanya membaca file, mengirim baris ke server (rpc), dan menampilkan hasilnya.
// Semua pencocokan, pembagian jatah, anti-ganda, dan penentuan status dilakukan di SERVER.
const CFG = {
  kedatangan: {
    judul: 'Unggah laporan QAD',
    info: 'Pilih file laporan QAD "Receipt PO Transactions" (.xlsx, sheet Data). Hasil tampil dulu sebagai pratinjau; data baru tersimpan setelah Anda menekan Simpan.',
    kolom: [['Supplier', ['supplier', 'sort_name'], 'supplier'], ['PO', ['po', 'purchase_order'], 'po'], ['Item', ['item', 'kode'], 'item']],
  },
  serah: {
    judul: 'Unggah laporan pengeluaran per SRL',
    info: 'Pilih file laporan pengeluaran per SRL (.xls). Baris judul grup dan SUB TOTAL/GRAND TOTAL dilewati otomatis. Hasil tampil dulu sebagai pratinjau; data baru tersimpan setelah Anda menekan Simpan.',
    kolom: [['SRL', ['srl', 'no'], 'srl'], ['Kode', ['kode', 'item'], 'kode']],
  },
}

const pick = (o, keys) => {
  for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k]
  return undefined
}
const fmt = v => {
  if (v == null || v === '') return '—'
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('id-ID', { maximumFractionDigits: 4 }) : String(v)
}
const DICATAT = ['qty_dicatat', 'dicatat', 'qty_catat', 'qtyDicatat', 'catat']
const SISA = ['belum_teralokasi', 'belum_dicatat', 'sisa', 'qty_sisa', 'sisa_jatah']

export function QadUpload({ kind, upload, onSaved }) {
  const cfg = CFG[kind]
  const call = upload || (qad && qad[kind])
  const [ph, setPh] = useState('idle') // idle | reading | previewing | preview | saving | saved | error
  const [name, setName] = useState('')
  const [parsed, setParsed] = useState(null)
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [flt, setFlt] = useState('')
  const run = useRef(0)

  const reset = () => { run.current++; setPh('idle'); setName(''); setParsed(null); setRes(null); setErr(''); setFlt('') }

  const onFile = async e => {
    const f = e.target.files && e.target.files[0]
    e.target.value = '' // file yang sama boleh dipilih lagi
    if (!f) return
    const my = ++run.current
    setName(f.name); setParsed(null); setRes(null); setErr(''); setFlt(''); setPh('reading')
    const p = await readQadFile(f, kind)
    if (my !== run.current) return
    if (p.err) { setErr(p.err); setPh('error'); return }
    setParsed(p)
    setPh('previewing')
    try {
      const r = await call(p.rows, true)
      if (my !== run.current) return
      setRes(r || {})
      setPh('preview')
    } catch (x) {
      if (my !== run.current) return
      setErr('Pratinjau gagal: ' + (x.message || x)); setPh('error')
    }
  }

  const save = async () => {
    if (ph !== 'preview' || !parsed) return
    const my = ++run.current
    setPh('saving'); setErr('')
    try {
      const r = await call(parsed.rows, false)
      if (my !== run.current) return
      setRes(r || {})
      setPh('saved')
      onSaved && onSaved()
    } catch (x) {
      if (my !== run.current) return
      setErr('Gagal menyimpan: ' + (x.message || x) + ' Data belum berubah. Coba lagi.'); setPh('preview')
    }
  }

  const baris = Array.isArray(res?.baris) ? res.baris : []
  // Server mengurutkan hasil sendiri (tanggal, ref); cocokkan ke baris kiriman lewat kunci, bukan urutan
  const kunci = r => (kind == 'serah' ? [r.srl, r.kode, r.tgl].join('|') : r.ref)
  const bySrc = new Map((parsed ? parsed.rows : []).map(r => [kunci(r), r]))
  const ringkas = Object.entries(res?.ringkas || {}).filter(([, v]) => typeof v === 'number')
  const list = baris.map(b => ({ b, src: bySrc.get(kunci(b)) || null })).filter(x => !flt || x.b.status === flt)
  const [shown, more] = useMore(list, 30)
  const busy = ph === 'reading' || ph === 'previewing' || ph === 'saving'

  if (!call) return null

  return (
    <details className="row qad">
      <summary>{cfg.judul}</summary>
      <p className="mut">{cfg.info}</p>
      <label className="btn alt qad-pick" aria-disabled={busy ? 'true' : undefined}>
        {name ? 'Pilih file lain' : 'Pilih file'}
        <input className="qad-file" type="file" accept=".xlsx,.xls,.csv" onChange={onFile} disabled={busy} />
      </label>
      {name ? <p className="qad-name">{name}</p> : null}
      {ph === 'reading' ? <p role="status" className="mut">Membaca file…</p> : null}
      {ph === 'previewing' ? <p role="status" className="mut">Memeriksa {parsed.rows.length} baris di server…</p> : null}
      {parsed && ph !== 'reading' ? (
        <p className="mut">{parsed.rows.length} baris terbaca{parsed.dilewati ? `, ${parsed.dilewati} baris dilewati (judul/total/tanpa kode)` : ''}.</p>
      ) : null}
      {err ? <div className="login-err" role="alert">{err}</div> : null}

      {res && (ph === 'preview' || ph === 'saving' || ph === 'saved') ? (
        <>
          <div className={'qad-banner ' + (ph === 'saved' ? 't-ok' : 't-warn')} role="status">
            {ph === 'saved'
              ? (res.disimpan === false ? 'Server tidak menandai data tersimpan. Periksa hasil di bawah.' : 'Tersimpan. Data aplikasi dimuat ulang.')
              : 'Pratinjau, belum tersimpan.'}
          </div>
          <div className="stbar" role="img" aria-label={'Proporsi status: ' + ringkas.filter(([, n]) => n > 0).map(([k, n]) => statusOf(k)[0] + ' ' + n).join(', ')}>
            {ringkas.filter(([, n]) => n > 0).map(([k, n]) => {
              const t = statusOf(k)[1]
              return <i key={k} className={t == 't-ok' ? 'ok' : t == 't-bad' ? 'bad' : t == 't-gray' ? '' : 'mid'} style={{ flexGrow: n, flexBasis: 0 }} />
            })}
          </div>
          <div className="qad-sum" role="group" aria-label="Ringkasan per status">
            <button type="button" className="chip" aria-pressed={!flt} onClick={() => setFlt('')}>Semua {baris.length}</button>
            {ringkas.map(([k, n]) => {
              const [lbl, t] = statusOf(k)
              return <button type="button" key={k} className={'chip ' + t} aria-pressed={flt === k} onClick={() => setFlt(flt === k ? '' : k)}>{lbl} {n}</button>
            })}
          </div>
          {list.length ? (
            <div className="qad-wrap">
              <table className="qt">
                <thead>
                  <tr>
                    <th>Status</th>
                    {cfg.kolom.map(c => <th key={c[0]}>{c[0]}</th>)}
                    <th className="num">Qty file</th><th className="num">Dicatat</th><th className="num">Sisa</th><th>Alasan</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ b, src }, i) => {
                    const [lbl, t] = statusOf(b.status)
                    return (
                      <tr key={i}>
                        <td data-l="Status"><Pill t={t}>{lbl}</Pill></td>
                        {cfg.kolom.map(c => <td key={c[0]} data-l={c[0]}>{String(pick(b, c[1]) ?? src?.[c[2]] ?? '—')}</td>)}
                        <td className="num" data-l="Qty file">{fmt(pick(b, ['qty']) ?? src?.qty)}</td>
                        <td className="num" data-l="Dicatat">{fmt(pick(b, DICATAT))}</td>
                        <td className="num" data-l="Sisa">{fmt(pick(b, SISA))}</td>
                        <td data-l="Alasan">{b.alasan || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {more}
            </div>
          ) : <p className="mut">Tidak ada baris dengan status ini.</p>}
        </>
      ) : null}

      <div className="qad-act">
        {ph === 'preview' ? <button type="button" className="btn" onClick={save} disabled={!baris.length}>Simpan hasil ini</button> : null}
        {ph === 'saving' ? <button type="button" className="btn" disabled>Menyimpan…</button> : null}
        {ph === 'saved' || ph === 'error' || ph === 'preview' ? <button type="button" className="btn alt" onClick={reset}>{ph === 'saved' ? 'Selesai' : 'Batal'}</button> : null}
      </div>
    </details>
  )
}

// Versi terhubung ke aplikasi: setelah tersimpan, data dimuat ulang dari database.
// Untuk kedatangan: setelah tersimpan, minta server mengirim WhatsApp (Fonnte) ke Admin Dept tiap departemen.
// Kegagalan notifikasi tidak membatalkan unggahan (data sudah tersimpan); hanya diberi tahu lewat toast.
export function QadConnected({ kind, notify = wa, upload }) {
  const { refresh } = useStatus()
  const { toast } = useApp()
  const onSaved = async () => {
    refresh()
    if (kind != 'kedatangan' || !notify) return
    try {
      const m = ringkasKirim(await notify.kedatangan())
      if (m) toast(m.teks, m.galat ? true : undefined)
    } catch (e) {
      // Migrasi WhatsApp belum dijalankan = fitur belum dipakai: jangan ganggu Admin Warehouse dengan galat
      if (/nrb_wa_kedatangan|schema cache|does not exist/i.test(String((e && e.message) || e))) return
      toast('Kedatangan tersimpan, tetapi notifikasi WhatsApp gagal: ' + (e.message || e), true)
    }
  }
  return <QadUpload kind={kind} upload={upload} onSaved={onSaved} />
}
