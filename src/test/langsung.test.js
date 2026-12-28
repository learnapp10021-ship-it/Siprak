// Admin Dept membuat request langsung ke Pool ERO, tanpa akun User dan tanpa persetujuan atasan.
import { describe, expect, it } from 'vitest'
import { produce } from 'immer'
import { buildSeed } from '../data/seed'
import { actions, CAT_LANGSUNG } from '../lib/actions'
import { makeSel } from '../lib/selectors'
import { PERM } from '../lib/perm'
import { TODAY, addDays } from '../lib/utils'

const salin = () => buildSeed()
const run = (db, name, ...args) => {
  let r
  const next = produce(db, d => { r = actions[name](makeSel(d), d, ...args) })
  return { r, next }
}
const adm = db => db.U.find(u => u.id == 'yani.admin')
const usr = db => db.U.find(u => u.role == 'User' && u.dept == 'Maintenance' && !u.off)
const pmid = db => (db.PM || []).find(p => p.dept == 'Maintenance' && p.aktif != '0')?.id || ''
const baris = db => ({ kode: db.M[0].k, qty: '2', datang: addDays(TODAY, 30), pakai: addDays(TODAY, 31), tipe: 'Local', urgent: 'Non Urgent', baru: false })
const buat = (db, me, status) => run(db, 'saveRequest', { status, lines: [baris(db)], me, pemohon: pmid(db) })

describe('Request langsung oleh Admin Dept', () => {
  it('langsung disetujui, masuk Pool, dan meninggalkan jejak siapa pembuatnya', () => {
    const db = salin(), a = adm(db)
    const n0 = makeSel(db).poolOf(a.dept).length
    const { r, next } = buat(db, a, 'Disetujui')
    expect(r.err).toBeUndefined()
    const q = next.R[next.R.length - 1]
    expect(q).toMatchObject({ by: a.id, st: 'Disetujui' })
    expect(q.cat).toContain(CAT_LANGSUNG + ' ' + a.n)
    expect(next.I.filter(i => i.req == q.id).every(i => i.status == 'Approved' && i.appr)).toBe(true)
    expect(makeSel(next).poolOf(a.dept).length).toBe(n0 + 1)
  })

  it('User tidak bisa melewati atasan, baik di hak akses maupun di aksi', () => {
    const db = salin(), u = usr(db)
    expect(PERM.saveRequest(u, [{ status: 'Disetujui' }])).toMatch(/atasan/)
    expect(PERM.saveRequest(u, [{ status: 'Menunggu Approval' }])).toBe('')
    expect(buat(db, u, 'Disetujui').r.err).toBeTruthy()
    for (const role of ['Atasan', 'Admin Warehouse', 'Spv Warehouse']) expect(PERM.saveRequest({ role }, [{ status: 'Disetujui' }])).toBeTruthy()
    expect(PERM.saveRequest(adm(db), [{ status: 'Disetujui' }])).toBe('')
  })

  it('pembuat bisa membatalkan selama belum masuk SRL; request User yang sudah disetujui tetap tidak bisa', () => {
    const db = salin(), a = adm(db)
    const { next } = buat(db, a, 'Disetujui')
    const id = next.R[next.R.length - 1].id
    const b = run(next, 'batal', id)
    expect(b.r.err).toBeUndefined()
    expect(b.next.I.filter(i => i.req == id).every(i => i.status == 'Dibatalkan')).toBe(true)
    const masuk = produce(next, d => { d.I.find(i => i.req == id).kon = 'KON-999' })
    expect(run(masuk, 'batal', id).r.err).toMatch(/tidak bisa dibatalkan/)
    const lama = db.R.find(r => r.st == 'Disetujui' && db.U.find(u => u.id == r.by).role == 'User')
    expect(run(db, 'batal', lama.id).r.err).toMatch(/tidak bisa dibatalkan/)
  })
})
