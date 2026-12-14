// Stok hasil impor tampil di form Buat request: daftar pilihan barang, pil stok, peringatan lunak, dan waktu stock diperbarui.
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { produce } from 'immer'
import { useState } from 'react'
import { buildSeed } from '../data/seed'
import { makeSel } from '../lib/selectors'
import { actions } from '../lib/actions'
import { parseMaster } from '../lib/utils'
import { ItemPicker } from '../components/ItemPicker'
import { StokPill, StokCek, StokMini, stokTeks } from '../components/StokInfo'

afterEach(cleanup)
const impor = txt => {
  const db = buildSeed()
  return produce(db, d => { actions.importMaster(makeSel(d), d, parseMaster(txt)) })
}
const TXT = 'Kode\tNama\tSatuan\tBuffer\tKonsinyasi\tLead\tStok\nZ-100\tBEARING STOK ADA\tPcs\t1\t0\t5\t25\nZ-200\tBEARING STOK HABIS\tPcs\t1\t0\t5\t0\nZ-300\tBEARING TANPA STOK\tPcs\t1\t0\t5\t'

function Picker({ items }) {
  const [v, setV] = useState('')
  return <ItemPicker id="p" items={items} value={v} onChange={setV} label="Barang" />
}

describe('Stok tampil di form request setelah impor stock', () => {
  it('stok dari impor tersimpan di master dan terbaca helper', () => {
    const db = impor(TXT)
    expect(stokTeks(db.M.find(m => m.k == 'Z-100'))).toBe('Stok 25 Pcs')
    expect(stokTeks(db.M.find(m => m.k == 'Z-200'))).toBe('Stok habis')
    expect(stokTeks(db.M.find(m => m.k == 'Z-300'))).toBe('')
  })

  it('daftar pilihan barang menampilkan stok per item (ada, habis; kosong bila belum diisi)', () => {
    const db = impor(TXT)
    render(<Picker items={db.M} />)
    fireEvent.focus(screen.getByRole('combobox'))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'BEARING' } })
    const opsi = screen.getAllByRole('option')
    const t = k => opsi.find(o => o.textContent.includes(k))
    expect(within(t('STOK ADA')).getByText('Stok 25 Pcs')).toBeTruthy()
    expect(within(t('STOK HABIS')).getByText('Stok habis')).toBeTruthy()
    expect(within(t('TANPA STOK')).queryByText(/Stok/)).toBeNull()
  })

  it('pil stok pada barang terpilih dan peringatan bila jumlah melebihi stok (tidak memblokir)', () => {
    const db = impor(TXT)
    const ada = db.M.find(m => m.k == 'Z-100')
    const { container, rerender } = render(<><StokPill m={ada} /><StokCek m={ada} qty="30" /></>)
    expect(screen.getByText('Stok 25 Pcs')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('melebihi stok tersedia (25 Pcs)')
    rerender(<><StokPill m={ada} /><StokCek m={ada} qty="10" /></>)
    expect(container.querySelector('.stok-w')).toBeNull()
    rerender(<StokPill m={db.M.find(m => m.k == 'Z-300')} />)
    expect(screen.getByText('Stok belum diisi')).toBeTruthy()
  })

  it('waktu stock diperbarui tampil setelah impor', () => {
    const db = impor(TXT)
    render(<StokMini M={db.M} />)
    expect(screen.getByRole('status').textContent).toMatch(/Stock diperbarui:/)
  })
})
