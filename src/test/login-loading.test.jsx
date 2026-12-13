// Login Loading: tahap mengikuti proses nyata (auth -> sesi -> sinkron data) dan "Login Successful" tidak pernah
// muncul sebelum server benar-benar membalas sukses.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { LoginLoading, DWELL_MS, HOLD_MS, FADE_MS } from '../components/LoginLoading'
import { buildSeed } from '../data/seed'

const ctl = vi.hoisted(() => ({ signIn: null, sync: null, session: null }))
vi.mock('../lib/api', () => ({
  REMOTE: true,
  CONFIG_ERROR: '',
  AUTH: {
    session: () => ctl.session(),
    onAuth: () => () => {},
    signIn: (id, pin) => ctl.signIn(id, pin),
    signOut: async () => {},
    loginUsers: async () => ctl.users,
  },
  sync: (...a) => ctl.sync(...a),
  write: async () => ({ ok: false }),
  newTx: () => 'TX-1',
}))
const { AppProvider } = await import('../store')

const deferred = () => {
  let resolve, reject
  const promise = new Promise((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
const rowOf = name => [...document.querySelectorAll('.ll-s')].find(li => li.textContent.includes(name))
const isDone = name => rowOf(name).className.includes('ll-s-done')

afterEach(() => { cleanup(); vi.useRealTimers() })

describe('LoginLoading (tampilan)', () => {
  it('menampilkan teks, status, dan progress bar; belum ada status berhasil', () => {
    render(<LoginLoading phase="connecting" />)
    expect(screen.getByText('Menghubungkan ke Server')).toBeTruthy()
    for (const t of ['Connecting', 'Authenticating', 'Synchronizing Data', 'Login Successful']) expect(rowOf(t)).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('22')
    expect(rowOf('Connecting').className).toContain('ll-s-active')
    expect(isDone('Login Successful')).toBe(false)
  })

  it('tahap tampil melangkah satu per satu dan tidak pernah mendahului tahap nyata', () => {
    vi.useFakeTimers()
    const { rerender } = render(<LoginLoading phase="connecting" />)
    // server lama membalas: tahap nyata tetap connecting selama 20 detik -> tidak ada kemajuan palsu
    act(() => { vi.advanceTimersByTime(20000) })
    expect(rowOf('Connecting').className).toContain('ll-s-active')
    expect(isDone('Authenticating') || isDone('Login Successful')).toBe(false)
    expect(screen.getByRole('dialog').className).toContain('ll-connecting')

    // tahap nyata melompat ke success: tampilan menyusul bertahap (jeda minimum per tahap), tidak langsung loncat ke sukses
    rerender(<LoginLoading phase="success" />)
    act(() => { vi.advanceTimersByTime(5) }) // sudah lama di Connecting, jadi langsung maju satu tahap
    expect(screen.getByRole('dialog').className).toContain('ll-authenticating')
    act(() => { vi.advanceTimersByTime(DWELL_MS - 50) })
    expect(screen.getByRole('dialog').className).toContain('ll-authenticating')
    act(() => { vi.advanceTimersByTime(60) })
    expect(screen.getByRole('dialog').className).toContain('ll-syncing')
    expect(isDone('Login Successful')).toBe(false)
    act(() => { vi.advanceTimersByTime(DWELL_MS) })
    expect(screen.getByRole('dialog').className).toContain('ll-success')
    expect(isDone('Login Successful')).toBe(true)
    expect(screen.getByText('Terhubung ke Server')).toBeTruthy()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
  })

  it('menahan layar sukses sebentar lalu memanggil onDone', () => {
    vi.useFakeTimers()
    const onDone = vi.fn()
    render(<LoginLoading phase="success" onDone={onDone} />)
    act(() => { vi.advanceTimersByTime(HOLD_MS + FADE_MS - 10) })
    expect(onDone).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(20) })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('menunjukkan waktu respons server dan petunjuk koneksi lambat', () => {
    vi.useFakeTimers()
    render(<LoginLoading phase="authenticating" ms={182} />)
    expect(screen.getByText('182 ms')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(8100) })
    expect(screen.getByText(/Koneksi lambat/)).toBeTruthy()
  })
})

describe('Login Loading terhubung ke autentikasi dan sinkronisasi (store)', () => {
  let seed, user, sess
  const snap = () => ({ ...buildSeed(), ver: 7 })
  const mulai = async () => {
    render(<AppProvider><div data-testid="app">isi aplikasi</div></AppProvider>)
    await waitFor(() => expect(screen.getByRole('combobox').disabled).toBe(false))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: user.id } })
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Login' }))
  }
  beforeEach(() => {
    try { localStorage.clear() } catch { /* abaikan */ }
    seed = buildSeed()
    user = seed.U.find(u => u.role === 'User' && !u.off)
    ctl.users = seed.U.map(({ id, n, dept, role }) => ({ id, n, dept, role }))
    sess = null
    ctl.session = async () => sess
  })

  it('urutan nyata: sukses baru tampil setelah api.sync membalas sukses', async () => {
    const auth = deferred()
    const sync = deferred()
    ctl.signIn = () => auth.promise
    ctl.sync = () => sync.promise
    await mulai()

    // 1) menunggu respons autentikasi -> Connecting
    const dlg = await screen.findByRole('dialog')
    expect(screen.getByText('Menghubungkan ke Server')).toBeTruthy()
    await new Promise(r => setTimeout(r, DWELL_MS * 3))
    expect(dlg.className).toContain('ll-connecting') // server belum membalas: tidak ada kemajuan

    // 2) auth sukses, sesi terbentuk -> sinkron data berjalan, tetapi belum sukses
    sess = { id: user.id }
    await act(async () => { auth.resolve({ ok: true, id: user.id }) })
    await waitFor(() => expect(screen.getByRole('dialog').className).toContain('ll-syncing'), { timeout: 3000 })
    await new Promise(r => setTimeout(r, DWELL_MS * 3))
    expect(screen.getByRole('dialog').className).toContain('ll-syncing') // data belum datang
    expect(isDone('Login Successful')).toBe(false)
    expect(screen.queryByTestId('app')).toBeNull()

    // 3) server membalas data -> Login Successful, lalu overlay menutup dan aplikasi tampil
    await act(async () => { sync.resolve({ ok: true, snap: snap() }) })
    await waitFor(() => expect(screen.getByRole('dialog').className).toContain('ll-success'), { timeout: 3000 })
    expect(isDone('Login Successful')).toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 })
    expect(screen.getByTestId('app')).toBeTruthy()
  }, 15000)

  it('PIN salah: overlay hilang, tidak ada status berhasil, pesan galat tampil', async () => {
    ctl.signIn = async () => ({ ok: false, err: 'ID atau PIN salah.' })
    ctl.sync = vi.fn()
    await mulai()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/PIN salah/))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('Login Successful')).toBeNull()
    expect(ctl.sync).not.toHaveBeenCalled()
  })

  it('sinkron data gagal: tidak pernah menampilkan berhasil', async () => {
    ctl.signIn = async () => { sess = { id: user.id }; return { ok: true, id: user.id } }
    ctl.sync = async () => { throw new Error('server tidak merespons') }
    await mulai()
    await waitFor(() => expect(screen.getByText('Data belum bisa dimuat.')).toBeTruthy(), { timeout: 3000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 3000 })
    expect(rowOf('Login Successful')).toBeUndefined()
  })

  it('sesi tidak terbentuk setelah auth: ditolak, bukan berhasil', async () => {
    ctl.signIn = async () => ({ ok: true, id: user.id }) // sess tetap null
    ctl.sync = vi.fn()
    await mulai()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Sesi tidak terbentuk/))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(ctl.sync).not.toHaveBeenCalled()
  })

  it('buka aplikasi dengan sesi tersimpan: layar yang sama, sukses hanya setelah data datang', async () => {
    const sync = deferred()
    sess = { id: user.id }
    ctl.sync = () => sync.promise
    render(<AppProvider><div data-testid="app">isi aplikasi</div></AppProvider>)
    const dlg = await screen.findByRole('dialog')
    expect(dlg.className).toContain('ll-syncing')
    await new Promise(r => setTimeout(r, DWELL_MS * 2))
    expect(isDone('Login Successful')).toBe(false)
    expect(screen.queryByTestId('app')).toBeNull()
    await act(async () => { sync.resolve({ ok: true, snap: snap() }) })
    await waitFor(() => expect(screen.getByRole('dialog').className).toContain('ll-success'), { timeout: 3000 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 4000 })
    expect(screen.getByTestId('app')).toBeTruthy()
  }, 15000)
})
