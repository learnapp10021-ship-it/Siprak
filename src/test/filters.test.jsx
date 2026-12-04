import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { Filters, AddBar } from '../components/ui'

vi.mock('../store', () => ({ useApp: () => ({}) }))
afterEach(cleanup)

describe('Filters dan AddBar', () => {
  it('cari selalu tampil; filter tambahan terlipat sampai tombol Filter diketuk, dengan penanda aktif', () => {
    const setQ = vi.fn()
    const { container, rerender } = render(<Filters q="" setQ={setQ} placeholder="Cari" active={0}><label>Departemen<select><option>Semua</option></select></label></Filters>)
    const panel = container.querySelector('.flt-panel')
    expect(panel.hidden).toBe(true)
    const btn = screen.getByRole('button', { name: /Filter/ })
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Cari' }), { target: { value: 'ab' } })
    expect(setQ).toHaveBeenCalledWith('ab')
    fireEvent.click(btn)
    expect(panel.hidden).toBe(false)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    rerender(<Filters q="" setQ={setQ} placeholder="Cari" active={1}><label>Departemen<select><option>Semua</option></select></label></Filters>)
    expect(screen.getByLabelText('1 filter aktif')).toBeTruthy()
  })
  it('tanpa filter tambahan tidak ada tombol Filter; AddBar berada di alur halaman (bukan melayang)', () => {
    const on = vi.fn()
    const { container } = render(<><Filters q="" setQ={() => {}} placeholder="Cari" /><AddBar onClick={on}>+ Tambah</AddBar></>)
    expect(screen.queryByRole('button', { name: /Filter/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+ Tambah' }))
    expect(on).toHaveBeenCalled()
    expect(container.querySelector('.fabw,.fab')).toBeNull()
  })
})
