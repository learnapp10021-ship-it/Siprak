import { ItemPicker } from '../components/ItemPicker'
import { Hd, Pill, Confirm } from '../components/ui'
import { lineErrors, TIPE, URGENT } from '../lib/actions'
import { newLine } from '../store'
import { D, TODAY, addDays } from '../lib/utils'
import { PemohonPicker } from '../components/PemohonPicker'
import { StokPill, StokCek, StokMini } from '../components/StokInfo'
import './nrw.css'

const FIELDS = ['kode', 'nama', 'um', 'qty', 'datang', 'pakai']
const Err = ({ id, m }) => (m ? <span className="hint" id={id} aria-hidden="true">{m}</span> : null)
const bad = (m, id) => (m ? { 'aria-invalid': 'true', 'aria-describedby': id } : {})
// Pilihan tanggal cepat (satu klik) di bawah kolom tanggal; tanggal tetap bisa diketik/dipilih manual.
export const Cepat = ({ opts, value, onPick, label }) => (
  <div className="qd" role="group" aria-label={label}>
    {opts.map(([t, v]) => <button type="button" key={t} aria-pressed={value === v} onClick={() => onPick(v)}>{t}</button>)}
  </div>
)
// Enter di kolom isian pindah ke kolom berikutnya (seperti mengisi formulir AppSheet); Ctrl+Enter mengajukan.
const lanjut = (idBerikut, e) => {
  if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return
  const n = document.getElementById(idBerikut)
  if (n) { e.preventDefault(); n.focus() }
}
const Seg = ({ label, value, opts, onChange }) => (
  <div className="fld">
    <span className="fld-l">{label}</span>
    <div className="seg" role="group" aria-label={label}>
      {opts.map(o => <button type="button" key={o} className="chip" aria-pressed={value === o} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  </div>
)

// Buat request di desktop (>=1024px): kartu per barang berlabel jelas + ringkasan dan tombol ajukan yang selalu terlihat di kanan.
export function NewWide({ db, sel, me, pm, f, set, setUi, tried, save, sats }) {
  const boss = sel.user(me.boss)
  const adm = me.role == 'Admin Dept' // langsung ke Buat ERO, tanpa atasan dan tanpa draft
  const kirim = () => save(adm ? 'Disetujui' : 'Menunggu Approval')
  const rows = f.map(x => ({ x, e: lineErrors(sel, x), m: !x.baru && x.kode ? sel.mi(x.kode) : null }))
  const lengkap = rows.filter(r => !Object.keys(r.e).length).length
  const msgs = tried ? rows.flatMap((r, i) => FIELDS.concat(['tipe', 'urgent', 'spek', 'mesin', 'ket']).filter(k => r.e[k]).map(k => `Baris ${i + 1}: ${r.e[k]}`)) : []
  const add = () => {
    const baru = f.length
    setUi(st => ({ draft: [...st.draft, newLine()] }))
    setTimeout(() => { const el = document.getElementById(`nr-${baru}-kode`); if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }) } }, 60)
  }
  const kunci = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); kirim() } }
  return (
    <>
      <Hd t="Buat request" s={adm ? 'Pilih pemohon dan isi barang. Setelah disimpan, langsung lanjut ke Buat ERO.' : 'Isi barang, lalu ajukan ke atasan'} />
      <div className="nrw" onKeyDown={kunci}>
        <div className="nrw-main">
          {pm ? (
            <section className={'nrp' + (pm.err ? ' bad' : '')} aria-label="Pemohon">
              <div className="fld">
                <label htmlFor="nr-pemohon">{pm.need ? 'Pemohon (wajib)' : 'Pemohon'}</label>
                <PemohonPicker id="nr-pemohon" items={pm.list} value={pm.value} onChange={pm.set} invalid={!!pm.err} describedBy={pm.err ? 'nr-pemohon-e' : undefined} />
                <Err id="nr-pemohon-e" m={pm.err} />
                {!pm.need ? <p className="mut">Belum ada nama pemohon untuk departemen {me.dept}. {adm ? 'Tambahkan' : 'Admin Dept menambahkannya'} di menu Pengguna & Pemohon. Sementara, request tercatat atas nama akun Anda.</p> : !pm.list.length ? <p className="mut">Belum ada pemohon aktif. Minta Admin Dept menambahkan atau mengaktifkan di menu Pengguna & Pemohon.</p> : null}
              </div>
            </section>
          ) : null}
          <StokMini M={db.M} />
          {rows.map(({ x, e, m }, i) => {
            const id = k => `nr-${i}-${k}`
            const E = tried ? e : {}
            const full = !Object.keys(e).length
            const nonBuf = x.baru || (m && m.buf == '0')
            const min = x.baru ? TODAY : m ? addDays(TODAY, +m.lead) : TODAY
            return (
              <section key={i} className={'nrc' + (tried && !full ? ' bad' : '')} aria-label={`Barang ${i + 1}`}>
                <div className="nrc-h">
                  <span className="nrc-no" aria-hidden="true">{i + 1}</span>
                  <div className="nrc-t">
                    <b>{m ? m.n : x.baru ? x.nama || 'Item baru' : 'Barang belum dipilih'}</b>
                    <small className="mut">{m ? m.k : x.baru ? 'Kode sementara dibuat otomatis' : 'Pilih barang'}</small>
                  </div>
                  <span className={'nrc-st ' + (full ? 'ok' : tried ? 'bad' : '')}>{full ? 'Lengkap' : 'Belum lengkap'}</span>
                  <div className="nrc-x">
                    {f.length < 50 && <button type="button" className="lnk" onClick={() => setUi(st => ({ draft: [...st.draft.slice(0, i + 1), { ...st.draft[i] }, ...st.draft.slice(i + 1)] }))}>Salin</button>}
                    {f.length > 1 && <Confirm className="lnk bad" onConfirm={() => setUi(st => ({ draft: st.draft.filter((_, n) => n != i) }))}>Hapus</Confirm>}
                  </div>
                </div>
                <div className="nrc-g">
                  {x.baru ? (
                    <div className="fld c8">
                      <label htmlFor={id('nama')}>Nama barang</label>
                      <input id={id('nama')} value={x.nama || ''} onChange={ev => set(i, 'nama', ev.target.value)} placeholder="Contoh: BEARING 6204 2RS" {...bad(E.nama, id('nama') + '-e')} />
                      <Err id={id('nama') + '-e'} m={E.nama} />
                    </div>
                  ) : (
                    <div className="fld c8">
                      <label htmlFor={id('kode')}>Barang</label>
                      <ItemPicker id={id('kode')} label={`Barang, baris ${i + 1}`} items={db.M} value={x.kode} onChange={v => set(i, 'kode', v)} onPicked={() => setTimeout(() => document.getElementById(id('qty'))?.focus(), 30)} invalid={!!E.kode} describedBy={E.kode ? id('kode') + '-e' : undefined} />
                      <Err id={id('kode') + '-e'} m={E.kode} />
                    </div>
                  )}
                  <div className="fld c4 nrc-baru">
                    <label className="chk">
                      <input type="checkbox" checked={!!x.baru} onChange={ev => set(i, 'baru', ev.target.checked)} />
                      Item baru (belum ada article number)
                    </label>
                  </div>
                  {m ? (
                    <div className="c12 chips">
                      <StokPill m={m} />
                      <Pill t="t-info">{m.buf == '1' ? 'Buffer' : 'Non buffer'}</Pill>
                      <Pill t="t-vio">{m.kons == '1' ? 'Konsinyasi' : 'Non konsinyasi'}</Pill>
                      {m.cls ? <Pill t="t-gray">{m.cls}</Pill> : null}
                      <Pill t="t-gray">Paling cepat datang {m.lead} hari</Pill>
                    </div>
                  ) : null}
                  <div className="fld c3">
                    <label htmlFor={id('qty')}>Jumlah</label>
                    <input id={id('qty')} type="number" min="0" step="any" inputMode="decimal" value={x.qty} onChange={ev => set(i, 'qty', ev.target.value)} onKeyDown={ev => lanjut(id('datang'), ev)} {...bad(E.qty, id('qty') + '-e')} />
                    <Err id={id('qty') + '-e'} m={E.qty} />
                    <StokCek m={m} qty={x.qty} />
                  </div>
                  <div className="fld c3">
                    <label htmlFor={x.baru ? id('um') : undefined}>Satuan (UM)</label>
                    {x.baru ? (
                      <>
                        <input id={id('um')} list="nrw-um" value={x.um || ''} onChange={ev => set(i, 'um', ev.target.value)} placeholder="PC, SET, LB" {...bad(E.um, id('um') + '-e')} />
                        <Err id={id('um') + '-e'} m={E.um} />
                      </>
                    ) : <div className="nrc-ro">{m ? m.sat : '-'}</div>}
                  </div>
                  <div className="fld c3">
                    <label htmlFor={id('datang')}>Tanggal butuh</label>
                    <input id={id('datang')} type="date" min={TODAY} value={x.datang} onChange={ev => set(i, 'datang', ev.target.value)} onKeyDown={ev => lanjut(id('pakai'), ev)} {...bad(E.datang, id('datang') + '-e')} />
                    <Cepat label="Pilih tanggal butuh cepat" value={x.datang} onPick={v => set(i, 'datang', v)}
                      opts={[...(m && +m.lead > 0 ? [['Lead time', min]] : []), ['+3 hari', addDays(TODAY, 3)], ['+1 mgg', addDays(TODAY, 7)], ['+2 mgg', addDays(TODAY, 14)]]} />
                    {(m || x.baru) && !E.datang ? (x.datang && x.datang < min ? <span className="hint" style={{ color: 'var(--warn, #9a6700)' }}>Lebih cepat dari lead time normal ({m ? m.lead : 0} hari, sekitar {D(min)}). Tetap bisa diajukan, kedatangan bisa terlambat.</span> : <span className="hint mut">Lead time normal sekitar {D(min)}, tanggal bisa diubah</span>) : null}
                    <Err id={id('datang') + '-e'} m={E.datang} />
                  </div>
                  <div className="fld c3">
                    <label htmlFor={id('pakai')}>Tanggal pakai {nonBuf ? '(wajib)' : '(opsional)'}</label>
                    <input id={id('pakai')} type="date" value={x.pakai} onChange={ev => set(i, 'pakai', ev.target.value)} onKeyDown={ev => lanjut(id('mesin'), ev)} {...bad(E.pakai, id('pakai') + '-e')} />
                    {x.datang ? <Cepat label="Pilih tanggal pakai cepat" value={x.pakai} onPick={v => set(i, 'pakai', v)} opts={[['Sama dgn butuh', x.datang], ['+1 mgg', addDays(x.datang, 7)]]} /> : null}
                    <Err id={id('pakai') + '-e'} m={E.pakai} />
                  </div>
                  <Seg label="Type" value={x.tipe || 'Local'} opts={TIPE} onChange={v => set(i, 'tipe', v)} />
                  <Seg label="Prioritas" value={x.urgent || 'Non Urgent'} opts={URGENT} onChange={v => set(i, 'urgent', v)} />
                  <div className="fld c4">
                    <label htmlFor={id('mesin')}>Pengguna / Mesin (opsional)</label>
                    <input id={id('mesin')} value={x.mesin || ''} onChange={ev => set(i, 'mesin', ev.target.value)} placeholder="Contoh: PM 1000" {...bad(E.mesin, id('mesin') + '-e')} />
                    <Err id={id('mesin') + '-e'} m={E.mesin} />
                  </div>
                  <div className="fld c6">
                    <label htmlFor={id('spek')}>Spek/Type (opsional)</label>
                    <input id={id('spek')} value={x.spek || ''} onChange={ev => set(i, 'spek', ev.target.value)} {...bad(E.spek, id('spek') + '-e')} />
                    <Err id={id('spek') + '-e'} m={E.spek} />
                  </div>
                  <div className="fld c6">
                    <label htmlFor={id('ket')}>Keterangan detail (opsional)</label>
                    <input id={id('ket')} value={x.ket || ''} onChange={ev => set(i, 'ket', ev.target.value)} {...bad(E.ket, id('ket') + '-e')} />
                    <Err id={id('ket') + '-e'} m={E.ket} />
                  </div>
                </div>
              </section>
            )
          })}
          <datalist id="nrw-um">{sats.map(u => <option key={u} value={u} />)}</datalist>
          <button type="button" className="nrw-add" disabled={f.length >= 50} onClick={add}>+ Tambah barang <span className="mut">({f.length} dari 50)</span></button>
          <p className="mut rg-note">Item baru (belum ada article number) mendapat kode sementara NEW-0001, dst; Admin Warehouse mengisi article number kemudian. Buffer atau non buffer diambil dari master.</p>
        </div>
        <aside className="nrw-side" aria-label="Ringkasan request">
          <div className="nrw-box nrw-info" role="group" aria-label="Informasi request">
            <h3>Informasi request</h3>
            <dl>
              <div><dt>Pemohon</dt><dd>{pm?.list.find(p => p.id == pm.value)?.n || (pm?.need ? 'Belum dipilih' : me.n)}</dd></div>
              <div><dt>Departemen</dt><dd>{me.dept || '-'}</dd></div>
              {adm ? <div><dt>Dibuat oleh</dt><dd>{me.n}</dd></div> : <div><dt>Atasan</dt><dd>{boss ? boss.n : 'Belum ada'}</dd></div>}
              <div><dt>Tanggal</dt><dd>{D(TODAY)}</dd></div>
            </dl>
          </div>
          <div className="nrw-box">
            <h3>Ringkasan</h3>
            <p className="nrw-sum"><b>{f.length}</b> barang, <b>{lengkap}</b> sudah lengkap</p>
            <div className="nrw-bar" aria-hidden="true"><i style={{ width: Math.round((lengkap / f.length) * 100) + '%' }} /></div>
            {msgs.length ? (
              <div className="rg-err nrw-err" role="alert">
                <b>{msgs.length} isian perlu diperbaiki</b>
                <ul>{msgs.slice(0, 6).map((t, n) => <li key={n}>{t}</li>)}</ul>
                {msgs.length > 6 ? <span className="mut">dan {msgs.length - 6} lainnya.</span> : null}
              </div>
            ) : null}
          </div>
          <div className="nrw-act" role="group" aria-label="Simpan request">
            <button className="btn" onClick={kirim}>{adm ? 'Simpan, lanjut ke ERO' : 'Ajukan ke atasan'}</button>
            {adm ? null : <button className="btn alt" onClick={() => save('Draft')}>Simpan draft</button>}
            <small className="mut nrw-kbd">Pintasan: Enter = kolom berikutnya, Ctrl+Enter = {adm ? 'simpan' : 'ajukan'}</small>
          </div>
        </aside>
      </div>
    </>
  )
}
