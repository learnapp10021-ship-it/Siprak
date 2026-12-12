import { useMemo, useState } from 'react'
import { Dialog } from './Dialog'
import { parsePaste } from '../lib/itemSearch'

// Tempel daftar barang (dari Excel/WhatsApp): satu baris satu barang, "kode [tab/spasi] jumlah". Pratinjau langsung sebelum ditambahkan.
export function PasteItems({ items, room, onDone, onClose }) {
  const [text, setText] = useState('')
  const { rows, salah } = useMemo(() => parsePaste(text, items), [text, items])
  const muat = rows.slice(0, room)
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <Dialog label="Tempel daftar barang" className="sheet pst">
        <h2>Tempel daftar barang</h2>
        <p className="mut">Satu baris satu barang: kode lalu jumlah. Bisa disalin langsung dari Excel (dua kolom) atau diketik, misalnya <code>BRG-204 12</code>.</p>
        <textarea
          className="pst-t" rows={8} autoFocus value={text} onChange={e => setText(e.target.value)} aria-label="Daftar kode dan jumlah"
          placeholder={'BRG-204\t12\nOLI-010\t3\nAPD-007\t20'}
        />
        <div className="pst-r" aria-live="polite">
          {text.trim() ? (
            <>
              <p><b>{rows.length}</b> barang dikenali{salah.length ? <>, <b className="bad">{salah.length}</b> baris tidak bisa dibaca</> : null}.</p>
              {rows.length > room ? <p className="bad">Maksimal 50 barang per request: {rows.length - room} barang tidak akan ditambahkan.</p> : null}
              {rows.some(r => r.qty === '') ? <p className="mut">Barang tanpa jumlah tetap ditambahkan; jumlahnya diisi kemudian.</p> : null}
              {salah.length ? <ul className="pst-e">{salah.slice(0, 5).map(s => <li key={s.no}>Baris {s.no}: {s.teks}. {s.alasan}.</li>)}{salah.length > 5 ? <li>dan {salah.length - 5} lainnya.</li> : null}</ul> : null}
            </>
          ) : null}
        </div>
        <div className="acts">
          <button type="button" className="btn alt" onClick={onClose}>Batal</button>
          <button type="button" className="btn grow" disabled={!muat.length} onClick={() => onDone(muat)}>{muat.length ? `Tambahkan ${muat.length} barang` : 'Tempel daftar dulu'}</button>
        </div>
      </Dialog>
    </>
  )
}
