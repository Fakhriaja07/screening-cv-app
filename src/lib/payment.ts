// Pembayaran Analisis AI lewat QRIS manual + kode token sekali pakai
// (keputusan pengguna, 2026-11-21).
//
// Analisis standar (rule-based) tetap gratis. Analisis AI berbayar
// AI_PRICE per analisis, dibayar dengan memindai QRIS GoPay Merchant milik
// pemilik situs. QRIS statis tidak mengirim notifikasi apa pun ke situs,
// jadi pembayaran tidak bisa diverifikasi otomatis oleh situs. Alurnya:
// pengguna membayar nominal tepat (AI_PRICE + kode unik 2 digit, agar
// admin mudah mencocokkan di riwayat merchant), menghubungi admin dengan
// bukti bayar, admin memberikan 1 KODE TOKEN, lalu pengguna menukarkan
// kode itu di kartu Analisis AI untuk mendapat 1 token.
//
// Mekanisme ini menggantikan tombol konfirmasi "Saya Sudah Membayar"
// yang berbasis kepercayaan — tombol itu dihapus pada 2026-11-21 karena
// siapa pun bisa mengklaim kredit tanpa membayar (pemilik membuktikannya
// sendiri). Kode aslinya dipegang admin di luar repo.
//
// Sejak cutover 2026-11-29 penukaran kode diputus di SERVER
// (POST /api/redeem-token): daftar hash SHA-256 kode yang sah hanya
// hidup di server (src/lib/tokenCodes.ts hanya diimpor endpoint itu)
// dan catatan kode terpakai disimpan terpusat — satu kode = satu kali
// pakai di perangkat mana pun. Modul ini TIDAK boleh mengimpor
// tokenCodes lagi dalam bentuk apa pun: daftar hash tidak boleh ikut
// ke bundle klien (audit 2026-11-29 menemukan daftar itu bisa ditebak
// paksa secara offline selama terbit di bundle publik). Yang tetap
// lokal hanyalah saldo token: angka di localStorage perangkat pengguna
// sendiri. Modul ini bisa diuji: fungsi menerima storage dan fetch
// opsional (mock di Node).

import type { Lang } from './lang'

// Bentuk minimal Web Storage agar modul bisa diuji dengan mock di Node.
// (Sebelumnya diimpor dari lib/history.ts; modul itu dihapus bersama
// fitur Riwayat Skor — keputusan pengguna 2026-11-29 — dan tipe ini
// kini didefinisikan di sini, pemakai utamanya.)
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

// Harga satu Analisis AI dalam Rupiah. Satu konstanta tunggal agar mudah
// diganti bila harga berubah.
export const AI_PRICE = 5000

// Tautan kontak admin (WhatsApp) untuk meminta kode token setelah
// membayar. Kosong = belum diisi: UI menampilkan langkah menghubungi
// admin sebagai teks instruksi biasa, tanpa tautan. Nomor ini memang
// untuk dipasang publik di situs bagi pembeli (diberikan pemilik
// 2026-11-21, format tautan wa.me).
export const ADMIN_CONTACT_URL = 'https://wa.me/62895613048006'

// Bangun tautan WhatsApp admin dengan teks awal terisi: nominal tepat
// berkode unik milik pengunjung (agar admin mudah mencocokkan di
// riwayat merchant) + permintaan kode token. Bila kode unik tidak
// tersedia, teksnya umum tanpa nominal. Mengembalikan '' bila kontak
// admin belum diisi.
export function adminContactHref(code?: number | null, lang: Lang = 'id'): string {
  if (!ADMIN_CONTACT_URL) return ''
  // Rentang kode unik divalidasi dengan penjaga yang sama seperti
  // kode pending (audit 2026-11-29): nilai di luar 1–99 — mis. 150 —
  // sebelumnya menghasilkan nominal WhatsApp di luar skema.
  const validCode = typeof code === 'number' && isValidCode(code) ? code : null
  const text =
    lang === 'en'
      ? validCode !== null
        ? `Hello Admin 👋\nI have paid ${formatRupiah(amountForCode(validCode))} for the AI Analysis. I have attached my payment proof in this chat.\nPlease send me my token code. Thank you 🙏`
        : 'Hello Admin 👋\nI have paid for the AI Analysis on the Screening CV website. I have attached my payment proof in this chat.\nPlease send me my token code. Thank you 🙏'
      : validCode !== null
        ? `Halo Admin 👋\nSaya sudah membayar Analisis AI sebesar ${formatRupiah(amountForCode(validCode))}. Bukti pembayaran saya lampirkan di chat ini.\nMohon kode token saya. Terima kasih 🙏`
        : 'Halo Admin 👋\nSaya sudah membayar Analisis AI di situs Screening CV. Bukti pembayaran saya lampirkan di chat ini.\nMohon kode token saya. Terima kasih 🙏'
  const sep = ADMIN_CONTACT_URL.includes('?') ? '&' : '?'
  return `${ADMIN_CONTACT_URL}${sep}text=${encodeURIComponent(text)}`
}

// Kunci storage saldo TIDAK diganti walau istilahnya kini "token"
// (sebelumnya "kredit"), agar saldo pengguna lama tidak hilang.
export const AI_CREDITS_STORAGE_KEY = 'screening-cv:ai-credits:v1'
export const AI_PENDING_CODE_STORAGE_KEY = 'screening-cv:ai-pending-code:v1'
// Kunci 'screening-cv:redeemed-codes:v1' (penanda kode terpakai per
// perangkat dari alur penukaran lokal lama) tidak dipakai lagi sejak
// cutover server 2026-11-29; data lama dengan kunci itu di perangkat
// pengguna lama dibiarkan apa adanya — tidak dibaca kode mana pun.

function defaultStorage(): StorageLike | null {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage
    return ls ?? null
  } catch {
    return null
  }
}

// ---------- Format ----------

// "Rp5.000" — pemisah ribuan gaya id-ID.
export function formatRupiah(amount: number): string {
  return `Rp${new Intl.NumberFormat('id-ID').format(amount)}`
}

// ---------- Token AI (saldo) ----------

// Baca saldo token. Data rusak/hilang → 0, tidak pernah crash.
export function getCredits(
  storage: StorageLike | null = defaultStorage(),
): number {
  if (!storage) return 0
  try {
    const raw = storage.getItem(AI_CREDITS_STORAGE_KEY)
    if (!raw) return 0
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'number' || !Number.isFinite(parsed)) return 0
    return Math.max(0, Math.floor(parsed))
  } catch {
    return 0
  }
}

// Simpan saldo. Mengembalikan true HANYA bila nilai benar-benar
// tertulis (sapuan bug 2026-11-29: sebelumnya kegagalan setItem
// ditelan diam-diam, sehingga pemanggil mengumumkan saldo yang tidak
// tersimpan — pada jalur redeem itu berarti kode sekali pakai hangus
// di server tetapi tokennya lenyap saat halaman dimuat ulang).
function saveCredits(
  credits: number,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage) return false
  try {
    storage.setItem(AI_CREDITS_STORAGE_KEY, JSON.stringify(Math.max(0, Math.floor(credits))))
    return true
  } catch {
    // Kuota penuh / penyimpanan diblokir: laporkan gagal, jangan crash.
    return false
  }
}

// Tambah token (bawaan: 1, sesuai satu pembayaran) dan kembalikan saldo
// baru. Dipakai jalur redeem kode token — TIDAK lagi dari tombol
// konfirmasi kepercayaan.
export function addCredit(
  storage: StorageLike | null = defaultStorage(),
  count = 1,
): number {
  return addCreditChecked(storage, count).balance
}

// Seperti addCredit, tetapi juga melaporkan apakah saldo benar-benar
// tersimpan — jalur redeem wajib memeriksanya karena kode sudah
// tercatat terpakai di server sebelum saldo ditambah di sini.
export function addCreditChecked(
  storage: StorageLike | null = defaultStorage(),
  count = 1,
): { balance: number; saved: boolean } {
  const next = getCredits(storage) + Math.max(0, Math.floor(count))
  const saved = saveCredits(next, storage)
  return { balance: next, saved }
}

// Pakai 1 token. true bila saldo cukup dan token berhasil dikurangi
// DAN tersimpan; false bila saldo 0 atau penulisan gagal (keadaan
// tidak berubah dari sudut pandang penyimpanan).
export function consumeCredit(
  storage: StorageLike | null = defaultStorage(),
): boolean {
  const current = getCredits(storage)
  if (current <= 0) return false
  return saveCredits(current - 1, storage)
}

// ---------- Kode unik nominal ----------

function isValidCode(v: unknown): v is number {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    Number.isInteger(v) &&
    v >= 1 &&
    v <= 99
  )
}

// Kode unik 2 digit (1–99) untuk percobaan pembelian yang sedang berjalan.
// Kode dibuat sekali lalu disimpan, agar nominal yang ditampilkan tidak
// berubah-ubah saat halaman dimuat ulang; setelah pembayaran dikonfirmasi,
// kode dibersihkan dan percobaan berikutnya mendapat kode baru.
export function getOrCreatePendingCode(
  storage: StorageLike | null = defaultStorage(),
  random: () => number = Math.random,
): number {
  if (storage) {
    try {
      const raw = storage.getItem(AI_PENDING_CODE_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (isValidCode(parsed)) return parsed
      }
    } catch {
      // Data rusak: buat kode baru di bawah.
    }
  }
  const code = 1 + Math.floor(random() * 99)
  if (storage) {
    try {
      storage.setItem(AI_PENDING_CODE_STORAGE_KEY, JSON.stringify(code))
    } catch {
      // Abaikan kegagalan menyimpan; kode tetap dipakai untuk sesi ini.
    }
  }
  return code
}

export function clearPendingCode(
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return
  try {
    storage.removeItem(AI_PENDING_CODE_STORAGE_KEY)
  } catch {
    // Abaikan: tidak ada yang perlu dilakukan bila storage tidak tersedia.
  }
}

// Nominal persis yang harus dibayar untuk kode tertentu: harga + kode unik
// (mis. kode 37 → Rp5.037).
export function amountForCode(code: number): number {
  return AI_PRICE + code
}

// ---------- Kode token sekali pakai (redeem via server) ----------
//
// Pengguna menerima 1 kode dari admin setelah pembayarannya diperiksa.
// Kode berbentuk "CVAI-XXXXXX". Sejak cutover 2026-11-29 keabsahan dan
// status terpakai kode diputus server lewat POST /api/redeem-token
// (lihat api/redeem-token.ts): klien hanya mengirim kode + bahasa,
// server yang memeriksa daftar hash-nya sendiri dan mencatat
// pemakaian secara atomik di store pusat. Saldo bertambah tepat 1
// HANYA bila server menjawab 200 ok. Kegagalan dibedakan menurut kode
// jawaban server agar UI bisa menampilkan pesan yang tepat:
//   invalid        — kode tidak dikenal / salah ketik
//   used           — kode sudah pernah dipakai (di perangkat mana pun)
//   rate_limited   — terlalu banyak percobaan dari koneksi ini
//   unavailable    — layanan penukaran terganggu; kode TIDAK hangus,
//                    jangan pernah jatuh ke validasi lokal
//   not_configured — endpoint hidup tetapi store belum terhubung;
//                    ditampilkan apa adanya (pesan server), TANPA
//                    fallback validasi lokal: daftar hash memang
//                    sudah tidak ada di klien sama sekali.

// Normalisasi input kode: buang spasi tepi dan samakan huruf besar.
// (Server menormalisasi dengan aturan yang sama.)
export function normalizeTokenCode(input: string): string {
  return input.trim().toUpperCase()
}

export type RedeemFailureCode =
  | 'invalid'
  | 'used'
  | 'rate_limited'
  | 'unavailable'
  | 'not_configured'
  | 'already_redeemed'

export type RedeemTokenResult =
  | { ok: true; balance: number }
  | { ok: false; code: RedeemFailureCode; message: string }

// Pesan cadangan sisi klien, dipakai bila server tidak mengirim teks
// pesan (atau jaringan putus sebelum jawaban tiba). Bunyinya meniru
// katalog server (api/redeem-token.ts) agar pengalaman konsisten.
const REDEEM_MESSAGES: Record<RedeemFailureCode, Record<Lang, string>> = {
  invalid: {
    id: 'Kode token tidak dikenal. Periksa kembali ketikanmu — formatnya CVAI- diikuti 6 karakter — atau hubungi admin bila kode ini baru kamu terima.',
    en: 'This token code is not recognized. Check your typing — the format is CVAI- followed by 6 characters — or contact the admin if you just received this code.',
  },
  used: {
    id: 'Kode token ini sudah pernah dipakai, jadi tidak bisa ditukar lagi. Satu kode hanya berlaku satu kali — hubungi admin bila kamu merasa belum pernah memakainya.',
    en: 'This token code has already been used and cannot be redeemed again. Each code works only once — contact the admin if you believe you have never used it.',
  },
  rate_limited: {
    id: 'Terlalu banyak percobaan penukaran kode dari koneksimu. Tunggu beberapa menit lalu coba lagi.',
    en: 'Too many token redemption attempts from your connection. Wait a few minutes and try again.',
  },
  unavailable: {
    id: 'Layanan penukaran kode sedang terganggu. Coba lagi nanti — kodemu tidak hangus oleh kegagalan ini.',
    en: 'The token redemption service is temporarily unavailable. Please try again later — this failure has not used up your code.',
  },
  not_configured: {
    id: 'Penukaran kode token belum aktif di server. Coba lagi nanti.',
    en: 'Token redemption is not active on the server yet. Please try again later.',
  },
  already_redeemed: {
    id: 'Kode ini sudah berhasil kamu tukarkan di perangkat ini (mungkin di tab lain) — saldomu sudah bertambah saat itu, jadi tidak perlu ditukar lagi.',
    en: 'You have already redeemed this code on this device (possibly in another tab) — your balance was topped up then, so there is no need to redeem it again.',
  },
}

// Bentuk minimal respons HTTP yang dibutuhkan penukaran — fetch asli
// memenuhinya; pengujian menyuntikkan tiruan lewat opts.fetchFn.
export interface RedeemHttpResponse {
  status: number
  json: () => Promise<unknown>
}

export type RedeemFetchFn = (
  url: string,
  init: {
    method: string
    headers: Record<string, string>
    body: string
  },
) => Promise<RedeemHttpResponse>

const defaultRedeemFetch: RedeemFetchFn = (url, init) => fetch(url, init)

export interface RedeemTokenOptions {
  storage?: StorageLike | null
  lang?: Lang
  fetchFn?: RedeemFetchFn
}

// Penanda lokal kode yang SUDAH berhasil ditukar di perangkat ini
// (sapuan bug 2026-11-29): Web Locks hanya menserialkan penukaran
// antar-tab, tidak mencegahnya — tab kedua yang menukar kode yang
// sama sesudah tab pertama berhasil akan menerima pesan server
// "sudah pernah dipakai" yang menakutkan, padahal yang memakai
// adalah pengguna sendiri barusan. Dengan penanda ini percobaan
// ulang di perangkat yang sama dijawab lokal secara jujur, tanpa
// memanggil server dan tanpa dihitung sebagai kegagalan. Penanda
// hanya berisi kode yang memang sudah tidak bernilai (sudah terpakai
// di server), maksimal 20 kode terakhir.
export const AI_REDEEMED_CODES_STORAGE_KEY = 'screening-cv:redeemed-local:v1'
const MAX_REMEMBERED_CODES = 20

function loadRedeemedCodes(storage: StorageLike): string[] {
  try {
    const raw = storage.getItem(AI_REDEEMED_CODES_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((c): c is string => typeof c === 'string')
  } catch {
    return []
  }
}

function rememberRedeemedCode(storage: StorageLike, code: string): void {
  try {
    const codes = [code, ...loadRedeemedCodes(storage).filter((c) => c !== code)]
    storage.setItem(
      AI_REDEEMED_CODES_STORAGE_KEY,
      JSON.stringify(codes.slice(0, MAX_REMEMBERED_CODES)),
    )
  } catch {
    // Penanda gagal disimpan: tidak fatal — percobaan ulang akan
    // dijawab server seperti sebelumnya.
  }
}

// Tukarkan kode token lewat server. Sukses menambah tepat 1 token dan
// mengembalikan saldo baru; semua kegagalan tidak mengubah saldo.
export async function redeemTokenCode(
  input: string,
  opts: RedeemTokenOptions = {},
): Promise<RedeemTokenResult> {
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage
  const lang: Lang = opts.lang === 'en' ? 'en' : 'id'
  const fetchFn = opts.fetchFn ?? defaultRedeemFetch
  const fail = (code: RedeemFailureCode, serverMessage?: unknown): RedeemTokenResult => ({
    ok: false,
    code,
    message:
      typeof serverMessage === 'string' && serverMessage
        ? serverMessage
        : REDEEM_MESSAGES[code][lang],
  })

  const normalized = normalizeTokenCode(input)
  if (!normalized) return fail('invalid')
  if (!storage) {
    // Tanpa penyimpanan lokal saldo tidak bisa disimpan sama sekali —
    // ini BUKAN "kode tidak dikenal" (sapuan bug 2026-11-29: pesan
    // lama menyuruh pengguna memeriksa ketikan yang sudah benar).
    // Server tidak dihubungi, jadi kode tidak hangus.
    return fail(
      'unavailable',
      lang === 'en'
        ? 'Your browser is blocking local storage, so a token balance cannot be kept on this device. Your code has NOT been used — allow site storage, then try again.'
        : 'Perambanmu memblokir penyimpanan lokal, jadi saldo token tidak bisa disimpan di perangkat ini. Kodemu BELUM terpakai — izinkan penyimpanan situs, lalu coba lagi.',
    )
  }
  if (loadRedeemedCodes(storage).includes(normalized)) {
    return fail('already_redeemed')
  }

  let res: RedeemHttpResponse
  try {
    res = await fetchFn('/api/redeem-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: normalized, lang }),
    })
  } catch {
    // Jaringan putus / endpoint tak terjangkau: perlakukan seperti
    // layanan terganggu — kode tidak hangus, saldo tidak berubah.
    return fail('unavailable')
  }

  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }
  const obj =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  if (res.status === 200 && obj.ok === true) {
    // Kode SUDAH tercatat terpakai di server pada titik ini. Bila
    // saldo gagal ditulis ke penyimpanan lokal, jangan berpura-pura
    // sukses (sapuan bug 2026-11-29): pengguna harus tahu saldonya
    // tidak bertambah dan diminta menghubungi admin dengan kode ini.
    const { balance, saved } = addCreditChecked(storage)
    if (!saved) {
      return fail(
        'unavailable',
        lang === 'en'
          ? 'Your code was accepted and is now marked as used on the server, but the balance could not be saved in this browser. Contact the admin and mention this code so your balance can be sorted out.'
          : 'Kodemu diterima dan sudah tercatat terpakai di server, tetapi saldo gagal disimpan di peramban ini. Hubungi admin dan sampaikan kode ini agar saldomu dibantu.',
      )
    }
    rememberRedeemedCode(storage, normalized)
    return { ok: true, balance }
  }
  const serverCode = typeof obj.code === 'string' ? obj.code : ''
  // not_configured diperiksa SEBELUM 503 umum: ia satu-satunya jawaban
  // "belum aktif" dan pesannya harus sampai ke pengguna apa adanya.
  if (serverCode === 'not_configured') return fail('not_configured', obj.error)
  if (serverCode === 'used' || res.status === 409) return fail('used', obj.error)
  if (serverCode === 'rate_limited' || res.status === 429)
    return fail('rate_limited', obj.error)
  if (serverCode === 'unavailable' || res.status === 503)
    return fail('unavailable', obj.error)
  if (serverCode === 'invalid' || res.status === 400) return fail('invalid', obj.error)
  return fail('unavailable', obj.error)
}

