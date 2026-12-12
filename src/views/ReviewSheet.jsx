import { Dialog } from '../components/Dialog'
import { D } from '../lib/utils'

// Ringkasan barang sebelum request dikirim ke atasan (dipakai form HP dan desktop).
export function ReviewSheet({ rows, count, boss, pemohon, busy, onBack, onSend, onEdit }) {
  return (
    <>
      <div className="scrim" onClick={() => !busy && onBack()} />
      <Dialog label="Ringkasan request" className="sheet nf-sheet">
        <h2>Periksa sebelum diajukan</h2>
        <p className="nf-note">{boss ? <>Request dikirim ke atasan: <b>{boss.n}</b></> : 'Akun Anda belum punya atasan, request tidak bisa diajukan. Simpan sebagai draft.'}</p>
        {pemohon ? <p className="nf-note">Pemohon: <b>{pemohon}</b></p> : null}
        <ol className="nf-sum">
          {rows.map(({ x, um, nm }, i) => (
            <li key={i}>
              <span className="nf-no" aria-hidden="true">{i + 1}</span>
              <span className="nf-sm">
                <b>{nm}</b>
                <small>{x.qty} {um} · butuh {D(x.datang)}{x.urgent == 'Urgent' ? ' · Urgent' : ''}{x.tipe == 'Import' ? ' · Import' : ''}{x.baru ? ' · Item baru' : ''}</small>
              </span>
              <button type="button" className="nf-link" onClick={() => onEdit(i)}>Ubah</button>
            </li>
          ))}
        </ol>
        <div className="nf-sumt"><b>{count}</b> barang</div>
        <div className="acts">
          <button type="button" className="btn alt" disabled={busy} onClick={onBack}>Kembali</button>
          <button type="button" className="btn grow" disabled={busy} onClick={onSend}>{busy ? 'Mengirim…' : 'Kirim ke atasan'}</button>
        </div>
      </Dialog>
    </>
  )
}
