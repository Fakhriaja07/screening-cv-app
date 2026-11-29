import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Pemulihan tab basi: setelah situs diperbarui (deploy baru), tab yang
// masih terbuka sejak versi lama memegang nama berkas versi lama. Saat
// pengguna memicu muatan malas (mis. modul pembaca berkas CV) dan berkas
// lamanya sudah tidak ada di server, Vite memancarkan 'vite:preloadError'.
// Tangkap event itu dan muat ulang halaman agar tab mengambil versi
// terbaru.
//
// Versi keras (audit 2026-11-29) atas tiga celah versi sebelumnya:
// (a) penanda tidak pernah dibersihkan, jadi kegagalan basi kedua yang
//     sah dalam jendela yang sama tertelan dan pengguna menerima pesan
//     "Gagal membaca file" yang menyesatkan — kini penanda dibersihkan
//     setelah aplikasi berhasil tampil;
// (b) bila sessionStorage melempar (mode privat tertentu), penjaga
//     justru nonaktif dan muat ulang bisa berputar tanpa batas — kini
//     ada cadangan window.name yang bertahan antar muat ulang satu tab;
// (c) muat ulang berulang menghapus keadaan pengguna diam-diam — kini
//     dibatasi 2× per 10 menit, selebihnya tampil pemberitahuan
//     persisten yang meminta muat ulang manual.
const CHUNK_RELOAD_KEY = 'screening-cv:chunk-reload:v1'
const MAX_CHUNK_RELOADS = 2
const CHUNK_RELOAD_WINDOW_MS = 10 * 60_000

function readReloadMarks(): number[] {
  try {
    const raw = sessionStorage.getItem(CHUNK_RELOAD_KEY)
    const arr: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(arr)
      ? arr.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
      : []
  } catch {
    try {
      const m = /^scv-chunk:(\d+(,\d+)*)$/.exec(window.name)
      return m ? m[1].split(',').map(Number) : []
    } catch {
      return []
    }
  }
}

function writeReloadMarks(marks: number[]): void {
  try {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, JSON.stringify(marks))
    return
  } catch {
    // sessionStorage tidak tersedia — lanjut ke cadangan di bawah.
  }
  try {
    window.name = marks.length > 0 ? `scv-chunk:${marks.join(',')}` : ''
  } catch {
    // Kedua penyimpan tidak tersedia: muat ulang tetap dibatasi oleh
    // pemanggil sebisa mungkin; tidak ada yang bisa dicatat.
  }
}

function clearReloadMarks(): void {
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY)
  } catch {
    // Abaikan — cadangan di bawah tetap dicoba.
  }
  try {
    if (window.name.startsWith('scv-chunk:')) window.name = ''
  } catch {
    // Abaikan.
  }
}

function showChunkNotice(): void {
  if (document.getElementById('chunk-reload-notice')) return
  let en = false
  try {
    en = localStorage.getItem('screening-cv:ui-lang:v1') === 'en'
  } catch {
    // Bahasa tidak terbaca — pakai Indonesia.
  }
  const div = document.createElement('div')
  div.id = 'chunk-reload-notice'
  div.setAttribute('role', 'alert')
  div.style.cssText =
    'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;background:#1e1b4b;color:#fff;padding:12px 16px;border-radius:10px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35)'
  div.textContent = en
    ? 'The site was just updated and this tab is out of date. Please refresh the page manually — and copy any CV text you have typed first, because it is not saved.'
    : 'Situs baru saja diperbarui dan tab ini sudah basi. Silakan muat ulang halaman secara manual — salin dulu teks CV yang sudah kamu ketik, karena teks tidak disimpan.'
  document.body.appendChild(div)
}

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const now = Date.now()
  const marks = readReloadMarks().filter((t) => now - t < CHUNK_RELOAD_WINDOW_MS)
  if (marks.length >= MAX_CHUNK_RELOADS) {
    showChunkNotice()
    return
  }
  marks.push(now)
  writeReloadMarks(marks)
  window.location.reload()
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Aplikasi berhasil tampil: bersihkan penanda secara tertunda agar
// kegagalan basi berikutnya (deploy lain) bisa pulih lagi.
window.setTimeout(clearReloadMarks, 10_000)
