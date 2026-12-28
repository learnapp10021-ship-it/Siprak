import { Fragment, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { TempatJudul } from './components/ui'
import { ValidasiOtomatis } from './components/CekSrl'
import { PLANT } from './config'
import { AppProvider, TABS, useApp, useStatus } from './store'
import { ThemeSwitch } from './components/ThemeSwitch'
import { UkuranSwitch } from './components/UkuranSwitch'
import { Drawer, UserSheet, PicSheet, DetailSheet, HelpSheet } from './components/Overlays'
import { CariGlobal } from './components/CariGlobal'
import { SaveBar } from './components/SaveBar'
import { StorageAlert } from './components/StorageAlert'
import nrbMark from './assets/nrb-mark.svg'
import { badgeCounts } from './lib/notes'
import { useVersiBaru, muatUlang } from './lib/versi'
import { useThemeColor } from './lib/themeColor'
import { VIEWS, preloadTabs } from './views/registry'

// Menu bawah (HP/tablet): MAKSIMAL 4 tombol per peran, termasuk "Lainnya". Peran dengan lebih dari 4 menu menampilkan 3 menu harian + "Lainnya"
// (membuka menu samping berisi semua menu); peran dengan 4 menu atau kurang menampilkan semuanya.
// Desktop tetap menampilkan semua menu di sisi kiri.
const BOTTOM = { 'Admin Warehouse': ['val', 'dtg', 'srh'], 'Admin Dept': ['pool', 'new', 'gdg'], User: ['req', 'new', 'his'] }

const P = {
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  plus: 'M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  check: 'M8 12l3 3 5-6M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  users: 'M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 3.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM21 20v-1a4 4 0 0 0-3-3.9M16 3.1a3.5 3.5 0 0 1 0 6.8',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM8.5 12l2.5 2.5L16 9.5',
  truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17 19.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  tag: 'M3 12V3h9l9 9-9 9-9-9zM7.5 7.5h.01',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  pulse: 'M3 12h4l3-8 4 16 3-8h4',
  db: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
}
const ICON = { req: 'list', new: 'plus', his: 'clock', appr: 'check', tim: 'users', pool: 'box', kon: 'file', gdg: 'truck', allr: 'list', usr: 'user', pmh: 'users', val: 'shield', dtg: 'truck', srh: 'swap', rem: 'bell', mst: 'tag', dash: 'grid', stk: 'layers', mon: 'pulse', sys: 'db' }
// Kelompok menu samping (desktop) supaya menu harian terpisah dari data dan pengaturan
const GRUP = { stk: 'Data', mon: 'Data', mst: 'Data', sys: 'Pengaturan', usr: 'Pengaturan' }
const grupOf = k => GRUP[k] || 'Kerja harian'
const inisial = n => String(n || '').trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase()
const Ico = ({ k }) => (
  <svg className="nv-i" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={k === 'more' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={P[k] || P.list} /></svg>
)

// Menu akun (desktop): identitas, profil, dan tema. Keluar tetap terlihat di bilah atas.
function MenuAkun({ me, setUi }) {
  const [buka, setBuka] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!buka) return
    const h = e => { if (e.type == 'keydown' ? e.key == 'Escape' : !ref.current?.contains(e.target)) setBuka(false) }
    document.addEventListener('pointerdown', h)
    document.addEventListener('keydown', h)
    return () => { document.removeEventListener('pointerdown', h); document.removeEventListener('keydown', h) }
  }, [buka])
  return (
    <div className="akun" ref={ref}>
      <button type="button" className="hd-btn hd-me" aria-expanded={buka} aria-haspopup="true" onClick={() => setBuka(b => !b)}>
        <span className="hd-av" aria-hidden="true">{inisial(me.n)}</span>
        <span className="hd-who"><b>{me.n}</b><span>{me.role}{me.role.endsWith(me.dept) ? '' : ' ' + me.dept}</span></span>
        <i className="hd-ch" aria-hidden="true" />
      </button>
      <div className="akun-m" hidden={!buka}>
        <button type="button" className="hd-btn" onClick={() => { setBuka(false); setUi({ eu: me.id, self: true, menu: false }) }}>Profil saya</button>
        <div className="akun-t"><span>Tema tampilan</span><ThemeSwitch /></div>
      </div>
    </div>
  )
}

export function Shell() {
  const { db, sel, ui, setUi, me, remote, logout } = useApp()
  const { toastS, sync, saving, dismissToast } = useStatus()
  const versiBaru = useVersiBaru()
  useThemeColor()
  const [jdl, setJdl] = useState(null) // tempat judul halaman di bilah atas
  const tabs = TABS[me.role]
  const tab = tabs.find(t => t[0] == ui.tab) ? ui.tab : BOTTOM[me.role]?.[0] || tabs[0][0]
  const View = VIEWS[tab]

  // badge menu hanya bergantung pada data (bukan pada ketikan di kotak pencarian)
  const cnt = useMemo(() => badgeCounts(db, sel, me), [db, sel, me.id, me.dept, me.role]) // eslint-disable-line react-hooks/exhaustive-deps

  const bottom = tabs.length > 4 ? BOTTOM[me.role] : undefined
  const hidden = k => (bottom && !bottom.includes(k) ? 'nv-x' : undefined)
  const hamCnt = bottom ? tabs.filter(t => !bottom.includes(t[0])).reduce((a, t) => a + (cnt[t[0]] || 0), 0) : 0

  // Setelah layar pertama tampil: muat kode semua tab peran ini saat browser senggang, sehingga pindah tab terasa instan.
  useEffect(() => {
    const keys = tabs.map(t => t[0])
    const ric = window.requestIdleCallback
    const h = ric ? ric(() => preloadTabs(keys), { timeout: 2500 }) : setTimeout(() => preloadTabs(keys), 800)
    return () => (ric ? window.cancelIdleCallback(h) : clearTimeout(h))
  }, [me.role]) // eslint-disable-line react-hooks/exhaustive-deps

  // Pindah tab -> kembali ke atas. Esc menutup overlay.
  useEffect(() => { window.scrollTo(0, 0) }, [tab, ui.me])
  useEffect(() => {
    const h = e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setUi(s => ({ cari: !s.cari })); return }
      if (e.key !== 'Escape') return
      if (ui.cari) { setUi({ cari: false }); return }
      if (ui.di) setUi({ di: null })
      else if (ui.menu || ui.eu || ui.help || ui.dpic) setUi({ menu: false, eu: null, self: false, help: false, dpic: null })
    }
    document.addEventListener('keydown', h)
    return () => document.removeEventListener('keydown', h)
  }, [ui.di, ui.menu, ui.eu, ui.help, ui.dpic, ui.cari, setUi])

  return (
    <>
      <SaveBar />
      <div id="app" className={saving ? 'saving' : undefined} aria-busy={saving ? 'true' : undefined}>
        <header>
          <button className="ham ham-m" onClick={() => setUi({ menu: true })} aria-label={hamCnt ? 'Buka menu, ' + hamCnt + ' menunggu' : 'Buka menu'} style={{ position: 'relative' }}>
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h16M3 11h16M3 16h16" /></svg>
            {hamCnt ? <span className="bdg ham-bdg">{hamCnt}</span> : null}
          </button>
          <div style={{ flex: 1 }}><h1><img className="brand-mark" src={nrbMark} width="26" height="26" alt="" decoding="async" />NRB{!remote && <span className="demo-tag" title="Mode demo: data contoh, tidak tersimpan">DEMO</span>}{PLANT ? <span className="demo-tag">{PLANT}</span> : null}</h1><small>{me.n}, {me.role}{me.role.endsWith(me.dept) ? '' : ' ' + me.dept}{sync.pending ? ' · menyimpan…' : sync.err ? ' · offline' : ''}</small></div>
          <div className="hd-jdl" ref={setJdl} />
          <button type="button" className="hd-cari" onClick={() => setUi({ cari: true, menu: false })} aria-label="Cari di seluruh aplikasi" aria-keyshortcuts="Control+K">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <span>Cari barang, request, SRL</span><kbd>Ctrl K</kbd>
          </button>
          <div className="hd-ctx">{tabs.some(t => t[0] == 'new') && tab != 'new'
            ? <button type="button" className="btn hd-new" onClick={() => setUi({ tab: 'new', menu: false, eu: null })}>+ Request baru</button> : null}</div>
          <div className="hd-ukuran"><span aria-hidden="true">Ukuran huruf</span><UkuranSwitch /></div>
          <div className="hd-dsk">
            <MenuAkun me={me} setUi={setUi} />
            <button type="button" className="hd-btn hd-out" onClick={logout}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
              Keluar
            </button>
          </div>
          <button className="ham" onClick={() => setUi({ help: true, menu: false })} aria-label="Cara pakai" style={{ margin: '0 -8px 0 0', fontSize: 20, fontWeight: 700 }}>?</button>
        </header>
        {versiBaru ? (
          <div className="upd" role="status">
            <span><b>Versi baru tersedia.</b> Simpan pekerjaan Anda, lalu muat ulang.</span>
            <button type="button" className="btn" onClick={muatUlang}>Muat ulang</button>
          </div>
        ) : null}
        {ui.menu && <Drawer cnt={cnt} />}
        {ui.eu && <UserSheet key={ui.eu + ui.self} />}
        {ui.help && <HelpSheet />}
        {ui.dpic && <PicSheet />}
        {ui.di && <DetailSheet />}
        {ui.cari && <CariGlobal />}
        <StorageAlert />
        {me.role == 'Admin Warehouse' ? <ValidasiOtomatis /> : null}
        {/* Suspense di LUAR main yang ber-key: saat pindah tab, layar lama tetap tampil sampai layar baru siap */}
        <Suspense fallback={<main className="v-load" aria-busy="true" aria-label="Memuat tampilan"><div className="skel" /><div className="skel" /><div className="skel s" /></main>}>
          <main key={tab} className={'v-' + tab} aria-labelledby="judul-hal"><TempatJudul.Provider value={jdl}><View /></TempatJudul.Provider></main>
        </Suspense>
        <nav aria-label="Menu utama">
          {tabs.map((t, i) => (
            <Fragment key={t[0]}>
            {!i || grupOf(tabs[i - 1][0]) != grupOf(t[0]) ? <span className="nv-g" aria-hidden="true">{grupOf(t[0])}</span> : null}
            <button
              className={hidden(t[0])} aria-current={t[0] == tab ? 'true' : undefined}
              onPointerDown={() => VIEWS[t[0]]?.preload()} onClick={() => setUi({ tab: t[0], menu: false, eu: null })}
            >
              <Ico k={ICON[t[0]]} /><span className="nv-t">{t[1]}</span>{cnt[t[0]] ? <span className="bdg" aria-label={cnt[t[0]] + ' menunggu'}>{cnt[t[0]]}</span> : null}
            </button>
            </Fragment>
          ))}
          {bottom && tabs.some(t => !bottom.includes(t[0])) ? (
            <button className="nv-more" aria-current={bottom && !bottom.includes(tab) ? 'true' : undefined} aria-haspopup="dialog" aria-label={hamCnt ? 'Lainnya, ' + hamCnt + ' menunggu' : 'Lainnya'} onClick={() => setUi({ menu: true })}>
              <Ico k="more" /><span className="nv-t">Lainnya</span>{hamCnt ? <span className="bdg" aria-hidden="true">{hamCnt}</span> : null}
            </button>
          ) : null}
        </nav>
      </div>
      <div
        id="toast" role={toastS.kind == 'err' ? 'alert' : 'status'} aria-live={toastS.kind == 'err' ? 'assertive' : 'polite'}
        className={toastS.show ? 'show ' + toastS.kind : ''} onClick={dismissToast}
      >
        <span className="msg">{toastS.text}</span>
        {toastS.show ? <span className="tx" aria-hidden="true">ketuk untuk tutup</span> : null}
      </div>
    </>
  )
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>
}
