import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { produce } from 'immer'
import { buildSeed } from './data/seed'
import { makeSel } from './lib/selectors'
import { actions } from './lib/actions'
import * as api from './lib/api'
import { outbox } from './lib/outbox'
import { TODAY, refreshToday } from './lib/utils'
import { POLL_MS } from './config'
import { incomingNotes } from './lib/notes'
import { Login } from './components/Login'
import { hideSplash, setSplash } from './lib/splash'
import { LoginLoading } from './components/LoginLoading'

const Ctx = createContext(null)
const StatusCtx = createContext(null)
// Data, pengguna, dan aksi (jarang berubah). Status simpan, toast, dan koneksi ada di useStatus() supaya
// perubahannya tidak menggambar ulang seluruh aplikasi.
export const useApp = () => useContext(Ctx)
export const useStatus = () => useContext(StatusCtx)
const REMOTE = api.REMOTE
const AUTH = api.AUTH // Supabase: login nyata (Supabase Auth); null untuk Apps Script/demo
const STORE_NAME = AUTH ? 'database' : 'spreadsheet'
const emptyDb = () => ({ U: [], HP: {}, M: [], R: [], I: [], K: [], L: [], KD: [], SR: [], RM: [], PM: [] })

const emptyLine = () => ({ kode: '', qty: '', datang: '', pakai: '', tipe: 'Local', urgent: 'Non Urgent', baru: false, nama: '', um: '', spek: '', mesin: '', ket: '' })
export const newLine = emptyLine

export const TABS = {
  User: [['req', 'Request saya'], ['new', 'Buat request'], ['stk', 'Stock'], ['mon', 'Monitoring'], ['his', 'Histori']],
  Atasan: [['appr', 'Persetujuan'], ['tim', 'Tim saya'], ['stk', 'Stock'], ['mon', 'Monitoring']],
  'Admin Dept': [['pool', 'Buat ERO'], ['kon', 'SRL'], ['allr', 'Semua request'], ['mon', 'Monitoring'], ['stk', 'Stock'], ['sys', 'Penyimpanan'], ['pmh', 'Pemohon'], ['usr', 'Pengguna']],
  'Admin Warehouse': [['val', 'Validasi SRL'], ['dtg', 'Kedatangan'], ['srh', 'Serah terima'], ['rem', 'Pengingat'], ['mst', 'Master item'], ['mon', 'Monitoring'], ['sys', 'Penyimpanan'], ['usr', 'Pengguna']],
  'Spv Warehouse': [['dash', 'Dashboard'], ['stk', 'Stock'], ['mon', 'Monitoring']],
}

const initialUi = {
  me: '', tab: 'req', draft: [emptyLine()], pemohon: '',
  menu: false, eu: null, self: false, help: false, dpic: null, di: null,
  uq: '', ud: '', q: '', sf: '', df: '', dp: 'w0',
}

// Sesi masuk (sementara tanpa kata sandi): id pengguna diingat di perangkat ini.
const SESSION_KEY = 'siprak.me'
const readSession = () => {
  try { return localStorage.getItem(SESSION_KEY) || '' } catch { return '' }
}
const writeSession = id => {
  try {
    if (id) localStorage.setItem(SESSION_KEY, id)
    else localStorage.removeItem(SESSION_KEY)
  } catch { /* mode privat: abaikan */ }
}
// Cache lokal: aplikasi langsung tampil dari data terakhir, lalu disegarkan dari server di belakang layar.
const CACHE_KEY = 'siprak.cache.v2'
const readCache = () => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY))
    return c?.db?.U ? c : null
  } catch { return null }
}
const writeCache = (db, ver) => {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ db, ver })) } catch { /* kuota penuh: abaikan */ }
}

// Layar muat awal: menjelaskan apa yang terjadi, dan memberi petunjuk bila lambat atau gagal.
function Boot({ state, err, retry }) {
  const [sec, setSec] = useState(0)
  useEffect(() => {
    if (state != 'loading') { setSec(0); return }
    const t = setInterval(() => setSec(x => x + 1), 1000)
    return () => clearInterval(t)
  }, [state])
  return (
    <div className="boot" role={state == 'loading' ? 'status' : 'alert'} aria-live="polite">
      <div className="boot-card">
        <h1>NRB</h1>
        {state == 'loading' ? (
          <>
            <div className="spin big" aria-hidden="true" />
            <p><b>Menghubungkan ke server…</b></p>
            <p className="mut">
              {sec < 6 && (AUTH ? 'Mengambil data terbaru dari database.' : 'Mengambil data terbaru dari Google Sheets.')}
              {sec >= 6 && sec < 15 && (AUTH ? 'Masih memuat. Koneksi bisa lambat saat ramai, mohon tunggu sebentar.' : 'Masih memuat. Google Sheets kadang butuh beberapa detik, terutama saat ramai.')}
              {sec >= 15 && 'Lebih lama dari biasanya. Periksa koneksi internet Anda; aplikasi akan terus mencoba.'}
            </p>
          </>
        ) : (
          <>
            <p><b>Data belum bisa dimuat.</b></p>
            <p className="mut">{err || 'Terjadi kesalahan yang tidak diketahui.'}</p>
            <p className="mut">Periksa koneksi internet, lalu coba lagi. Data Anda di server tidak terpengaruh.</p>
            <button className="btn" onClick={retry}>Coba lagi</button>
          </>
        )}
      </div>
    </div>
  )
}

export function AppProvider({ children, initialUi: init }) {
  // Demo (tanpa API): data contoh. Server: dari cache lokal bila ada (cepat), kalau tidak tunggu data server.
  const first = useRef(null)
  if (!first.current) {
    const c = REMOTE ? readCache() : null
    first.current = REMOTE ? { db: c?.db || null, ver: c?.ver || 0, cached: !!c } : { db: buildSeed(), ver: 0, cached: false }
  }
  const [db, setDb] = useState(first.current.db)
  const dbRef = useRef(db)
  const verRef = useRef(first.current.ver)
  const trusted = useRef(!first.current.cached) // versi dari cache belum diverifikasi server
  const [boot, setBoot] = useState({ state: db ? 'ready' : 'loading', err: '' })
  // 'checking' (memeriksa sesi) | 'out' (belum masuk) | 'in'. Tanpa Supabase Auth selalu 'in'.
  const [authed, setAuthed] = useState(AUTH ? 'checking' : 'in')
  // Layar "Menghubungkan ke Server" saat login. Tahapnya mengikuti kejadian nyata, bukan timer:
  // connecting (menunggu respons auth) -> authenticating (kredensial diterima, sesi diperiksa) -> syncing (api.sync berjalan) -> success (api.sync sukses).
  const [flow, setFlow] = useState(null) // { id, phase, ms } | null
  const flowRef = useRef(null)
  flowRef.current = flow
  const flowSeq = useRef(0)
  const endFlow = useCallback(() => setFlow(null), [])
  const [ui, setUiState] = useState({ ...initialUi, me: readSession(), ...init })
  const uiRef = useRef(ui)
  uiRef.current = ui
  const [toastS, setToastS] = useState({ text: '', kind: 'ok', bad: false, show: false })
  const [saving, setSaving] = useState(null) // { tx, phase: 'sending' | 'failed', err? }
  const [net, setNet] = useState({ ok: true, at: Date.now() })
  const timer = useRef()
  const busyRef = useRef(false)
  const chain = useRef(Promise.resolve())
  const inflight = useRef(new Map())
  const decide = useRef(null)

  const setUi = useCallback(p => {
    // Pindah tab = transisi: menu/sheet menutup seketika, sedangkan layar lama tetap tampil sampai layar baru siap (tanpa kedip).
    // tab 'x' dipakai untuk masuk/keluar dan harus langsung.
    if (p && typeof p == 'object' && p.tab && p.tab != 'x') {
      const { tab, ...rest } = p
      if (Object.keys(rest).length) setUiState(s => ({ ...s, ...rest }))
      startTransition(() => setUiState(s => ({ ...s, tab })))
    } else setUiState(s => ({ ...s, ...(typeof p == 'function' ? p(s) : p) }))
  }, [])

  // kind: 'ok' (default) | 'info' | 'err' (atau true). Galat tampil lebih lama; ketuk untuk menutup.
  const toast = useCallback((text, k) => {
    const kind = k === true || k === 'err' ? 'err' : k === 'info' ? 'info' : 'ok'
    clearTimeout(timer.current)
    setToastS({ text, kind, bad: kind == 'err', show: true })
    const ms = kind == 'err' ? 8000 : kind == 'info' ? 6000 : 3600
    timer.current = setTimeout(() => setToastS(t => ({ ...t, show: false })), ms)
  }, [])
  const dismissToast = useCallback(() => {
    clearTimeout(timer.current)
    setToastS(t => ({ ...t, show: false }))
  }, [])

  // ---------- data dari server ----------
  // Snapshot pertama dari server selalu diterima (versi dari cache lokal tidak dipercaya);
  // sesudahnya hanya yang lebih baru, supaya respons lama yang terlambat tidak menimpa yang baru.
  const applySnap = useCallback(s => {
    if (!s || typeof s.ver !== 'number') return
    if (trusted.current && s.ver < verRef.current) return
    trusted.current = true
    const { ver, ...data } = s
    verRef.current = ver
    dbRef.current = data
    setDb(data)
  }, [])

  const load = useCallback(async () => {
    const fid = flowRef.current && flowRef.current.phase == 'syncing' ? flowRef.current.id : 0 // pemuatan ini bagian dari login yang sedang berjalan?
    try {
      const r = await api.sync(trusted.current ? verRef.current : 0)
      if (!r.ok) throw new Error(r.err || 'Respons server kosong.')
      if (r.snap) applySnap(r.snap)
      else if (r.same) trusted.current = true
      setNet({ ok: true, at: Date.now() })
      setBoot({ state: 'ready', err: '' })
      // Satu-satunya jalan menuju "Login Successful": server membalas sukses dan data sudah diterapkan
      if (fid) setFlow(f => (f && f.id === fid && f.phase == 'syncing' ? { ...f, phase: 'success' } : f))
    } catch (e) {
      // dengan cache: tetap tampil dan tandai offline; tanpa cache: tampilkan galat + Coba lagi
      setNet(n => ({ ...n, ok: false, err: e.message }))
      setBoot(b => (dbRef.current ? { state: 'ready', err: '' } : { state: 'error', err: e.message || String(e) }))
      if (fid) setFlow(f => (f && f.id === fid ? null : f)) // gagal sinkron: tidak ada pesan berhasil; layar galat/offline yang menjelaskan
    }
  }, [applySnap])

  useEffect(() => {
    if (!AUTH) return
    let live = true
    AUTH.session().then(
      s => {
        if (!live) return
        if (s) setUiState(u => ({ ...u, me: s.id }))
        // Buka aplikasi dengan sesi tersimpan dan tanpa cache: pakai layar yang sama dengan login (sesi sudah terverifikasi -> langsung sinkron data)
        if (s && !dbRef.current) setFlow({ id: ++flowSeq.current, phase: 'syncing', ms: null })
        setAuthed(s ? 'in' : 'out')
      },
      () => live && setAuthed('out')
    )
    const off = AUTH.onAuth(s => {
      if (!live) return
      if (!s) {
        setAuthed('out')
        setUiState(u => ({ ...u, me: '' }))
      }
    })
    return () => { live = false; off() }
  }, [])

  useEffect(() => {
    if (REMOTE && authed == 'in') load()
  }, [load, authed])

  // Simpan snapshot ke cache lokal setiap data berubah. JSON.stringify + localStorage sinkron dan bisa puluhan ms
  // pada data besar, jadi ditunda ke saat browser senggang (tidak menahan animasi/ketikan); sisa tulisan dituntaskan saat halaman ditutup.
  useEffect(() => {
    if (!REMOTE || !db?.U?.length) return
    const run = () => writeCache(db, verRef.current)
    const ric = window.requestIdleCallback
    const h = ric ? ric(run, { timeout: 2000 }) : setTimeout(run, 400)
    window.addEventListener('pagehide', run)
    return () => {
      window.removeEventListener('pagehide', run)
      if (ric) cancelIdleCallback(h)
      else clearTimeout(h)
    }
  }, [db])

  // Polling ringan: server membalas { same: true } bila tidak ada perubahan (dilayani dari cache)
  useEffect(() => {
    if (!REMOTE || boot.state != 'ready' || authed != 'in') return
    let stop = false
    let t
    const tick = async () => {
      if (!document.hidden && !busyRef.current) {
        try {
          const r = await api.sync(verRef.current)
          if (r.ok && r.snap && !busyRef.current) {
            const prev = dbRef.current
            const wasTrusted = trusted.current
            applySnap(r.snap)
            // beri tahu perubahan dari orang lain yang relevan bagi pengguna ini
            if (wasTrusted && dbRef.current !== prev) {
              const notes = incomingNotes(prev, dbRef.current, uiRef.current.me)
              if (notes.length) toast(notes.join('\n'), 'info')
            }
          }
          setNet({ ok: true, at: Date.now() })
        } catch (e) {
          setNet(n => ({ ...n, ok: false, err: e.message }))
        }
      }
      if (!stop) t = setTimeout(tick, POLL_MS + Math.random() * POLL_MS * 0.4) // jitter agar 40 klien tidak serempak
    }
    t = setTimeout(tick, POLL_MS + Math.random() * POLL_MS * 0.4)
    const vis = () => {
      if (!document.hidden) { clearTimeout(t); tick() }
    }
    document.addEventListener('visibilitychange', vis)
    return () => { stop = true; clearTimeout(t); document.removeEventListener('visibilitychange', vis) }
  }, [boot.state, authed, applySnap, toast])

  // Ganti hari saat tab tetap terbuka: segarkan "hari ini" lalu hitung ulang semua turunan (status terlambat, dll.)
  const [day, setDay] = useState(TODAY)
  useEffect(() => {
    const chk = () => { if (refreshToday()) setDay(TODAY) }
    const t = setInterval(chk, 60000)
    document.addEventListener('visibilitychange', chk)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', chk) }
  }, [])

  const sel = useMemo(() => makeSel(db || emptyDb(), { cache: true }), [db, day])
  // Pengguna aktif: id sesi harus ada di data dan aktif, kalau tidak -> layar masuk
  const meId = sel.user(ui.me) && !sel.user(ui.me).off ? ui.me : ''
  const me = sel.user(meId)
  const uiEff = useMemo(() => (meId === ui.me ? ui : { ...ui, me: meId }), [ui, meId])

  // Jangan tutup halaman ketika penyimpanan masih berjalan atau belum terkonfirmasi
  useEffect(() => {
    const h = e => {
      if (busyRef.current) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [])

  // ---------- menulis ----------
  // Mode demo lokal: aksi dijalankan di memori (sama seperti sebelumnya)
  const localWrite = useCallback(async ({ name, args }) => {
    let res
    const next = produce(dbRef.current, d => { res = actions[name](makeSel(d), d, ...args) })
    if (res?.err) return { ok: false, rejected: true, err: res.err }
    dbRef.current = next
    setDb(next)
    return { ok: true, verified: true, msg: res?.ok || '' }
  }, [])

  const dry = (name, args) => {
    let res
    produce(dbRef.current, d => { res = actions[name](makeSel(d), d, ...args) })
    return res?.err || ''
  }

  // Satu transaksi sampai tuntas: kirim -> (gagal? tanya pengguna) -> kirim ulang dengan tx SAMA.
  // Mengembalikan true hanya jika server memverifikasi data tersimpan.
  const runLoop = useCallback(
    async entry => {
      for (;;) {
        busyRef.current = true
        setSaving({ tx: entry.tx, phase: 'sending', name: entry.name })
        const onWait = n =>
          setSaving(x => (x && x.tx == entry.tx ? { ...x, note: `Server sedang ramai, mengantre… (percobaan ${n} dari 3)` } : x))
        const r = await (REMOTE ? api.write(entry, onWait) : localWrite(entry))
        if (r.ok) {
          outbox.del(entry.tx)
          busyRef.current = false
          setSaving(null)
          if (r.snap) applySnap(r.snap)
          if (!REMOTE) { if (r.msg) toast(r.msg) }
          else if (r.replay) toast((r.msg ? r.msg + '\n' : '') + 'Sudah tersimpan sebelumnya (terverifikasi).')
          else if (r.msg) toast(r.msg + '\nTersimpan dan terverifikasi di ' + STORE_NAME + '.')
          return true
        }
        if (r.rejected) {
          outbox.del(entry.tx)
          busyRef.current = false
          setSaving(null)
          if (r.snap) applySnap(r.snap)
          toast(r.err, true)
          return false
        }
        setSaving({ tx: entry.tx, phase: 'failed', name: entry.name, err: r.err, unknown: !!r.unknown })
        const choice = await new Promise(res => { decide.current = res })
        decide.current = null
        if (choice !== 'retry') {
          busyRef.current = false
          setSaving(null)
          return false
        }
      }
    },
    [applySnap, localWrite, toast]
  )

  // Antrean: penulisan dari satu klien berjalan satu per satu
  const enqueue = useCallback(fn => {
    const prev = chain.current
    let rel
    chain.current = new Promise(r => (rel = r))
    return prev.then(fn).finally(rel)
  }, [])

  const act = useCallback(
    (name, ...args) => {
      const fp = name + '|' + JSON.stringify(args)
      const live = inflight.current.get(fp)
      if (live) return live // tombol ditekan berkali-kali: pakai hasil yang sama, jangan kirim lagi
      const p = enqueue(async () => {
        const old = REMOTE ? outbox.find(fp) : null // klik ulang aksi yang belum pasti = retry (tx sama)
        if (REMOTE && !old) {
          const e = dry(name, args) // validasi cepat di klien; server tetap otoritatif
          if (e) { toast(e, true); return false }
        }
        const entry = old || { tx: api.newTx(), fp, name, args, me: uiRef.current.me, at: Date.now() }
        if (REMOTE) outbox.put(entry)
        return runLoop(entry)
      }).finally(() => inflight.current.delete(fp))
      inflight.current.set(fp, p)
      return p
    },
    [enqueue, runLoop, toast]
  )

  // Setelah halaman dimuat ulang: selesaikan transaksi yang dulu belum terkonfirmasi (aman: tx sama)
  const resumed = useRef(false)
  useEffect(() => {
    if (!REMOTE || boot.state != 'ready' || authed != 'in' || resumed.current) return
    resumed.current = true
    outbox.all().forEach(e => enqueue(() => runLoop(e)))
  }, [boot.state, authed, enqueue, runLoop])

  const retry = useCallback(() => decide.current?.('retry'), [])
  const skip = useCallback(() => decide.current?.('skip'), [])

  const login = useCallback(
    id => {
      writeSession(id)
      setUi({ me: id, tab: 'x', menu: false, eu: null, self: false, help: false, dpic: null, di: null })
    },
    [setUi]
  )
  const signIn = useCallback(async (id, pin) => {
    const fid = ++flowSeq.current
    const t0 = performance.now()
    setFlow({ id: fid, phase: 'connecting', ms: null })
    let r
    try {
      r = await AUTH.signIn(id, pin)
    } catch (e) {
      setFlow(f => (f && f.id === fid ? null : f))
      throw e
    }
    if (!r.ok) {
      setFlow(f => (f && f.id === fid ? null : f))
      return r
    }
    // Server menerima kredensial; pastikan sesinya benar-benar terbentuk sebelum meminta data
    const ms = Math.round(performance.now() - t0)
    setFlow(f => (f && f.id === fid ? { ...f, phase: 'authenticating', ms } : f))
    let sesi = null
    try { sesi = await AUTH.session() } catch { /* ditangani di bawah */ }
    if (!sesi) {
      setFlow(f => (f && f.id === fid ? null : f))
      return { ok: false, err: 'Sesi tidak terbentuk. Coba login lagi.' }
    }
    trusted.current = false // data pengguna sebelumnya tidak dipercaya; ambil ulang
    setBoot({ state: 'loading', err: '' })
    setFlow(f => (f && f.id === fid ? { ...f, phase: 'syncing' } : f))
    setUi({ me: r.id, tab: 'x', menu: false, eu: null, self: false, help: false, dpic: null, di: null })
    setAuthed('in') // memicu load(); selesai sukses -> tahap success
    return r
  }, [setUi])
  const logout = useCallback(() => {
    writeSession('')
    if (AUTH) {
      try { localStorage.removeItem(CACHE_KEY) } catch { /* abaikan */ }
      outbox.all().forEach(e => outbox.del(e.tx))
      dbRef.current = null
      setDb(null)
      AUTH.signOut()
      setAuthed('out')
    }
    setUi({ me: '', tab: 'x', menu: false, eu: null, self: false, help: false, dpic: null, di: null })
  }, [setUi])

  // Nilai utama stabil: hanya berubah bila data, pengguna aktif, atau sesi berubah
  const value = useMemo(
    () => ({ db, sel, ui: uiEff, setUi, me, act, toast, remote: REMOTE, logout }),
    [db, sel, uiEff, setUi, me, act, toast, logout]
  )

  // Splash ditutup begitu ada layar yang siap dipakai: masuk, aplikasi, atau pesan galat
  const memuat = !api.CONFIG_ERROR && ((AUTH && authed == 'checking') || (authed != 'out' && boot.state == 'loading'))
  useEffect(() => { if (!memuat) hideSplash() }, [memuat])
  // Progress splash mengikuti tahap boot nyata
  useEffect(() => {
    if (AUTH && authed == 'checking') setSplash(0.35, 'Memeriksa sesi…')
    else if (memuat) setSplash(0.7, 'Memuat data…')
  }, [authed, memuat])
  // Data sudah dimuat tetapi akun tidak bisa dipakai (belum terdaftar/nonaktif): jangan tampilkan berhasil
  useEffect(() => {
    if (flow && flow.phase == 'success' && !me) setFlow(null)
  }, [flow, me])

  const layar = (() => {
    if (api.CONFIG_ERROR) return <Boot state="error" err={api.CONFIG_ERROR} />
    if (AUTH && authed == 'checking') return <Boot state="loading" />
    if (AUTH && authed == 'out') return <Login signIn={signIn} loadUsers={AUTH.loginUsers} />
    if (boot.state != 'ready' || !db)
      return <Boot state={boot.state == 'error' ? 'error' : 'loading'} err={boot.err} retry={() => { setBoot({ state: 'loading', err: '' }); load() }} />
    if (!me && db.U.length) return <Login users={db.U} onPick={login} />
    if (!me && AUTH)
      return <Boot state="error" err={`Akun "${ui.me}" sudah bisa masuk tetapi belum terdaftar di tabel users (atau nonaktif). Hubungi admin.`} retry={logout} />
    if (!me)
      return <Boot state="error" err="Data pengguna masih kosong. Hubungi admin." retry={() => { setBoot({ state: 'loading', err: '' }); load() }} />

    // 'sync' dipertahankan untuk header (teks status kecil di bawah nama)
    const status = { toastS, dismissToast, saving, net, sync: { pending: saving ? 1 : 0, err: net.ok ? '' : 'offline' }, retry, skip, refresh: load }
    return (
      <Ctx.Provider value={value}>
        <StatusCtx.Provider value={status}>{children}</StatusCtx.Provider>
      </Ctx.Provider>
    )
  })()

  return (
    <>
      {layar}
      {flow ? <LoginLoading phase={flow.phase} ms={flow.ms} onDone={endFlow} /> : null}
    </>
  )
}
