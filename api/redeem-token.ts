// Backend penukaran kode token Analisis AI — Vercel Serverless Function.
//
// Keputusan pengguna 2026-11-29: validasi token pindah ke server.
// Sebelumnya penukaran berjalan 100% di peramban: bundle klien memuat
// hash SHA-256 semua kode (src/lib/tokenCodes.ts), peramban mencocokkan
// kode yang diketik, dan penanda terpakai hanya tersimpan di
// localStorage perangkat itu — jadi kode yang sama bisa ditukar lagi
// dari perangkat lain, dan daftar hash yang publik + kode 6 karakter
// bisa ditebak paksa secara offline (temuan audit 2026-11-29).
//
// Endpoint ini adalah sumber kebenaran tunggal penukaran:
//   1. Kode diperiksa terhadap daftar hash yang hanya hidup di server
//      (modul tokenCodes hanya diimpor endpoint ini dan analyze tidak
//      membutuhkannya; pada fase cutover klien berhenti mengimpornya
//      sehingga hash keluar dari bundle publik).
//   2. Catatan kode terpakai disimpan di penyimpanan persisten bersama
//      (Upstash Redis via REST) dan penandaan dilakukan dengan SET NX —
//      satu perintah atomik: dua penukaran bersamaan untuk kode yang
//      sama, hanya satu yang menang. Satu kode = satu kali pakai di
//      perangkat mana pun.
//   3. Kode batch 1 nomor 1–14 sudah dibagikan admin sebelum validasi
//      server ada (laporan pemilik: 1–6 pada 2026-11-25, 7–9 pada
//      2026-11-27, 10–14 pada 2026-11-29) dan tertolak sebagai "sudah
//      dipakai" sejak hari pertama lewat aturan awalan daftar hash —
//      urutan TOKEN_CODE_HASHES == nomor urut kode terverifikasi
//      terhadap daftar induk di luar repo. Nomor 15–50 sah.
//   4. Percobaan dibatasi per IP (jendela 10 menit, dihitung di store
//      yang sama agar berlaku lintas instance fungsi).
//   5. Jawaban tidak pernah membocorkan daftar kode/hash: hanya hasil
//      penukaran kode yang dikirim itu sendiri.
//
// Selama env var store belum terpasang, endpoint menjawab 503
// "belum dikonfigurasi" dan TIDAK menukar apa pun — klien lama (alur
// peramban) tetap menjadi jalur yang hidup sampai cutover dinyatakan
// siap. Saldo token pengguna tetap angka di localStorage perangkat
// masing-masing; yang berubah hanya siapa yang memutuskan kode sah
// dan belum terpakai.

import { createHash, randomUUID } from 'node:crypto'
import { TOKEN_CODE_HASHES } from '../src/lib/tokenCodes.js'

interface RedeemRequest {
  method?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
  socket?: { remoteAddress?: string }
}

interface RedeemResponse {
  status: (code: number) => RedeemResponse
  json: (data: unknown) => void
  setHeader: (name: string, value: string) => void
}

type UiLang = 'id' | 'en'

// ---------- Konstanta penukaran ----------

// Jumlah kode di awal daftar hash batch 1 yang sudah dibagikan admin
// sebelum validasi server ada (nomor urut 1–14) — selalu tertolak
// sebagai sudah dipakai, tanpa perlu menyentuh store. Bila batch baru
// diterbitkan, angka ini ditinjau ulang bersama daftar hash-nya.
export const PRE_USED_CODE_COUNT = 14

// Batas percobaan penukaran per IP. Pembeli asli paling-paling salah
// ketik beberapa kali; penebak daring menghadapi ruang kode ±2^30
// sehingga 10 percobaan per 10 menit per IP membuatnya tidak masuk
// akal — dan berbeda dari batas di memori analyze-ai, batas ini
// dihitung di store bersama sehingga berlaku global lintas instance.
export const REDEEM_RATE_LIMIT_MAX = 10
export const REDEEM_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000

// Format kode batch 1: "CVAI-" + 6 karakter [A-Z2-9]. Input yang tidak
// berbentuk ini langsung "tidak dikenal" tanpa menyentuh store.
const TOKEN_CODE_PATTERN = /^CVAI-[A-Z2-9]{6}$/
const MAX_CODE_INPUT_CHARS = 64

const STORE_TIMEOUT_MS = 5_000
const USED_KEY_PREFIX = 'screening-cv:redeemed:'
const RATE_KEY_PREFIX = 'screening-cv:redeem-rl:'

// ---------- Katalog pesan (mengikuti pola API_ERRORS analyze-ai) ----------

const REDEEM_ERRORS = {
  invalid: {
    id: 'Kode token tidak dikenal. Periksa kembali ketikanmu — formatnya CVAI- diikuti 6 karakter — atau hubungi admin bila kode ini baru kamu terima.',
    en: 'This token code is not recognized. Check your typing — the format is CVAI- followed by 6 characters — or contact the admin if you just received this code.',
  },
  used: {
    id: 'Kode token ini sudah pernah dipakai, jadi tidak bisa ditukar lagi. Satu kode hanya berlaku satu kali — hubungi admin bila kamu merasa belum pernah memakainya.',
    en: 'This token code has already been used and cannot be redeemed again. Each code works only once — contact the admin if you believe you have never used it.',
  },
  rateLimited: {
    id: 'Terlalu banyak percobaan penukaran kode dari koneksimu. Tunggu beberapa menit lalu coba lagi.',
    en: 'Too many token redemption attempts from your connection. Wait a few minutes and try again.',
  },
  notConfigured: {
    id: 'Penukaran kode token belum aktif di server. Coba lagi nanti.',
    en: 'Token redemption is not active on the server yet. Please try again later.',
  },
  unavailable: {
    id: 'Layanan penukaran kode sedang terganggu. Coba lagi nanti — kodemu tidak hangus oleh kegagalan ini.',
    en: 'The token redemption service is temporarily unavailable. Please try again later — this failure has not used up your code.',
  },
} as const

type RedeemErrorKey = keyof typeof REDEEM_ERRORS

function redeemErr(uiLang: UiLang, key: RedeemErrorKey): string {
  return REDEEM_ERRORS[key][uiLang]
}

// ---------- Utilitas ----------

// Normalisasi sama persis dengan sisi klien (payment.ts): trim +
// uppercase, agar kode yang sah menurut alur lama tetap sah di sini.
export function normalizeTokenCodeServer(input: string): string {
  return input.trim().toUpperCase()
}

export function sha256HexServer(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

// IP klien dengan aturan yang sama seperti analyze-ai (audit
// 2026-11-24): x-real-ip lebih dulu, lalu entri TERAKHIR
// x-forwarded-for, lalu alamat socket.
function clientIp(req: RedeemRequest): string {
  const realIp = req.headers['x-real-ip']
  const real = Array.isArray(realIp) ? realIp[0] : realIp
  if (real && real.trim()) return real.trim()
  const forwarded = req.headers['x-forwarded-for']
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded
  if (first) {
    const parts = first
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }
  return req.socket?.remoteAddress ?? 'unknown'
}

// ---------- Lapisan penyimpanan ----------

// Kontrak store penukaran. claim() HARUS atomik: mengembalikan
// 'claimed' hanya untuk pemanggil pertama yang menandai hash ini,
// 'already' untuk semua pemanggil sesudahnya — termasuk pemanggil
// yang bersamaan. attemptId adalah nilai unik per percobaan yang
// ditulis claim() sebagai isi catatan; ia memungkinkan pemulihan
// bila jawaban store hilang di tengah jalan (lihat UpstashRedeemStore).
export interface RedeemStore {
  claim(hash: string, attemptId: string): Promise<'claimed' | 'already'>
  registerAttempt(ip: string): Promise<boolean>
}

// Implementasi Upstash Redis lewat REST API resminya (POST perintah
// sebagai array JSON, Authorization: Bearer) — tanpa dependensi SDK,
// sesuai bentuk fungsi serverless yang ringan. Perintah yang dipakai:
// SET … NX (klaim atomik), GET (verifikasi pemulihan), INCR + EXPIRE
// (penghitung percobaan berjendela).
export class UpstashRedeemStore implements RedeemStore {
  private readonly baseUrl: string
  private readonly token: string
  private readonly fetchFn: typeof fetch

  constructor(baseUrl: string, token: string, fetchFn: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.token = token
    this.fetchFn = fetchFn
  }

  private async command(command: (string | number)[]): Promise<unknown> {
    const res = await this.fetchFn(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
    })
    const data: unknown = await res.json().catch(() => null)
    if (!res.ok || !data || typeof data !== 'object' || 'error' in data) {
      const detail =
        data && typeof data === 'object' && 'error' in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status}`
      throw new Error(`Upstash: ${detail}`)
    }
    return (data as { result: unknown }).result
  }

  async claim(hash: string, attemptId: string): Promise<'claimed' | 'already'> {
    const key = USED_KEY_PREFIX + hash
    try {
      const result = await this.command(['SET', key, attemptId, 'NX'])
      return result === 'OK' ? 'claimed' : 'already'
    } catch (err) {
      // SET mungkin sebenarnya berhasil di server tetapi jawabannya
      // hilang (timeout/putus di tengah). Jangan menebak: baca kembali
      // kuncinya — bila isinya attemptId milik percobaan ini, klaim
      // memang tercatat; bila berisi attemptId lain, kode sudah
      // dipakai orang lain; bila kosong, klaim tidak tercatat dan
      // galat dilempar agar pemanggil menjawab "coba lagi" (kode
      // TIDAK tertandai, jadi tidak hangus).
      try {
        const existing = await this.command(['GET', key])
        if (existing === attemptId) return 'claimed'
        if (typeof existing === 'string' && existing) return 'already'
      } catch {
        // Verifikasi ikut gagal: lempar galat asal di bawah.
      }
      throw err
    }
  }

  async registerAttempt(ip: string): Promise<boolean> {
    const key = RATE_KEY_PREFIX + ip
    const count = await this.command(['INCR', key])
    // TTL diperiksa pada SETIAP percobaan, bukan hanya hitungan
    // pertama (sapuan bug 2026-11-29): sebelumnya EXPIRE hanya
    // dipasang bila INCR mengembalikan 1, sebagai perintah terpisah —
    // satu kegagalan EXPIRE pertama meninggalkan kunci TANPA masa
    // berlaku, INCR berikutnya tidak pernah lagi bernilai 1, dan IP
    // itu tertolak rate_limited selamanya. TTL -1 berarti kunci ada
    // tanpa kedaluwarsa: pasang jendelanya sekarang.
    const ttl = await this.command(['TTL', key])
    if (ttl === -1) {
      await this.command(['EXPIRE', key, Math.floor(REDEEM_RATE_LIMIT_WINDOW_MS / 1000)])
    }
    return typeof count === 'number' && count > REDEEM_RATE_LIMIT_MAX
  }
}

// Store dalam memori untuk pengujian (dan hanya pengujian): meniru
// semantik atomik yang sama secara berurutan.
export class MemoryRedeemStore implements RedeemStore {
  private readonly claimed = new Map<string, string>()
  private readonly attempts = new Map<string, { count: number; windowStart: number }>()

  async claim(hash: string, attemptId: string): Promise<'claimed' | 'already'> {
    const existing = this.claimed.get(hash)
    if (existing !== undefined) return existing === attemptId ? 'claimed' : 'already'
    this.claimed.set(hash, attemptId)
    return 'claimed'
  }

  async registerAttempt(ip: string): Promise<boolean> {
    const now = Date.now()
    const bucket = this.attempts.get(ip)
    if (!bucket || now - bucket.windowStart > REDEEM_RATE_LIMIT_WINDOW_MS) {
      this.attempts.set(ip, { count: 1, windowStart: now })
      return false
    }
    bucket.count += 1
    return bucket.count > REDEEM_RATE_LIMIT_MAX
  }

  // Untuk asersi uji: hash apa saja yang sudah tertandai.
  claimedHashes(): string[] {
    return [...this.claimed.keys()]
  }
}

// Bangun store dari environment variable. Integrasi Upstash di
// Vercel Marketplace menyuntikkan salah satu dari dua pasang nama
// (KV_REST_API_* dari integrasi "Upstash for Redis", atau
// UPSTASH_REDIS_REST_* dari konsol Upstash langsung) — keduanya
// diterima. null = belum dikonfigurasi (endpoint menjawab 503).
export function tokenStoreFromEnv(
  env: Record<string, string | undefined>,
): RedeemStore | null {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN
  if (!url || !token) return null
  return new UpstashRedeemStore(url, token)
}

// ---------- Logika inti penukaran ----------

export type RedeemOutcome = 'ok' | 'invalid' | 'used' | 'rate_limited' | 'store_error'

export interface RedeemDeps {
  store: RedeemStore
  // Daftar hash sah + jumlah awalan yang sudah terpakai; bawaan dari
  // batch 1 yang hidup. Bisa diganti pada pengujian.
  hashes?: readonly string[]
  preUsedCount?: number
  hashFn?: (text: string) => string
  newAttemptId?: () => string
}

// Tukarkan satu kode. Urutan pemeriksaan disengaja:
//   1. Percobaan dicatat lebih dulu — penebak membakar jatahnya bahkan
//      untuk kode yang bentuknya salah.
//   2. Bentuk & keanggotaan daftar diperiksa tanpa menyentuh catatan
//      terpakai (kode tak dikenal tidak meninggalkan jejak apa pun).
//   3. Awalan yang sudah dibagikan admin (1–14) tertolak sebagai
//      terpakai dari aturan daftar, bukan dari store.
//   4. Klaim atomik di store memutuskan sisanya.
export async function redeemTokenOnServer(
  rawInput: string,
  ip: string,
  deps: RedeemDeps,
): Promise<{ outcome: RedeemOutcome }> {
  const hashes = deps.hashes ?? TOKEN_CODE_HASHES
  const preUsedCount = deps.preUsedCount ?? PRE_USED_CODE_COUNT
  const hashFn = deps.hashFn ?? sha256HexServer
  const newAttemptId = deps.newAttemptId ?? (() => randomUUID())

  let limited: boolean
  try {
    limited = await deps.store.registerAttempt(ip)
  } catch {
    return { outcome: 'store_error' }
  }
  if (limited) return { outcome: 'rate_limited' }

  const normalized = normalizeTokenCodeServer(rawInput).slice(0, MAX_CODE_INPUT_CHARS)
  if (!TOKEN_CODE_PATTERN.test(normalized)) return { outcome: 'invalid' }

  const hash = hashFn(normalized).toLowerCase()
  const index = hashes.indexOf(hash)
  if (index === -1) return { outcome: 'invalid' }
  if (index < preUsedCount) return { outcome: 'used' }

  let claim: 'claimed' | 'already'
  try {
    claim = await deps.store.claim(hash, newAttemptId())
  } catch {
    return { outcome: 'store_error' }
  }
  return { outcome: claim === 'claimed' ? 'ok' : 'used' }
}

// ---------- Handler HTTP ----------

export default async function handler(
  req: RedeemRequest,
  res: RedeemResponse,
): Promise<void> {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')

  // Galat paling awal (metode salah, body bukan JSON, body kosong)
  // terjadi sebelum `lang` bisa diketahui dari body, jadi pesannya
  // dwibahasa dalam satu string (sapuan bug 2026-11-29) — semua
  // galat sesudah titik ini mengikuti `lang` seperti biasa.
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metode tidak diizinkan. Gunakan POST. / Method not allowed. Use POST.' })
    return
  }

  // Body: pola yang sama seperti analyze-ai (Vercel biasanya sudah
  // mem-parse JSON; bila masih string, parse manual).
  let payload: Record<string, unknown> = {}
  if (typeof req.body === 'string') {
    try {
      payload = JSON.parse(req.body) as Record<string, unknown>
    } catch {
      res.status(400).json({ error: 'Format data tidak valid (bukan JSON). / Invalid data format (not JSON).' })
      return
    }
  } else if (req.body && typeof req.body === 'object') {
    payload = req.body as Record<string, unknown>
  } else {
    res.status(400).json({ error: 'Data permintaan kosong atau tidak valid. / The request data is empty or invalid.' })
    return
  }

  const uiLang: UiLang = payload.lang === 'en' ? 'en' : 'id'

  // Store belum terpasang = fitur belum aktif: jawab 503 yang jelas
  // dan jangan menukar apa pun. Keadaan ini yang berlaku sampai
  // pemilik memasang integrasi Upstash di dashboard Vercel.
  const store = tokenStoreFromEnv(process.env)
  if (!store) {
    console.error('[redeem-token] Store belum dikonfigurasi (env var Upstash/KV belum ada).')
    res.status(503).json({ ok: false, code: 'not_configured', error: redeemErr(uiLang, 'notConfigured') })
    return
  }

  const rawCode = typeof payload.code === 'string' ? payload.code : ''
  const { outcome } = await redeemTokenOnServer(rawCode, clientIp(req), { store })

  switch (outcome) {
    case 'ok':
      res.status(200).json({ ok: true })
      return
    case 'invalid':
      res.status(400).json({ ok: false, code: 'invalid', error: redeemErr(uiLang, 'invalid') })
      return
    case 'used':
      res.status(409).json({ ok: false, code: 'used', error: redeemErr(uiLang, 'used') })
      return
    case 'rate_limited':
      res.status(429).json({ ok: false, code: 'rate_limited', error: redeemErr(uiLang, 'rateLimited') })
      return
    case 'store_error':
      console.error('[redeem-token] Store gagal dihubungi saat penukaran.')
      res.status(503).json({ ok: false, code: 'unavailable', error: redeemErr(uiLang, 'unavailable') })
      return
  }
}
