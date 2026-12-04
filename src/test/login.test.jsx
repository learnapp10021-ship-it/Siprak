import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { Login } from '../components/Login'

const USERS = [
  { id: 'wh1', n: 'Wati', dept: 'Warehouse', role: 'Admin Warehouse' },
  { id: 'u2', n: 'Budi', dept: 'Produksi', role: 'User' },
  { id: 'u1', n: 'Andi', dept: 'Produksi', role: 'User' },
  { id: 'b1', n: 'Citra', dept: 'Produksi', role: 'Atasan' },
]
afterEach(cleanup)

describe('Login pilihan nama (database)', () => {
  it('memuat daftar, mengelompokkan per role, dan masuk dengan PIN', async () => {
    const signIn = vi.fn(async () => ({ ok: true, id: 'u1' }))
    const { container } = render(<Login signIn={signIn} loadUsers={async () => USERS} />)
    await waitFor(() => expect(screen.getByRole('combobox').disabled).toBe(false))
    const groups = [...container.querySelectorAll('optgroup')].map(g => g.label)
    expect(groups).toEqual(['User', 'Atasan', 'Admin Warehouse'])
    expect([...container.querySelectorAll('optgroup')[0].querySelectorAll('option')].map(o => o.textContent)).toEqual(['Andi (Produksi)', 'Budi (Produksi)'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'u1' } })
    fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '12a34b56' } })
    expect(screen.getByLabelText('PIN').value).toBe('123456')
    fireEvent.click(screen.getByRole('button', { name: 'Login' }))
    await waitFor(() => expect(signIn).toHaveBeenCalledWith('u1', '123456'))
  })

  it('menolak bila nama atau PIN kosong', async () => {
    const signIn = vi.fn()
    render(<Login signIn={signIn} loadUsers={async () => USERS} />)
    await waitFor(() => expect(screen.getByRole('combobox').disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'Login' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Pilih nama/)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'u1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Login' }))
    expect(screen.getByRole('alert').textContent).toMatch(/PIN/)
    expect(signIn).not.toHaveBeenCalled()
  })

  it('gagal memuat daftar: tampil tombol Coba lagi dan berhasil setelahnya', async () => {
    const loadUsers = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(USERS)
    render(<Login signIn={vi.fn()} loadUsers={loadUsers} />)
    const retry = await screen.findByRole('button', { name: 'Coba lagi' })
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByRole('combobox').disabled).toBe(false))
    expect(loadUsers).toHaveBeenCalledTimes(2)
  })

  it('tidak menampilkan teks demo/uji coba di jalur database', async () => {
    const { container } = render(<Login signIn={vi.fn()} loadUsers={async () => USERS} />)
    await waitFor(() => expect(screen.getByRole('combobox').disabled).toBe(false))
    expect(container.textContent).not.toMatch(/demo|uji coba|Google Sheets|belum diperiksa/i)
  })
})
