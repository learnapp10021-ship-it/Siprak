// Notifikasi WhatsApp (Fonnte): helper, kartu pengaturan di Pengguna (Admin Warehouse), pemicu setelah kedatangan tersimpan, dan SQL.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import fs from 'node:fs'
import path from 'node:path'

const fake = vi.hoisted(() => ({
  cfg: null, calls: [], hasil: [], fail: '', kirim: null, log: [],
}))
vi.mock('../lib/api', async orig => {
  const m = await orig()
  const base = () => ({ aktif: false, token_set: false, token_tail: '', templ: '', templ_default: 'Dept {dept}: {daftar}', pg_net: true, penerima: [] })
  return {
    ...m,
    wa: {
      get: async () => { fake.calls.push(['get']); if (fake.fail) throw new Error(fake.fail); return { ...base(), ...fake.cfg } },
      set: async o => {
        fake.calls.push(['set', o])
        if (fake.fail) throw new Error(fake.fail)
        fake.cfg = { ...base(), ...fake.cfg, token_set: o.hapusToken ? false : !!(o.token || (fake.cfg && fake.cfg.token_set)), token_tail: o.token ? o.token.slice(-4) : fake.cfg?.token_tail || '', aktif: !!o.aktif, templ: o.templ || '' }
        return { ok: true }
      },
      test: async n => { fake.calls.push(['test', n]); return { ok: true, req_id: 7 } },
      hasil: async id => { fake.calls.push(['hasil', id]); return fake.hasil.length > 1 ? fake.hasil.shift() : fake.hasil[0] },
      log: async () => fake.log,
      kedatangan: async () => { fake.calls.push(['kedatangan']); if (fake.fail) throw new Error(fake.fail); return fake.kirim },
    },
  }
})

const { AppProvider, useStatus, useApp } = await import('../store')
const { Shell } = await import('../App')
const { WaFonnte } = await import('../components/WaFonnte')
const { QadConnected } = await import('../components/QadUpload')
const { tafsirHasil, ringkasKirim } = await import('../lib/wa')

beforeEach(() => {
  window.scrollTo = () => {}
  cleanup(); localStorage.clear()
  fake.cfg = null; fake.calls = []; fake.hasil = [{ ada: true, status: 200, body: '{"status":true}' }]; fake.fail = ''; fake.kirim = null; fake.log = []
})

describe('helper tampilan', () => {
  it('tafsirHasil: menunggu, sukses, ditolak Fonnte, galat jaringan', () => {
    expect(tafsirHasil({ ada: false }).s).toBe('tunggu')
    expect(tafsirHasil({ ada: true, status: 200, body: '{"status":true,"detail":"success"}' }).s).toBe('ok')
    const t = tafsirHasil({ ada: true, status: 200, body: '{"status":false,"reason":"token invalid"}' })
    expect(t.s).toBe('gagal'); expect(t.t).toMatch(/token invalid/)
    expect(tafsirHasil({ ada: true, status: 500, body: '<html>' }).s).toBe('gagal')
    expect(tafsirHasil({ ada: true, status: 0, body: '', galat: 'Waktu habis' }).t).toMatch(/Waktu habis/)
  })
  it('ringkasKirim: pesan sesuai hasil server', () => {
    expect(ringkasKirim(null)).toBeNull()
    expect(ringkasKirim({ ok: true, dilewati: 'nonaktif' })).toBeNull()
    expect(ringkasKirim({ ok: true, kirim: 0, penerima: 0, tanpa_penerima: [] })).toBeNull()
    expect(ringkasKirim({ ok: true, kirim: 2, penerima: 3, tanpa_penerima: [] })).toEqual({ teks: 'Notifikasi WhatsApp dikirim ke 3 admin dept (2 dept).', galat: false })
    const t = ringkasKirim({ ok: true, kirim: 1, penerima: 2, tanpa_penerima: ['PRD'] })
    expect(t.teks).toMatch(/PRD/); expect(t.galat).toBe(false)
    expect(ringkasKirim({ ok: true, kirim: 0, penerima: 0, tanpa_penerima: ['PRD'] }).galat).toBe(true)
    expect(ringkasKirim({ ok: false, kirim: 0, gagal: 1, penerima: 0, tanpa_penerima: [] }).galat).toBe(true)
  })
})

describe('kartu pengaturan WhatsApp', () => {
  const pasang = () => render(<AppProvider><WaFonnte jeda={1} /></AppProvider>)
  const buka = async () => {
    const c = pasang()
    await waitFor(() => expect(screen.getByText('Token belum diisi')).toBeTruthy())
    return c
  }
  // useApp butuh login; AppProvider mode uji memakai pengguna tersimpan
  beforeEach(() => localStorage.setItem('siprak.me', 'wati.wh'))

  it('token belum diisi: pesan uji dan centang aktif terkunci; token ditulis ke server saja', async () => {
    await buka()
    expect(screen.getByRole('button', { name: 'Kirim pesan uji' }).disabled).toBe(true)
    expect(screen.getByRole('checkbox').disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Token Fonnte'), { target: { value: 'TOKENrahasia1234' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    await waitFor(() => expect(fake.calls.find(x => x[0] == 'set')).toBeTruthy())
    expect(fake.calls.find(x => x[0] == 'set')[1]).toMatchObject({ token: 'TOKENrahasia1234', aktif: true })
    await waitFor(() => expect(screen.getByText('Aktif')).toBeTruthy())
    // setelah tersimpan, token tidak tampil lagi di layar; hanya 4 karakter terakhir
    expect(document.body.textContent).not.toMatch(/TOKENrahasia1234/)
    expect(screen.getByLabelText('Token Fonnte').value).toBe('')
    expect(screen.getByLabelText('Token Fonnte').placeholder).toMatch(/1234/)
  })

  it('pesan uji: tampil hasil dari balasan Fonnte (berhasil dan ditolak)', async () => {
    fake.cfg = { token_set: true, token_tail: 'abcd', aktif: true }
    pasang()
    await waitFor(() => expect(screen.getByText('Aktif')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Nomor WhatsApp tujuan'), { target: { value: '081234567890' } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim pesan uji' }))
    await waitFor(() => expect(screen.getByText(/Fonnte menerima pesan/)).toBeTruthy())
    expect(fake.calls.find(x => x[0] == 'test')[1]).toBe('081234567890')
    fake.hasil = [{ ada: true, status: 200, body: '{"status":false,"reason":"token invalid"}' }]
    fireEvent.click(screen.getByRole('button', { name: 'Kirim pesan uji' }))
    await waitFor(() => expect(screen.getByText(/Fonnte menolak: token invalid/)).toBeTruthy())
  })

  it('menunggu balasan: menanyakan ulang sampai ada', async () => {
    fake.cfg = { token_set: true, token_tail: 'abcd', aktif: true }
    fake.hasil = [{ ada: false }, { ada: false }, { ada: true, status: 200, body: '{"status":true}' }]
    pasang()
    await waitFor(() => expect(screen.getByText('Aktif')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Nomor WhatsApp tujuan'), { target: { value: '0812' } })
    fireEvent.click(screen.getByRole('button', { name: 'Kirim pesan uji' }))
    await waitFor(() => expect(screen.getByText(/Fonnte menerima pesan/)).toBeTruthy())
    expect(fake.calls.filter(x => x[0] == 'hasil').length).toBe(3)
  })

  it('daftar penerima: yang belum punya nomor WA diberi tombol mengisi nomor', async () => {
    fake.cfg = { token_set: true, token_tail: 'abcd', aktif: true, penerima: [{ id: 'dewi.admin', n: 'Dewi', dept: 'LGL', ok: true }, { id: 'rani.admin', n: 'Rani', dept: 'PRD', ok: false }] }
    pasang()
    await waitFor(() => expect(screen.getByText(/1 dari 2 siap/)).toBeTruthy())
    expect(screen.getAllByRole('button', { name: 'Isi nomor WA' })).toHaveLength(1)
  })

  it('hapus token menonaktifkan; database belum dimigrasi memberi pesan jelas', async () => {
    fake.cfg = { token_set: true, token_tail: 'abcd', aktif: true }
    pasang()
    await waitFor(() => expect(screen.getByText('Aktif')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Hapus token' }))
    await waitFor(() => expect(screen.getByText('Token belum diisi')).toBeTruthy())
    expect(fake.calls.find(x => x[0] == 'set')[1]).toMatchObject({ hapusToken: true, aktif: false })
    cleanup()
    fake.fail = 'Could not find the function public.nrb_wa_get in the schema cache'
    pasang()
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/migrasi-wa-fonnte\.sql/))
  })
})

describe('menu Pengguna', () => {
  const buka = async id => {
    localStorage.setItem('siprak.me', id)
    const { container } = render(<AppProvider><Shell /></AppProvider>)
    await waitFor(() => expect(container.querySelector('main')).toBeTruthy())
    // 'Pengguna' ada di menu samping (tombol Lainnya) atau langsung di navbar
    const nav = [...container.querySelectorAll('nav button')]
    const more = nav.find(b => b.classList.contains('nv-more')) || nav.find(b => /Lainnya/.test(b.textContent))
    if (more) fireEvent.click(more)
    const usr = [...document.querySelectorAll('button')].find(b => /^Pengguna( & Pemohon)?$/.test(b.textContent.trim()))
    fireEvent.click(usr)
    await waitFor(() => expect(container.querySelector('main.v-usr')).toBeTruthy())
    return container
  }
  it('Admin Warehouse melihat kartu Fonnte di atas daftar pengguna', async () => {
    const c = await buka('wati.wh')
    expect(c.querySelector('.wa-cfg')).toBeTruthy()
    expect(c.querySelectorAll('.urow').length).toBeGreaterThan(0)
  })
  it('Admin Dept membuka Pengguna tetapi tidak melihat kartu Fonnte', async () => {
    const c = await buka('dewi.admin')
    expect(c.querySelector('.wa-cfg')).toBeNull()
  })
})

describe('pemicu setelah kedatangan tersimpan (QadConnected asli)', () => {
  const HK = ['Purchase Order', 'Line', 'Receiver', 'Item Number', 'Receipt Quantity', 'Receipt Date']
  const mk = async () => {
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HK, ['P1', 1, 'R1', 'A1', 5, '2026-03-04']]), 'Data')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    return { name: 'qad.xlsx', arrayBuffer: async () => buf }
  }
  const upload = vi.fn(async (rows, dry) => ({ ringkas: { dicatat: 1 }, baris: [{ status: 'dicatat', ref: 'R1|P1|1', qty_dicatat: 5, sisa: 0 }], disimpan: !dry }))
  function Probe() { const { toastS } = useStatus(); return <div data-testid="toast">{toastS.show ? toastS.text : ''}</div> }
  const simpan = async (kind, notify) => {
    localStorage.setItem('siprak.me', 'wati.wh')
    const { container } = render(<AppProvider><QadConnected kind={kind} upload={upload} notify={notify} /><Probe /></AppProvider>)
    await waitFor(() => expect(container.querySelector('input[type=file]')).toBeTruthy())
    fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [await mk()] } })
    await screen.findByText(/Pratinjau, belum tersimpan/)
    return container
  }
  beforeEach(() => upload.mockClear())

  it('Simpan memanggil server untuk kirim WhatsApp, dan hasilnya diberitahukan lewat toast', async () => {
    const notify = { kedatangan: vi.fn(async () => ({ ok: true, kirim: 2, penerima: 3, tanpa_penerima: ['PRD'] })) }
    await simpan('kedatangan', notify)
    expect(notify.kedatangan).not.toHaveBeenCalled() // pratinjau (dry-run) tidak mengirim apa pun
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await waitFor(() => expect(notify.kedatangan).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toMatch(/dikirim ke 3 admin dept \(2 dept\).*PRD/))
  })
  it('notifikasi gagal tidak membatalkan unggahan: data tetap tersimpan dan pengguna diberi tahu', async () => {
    const notify = { kedatangan: vi.fn(async () => { throw new Error('pg_net down') }) }
    await simpan('kedatangan', notify)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await screen.findByText(/Tersimpan/)
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toMatch(/Kedatangan tersimpan, tetapi notifikasi WhatsApp gagal: pg_net down/))
  })
  it('fitur dimatikan di server: tidak ada pesan tambahan', async () => {
    const notify = { kedatangan: vi.fn(async () => ({ ok: true, dilewati: 'nonaktif' })) }
    await simpan('kedatangan', notify)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await waitFor(() => expect(notify.kedatangan).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('toast').textContent).toBe('')
  })
  it('migrasi WhatsApp belum dijalankan: unggahan tetap sukses tanpa pesan galat', async () => {
    const notify = { kedatangan: vi.fn(async () => { throw new Error('Could not find the function public.nrb_wa_kedatangan in the schema cache') }) }
    await simpan('kedatangan', notify)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await screen.findByText(/Tersimpan/)
    await waitFor(() => expect(notify.kedatangan).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('toast').textContent).toBe('')
  })
  it('unggahan serah terima tidak memicu WhatsApp', async () => {
    const notify = { kedatangan: vi.fn() }
    localStorage.setItem('siprak.me', 'wati.wh')
    const XLSX = await import('xlsx')
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['SRL', 'Tgl', 'Kode', 'Nama', 'Qty'], ['S1', '2026-03-04', 'K1', 'Oli', 3]]), 'Sheet1')
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    const { container } = render(<AppProvider><QadConnected kind="serah" upload={upload} notify={notify} /></AppProvider>)
    await waitFor(() => expect(container.querySelector('input[type=file]')).toBeTruthy())
    fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [{ name: 's.xlsx', arrayBuffer: async () => buf }] } })
    await screen.findByText(/Pratinjau, belum tersimpan/)
    fireEvent.click(screen.getByRole('button', { name: 'Simpan hasil ini' }))
    await screen.findByText(/Tersimpan/)
    expect(notify.kedatangan).not.toHaveBeenCalled()
  })
})

describe('migrasi SQL WhatsApp', () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrasi-wa-fonnte.sql'), 'utf8')
  it('semua fungsi pengaturan hanya untuk Admin Warehouse dan tabel tidak terbuka untuk klien', () => {
    expect(sql).toMatch(/nrb_peran\(\) is distinct from 'Admin Warehouse'/)
    for (const f of ['nrb_wa_get', 'nrb_wa_set', 'nrb_wa_test', 'nrb_wa_hasil', 'nrb_wa_log', 'nrb_wa_kedatangan']) {
      const body = sql.match(new RegExp('function public\\.' + f + '\\([\\s\\S]*?\\$\\$;', 'm'))[0]
      expect(body, f).toMatch(/nrb_wa_butuh_wh\(\)/)
    }
    expect(sql).toMatch(/revoke all on public\.wa_cfg from public, anon, authenticated/)
    expect(sql).toMatch(/alter table public\.wa_cfg enable row level security/)
    expect(sql).not.toMatch(/create policy[^;]*wa_cfg/)
  })
  it('token tidak pernah dikembalikan ke klien', () => {
    const get = sql.match(/function public\.nrb_wa_get\(\)[\s\S]*?\$\$;/)[0]
    expect(get).not.toMatch(/'token'\s*,/)
    expect(get).toMatch(/right\(c\.token, 4\)/)
  })
  it('fungsi pengirim internal tidak bisa dipanggil klien', () => {
    expect(sql).toMatch(/'nrb_wa_kirim\(text, text, text\)'/)
    expect(sql).toMatch(/revoke all on function public\.%s from public, anon, authenticated/)
  })
})

describe('pemicu setelah kedatangan dicatat manual (Admin Warehouse)', () => {
  let ctl
  function Probe() {
    const { toastS } = useStatus()
    const a = useApp()
    ctl = a
    return <div data-testid="toast">{toastS.show ? toastS.text : ''}</div>
  }
  const buka = async () => {
    localStorage.setItem('siprak.me', 'wati.wh')
    const r = render(<AppProvider><Shell /><Probe /></AppProvider>)
    await waitFor(() => expect(r.container.querySelector('nav button')).toBeTruthy())
    fireEvent.click([...r.container.querySelectorAll('nav button')].find(b => b.textContent.includes('Kedatangan')))
    await waitFor(() => expect(r.container.querySelector('.dtg')).toBeTruthy())
    return r
  }
  const kon = () => ctl.db.K.find(k => k.tahap == 'Sudah di ERO' && ctl.sel.sisa(k) > 0)
  const panggilan = () => fake.calls.filter(c => c[0] == 'kedatangan').length
  const kirimOk = { ok: true, kirim: 1, penerima: 2, gagal: 0, tanpa_penerima: [] }

  it('mencatat kedatangan satu barang lewat tombol memicu WhatsApp sekali, lalu toast ringkasan tampil', async () => {
    fake.kirim = kirimOk
    const { container } = await buka()
    expect(panggilan()).toBe(0)
    const kartu = container.querySelector('.dtg')
    fireEvent.click([...kartu.querySelectorAll('button')].find(b => /Semua sisa/.test(b.textContent)))
    fireEvent.click([...kartu.querySelectorAll('button')].find(b => /^Catat .* datang$/.test(b.textContent.trim())))
    await waitFor(() => expect(panggilan()).toBe(1))
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toMatch(/Notifikasi WhatsApp dikirim ke 2 admin dept \(1 dept\)/), { timeout: 5000 })
  })

  it('catat semua datang sesuai jumlah (per SRL) juga memicu WhatsApp', async () => {
    fake.kirim = kirimOk
    await buka()
    const k = kon()
    expect(await ctl.act('datangAll', k.srl, ctl.me.id)).toBe(true)
    await waitFor(() => expect(panggilan()).toBe(1))
  })

  it('pencatatan ditolak (melebihi sisa) tidak memicu WhatsApp', async () => {
    fake.kirim = kirimOk
    await buka()
    const k = kon()
    expect(await ctl.act('datang', { id: k.id, q: 999999, l: 0, cat: '', by: ctl.me.id })).toBe(false)
    await new Promise(r => setTimeout(r, 100))
    expect(panggilan()).toBe(0)
  })

  it('notifikasi dinonaktifkan di server: tidak ada toast WhatsApp, data tetap tercatat', async () => {
    fake.kirim = { ok: true, dilewati: 'nonaktif' }
    await buka()
    const k = kon()
    const sebelum = ctl.db.KD.length
    expect(await ctl.act('datang', { id: k.id, q: 1, l: 0, cat: '', by: ctl.me.id })).toBe(true)
    await waitFor(() => expect(panggilan()).toBe(1))
    await new Promise(r => setTimeout(r, 2200))
    expect(screen.getByTestId('toast').textContent).not.toMatch(/WhatsApp/)
    expect(ctl.db.KD.length).toBe(sebelum + 1)
  })

  it('server WhatsApp error: kedatangan tetap tersimpan dan Admin Warehouse diberi tahu', async () => {
    fake.fail = 'pg_net down'
    await buka()
    const k = kon()
    const sebelum = ctl.db.KD.length
    expect(await ctl.act('datang', { id: k.id, q: 1, l: 0, cat: '', by: ctl.me.id })).toBe(true)
    await waitFor(() => expect(screen.getByTestId('toast').textContent).toMatch(/Kedatangan tersimpan, tetapi notifikasi WhatsApp gagal: pg_net down/), { timeout: 5000 })
    expect(ctl.db.KD.length).toBe(sebelum + 1)
  })

  it('migrasi WhatsApp belum dijalankan: tidak ada galat yang mengganggu', async () => {
    fake.fail = 'Could not find the function public.nrb_wa_kedatangan in the schema cache'
    await buka()
    const k = kon()
    expect(await ctl.act('datang', { id: k.id, q: 1, l: 0, cat: '', by: ctl.me.id })).toBe(true)
    await waitFor(() => expect(panggilan()).toBe(1))
    await new Promise(r => setTimeout(r, 2200))
    expect(screen.getByTestId('toast').textContent).not.toMatch(/gagal/)
  })

  it('dua pencatatan beruntun: setiap pencatatan memanggil server, yang menjamin tidak ada pesan ganda', async () => {
    fake.kirim = kirimOk
    await buka()
    const k = kon()
    await ctl.act('datang', { id: k.id, q: 1, l: 0, cat: '', by: ctl.me.id })
    await ctl.act('datang', { id: k.id, q: 1, l: 0, cat: '', by: ctl.me.id }) // sama persis dalam menit yang sama: ditolak sebagai ganda
    await new Promise(r => setTimeout(r, 100))
    expect(panggilan()).toBe(1) // yang ditolak tidak memicu
  })
})
