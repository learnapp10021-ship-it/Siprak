import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

// Panel unggah harus tampil di Kedatangan DAN Serah terima untuk Admin Warehouse, dan tidak untuk peran lain.
const role = { v: 'Admin Warehouse' }
vi.mock('../store', () => ({
  useApp: () => ({ db: { K: [], I: [], KD: [], SR: [], U: [], M: [], RM: [], L: [], R: [] }, sel: { sisa: () => 0, siap: () => 0, ord: () => 0, KN: () => null, user: () => null, mi: () => ({}), total: () => 0, datang: () => 0 }, me: { id: 'wati.wh', role: role.v }, act: async () => true, ui: {}, setUi: () => {} }),
  useStatus: () => ({ refresh: () => {} }),
}))
vi.mock('../lib/api', () => ({ qad: { kedatangan: async () => ({}), serah: async () => ({}) }, wa: null, REMOTE: true }))
vi.mock('../views/SerahView', () => ({ SerahPenerima: () => null, usePenerima: () => ({}), grupSrl: () => ({}) }))
afterEach(cleanup)

describe('Panel unggah QAD di layar gudang', () => {
  it('Serah terima menampilkan "Unggah laporan pengeluaran per SRL" untuk Admin Warehouse', async () => {
    const { VSrh } = await import('../views/WarehouseViews')
    render(<VSrh />)
    expect(screen.getByText('Unggah laporan pengeluaran per SRL')).toBeTruthy()
  })
  it('Kedatangan menampilkan "Unggah laporan QAD"', async () => {
    const { VDtg } = await import('../views/WarehouseViews')
    render(<VDtg />)
    expect(screen.getByText('Unggah laporan QAD')).toBeTruthy()
  })
  it('peran lain tidak melihat panel', async () => {
    role.v = 'Spv Warehouse'
    const { VSrh } = await import('../views/WarehouseViews')
    render(<VSrh />)
    expect(screen.queryByText(/Unggah laporan/)).toBeNull()
    role.v = 'Admin Warehouse'
  })
})
