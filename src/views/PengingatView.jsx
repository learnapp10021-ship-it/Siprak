import { useDeferredValue, useMemo, useState } from 'react'
import { useApp } from '../store'
import { Hd, Empty, Pill, useMore } from '../components/ui'
import { usePenerima } from './SerahView'
import { D, days, minsAgo } from '../lib/utils'

const HARI = [3, 5, 7, 10, 14]
const ULANG = [1, 3, 7]
const baca = (k, d) => { try { const v = +localStorage.getItem(k); return v > 0 ? v : d } catch { return d } }
const tulis = (k, v) => { try { localStorage.setItem(k, String(v)) } catch { /* penyimpanan tidak tersedia: pengaturan berlaku sementara */ } }

const lamaStr = m => (m < 60 ? Math.max(1, Math.round(m)) + ' menit' : m < 1440 ? Math.round(m / 60) + ' jam' : Math.floor(m / 1440) + ' hari') + ' lalu'

// Pengingat barang yang belum diambil lebih dari batas hari (bawaan 1 minggu). Hanya Admin Warehouse.
export function VRem() {
  const { db, sel, me, act } = useApp()
  const [hari, setHari] = useState(() => baca('siprak.rem.hari', 7))
  const [ulang, setUlang] = useState(() => baca('siprak.rem.ulang', 7))
  const [tab, setTab] = useState('due') // due | log
  const [q, setQ] = useState('')
  const key = useDeferredValue(q).trim().toLowerCase()
  const all = usePenerima()

  // Per pemohon: barang yang sudah menunggu >= batas hari. Jatuh tempo bila belum pernah diingatkan,
  // atau pengingat terakhirnya sudah lebih lama dari jeda ulang.
  const due = useMemo(() => {
    const out = []
    all.forEach(p => {
      const lama = p.items.filter(x => x.wait >= hari)
      if (!lama.length) return
      const last = x => sel.reminders(x.i.id).map(r => r.at).sort().pop() || ''
      const perlu = lama.filter(x => { const l = last(x); return !l || days(l.slice(0, 10)) >= ulang })
      const lt = lama.map(last).filter(Boolean).sort().pop() || ''
      out.push({ ...p, lama, perlu, lt, hp: sel.waPemohon(p.by) })
    })
    return out.sort((a, b) => (b.perlu.length > 0) - (a.perlu.length > 0) || Math.max(...b.lama.map(x => x.wait)) - Math.max(...a.lama.map(x => x.wait)))
  }, [all, hari, ulang, sel])
  const nPerlu = due.reduce((n, p) => n + p.perlu.length, 0)
  const shown = due.filter(p => !key || p.hay.includes(key))
  const [vis, more] = useMore(shown, 20)

  // Riwayat: semua pengingat yang tercatat di sistem, terbaru dulu
  const log = useMemo(() => {
    const im = new Map(db.I.map(i => [i.id, i]))
    return [...db.RM].map(r => {
      const i = im.get(r.item)
      const rq = i ? sel.RQ(i.req) : null
      const m = i ? sel.mi(i.kode) : null
      return { ...r, nama: m ? m.n : r.item, pemohon: rq ? sel.pemohonName(rq) : '-', qty: i ? i.qty : '', sat: m ? m.sat : '' }
    }).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  }, [db.RM, db.I, sel])
  const logF = log.filter(r => !key || (r.nama + ' ' + r.pemohon + ' ' + r.item + ' ' + sel.nm(r.by)).toLowerCase().includes(key))
  const [lv, lmore] = useMore(logF, 30)

  const ubahHari = v => { setHari(v); tulis('siprak.rem.hari', v) }
  const ubahUlang = v => { setUlang(v); tulis('siprak.rem.ulang', v) }
  const pesan = p => {
    const lst = p.perlu.slice(0, 8).map(x => '- ' + x.b + ' ' + x.m.sat + ' ' + x.m.n + ' (' + x.wait + ' hari)').join('\n')
    return 'Halo ' + p.sapa + ', ' + p.perlu.length + ' barang sudah lebih dari ' + hari + ' hari di Warehouse dan belum diambil:\n' + lst +
      (p.perlu.length > 8 ? '\n...dan ' + (p.perlu.length - 8) + ' barang lainnya.' : '') + '\nMohon segera diambil. Terima kasih.'
  }
  const kirim = p => {
    act('ingatAll', p.perlu.map(x => x.i.id), me.id)
    window.open('https://wa.me/' + p.hp + '?text=' + encodeURIComponent(pesan(p)), '_blank', 'noopener')
  }
  const catat = p => act('ingatAll', p.perlu.map(x => x.i.id), me.id)

  return (
    <>
      <Hd t="Pengingat barang" s={`Barang yang belum diambil lebih dari ${hari} hari. Setiap pengingat tercatat di sistem.`} />
      <div className="row rem-set" role="group" aria-label="Pengaturan pengingat">
        <label>Belum diambil lebih dari
          <select value={hari} onChange={e => ubahHari(+e.target.value)}>
            {HARI.map(h => <option key={h} value={h}>{h == 7 ? '7 hari (1 minggu)' : h + ' hari'}</option>)}
          </select>
        </label>
        <label>Ingatkan lagi setelah
          <select value={ulang} onChange={e => ubahUlang(+e.target.value)}>
            {ULANG.map(h => <option key={h} value={h}>{h == 7 ? '7 hari (1 minggu)' : h + ' hari'}</option>)}
          </select>
        </label>
        <small className="mut">Pengaturan ini tersimpan di perangkat ini.</small>
      </div>
      <div className="chips" role="tablist" aria-label="Tampilan">
        <button role="tab" className="chip" aria-selected={tab == 'due'} aria-pressed={tab == 'due'} onClick={() => setTab('due')}>Perlu diingatkan ({nPerlu})</button>
        <button role="tab" className="chip" aria-selected={tab == 'log'} aria-pressed={tab == 'log'} onClick={() => setTab('log')}>Riwayat pengingat ({log.length})</button>
      </div>
      <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={tab == 'due' ? 'Cari nama pemohon atau barang' : 'Cari riwayat: pemohon, barang, pengirim'} aria-label="Cari" />

      {tab == 'due' ? (
        shown.length ? (
          <>
            {vis.map(p => {
              const mx = Math.max(...p.lama.map(x => x.wait))
              return (
                <div key={p.by} className="row rem-p">
                  <div className="between"><b>{p.name}</b><Pill t="t-warn">{mx} hari</Pill></div>
                  <small className="mut">
                    {p.dept ? p.dept + ', ' : ''}{p.lama.length} barang lebih dari {hari} hari
                    {p.lt ? '. Terakhir diingatkan ' + lamaStr(minsAgo(p.lt)) : '. Belum pernah diingatkan'}
                  </small>
                  <ul className="rem-l">
                    {p.lama.slice(0, 4).map(x => <li key={x.i.id}>{x.b} {x.m.sat} {x.m.n} <small className="mut">{x.wait} hari, {x.srl}</small></li>)}
                    {p.lama.length > 4 ? <li className="mut">dan {p.lama.length - 4} barang lainnya</li> : null}
                  </ul>
                  {p.perlu.length ? (
                    <div className="acts">
                      {p.hp ? <button className="btn grow" onClick={() => kirim(p)}>Ingatkan via WA ({p.perlu.length})</button> : null}
                      <button className="btn alt" onClick={() => catat(p)}>Catat sudah diingatkan</button>
                    </div>
                  ) : <Pill t="t-ok">Sudah diingatkan, jeda {ulang} hari belum lewat</Pill>}
                  {!p.hp && p.perlu.length ? <small className="mut">Nomor WA belum diisi. Pengingat lewat telepon atau langsung bisa dicatat.</small> : null}
                </div>
              )
            })}
            {more}
          </>
        ) : <Empty>{due.length ? 'Tidak ada yang cocok.' : `Tidak ada barang yang menunggu lebih dari ${hari} hari.`}</Empty>
      ) : (
        logF.length ? (
          <>
            {lv.map(r => (
              <div key={r.id} className="row rem-g">
                <div className="between"><b>{r.pemohon}</b><small className="mut">{D(r.at)} {String(r.at).slice(11, 16)}</small></div>
                <small className="mut">{r.qty} {r.sat} {r.nama} ({r.item}). Diingatkan oleh {sel.nm(r.by)}</small>
              </div>
            ))}
            {lmore}
          </>
        ) : <Empty>{log.length ? 'Tidak ada yang cocok.' : 'Belum ada pengingat tercatat.'}</Empty>
      )}
    </>
  )
}
