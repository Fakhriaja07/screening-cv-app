// Uji logika penilaian: 3 CV (kuat/menengah/lemah) + deteksi HP.
// Jalankan: npx tsx scripts/run-tests.ts
import {
  MAX_TARGET_ROLES,
  analyzeCv,
  assessFileName,
  countWords,
  detectPhone,
  findFirstPersonIOccurrences,
  findPhone,
  findPortfolio,
  findTypos,
  getExperienceEntryDetails,
  getPeriodExprs,
  getRoleWords,
  getSkillItems,
  getSummarySection,
  isDominantEnglish,
  normalizeTargetRoles,
  priorityRanks,
  selectPriorities,
} from '../src/lib/analyze'
import {
  JOB_GLOSSARY,
  expandJobTitle,
  findJobAbbreviation,
} from '../src/lib/jobGlossary'
import {
  addHistoryEntry,
  aspectDeltas,
  clearHistory,
  compositionDiffers,
  entryFromResult,
  entryRoles,
  formatHistoryDate,
  historyRoleLabel,
  historyVerdictLabel,
  historyRoleSetsMatch,
  historyRolesMatch,
  loadHistory,
  scoreDelta,
  HISTORY_MAX_ENTRIES,
  HISTORY_STORAGE_KEY,
  type ScoreHistoryEntry,
  type StorageLike,
} from '../src/lib/history'
import { SAMPLE_CV } from '../src/lib/sampleCv'
import { DEMO_WEAK_CV } from '../src/lib/demoCv'
import {
  ADMIN_CONTACT_URL,
  AI_CREDITS_STORAGE_KEY,
  AI_PENDING_CODE_STORAGE_KEY,
  AI_PRICE,
  addCredit,
  adminContactHref,
  amountForCode,
  clearPendingCode,
  consumeCredit,
  formatRupiah,
  getCredits,
  getOrCreatePendingCode,
  normalizeTokenCode,
  redeemTokenCode,
  type RedeemFetchFn,
} from '../src/lib/payment'
import { TOKEN_CODE_HASHES } from '../src/lib/tokenCodes'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  CHECK_EXAMPLES,
  CHECK_EXAMPLES_EN,
  FALLBACK_ROLE_SKILLS,
  ROLE_SKILLS,
  SKILL_DISPLAY_EN,
  checkSkills,
  getCheckExample,
  getRoleSkills,
  skillDisplayName,
} from '../src/lib/examples'
import {
  ROLE_OPTIONS,
  addRolesFromSegments,
  filterRoleOptions,
  roleOptionLabel,
} from '../src/lib/roleOptions'
import { extractTextFromFile, readDocxExtras } from '../src/lib/readFile'
import {
  buildReportText,
  formatReportDate,
  reportFileName,
} from '../src/lib/report'
import { buildPersonalExamples } from '../src/lib/personalExamples'
import { buildReportPdf, buildReportPdfBytes, sanitizePdfText } from '../src/lib/pdf'
import {
  buildAiFixContext,
  buildAiRoleContext,
  buildAiRoleContexts,
  isRetryableAiError,
  mergeAiFixes,
  runAiAnalysis,
  splitFixBatches,
  validateAiAnalysis,
  FIX_BATCH_CONCURRENCY,
  FIX_BATCH_SIZE,
  type AiAnalysis,
  type AiCheckContext,
  type AiFix,
  type AiTransport,
} from '../src/lib/ai'
import handler, {
  buildFixPrompt,
  buildPrompt,
  detectCvLanguage,
  parseAiJson,
  parseFailedChecks,
  parseRoleContext,
  parseRoleContexts,
  shapeResultForMode,
  systemPromptFor,
  RATE_LIMIT_MAX,
  SPLIT_CALL_TIMEOUT_MS,
  FIX_BATCH_SIZE as SERVER_FIX_BATCH_SIZE,
} from '../api/analyze-ai.js'
import redeemHandler, {
  MemoryRedeemStore,
  UpstashRedeemStore,
  normalizeTokenCodeServer,
  redeemTokenOnServer,
  sha256HexServer,
  tokenStoreFromEnv,
  PRE_USED_CODE_COUNT,
  REDEEM_RATE_LIMIT_MAX,
} from '../api/redeem-token.js'
const MEDIUM_CV = `Budi Santoso
budi.santoso@gmail.com | 0812-9876-5432 | linkedin.com/in/budisantoso

Ringkasan
Saya lulusan baru yang tertarik di bidang administrasi dan data entry, terbiasa menggunakan komputer.

Pengalaman
Magang Administrasi — PT Sinar Abadi (2023)
- Membantu mengelola arsip dokumen perusahaan setiap hari.
- Membuat laporan sederhana untuk tim administrasi.
- Melayani pelanggan yang datang ke kantor.

Pendidikan
SMK Negeri 1 Jakarta — Jurusan Administrasi Perkantoran (2020 - 2023)

Keahlian
Microsoft Word, Microsoft Excel, Mengetik, Internet`

const WEAK_CV = `Andi Pratama
andi.pratama@gmail.com
Saya Andi. Saya pernah bekerja di toko pakaian selama dua tahun. Saya bisa mengoperasikan kasir dan melayani pembeli. Pendidikan terakhir SMA. Saya ingin segera bekerja dan dekat rumah.`

let failures = 0
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'LOLOS' : 'GAGAL'} — ${name}: ${detail}`)
  if (!ok) failures++
}

const strong = analyzeCv(SAMPLE_CV)
console.log('CV KUAT per aspek:', strong.aspects.map((a) => `${a.name} ${a.score}/${a.max}`).join(' | '))
check('CV kuat (contoh bawaan)', strong.total >= 90 && strong.total <= 98, `skor ${strong.total}/100 (${strong.label})`)

const medium = analyzeCv(MEDIUM_CV)
console.log('CV MENENGAH per aspek:', medium.aspects.map((a) => `${a.name} ${a.score}/${a.max}`).join(' | '))
check('CV menengah realistis', medium.total >= 50 && medium.total <= 65, `skor ${medium.total}/100 (${medium.label})`)

const weak = analyzeCv(WEAK_CV)
console.log('CV LEMAH per aspek:', weak.aspects.map((a) => `${a.name} ${a.score}/${a.max}`).join(' | '))
check('CV lemah', weak.total <= 20, `skor ${weak.total}/100 (${weak.label})`)

check('HP format kurung "(62 8 ) 95 - 6031 - 48022"', detectPhone('(62 8 ) 95 - 6031 - 48022') === true, 'harus true')
check('HP rentang tahun "2022 - 2024"', detectPhone('Bekerja tahun 2022 - 2024 di Jakarta') === false, 'harus false')
check('HP telepon kantor "021-5551234"', detectPhone('Telepon kantor 021-5551234') === false, 'harus false')
check('Portofolio github.com terdeteksi', findPortfolio('github.com/Fakhriaja07') !== null, String(findPortfolio('github.com/Fakhriaja07')))
check('Kata "portofolio" tanpa alamat', findPortfolio('Saya punya portofolio yang bagus') === null, 'harus null')

// ---------- Uji riwayat skor (Fase 1) ----------
class MockStorage implements StorageLike {
  private map = new Map<string, string>()
  getItem(k: string): string | null {
    return this.map.get(k) ?? null
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v)
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
}

const store = new MockStorage()
const entry1 = entryFromResult(strong, 'Data Analyst', new Date('2026-11-19T10:00:00.000Z'))
addHistoryEntry(entry1, store)
const loaded1 = loadHistory(store)
check(
  'Riwayat: simpan → baca kembali',
  loaded1.length === 1 &&
    loaded1[0].total === strong.total &&
    loaded1[0].label === strong.label &&
    loaded1[0].role === 'Data Analyst' &&
    loaded1[0].aspects.length === 6,
  `entri terbaca ${loaded1.length}, total ${loaded1[0]?.total}`,
)

const storedRaw = store.getItem(HISTORY_STORAGE_KEY) ?? ''
const storedKeys = storedRaw ? Object.keys(JSON.parse(storedRaw)[0]).sort() : []
check(
  'Riwayat: hanya data skor yang disimpan (tanpa teks CV)',
  // 2026-11-28: kunci "roles" ditambahkan oleh fitur banyak posisi —
  // isinya daftar NAMA posisi (bukan teks CV), jadi maksud uji ini
  // (tidak ada teks CV yang disimpan) tetap utuh.
  JSON.stringify(storedKeys) ===
    JSON.stringify(['aspects', 'at', 'label', 'role', 'roles', 'total']) &&
    !storedRaw.includes('Budi') &&
    !storedRaw.toLowerCase().includes('cvtext'),
  `kunci tersimpan: ${storedKeys.join(', ')}`,
)

const store2 = new MockStorage()
for (let i = 1; i <= HISTORY_MAX_ENTRIES + 2; i++) {
  const e: ScoreHistoryEntry = {
    at: new Date(Date.UTC(2026, 10, 19, 0, i)).toISOString(),
    total: i,
    label: 'Uji',
    role: '',
    aspects: strong.aspects.map((a) => ({ name: a.name, score: a.score, max: a.max })),
  }
  addHistoryEntry(e, store2)
}
const loaded2 = loadHistory(store2)
check(
  `Riwayat: dibatasi ${HISTORY_MAX_ENTRIES} entri terbaru`,
  loaded2.length === HISTORY_MAX_ENTRIES && loaded2[0].total === HISTORY_MAX_ENTRIES + 2,
  `tersimpan ${loaded2.length} entri, teratas total ${loaded2[0]?.total}`,
)

const store3 = new MockStorage()
store3.setItem(HISTORY_STORAGE_KEY, 'bukan-json{{{')
let corruptOk = false
try {
  corruptOk = loadHistory(store3).length === 0
} catch {
  corruptOk = false
}
store3.setItem(HISTORY_STORAGE_KEY, '[123, null, {"at": 5}]')
try {
  corruptOk = corruptOk && loadHistory(store3).length === 0
} catch {
  corruptOk = false
}
check('Riwayat: data rusak diabaikan tanpa crash', corruptOk, 'loadHistory mengembalikan []')

const dUp = scoreDelta(57, 73)
const dDown = scoreDelta(73, 57)
const dSame = scoreDelta(60, 60)
check(
  'Selisih skor naik/turun/tetap',
  dUp.delta === 16 && dUp.direction === 'naik' && dUp.text === '+16' &&
    dDown.delta === -16 && dDown.direction === 'turun' && dDown.text === '-16' &&
    dSame.delta === 0 && dSame.direction === 'tetap' && dSame.text === '0',
  `57→73 ${dUp.text} (${dUp.word}), 73→57 ${dDown.text} (${dDown.word}), 60→60 ${dSame.text} (${dSame.word})`,
)

const prevEntry: ScoreHistoryEntry = {
  at: '2026-11-18T10:00:00.000Z',
  total: 57,
  label: 'Perlu Perbaikan',
  role: '',
  aspects: [
    { name: 'Kontak', score: 13, max: 20 },
    { name: 'Pengalaman', score: 18, max: 28 },
  ],
}
const currEntry: ScoreHistoryEntry = {
  at: '2026-11-19T10:00:00.000Z',
  total: 73,
  label: 'Sudah Bagus',
  role: '',
  aspects: [
    { name: 'Kontak', score: 13, max: 20 },
    { name: 'Pengalaman', score: 24, max: 28 },
  ],
}
const aDeltas = aspectDeltas(prevEntry, currEntry)
check(
  'Selisih per aspek',
  aDeltas.length === 2 &&
    aDeltas[0].delta === 0 && aDeltas[0].direction === 'tetap' &&
    aDeltas[1].delta === 6 && aDeltas[1].direction === 'naik' && aDeltas[1].previous === 18,
  aDeltas.map((a) => `${a.name} ${a.previous}→${a.score} (${a.delta})`).join(' | '),
)

clearHistory(store)
check('Riwayat: hapus mengosongkan storage', loadHistory(store).length === 0, 'setelah clearHistory terbaca 0 entri')

// ---------- Rombakan penilaian berbasis aspek (2026-11-19) ----------
// Pengetatan kuota angka (93/51/7) DIBATALKAN atas koreksi pengguna;
// keketatan kini dari aspek yang dinilai. Kuota dasar kembali ke v1
// (ambang label ≥85/≥70/≥50; kata kerja aksi ≥5; hasil terukur ≥3;
// skill ≥8; panjang ideal 220–900 kata).
check(
  'Standar aspek: skor patokan tanpa lowongan terkunci 96/62/14',
  strong.total === 96 && medium.total === 62 && weak.total === 14,
  `kuat ${strong.total}, menengah ${medium.total}, lemah ${weak.total} (harus 96/62/14; riwayat: 96/61/14 pada standar 2026-11-21 + keputusan audit 2026-11-24 — pergerakan 2026-11-24 malam dari pengetatan lima dimensi baru: kuat tetap 96 (lulus penuh semua pemeriksaan baru; bobot yang digeser saling meniadakan), menengah 61 → 63 (Pengalaman +1: kestabilan & klaim netral-penuh +4 dikurangi heading/kedalaman/frasa −3; Format +1: nama file netral +2 dikurangi periode −1), lemah 14 → 19 (Kontak +1: profesionalitas email lulus +2 dikurangi email −1; klaim netral +2; nama file netral +2 — ketiganya poin dari dimensi yang memang tidak dilanggar CV lemah, sesuai aturan netral yang disetujui). Pergerakan 2026-11-29 malam — keputusan pengguna "poin hanya dari bukti" (pengguna membuktikan sendiri teks asal-asalan memperoleh skor 5): menengah 63 → 62 dan lemah 19 → 14 karena poin dari ketiadaan bukti dicabut — konsistensi klaim tanpa klaim & tanpa entri berperiode kini 0 (lemah −2; menengah tetap lulus dari bukti linimasanya), nama file tidak lagi netral +2 untuk teks tempel melainkan tidak terpakai (maks total 98, total dinormalisasi ke 100), dan kerapian bahasa tanpa bagian kini 0 penuh (lemah −1); kuat tetap 96 karena normalisasi meniadakan hilangnya nama file (mentah 94/98 → 96) dan klaimnya terverifikasi linimasa)`,
)

check(
  'Rombakan aspek: label kembali ke ambang v1',
  strong.label === 'Sangat Siap Dilamar' &&
    medium.label === 'Perlu Perbaikan' &&
    weak.label === 'Perlu Dirombak Dulu',
  `kuat ${strong.total} (${strong.label}), menengah ${medium.total} (${medium.label}), lemah ${weak.total} (${weak.label})`,
)

const strongCheck = (id: string) => strong.aspects.flatMap((a) => a.checks).find((c) => c.id === id)
const mediumCheck = (id: string) => medium.aspects.flatMap((a) => a.checks).find((c) => c.id === id)
const weakCheck = (id: string) => weak.aspects.flatMap((a) => a.checks).find((c) => c.id === id)
const checkOf = (r: ReturnType<typeof analyzeCv>, id: string) =>
  r.aspects.flatMap((a) => a.checks).find((c) => c.id === id)

check(
  'Rombakan aspek: CV kuat kehilangan poin hanya dari aspek baru (sertifikasi & bahasa)',
  strong.total < 100 &&
    strongCheck('sertifikasi')?.score === 0 &&
    strongCheck('bahasa')?.score === 1 &&
    strongCheck('kedalaman-entri')?.score === 3 &&
    strongCheck('frasa-lemah')?.score === 2 &&
    strongCheck('konsistensi-format')?.score === 3 &&
    strongCheck('kerapian-bahasa')?.score === 2 &&
    strongCheck('hasil-terukur')?.score === 5 &&
    strongCheck('kata-kerja-aksi')?.score === 5 &&
    strongCheck('lokasi')?.score === 1 &&
    strongCheck('portofolio')?.score === 2 &&
    strongCheck('linimasa')?.score === 3 &&
    strongCheck('proyek')?.score === 2,
  `kuat: sertifikasi ${strongCheck('sertifikasi')?.score}/3, bahasa ${strongCheck('bahasa')?.score}/2, kedalaman ${strongCheck('kedalaman-entri')?.score}/3, frasa ${strongCheck('frasa-lemah')?.score}/2, konsistensi ${strongCheck('konsistensi-format')?.score}/3, kerapian ${strongCheck('kerapian-bahasa')?.score}/2, lokasi ${strongCheck('lokasi')?.score}/1, linimasa ${strongCheck('linimasa')?.score}/3, proyek ${strongCheck('proyek')?.score}/2`,
)

check(
  'Standar aspek: jumlah pemeriksaan 27 untuk unggahan berkas (29 bila posisi target diisi); teks tempel 26/28 karena nama file tidak terpakai (keputusan 2026-11-29)',
  strong.aspects.flatMap((a) => a.checks).length === 26 &&
    analyzeCv(SAMPLE_CV, { targetRole: 'Data Analyst' }).aspects.flatMap((a) => a.checks).length === 28 &&
    analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }).aspects.flatMap((a) => a.checks).length === 27 &&
    analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf', targetRole: 'Data Analyst' }).aspects.flatMap((a) => a.checks).length === 29,
  `teks tempel: tanpa peran ${strong.aspects.flatMap((a) => a.checks).length}, dengan peran ${analyzeCv(SAMPLE_CV, { targetRole: 'Data Analyst' }).aspects.flatMap((a) => a.checks).length}; unggahan: tanpa peran ${analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }).aspects.flatMap((a) => a.checks).length}, dengan peran ${analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf', targetRole: 'Data Analyst' }).aspects.flatMap((a) => a.checks).length}`,
)

// --- Pemeriksaan baru: frasa lemah & klise ---
const CLICHE_CV = `Sari Wulandari
sari.wulandari@gmail.com | 0813-1111-2222

Ringkasan
Saya pekerja keras, mampu bekerja di bawah tekanan, dapat bekerja dalam tim maupun individu, dan bersedia ditempatkan di mana saja.

Pengalaman
Kasir — Toko Berkah (2022 - 2023)
- Bertanggung jawab atas kasir dan melayani pembeli setiap hari.`
const cliche = analyzeCv(CLICHE_CV)
check(
  'Aspek baru: frasa klise terdeteksi & dilaporkan (negatif)',
  checkOf(cliche, 'frasa-lemah')?.score === 0 &&
    (checkOf(cliche, 'frasa-lemah')?.message.includes('"pekerja keras"') ?? false) &&
    (checkOf(cliche, 'frasa-lemah')?.message.includes('"bertanggung jawab atas"') ?? false),
  `skor ${checkOf(cliche, 'frasa-lemah')?.score}/2; pesan: ${checkOf(cliche, 'frasa-lemah')?.message.slice(0, 110)}…`,
)
check(
  'Aspek baru: tanpa frasa klise → poin penuh (positif)',
  mediumCheck('frasa-lemah')?.score === 2 && weakCheck('frasa-lemah')?.score === 0,
  `menengah ${mediumCheck('frasa-lemah')?.score}/2 (tanpa klise), lemah ${weakCheck('frasa-lemah')?.score}/2 (tanpa bagian ringkasan/pengalaman → tidak diberi poin cuma-cuma)`,
)

// --- Pemeriksaan baru: kedalaman entri ---
const SHALLOW_CV = `Dedi Kurnia
dedi.kurnia@gmail.com

Pengalaman
Kasir — Toko Berkah (2022 - 2023)
Staf Gudang — PT Logistik Jaya (2021 - 2022)`
const shallow = analyzeCv(SHALLOW_CV)
check(
  'Aspek baru: entri hanya judul tanpa uraian → kedalaman 0 (negatif)',
  checkOf(shallow, 'kedalaman-entri')?.score === 0 &&
    (checkOf(shallow, 'kedalaman-entri')?.message.includes('tanpa uraian isi') ?? false),
  `skor ${checkOf(shallow, 'kedalaman-entri')?.score}/5; pesan: ${checkOf(shallow, 'kedalaman-entri')?.message.slice(0, 110)}…`,
)
const HALF_DEEP_CV = `Dedi Kurnia
dedi.kurnia@gmail.com

Pengalaman
Kasir — Toko Berkah (2022 - 2023)
- Melayani pembeli setiap hari.
Staf Gudang — PT Logistik Jaya (2021 - 2022)`
check(
  'Aspek baru: separuh entri lengkap → kedalaman sebagian (campuran)',
  checkOf(analyzeCv(HALF_DEEP_CV), 'kedalaman-entri')?.score === 2 &&
    mediumCheck('kedalaman-entri')?.score === 3,
  `campuran ${checkOf(analyzeCv(HALF_DEEP_CV), 'kedalaman-entri')?.score}/3, menengah (1 entri lengkap) ${mediumCheck('kedalaman-entri')?.score}/3`,
)

// --- Pemeriksaan baru: konsistensi format & urutan ---
const MIXED_FORMAT_CV = `Dedi Kurnia
dedi.kurnia@gmail.com

Pengalaman
Kasir — Toko Berkah (Jan 2021 - Des 2022)
- Melayani pembeli setiap hari.
Staf Gudang — PT Logistik Jaya (2023 - 2024)
- Mencatat stok barang masuk dan keluar.`
const mixedFmt = analyzeCv(MIXED_FORMAT_CV)
check(
  'Aspek baru: format periode campur + urutan lama-dulu → konsistensi 0 (negatif)',
  checkOf(mixedFmt, 'konsistensi-format')?.score === 0 &&
    (checkOf(mixedFmt, 'konsistensi-format')?.message.includes('campur aduk') ?? false) &&
    (checkOf(mixedFmt, 'konsistensi-format')?.message.includes('belum dari yang terbaru') ?? false),
  `skor ${checkOf(mixedFmt, 'konsistensi-format')?.score}/3; pesan: ${checkOf(mixedFmt, 'konsistensi-format')?.message.slice(0, 130)}…`,
)
check(
  'Aspek baru: format seragam & urutan terbaru-dulu → konsistensi penuh (positif)',
  strongCheck('konsistensi-format')?.score === 3,
  `kuat ${strongCheck('konsistensi-format')?.score}/3`,
)

// --- Pemeriksaan baru: kerapian bahasa ---
const MESSY_LANG_CV = `Dedi Kurnia
dedi.kurnia@gmail.com

Pengalaman
Kasir — Toko Berkah (2022 - 2023)
- Saya melayani pembeli dan saya mencatat uang masuk setiap hari.
- Saya melakukan aktifitas kasir dan praktek menghitung uang.
- Saya membantu mengangkat barang dan saya menata display toko.`
const messy = analyzeCv(MESSY_LANG_CV)
check(
  'Aspek baru: salah eja + "saya" berlebihan → kerapian 0 (negatif)',
  checkOf(messy, 'kerapian-bahasa')?.score === 0 &&
    (checkOf(messy, 'kerapian-bahasa')?.message.includes('"aktifitas"') ?? false) &&
    (checkOf(messy, 'kerapian-bahasa')?.message.includes('"praktek"') ?? false),
  `skor ${checkOf(messy, 'kerapian-bahasa')?.score}/2; pesan: ${checkOf(messy, 'kerapian-bahasa')?.message.slice(0, 130)}…`,
)

// --- Pemeriksaan baru: sertifikasi & bahasa ---
const CERT_LANG_CV = `Rina Amelia
rina.amelia@gmail.com | 0812-3333-4444

Pengalaman
Staf Administrasi — PT Maju Bersama (2022 - 2024)
- Mengelola arsip dan input data harian.

Sertifikasi & Pelatihan
- Sertifikat BNSP Data Entry (2024)
- Pelatihan Microsoft Excel Lanjutan — LPK Komputama (2023)

Bahasa
Bahasa Inggris — aktif, TOEFL 550
Bahasa Mandarin — dasar`
const certLang = analyzeCv(CERT_LANG_CV)
check(
  'Aspek baru: bagian sertifikasi & bahasa tersendiri → poin penuh (positif)',
  checkOf(certLang, 'sertifikasi')?.score === 3 && checkOf(certLang, 'bahasa')?.score === 2,
  `sertifikasi ${checkOf(certLang, 'sertifikasi')?.score}/3, bahasa ${checkOf(certLang, 'bahasa')?.score}/2`,
)
const CERT_MENTION_CV = `Rina Amelia
rina.amelia@gmail.com

Ringkasan
Saya memiliki sertifikat pelatihan komputer dari lembaga kursus lokal dan berpengalaman bekerja dua tahun di bidang administrasi perkantoran dan pengarsipan dokumen.`
check(
  'Aspek baru: sertifikasi hanya disebut (bukan bagian) → poin sebagian; tanpa bahasa → 0',
  checkOf(analyzeCv(CERT_MENTION_CV), 'sertifikasi')?.score === 1 &&
    mediumCheck('sertifikasi')?.score === 0 &&
    mediumCheck('bahasa')?.score === 0,
  `sebutan saja ${checkOf(analyzeCv(CERT_MENTION_CV), 'sertifikasi')?.score}/3, menengah sertifikasi ${mediumCheck('sertifikasi')?.score}/3 & bahasa ${mediumCheck('bahasa')?.score}/2`,
)

// --- Pemeriksaan baru: relevansi ringkasan terhadap posisi target ---
const strongRole = analyzeCv(SAMPLE_CV, { targetRole: 'Data Analyst' })
const mediumWrongRole = analyzeCv(MEDIUM_CV, { targetRole: 'Akuntansi' })
check(
  'Aspek baru: relevansi ringkasan — menyebut posisi target (positif) vs tidak sama sekali (negatif)',
  checkOf(strongRole, 'relevansi-ringkasan')?.score === 3 &&
    checkOf(strongRole, 'ringkasan')?.max === 7 &&
    checkOf(mediumWrongRole, 'relevansi-ringkasan')?.score === 0 &&
    strongCheck('relevansi-ringkasan') === undefined,
  `kuat+Data Analyst relevansi ${checkOf(strongRole, 'relevansi-ringkasan')?.score}/3 (ringkasan maks ${checkOf(strongRole, 'ringkasan')?.max}), menengah+Akuntansi ${checkOf(mediumWrongRole, 'relevansi-ringkasan')?.score}/3, tanpa peran: pemeriksaan tidak ada`,
)

// ---------- Uji Fase 2: contoh kalimat, daftar skill ----------

const weakTop3 = weak.priorities.slice(0, 3)
check(
  'Fase 2: prioritas utama CV lemah punya contoh',
  weakTop3.length === 3 && weakTop3.every((c) => getCheckExample(c.id) !== null),
  weakTop3.map((c) => `${c.id}: ${getCheckExample(c.id) ? 'ada' : 'TIDAK ADA'}`).join(' | '),
)

const allCovered = [...weak.priorities, ...medium.priorities].every((c) => getCheckExample(c.id) !== null)
check(
  'Fase 2: semua prioritas CV lemah & menengah punya contoh',
  allCovered,
  `prioritas lemah ${weak.priorities.length}, menengah ${medium.priorities.length}`,
)

const exMeasurable = getCheckExample('hasil-terukur')
check(
  'Fase 2: contoh hasil-terukur memakai placeholder angka',
  exMeasurable !== null && exMeasurable.sesudah.includes('[') && exMeasurable.catatan.includes('Jangan mengarang'),
  exMeasurable ? `sesudah: "${exMeasurable.sesudah.slice(0, 60)}…"` : 'contoh tidak ditemukan',
)

check(
  'Fase 2: id pemeriksaan tak dikenal → tanpa contoh',
  getCheckExample('id-ngawur') === null,
  'harus null',
)

// Template ringkasan (buildSummaryTemplate + bagiannya di kartu hasil)
// DIHAPUS atas keputusan pengguna 2026-11-29 — dua asersi template Fase 2
// yang dulu ada di sini ikut dicabut; penghapusan dikunci oleh asersi
// "Template ringkasan: seluruh bagian template sudah dihapus" di bawah.

// ---------- Uji contoh personal "Contoh dari CV-mu" (2026-11-24) ----------
// Kutipan harus berasal dari teks CV yang dianalisis sendiri (bukan
// contoh generik), versi perbaikan hanya boleh berisi kata-kata
// pengguna + placeholder kurung — tidak ada angka pencapaian karangan.

const demoResult = analyzeCv(DEMO_WEAK_CV)
const demoPersonal = buildPersonalExamples(demoResult, DEMO_WEAK_CV, '')

const pWeak = demoPersonal['frasa-lemah']
check(
  'Personal: frasa-lemah mengutip baris CV sendiri yang memuat frasa lemah',
  !!pWeak &&
    pWeak.kutipanAsli.includes('bertanggung jawab atas') &&
    DEMO_WEAK_CV.includes(pWeak.kutipanAsli) &&
    !pWeak.versiPerbaikan.toLowerCase().includes('bertanggung jawab atas') &&
    pWeak.versiPerbaikan.includes('[bukti konkretmu]'),
  pWeak ? `kutipan: "${pWeak.kutipanAsli.slice(0, 60)}…"` : 'contoh personal tidak ada',
)

const pMeasurable = demoPersonal['hasil-terukur']
const numbersIn = (s: string) => s.match(/\d+/g) ?? []
check(
  'Personal: hasil-terukur mengutip poin tanpa angka + placeholder, tanpa angka karangan',
  !!pMeasurable &&
    DEMO_WEAK_CV.includes(pMeasurable.kutipanAsli) &&
    pMeasurable.versiPerbaikan.includes('[tambahkan hasil terukurmu') &&
    numbersIn(pMeasurable.versiPerbaikan).every((n) => numbersIn(pMeasurable.kutipanAsli).includes(n)),
  pMeasurable
    ? `kutipan tanpa angka → sesudah memuat angka: [${numbersIn(pMeasurable.versiPerbaikan).join(', ')}]`
    : 'contoh personal tidak ada',
)

const pVerb = demoPersonal['kata-kerja-aksi']
check(
  'Personal: kata-kerja-aksi mengutip poin berawalan lemah dari CV sendiri',
  !!pVerb &&
    DEMO_WEAK_CV.includes(pVerb.kutipanAsli) &&
    pVerb.versiPerbaikan.startsWith('• [kata kerja aksi'),
  pVerb ? `sesudah: "${pVerb.versiPerbaikan.slice(0, 60)}…"` : 'contoh personal tidak ada',
)

const pTypo = demoPersonal['kerapian-bahasa']
check(
  'Personal: kerapian-bahasa menampilkan koreksi baku dari baris CV sendiri',
  !!pTypo &&
    pTypo.kutipanAsli.includes('aktifitas') &&
    pTypo.versiPerbaikan.includes('aktivitas') &&
    !/\baktifitas\b/.test(pTypo.versiPerbaikan) &&
    pTypo.catatan.includes('"aktivitas"'),
  pTypo ? `sesudah: "${pTypo.versiPerbaikan.slice(0, 60)}…"` : 'contoh personal tidak ada',
)

// "Saya" berlebihan tanpa salah eja → contoh personal membuang kata
// ganti dari kata-kata pengguna sendiri.
const SAYA_CV = `Rani Wijaya
rani.wijaya@gmail.com | 0813-2222-3333 | linkedin.com/in/raniwijaya

Ringkasan
Lulusan SMK yang terbiasa bekerja rapi dan tepat waktu dalam pelayanan pelanggan.

Pengalaman
Kasir — Toko Berkah (2023 - 2024)
- Saya melayani pembeli setiap hari.
- Saya mencatat stok barang di gudang.
- Saya membersihkan area kasir setiap pagi.
- Saya menyusun laporan penjualan harian.

Pendidikan
SMK Negeri 1 Bandung — Jurusan Akuntansi (2020 - 2023)

Keahlian
Microsoft Word, Microsoft Excel, Kasir, Pelayanan, Komunikasi, Kerja Tim, Ketelitian, Bahasa Inggris`
const sayaResult = analyzeCv(SAYA_CV)
const pSaya = buildPersonalExamples(sayaResult, SAYA_CV, '')['kerapian-bahasa']
check(
  'Personal: "saya" berlebihan → versi perbaikan membuang kata ganti, isi tetap kata pengguna',
  !!pSaya &&
    pSaya.kutipanAsli.includes('Saya melayani pembeli') &&
    pSaya.versiPerbaikan.includes('Melayani pembeli setiap hari.') &&
    !/^- Saya/m.test(pSaya.versiPerbaikan) &&
    pSaya.catatan.includes('kali di bagian pengalaman'),
  pSaya ? `sesudah: "${pSaya.versiPerbaikan.split('\n')[0]}"` : 'contoh personal tidak ada',
)

// Entri dangkal (tanpa perusahaan + tanpa uraian) → contoh kedalaman
// mengutip entri itu dan menandai komponen yang hilang sebagai placeholder.
const NO_COMPANY_CV = `Dedi Kurnia
dedi.kurnia@gmail.com | 0821-4444-5555 | linkedin.com/in/dedikurnia

Ringkasan
Lulusan SMK jurusan logistik yang terbiasa dengan pekerjaan gudang dan pencatatan stok barang.

Pengalaman
Kasir — Toko Berkah (2023 - 2024)
- Melayani 50 pembeli setiap hari dan mencatat kas.

Staf Gudang (2021 - 2022)

Pendidikan
SMK Negeri 3 Bandung — Jurusan Logistik (2018 - 2021)

Keahlian
Microsoft Word, Microsoft Excel, Stok Opname, Pengarsipan, Komunikasi, Kerja Tim, Ketelitian, Bahasa Inggris`
const shallowResult = analyzeCv(NO_COMPANY_CV)
const pDepth = buildPersonalExamples(shallowResult, NO_COMPANY_CV, '')['kedalaman-entri']
check(
  'Personal: kedalaman-entri mengutip entri dangkal + placeholder komponen hilang',
  !!pDepth &&
    pDepth.kutipanAsli.includes('Staf Gudang') &&
    pDepth.versiPerbaikan.includes('[nama perusahaan/tempat kerja]') &&
    pDepth.versiPerbaikan.includes('[uraian tugas dan hasilmu'),
  pDepth ? `sesudah: "${pDepth.versiPerbaikan.replace(/\n/g, ' / ').slice(0, 80)}…"` : 'contoh personal tidak ada',
)

// Ringkasan + relevansi ringkasan memakai ringkasan pengguna sendiri
// dan posisi target yang ia isi.
const demoRoleResult = analyzeCv(DEMO_WEAK_CV, { targetRole: 'Kasir' })
const demoRolePersonal = buildPersonalExamples(demoRoleResult, DEMO_WEAK_CV, 'Kasir')
const pSummary = demoRolePersonal['ringkasan']
const pRelevance = demoRolePersonal['relevansi-ringkasan']
check(
  'Personal: ringkasan & relevansi memakai teks ringkasan + posisi target pengguna',
  !!pSummary &&
    pSummary.kutipanAsli.startsWith('Saya adalah lulusan baru') &&
    pSummary.catatan.includes('34 kata') &&
    !!pRelevance &&
    pRelevance.versiPerbaikan.endsWith('Saat ini saya mencari posisi Kasir.'),
  `ringkasan: ${pSummary ? 'ada' : 'TIDAK ADA'}, relevansi: ${pRelevance ? 'ada' : 'TIDAK ADA'}`,
)

// Pemeriksaan ketiadaan (LinkedIn belum tercantum) TIDAK dipersonalisasi
// — contoh generik tetap dipakai untuknya.
check(
  'Personal: pemeriksaan ketiadaan (LinkedIn) tetap generik',
  demoPersonal['linkedin'] === undefined && getCheckExample('linkedin') !== null,
  `personal linkedin: ${demoPersonal['linkedin'] === undefined ? 'tidak ada (benar)' : 'ADA (salah)'}, generik: ${getCheckExample('linkedin') ? 'ada' : 'tidak ada'}`,
)

// CV kuat: pemeriksaan yang dipersonalisasi sudah "baik" semua →
// tidak ada contoh personal (tidak ada yang perlu dicontohkan).
const strongPersonal = buildPersonalExamples(strong, SAMPLE_CV, '')
check(
  'Personal: CV kuat tanpa contoh personal untuk pemeriksaan inti',
  strongPersonal['frasa-lemah'] === undefined &&
    strongPersonal['hasil-terukur'] === undefined &&
    strongPersonal['kerapian-bahasa'] === undefined &&
    strongPersonal['ringkasan'] === undefined,
  `kunci personal CV kuat: [${Object.keys(strongPersonal).join(', ')}]`,
)

// Linimasa CV lemah: periode entri tidak terbaca sama sekali →
// personalisasi tidak dipaksakan, contoh generik tetap dipakai.
// (Uji linimasa personal untuk CV berjeda ada di bawah, sesudah
// fixture GAP_CV didefinisikan.)
const weakPersonal = buildPersonalExamples(weak, WEAK_CV, '')
check(
  'Personal: linimasa tanpa periode terbaca tetap generik',
  weakPersonal['linimasa'] === undefined && getCheckExample('linimasa') !== null,
  `personal linimasa CV lemah: ${weakPersonal['linimasa'] === undefined ? 'tidak ada (benar)' : 'ADA (salah)'}`,
)

// Konsistensi format & urutan: format periode pengguna sendiri dikutip
// persis seperti tertulis; versi perbaikan = entri yang sama dengan
// SATU format rentang tahun (tahun dari CV sendiri) + urutan dibalik.
const pConsistency = buildPersonalExamples(mixedFmt, MIXED_FORMAT_CV, '')['konsistensi-format']
check(
  'Personal: konsistensi mengutip format periode persis seperti tertulis di CV sendiri',
  !!pConsistency &&
    pConsistency.kutipanAsli.includes('Kasir — Toko Berkah (Jan 2021 - Des 2022)') &&
    pConsistency.kutipanAsli.includes('Staf Gudang — PT Logistik Jaya (2023 - 2024)') &&
    pConsistency.catatan.includes('campur aduk') &&
    pConsistency.catatan.includes('"Jan 2021"'),
  pConsistency
    ? `kutipan: "${pConsistency.kutipanAsli.replace(/\n/g, ' / ')}"`
    : 'contoh personal konsistensi tidak ada',
)
check(
  'Personal: konsistensi versi perbaikan = entri sama, satu format rentang tahun, terbaru→terlama',
  !!pConsistency &&
    pConsistency.versiPerbaikan.indexOf('Staf Gudang') < pConsistency.versiPerbaikan.indexOf('Kasir') &&
    pConsistency.versiPerbaikan.includes('Staf Gudang — PT Logistik Jaya (2023–2024)') &&
    pConsistency.versiPerbaikan.includes('Kasir — Toko Berkah (2021–2022)') &&
    !pConsistency.versiPerbaikan.includes('Jan 2021') &&
    numbersIn(pConsistency.versiPerbaikan).every((n) => MIXED_FORMAT_CV.includes(n)),
  pConsistency
    ? `sesudah: "${pConsistency.versiPerbaikan.replace(/\n/g, ' / ')}"`
    : 'contoh personal konsistensi tidak ada',
)

// CV kuat: linimasa & konsistensi sudah "baik" → tanpa contoh personal.
check(
  'Personal: CV kuat tanpa contoh personal linimasa & konsistensi',
  strongPersonal['linimasa'] === undefined && strongPersonal['konsistensi-format'] === undefined,
  `kunci personal CV kuat: [${Object.keys(strongPersonal).join(', ')}]`,
)

// ---------- Uji perluasan contoh personal: bullet + audit sisa (2026-11-24) ----------
// Menyusul teguran pengguna bahwa contoh struktur bullet masih generik
// ("Tugas saya meliputi input data…") padahal uraian di CV pengguna
// sendiri bisa dikutip — dan ia bingung arti pemeriksaannya. Bullet
// kini dipersonalisasi + pesan pemeriksaannya memuat definisi gamblang;
// hasil audit sisa id (panjang, keahlian, bahasa, relevansi-pengalaman)
// ikut dipersonalisasi dengan aturan anti-karang yang sama.

const wordTokens = (s: string) => s.toLowerCase().match(/[a-zà-ÿ]+/g) ?? []

// --- Struktur bullet: uraian paragraf pengguna sendiri dipecah ---
const BULLET_CV = `Rudi Hartono
rudi.hartono@gmail.com | 0812-3333-4444 | linkedin.com/in/rudihartono

Ringkasan
Staf administrasi berpengalaman dua tahun di perusahaan distribusi, terbiasa mengelola dokumen dan data penjualan harian.

Pengalaman
Staf Administrasi — PT Distribusi Nusantara (2022 - 2024)
Tugas saya meliputi input data penjualan ke sistem setiap hari. Saya juga membuat laporan bulanan untuk manajer dan mengarsipkan dokumen transaksi.
Menjawab telepon dari pelanggan dan mencatat pesanan yang masuk.

Pendidikan
SMK Negeri 1 Jakarta — Jurusan Administrasi Perkantoran (2019 - 2022)

Keahlian
Microsoft Word, Microsoft Excel, Input Data, Pengarsipan, Komunikasi, Kerja Tim, Ketelitian, Bahasa Inggris`
const bulletResult = analyzeCv(BULLET_CV)
const pBullet = buildPersonalExamples(bulletResult, BULLET_CV, '')['bullet']
check(
  'Personal: pesan struktur bullet memuat definisi gamblang, skor & poin tidak berubah',
  checkOf(bulletResult, 'bullet')?.score === 0 &&
    checkOf(bulletResult, 'bullet')?.max === 3 &&
    (checkOf(bulletResult, 'bullet')?.message.includes('satu poin per baris') ?? false) &&
    (checkOf(bulletResult, 'bullet')?.message.includes('bukan ditulis menyatu dalam satu paragraf panjang') ?? false),
  `skor ${checkOf(bulletResult, 'bullet')?.score}/${checkOf(bulletResult, 'bullet')?.max}; pesan: "${checkOf(bulletResult, 'bullet')?.message.slice(0, 80)}…"`,
)
check(
  'Personal: bullet mengutip uraian pengalaman pengguna sendiri (bukan contoh generik)',
  !!pBullet &&
    pBullet.kutipanAsli.includes('Tugas saya meliputi input data penjualan') &&
    BULLET_CV.includes(pBullet.kutipanAsli.split('\n')[0]) &&
    !pBullet.kutipanAsli.includes('Microsoft Excel'),
  pBullet ? `kutipan: "${pBullet.kutipanAsli.split('\n')[0].slice(0, 60)}…"` : 'contoh personal bullet tidak ada',
)
check(
  'Personal: bullet versi perbaikan = baris bullet dari kata-kata yang sama persis (anti-karang)',
  !!pBullet &&
    pBullet.versiPerbaikan.split('\n').length === 3 &&
    pBullet.versiPerbaikan.split('\n').every((l) => l.startsWith('• ')) &&
    wordTokens(pBullet.versiPerbaikan).every((w) => wordTokens(pBullet.kutipanAsli).includes(w)) &&
    !pBullet.versiPerbaikan.includes('Excel') &&
    pBullet.versiPerbaikan.includes('• Menjawab telepon dari pelanggan'),
  pBullet
    ? `sesudah: "${pBullet.versiPerbaikan.replace(/\n/g, ' / ').slice(0, 90)}…"`
    : 'contoh personal bullet tidak ada',
)
// Uraian pengalaman demo sudah berbentuk bullet semua → tidak ada
// uraian paragraf yang bisa dikutip; contoh bullet tetap generik.
check(
  'Personal: bullet tetap generik bila tidak ada uraian paragraf yang bisa dikutip',
  demoPersonal['bullet'] === undefined && getCheckExample('bullet') !== null,
  `personal bullet demo: ${demoPersonal['bullet'] === undefined ? 'tidak ada (benar)' : 'ADA (salah)'}`,
)

// --- Panjang CV: jumlah kata aktual + paragraf terpanjang pengguna ---
const pPanjangWeak = buildPersonalExamples(weak, WEAK_CV, '')['panjang']
check(
  'Personal: panjang CV terlalu pendek menyebut jumlah kata aktual + placeholder perluasan',
  !!pPanjangWeak &&
    pPanjangWeak.catatan.includes(`${countWords(WEAK_CV)} kata`) &&
    pPanjangWeak.catatan.includes('di bawah rentang ideal') &&
    pPanjangWeak.kutipanAsli.includes('Saya pernah bekerja di toko pakaian') &&
    pPanjangWeak.versiPerbaikan.includes('[tambahkan uraian pencapaian aslimu'),
  pPanjangWeak ? `catatan: "${pPanjangWeak.catatan.slice(0, 70)}…"` : 'contoh personal panjang tidak ada',
)
const LONG_SENTENCE =
  'Mengelola arsip dokumen perusahaan dan mencatat setiap transaksi penjualan harian dengan rapi dan teliti untuk laporan manajemen.'
const LONG_CV = `Nama Panjang
nama.panjang@gmail.com | 0812-0000-1111

Ringkasan
${Array(60).fill(LONG_SENTENCE).join(' ')}`
const longResult = analyzeCv(LONG_CV)
const pPanjangLong = buildPersonalExamples(longResult, LONG_CV, '')['panjang']
check(
  'Personal: panjang CV terlalu panjang menyebut jumlah kata aktual + placeholder pemadatan',
  !!pPanjangLong &&
    countWords(LONG_CV) > 900 &&
    pPanjangLong.catatan.includes(`${countWords(LONG_CV)} kata`) &&
    pPanjangLong.catatan.includes('melebihi rentang ideal') &&
    pPanjangLong.kutipanAsli.includes('Mengelola arsip dokumen perusahaan') &&
    pPanjangLong.versiPerbaikan.includes('[padatkan paragraf ini'),
  `kata CV panjang: ${countWords(LONG_CV)}; personal: ${pPanjangLong ? 'ada' : 'TIDAK ADA'}`,
)

// --- Daftar skill: item pengguna sendiri + placeholder kamus peran ---
const SKILL_CV = `Tono Wijaya
tono.wijaya@gmail.com | 0812-7777-6666 | linkedin.com/in/tonowijaya

Ringkasan
Lulusan SMK yang terbiasa melayani pelanggan dan mengoperasikan mesin kasir di toko ritel selama dua tahun.

Pengalaman
Kasir — Toko Berkah (2022 - 2024)
- Melayani 80 pembeli setiap hari dan mencatat kas.

Pendidikan
SMK Negeri 1 Surabaya — Jurusan Akuntansi (2019 - 2022)

Keahlian
Microsoft Word, Komunikasi, Kerja Tim`
const skillResult = analyzeCv(SKILL_CV, { targetRole: 'Kasir' })
const pSkills = buildPersonalExamples(skillResult, SKILL_CV, 'Kasir')['keahlian']
check(
  'Personal: keahlian mengutip item pengguna sendiri + placeholder skill dari kamus peran',
  !!pSkills &&
    pSkills.kutipanAsli === 'Microsoft Word, Komunikasi, Kerja Tim' &&
    pSkills.versiPerbaikan.startsWith(pSkills.kutipanAsli) &&
    pSkills.versiPerbaikan.includes('[Mesin Kasir (POS)]') &&
    pSkills.catatan.includes('3 item') &&
    pSkills.catatan.includes('posisi Kasir'),
  pSkills ? `sesudah: "${pSkills.versiPerbaikan.slice(0, 90)}…"` : 'contoh personal keahlian tidak ada',
)
// Tanpa bagian keahlian sama sekali → ketiadaan murni, tetap generik.
check(
  'Personal: keahlian tanpa bagian skill sama sekali tetap generik',
  weakPersonal['keahlian'] === undefined && getCheckExample('keahlian') !== null,
  `personal keahlian CV lemah: ${weakPersonal['keahlian'] === undefined ? 'tidak ada (benar)' : 'ADA (salah)'}`,
)

// --- Bahasa asing: disebut tanpa bagian/level → kutip + placeholder ---
const BAHASA_CV = `Sari Utami
sari.utami@gmail.com | 0813-9999-8888 | linkedin.com/in/sariutami

Ringkasan
Staf administrasi berpengalaman tiga tahun yang terbiasa mengarsipkan dokumen dan mampu berbahasa Inggris secara lisan maupun tulisan untuk keperluan kantor.

Pengalaman
Staf Administrasi — PT Arsip Prima (2021 - 2024)
- Mengarsipkan 200 dokumen setiap bulan.

Pendidikan
SMK Negeri 4 Jakarta — Jurusan Administrasi Perkantoran (2018 - 2021)

Keahlian
Microsoft Word, Microsoft Excel, Pengarsipan, Input Data, Komunikasi, Kerja Tim, Ketelitian, Mengetik Cepat`
const bahasaResult = analyzeCv(BAHASA_CV)
const pBahasa = buildPersonalExamples(bahasaResult, BAHASA_CV, '')['bahasa']
check(
  'Personal: bahasa mengutip baris sebutan pengguna sendiri + placeholder tingkat kemahiran',
  !!pBahasa &&
    checkOf(bahasaResult, 'bahasa')?.score === 1 &&
    pBahasa.kutipanAsli.includes('berbahasa Inggris') &&
    pBahasa.versiPerbaikan.includes('Bahasa Inggris — [tingkat kemahiranmu') &&
    pBahasa.catatan.includes('tingkat kemahirannya'),
  pBahasa ? `sesudah: "${pBahasa.versiPerbaikan.replace(/\n/g, ' / ')}"` : 'contoh personal bahasa tidak ada',
)
// Tidak disebut sama sekali di CV → ketiadaan murni, tetap generik.
check(
  'Personal: bahasa yang tidak disebut sama sekali tetap generik',
  demoPersonal['bahasa'] === undefined && getCheckExample('bahasa') !== null,
  `personal bahasa demo: ${demoPersonal['bahasa'] === undefined ? 'tidak ada (benar)' : 'ADA (salah)'}`,
)

// --- Relevansi pengalaman: entri pengguna + kata kunci target hilang ---
const relExpResult = analyzeCv(DEMO_WEAK_CV, { targetRole: 'Data Analyst' })
const pRelExp = buildPersonalExamples(relExpResult, DEMO_WEAK_CV, 'Data Analyst')[
  'relevansi-pengalaman'
]
check(
  'Personal: relevansi-pengalaman mengutip entri pengguna + placeholder kata kunci target yang hilang',
  !!pRelExp &&
    checkOf(relExpResult, 'relevansi-pengalaman')?.score === 0 &&
    pRelExp.kutipanAsli.includes('Kasir — Toko Berkah') &&
    pRelExp.versiPerbaikan.includes('[tonjolkan tugas atau hasilmu') &&
    pRelExp.versiPerbaikan.includes('"data"') &&
    pRelExp.catatan.includes('Data Analyst'),
  pRelExp ? `kutipan: "${pRelExp.kutipanAsli.split('\n')[0]}"` : 'contoh personal relevansi-pengalaman tidak ada',
)

check(
  'Fase 2: pencocokan peran ke kamus skill',
  getRoleSkills('Data Analyst').id === 'data-analyst' &&
    getRoleSkills('Staff Administrasi').id === 'administrasi' &&
    getRoleSkills('Digital Marketing').id === 'marketing' &&
    getRoleSkills('Desainer Grafis').id === 'desain-grafis' &&
    getRoleSkills('').id === 'umum',
  `Data Analyst→${getRoleSkills('Data Analyst').id}, Administrasi→${getRoleSkills('Staff Administrasi').id}, kosong→${getRoleSkills('').id}`,
)

// Pencocokan peran diperkuat (2026-11-21): teks bebas posisi target
// dicocokkan per kata/frasa dengan sinonim; frasa spesifik terpanjang
// menang atas kata umum; peran-peran umum baru tersedia di kamus.
const roleCases: Array<[string, string]> = [
  ['ADMIN', 'administrasi'],
  ['admin kantor', 'administrasi'],
  ['Data Entry', 'administrasi'],
  ['Sales Executive', 'sales'],
  ['SPG', 'sales'],
  ['Pramuniaga Toko', 'sales'],
  ['Kasir', 'kasir'],
  ['Operator Produksi', 'operator-produksi'],
  ['Guru SD', 'guru'],
  ['Perawat', 'perawat'],
  ['Bidan', 'perawat'],
  ['Teknisi Mesin', 'teknisi'],
  ['Teknisi Komputer', 'it-support'],
  ['Mekanik Bengkel', 'teknisi'],
  ['Barista', 'barista-fnb'],
  ['Pelayan Kafe', 'barista-fnb'],
  ['Satpam', 'security'],
  ['Security Mall', 'security'],
  ['Sopir Pribadi', 'driver'],
  ['Kurir', 'driver'],
  ['Content Creator', 'content-creator'],
  ['Social Media Specialist', 'content-creator'],
  ['Programmer', 'developer'],
  ['Web Developer', 'developer'],
  ['Software Developer', 'developer'],
  ['Mobile Developer', 'mobile-developer'],
  ['Android Developer', 'mobile-developer'],
  ['Flutter Developer', 'mobile-developer'],
  ['Customer Service', 'customer-service'],
  ['Staff Accounting', 'akuntansi'],
]
const roleMisses = roleCases.filter(([input, expected]) => getRoleSkills(input).id !== expected)
check(
  'Peran: sinonim & peran baru tercocokkan dari teks bebas',
  roleMisses.length === 0,
  roleMisses.length === 0
    ? `${roleCases.length} contoh posisi semua cocok (termasuk 10 peran baru)`
    : `gagal: ${roleMisses.map(([i, e]) => `${i}→${getRoleSkills(i).id} (harusnya ${e})`).join('; ')}`,
)

check(
  'Peran: posisi terisi tapi tak dikenal → label memakai nama posisi pengguna',
  getRoleSkills('Petani').id === 'kustom' &&
    getRoleSkills('Petani').label === 'Petani' &&
    getRoleSkills('Petani').posisiKustom === true &&
    getRoleSkills('Petani').skills.length >= 8 &&
    getRoleSkills('  ').id === 'umum',
  `Petani→${getRoleSkills('Petani').id} "${getRoleSkills('Petani').label}", kosong→${getRoleSkills('  ').id}`,
)

check(
  'Peran: semua entri kamus berisi 8–12 skill',
  ROLE_SKILLS.every((r) => r.skills.length >= 8 && r.skills.length <= 12) &&
    ROLE_SKILLS.length >= 18,
  `${ROLE_SKILLS.length} peran di kamus, masing-masing 8–12 skill`,
)

// Quality Control adalah peran kamus sendiri (bukan Operator Produksi):
// "quality control" dan "qc inspector" adalah kata kunci Operator
// Produksi, jadi tanpa entri sendiri + didahulukan kecocokan label,
// posisi QC/QA salah teresolusi ke Operator Produksi — kartu skill,
// konteks AI, dan label riwayatnya ikut salah. SPV Produksi tetap
// Operator Produksi (peran produksi terdekat yang memang benar).
check(
  'Peran: Quality Control adalah peran kamus sendiri, bukan Operator Produksi',
  getRoleSkills('Quality Control').id === 'quality-control' &&
    getRoleSkills('QC').id === 'quality-control' &&
    getRoleSkills('QA').id === 'quality-control' &&
    getRoleSkills('Quality Control Inspector').id === 'quality-control' &&
    getRoleSkills('Quality Control', 'en').label === 'Quality Control / Quality Assurance' &&
    historyRoleLabel('Quality Control') === 'Quality Control / Quality Assurance' &&
    getRoleSkills('SPV Produksi').id === 'operator-produksi' &&
    getRoleSkills('Operator Produksi').id === 'operator-produksi',
  `QC→${getRoleSkills('QC').id} "${getRoleSkills('QC').label}", SPV Produksi→${getRoleSkills('SPV Produksi').id}`,
)

// ---------- Glosarium singkatan pekerjaan (2026-11-24) ----------
// Posisi target yang diketik sebagai singkatan ("QC", "Staff QC",
// "HRD") harus dikenali sebagai pekerjaan lengkapnya: mendapat daftar
// skill peran terkait, judul kartu memakai nama lengkap, dan kata
// perannya bisa dicocokkan ke isi CV oleh pemeriksaan relevansi.

check(
  'Glosarium: minimal 70 entri, singkatan unik, nama lengkap terisi',
  JOB_GLOSSARY.length >= 70 &&
    new Set(JOB_GLOSSARY.map((e) => e.abbr.toUpperCase())).size === JOB_GLOSSARY.length &&
    JOB_GLOSSARY.every((e) => e.abbr.trim() !== '' && e.fullName.trim() !== ''),
  `${JOB_GLOSSARY.length} entri glosarium`,
)

check(
  'Glosarium: singkatan diperluas ke nama pekerjaan lengkap',
  expandJobTitle('QC') === 'Quality Control' &&
    expandJobTitle('qc') === 'Quality Control' &&
    expandJobTitle('Q.C.') === 'Quality Control' &&
    expandJobTitle('QC Inspector') === 'Quality Control Inspector' &&
    expandJobTitle('SPV Produksi') === 'Supervisor Produksi' &&
    expandJobTitle('QA/QC') === 'Quality Assurance / Quality Control' &&
    findJobAbbreviation('HRD')?.fullName === 'Human Resource Development',
  `QC→"${expandJobTitle('QC')}", Staff QC→"${expandJobTitle('Staff QC')}", SPV Produksi→"${expandJobTitle('SPV Produksi')}"`,
)

check(
  'Glosarium: singkatan ambigu terpetakan ke arti yang dipilih (PM = Product Manager)',
  expandJobTitle('PM') === 'Product Manager' &&
    expandJobTitle('AM') === 'Account Manager' &&
    expandJobTitle('BM') === 'Branch Manager',
  `PM→"${expandJobTitle('PM')}", AM→"${expandJobTitle('AM')}", BM→"${expandJobTitle('BM')}"`,
)

check(
  'Glosarium: potongan huruf di tengah kata lain TIDAK salah deteksi',
  findJobAbbreviation('Staff QCA') === null &&
    findJobAbbreviation('Petugas QCP') === null &&
    expandJobTitle('Backend Developer') === 'Backend Developer' &&
    expandJobTitle('Quality Control') === 'Quality Control' &&
    expandJobTitle('Petani') === 'Petani',
  'QCA/QCP/Backend/Quality Control/Petani semua utuh tanpa perluasan keliru',
)

check(
  'Glosarium: "QC" & "Staff QC" mendapat daftar skill peran Quality Control',
  getRoleSkills('QC').id === 'quality-control' &&
    getRoleSkills('QC').label === 'Quality Control / Quality Assurance' &&
    getRoleSkills('qc').id === 'quality-control' &&
    getRoleSkills('Staff QC').id === 'quality-control' &&
    getRoleSkills('Staff QC').skills.includes('ISO 9001') &&
    getRoleSkills('Quality Control').id === 'quality-control',
  `QC→${getRoleSkills('QC').id} "${getRoleSkills('QC').label}", Staff QC→${getRoleSkills('Staff QC').id}`,
)

check(
  'Glosarium: "HRD" dikenali sebagai peran HR (nama lengkap, bukan singkatan mentah)',
  findJobAbbreviation('HRD')?.abbr === 'HRD' &&
    getRoleSkills('HRD').label === 'Human Resource Development' &&
    getRoleSkills('HRD').label !== 'HRD' &&
    getRoleSkills('SPV').label === 'Supervisor' &&
    getRoleSkills('ADM').id === 'administrasi' &&
    getRoleSkills('BE').id === 'developer',
  `HRD→"${getRoleSkills('HRD').label}", SPV→"${getRoleSkills('SPV').label}", ADM→${getRoleSkills('ADM').id}`,
)

check(
  'Glosarium: kata pengisi peran tidak menempel pada judul hasil perluasan (bug "IT Support staff")',
  expandJobTitle('qc staff') === 'Quality Control' &&
    expandJobTitle('staff qc') === 'Quality Control' &&
    expandJobTitle('Staff QC') === 'Quality Control' &&
    getRoleSkills('staff qc').label === 'Quality Control / Quality Assurance' &&
    getRoleSkills('qc staff').label === 'Quality Control / Quality Assurance',
  `qc staff→"${expandJobTitle('qc staff')}", staff qc→"${expandJobTitle('staff qc')}"`,
)

check(
  'Glosarium: "IT" TIDAK ditebak sebagai IT Support (keputusan pengguna 2026-11-24) — tampil apa adanya',
  JOB_GLOSSARY.length === 74 &&
    !JOB_GLOSSARY.some((e) => e.abbr.toUpperCase() === 'IT') &&
    findJobAbbreviation('IT') === null &&
    findJobAbbreviation('it') === null &&
    findJobAbbreviation('it staff') === null &&
    expandJobTitle('IT') === 'IT' &&
    expandJobTitle('it') === 'it' &&
    expandJobTitle('it staff') === 'it staff' &&
    expandJobTitle('staff it') === 'staff it' &&
    getRoleSkills('IT').id === 'kustom' &&
    getRoleSkills('IT').label === 'IT' &&
    getRoleSkills('it').id === 'kustom' &&
    getRoleSkills('it staff').id === 'kustom' &&
    getRoleSkills('it staff').label === 'it staff' &&
    getRoleSkills('it staff').posisiKustom === true &&
    getRoleSkills('it staff').skills === getRoleSkills('').skills &&
    getRoleSkills('staff it').id === 'kustom' &&
    getRoleSkills('staff it').label === 'staff it' &&
    getRoleSkills('IT Support').id === 'it-support' &&
    getRoleSkills('IT Support').label === 'IT Support' &&
    JSON.stringify(getRoleWords('IT')) === JSON.stringify([]) &&
    JSON.stringify(getRoleWords('it staff')) === JSON.stringify([]),
  `IT→${getRoleSkills('IT').id} "${getRoleSkills('IT').label}", it staff→${getRoleSkills('it staff').id} "${getRoleSkills('it staff').label}", IT Support→${getRoleSkills('IT Support').id}`,
)

check(
  'Glosarium: kata sisa bermuatan dipertahankan & di-title-case ("SPV Produksi", "QC Inspector")',
  expandJobTitle('SPV Produksi') === 'Supervisor Produksi' &&
    expandJobTitle('spv produksi') === 'Supervisor Produksi' &&
    expandJobTitle('QC Inspector') === 'Quality Control Inspector' &&
    expandJobTitle('qc inspector') === 'Quality Control Inspector' &&
    JSON.stringify(getRoleWords('karyawan QC')) ===
      JSON.stringify(['quality', 'control']),
  `spv produksi→"${expandJobTitle('spv produksi')}", qc inspector→"${expandJobTitle('qc inspector')}"`,
)

check(
  'Glosarium: kata peran dari singkatan bisa dicocokkan ke isi CV',
  JSON.stringify(getRoleWords('QC')) === JSON.stringify(['quality', 'control']) &&
    JSON.stringify(getRoleWords('HRD')) ===
      JSON.stringify(['human', 'resource', 'development']) &&
    JSON.stringify(getRoleWords('Data Analyst')) ===
      JSON.stringify(['data', 'analyst']) &&
    JSON.stringify(getRoleWords('Kasir')) === JSON.stringify(['kasir']),
  `QC→[${getRoleWords('QC').join(', ')}], HRD→[${getRoleWords('HRD').join(', ')}], Data Analyst→[${getRoleWords('Data Analyst').join(', ')}]`,
)

const presence = checkSkills('Saya bisa SQL dan Microsoft Excel, sedang belajar Python.', [
  'SQL', 'Python', 'Tableau', 'Microsoft Excel',
])
const presenceMap = Object.fromEntries(presence.map((p) => [p.skill, p.present]))
check(
  'Fase 2: pencocokan skill di teks CV',
  presenceMap['SQL'] === true &&
    presenceMap['Python'] === true &&
    presenceMap['Microsoft Excel'] === true &&
    presenceMap['Tableau'] === false,
  presence.map((p) => `${p.skill}=${p.present}`).join(', '),
)

const dataSkills = getRoleSkills('Data Analyst').skills
check(
  'Fase 2: kamus skill per peran berisi 8–12 skill',
  dataSkills.length >= 8 && dataSkills.length <= 12 &&
    getRoleSkills('').skills.length >= 8,
  `Data Analyst ${dataSkills.length} skill, fallback ${getRoleSkills('').skills.length} skill`,
)

// ---------- Peningkatan standar berbasis aspek (2026-11-21) ----------
// Dimensi baru yang dinilai: lokasi domisili, linimasa pengalaman,
// proyek/magang sebagai bukti pengalaman, relevansi pengalaman terhadap
// posisi target, dan kecocokan lowongan yang masuk skor (aspek
// kondisional). Kuota pemeriksaan lama tidak diubah.

const JOB_DATA = `Lowongan: Data Analyst
Kami mencari Data Analyst untuk tim bisnis. Tanggung jawab: menganalisis data penjualan, membuat dashboard dan visualisasi data, menulis query SQL, mengolah data dengan Python dan Excel, membuat laporan untuk manajemen, bekerja sama dengan tim produk dan bisnis, memahami statistik dan data warehouse, pengalaman dengan Power BI atau Tableau menjadi nilai tambah.`

const JOB_MARKETING = `Lowongan: Digital Marketing Specialist
Kami mencari Digital Marketing Specialist. Tanggung jawab: mengelola media sosial perusahaan, membuat konten kreatif, menjalankan iklan Meta Ads dan Google Ads, optimasi SEO website, copywriting untuk kampanye, email marketing, analisis performa kampanye digital, membangun brand awareness, bekerja sama dengan tim desain dan content creator.`

const JOB_ADMIN = `Lowongan: Staff Administrasi
Dibutuhkan Staff Administrasi perkantoran. Tanggung jawab: input data dan data entry ke sistem, mengarsipkan dokumen, membuat laporan administrasi, menggunakan Microsoft Excel dan Microsoft Word, mengelola surat dan jadwal, mengetik dokumen, membantu tim administrasi, teliti dan rapi dalam mengelola arsip data perusahaan.`

// --- Lokasi domisili ---
check(
  'Standar 2026-11-21: lokasi domisili di area kontak dinilai',
  strongCheck('lokasi')?.score === 1 &&
    mediumCheck('lokasi')?.score === 0 &&
    weakCheck('lokasi')?.score === 0 &&
    checkOf(analyzeCv('Rina\nrina@mail.com\nDomisili: Bandung'), 'lokasi')?.score === 1,
  `kuat ${strongCheck('lokasi')?.score}/1 (Jakarta di header), menengah ${mediumCheck('lokasi')?.score}/1, lemah ${weakCheck('lokasi')?.score}/1, label Domisili terbaca`,
)

// --- Linimasa pengalaman ---
const GAP_CV = `Dedi Kurnia
dedi.kurnia@gmail.com | 0812-5555-6666 | Jakarta

Pengalaman
Kasir — Toko Berkah (2015 - 2016)
- Melayani pembeli setiap hari.
Staf Gudang — PT Logistik Jaya (2021 - 2022)
- Mencatat stok barang masuk dan keluar.`
const gapResult = analyzeCv(GAP_CV)
check(
  'Standar 2026-11-21: linimasa — kesenjangan 5 tahun + peran terakhir basi → 0, tahun disebut di pesan',
  checkOf(gapResult, 'linimasa')?.score === 0 &&
    (checkOf(gapResult, 'linimasa')?.message.includes('kesenjangan sekitar 5 tahun') ?? false) &&
    (checkOf(gapResult, 'linimasa')?.message.includes('2022') ?? false) &&
    strongCheck('linimasa')?.score === 3 &&
    mediumCheck('linimasa')?.score === 3 &&
    weakCheck('linimasa')?.score === 0,
  `gap ${checkOf(gapResult, 'linimasa')?.score}/3, kuat ${strongCheck('linimasa')?.score}/3 (peran saat ini), menengah ${mediumCheck('linimasa')?.score}/3, lemah ${weakCheck('linimasa')?.score}/3 (periode tak terbaca)`,
)

// Contoh personal linimasa untuk CV berjeda yang sama (2026-11-24,
// menyusul teguran pengguna bahwa contoh "Lihat contoh" linimasa masih
// generik): kutipan = entri pengguna sendiri dalam urutan aslinya,
// catatan menyebut rentang jeda aktual dari tahun-tahunnya, versi
// perbaikan terurut terbaru→terlama dengan placeholder jeda & peran
// terkini — TANPA aktivitas pengisi karangan seperti contoh generik
// ("Mengelola toko online keluarga").
const pTimeline = buildPersonalExamples(gapResult, GAP_CV, '')['linimasa']
check(
  'Personal: linimasa mengutip entri CV sendiri (urutan asli) + jeda aktual dari tahun-tahunnya',
  !!pTimeline &&
    pTimeline.kutipanAsli.includes('Kasir — Toko Berkah (2015 - 2016)') &&
    pTimeline.kutipanAsli.includes('Staf Gudang — PT Logistik Jaya (2021 - 2022)') &&
    pTimeline.kutipanAsli.indexOf('Kasir') < pTimeline.kutipanAsli.indexOf('Staf Gudang') &&
    pTimeline.catatan.includes('antara 2016 dan 2021') &&
    pTimeline.catatan.includes('5 tahun') &&
    pTimeline.catatan.includes('berakhir 2022'),
  pTimeline
    ? `kutipan: "${pTimeline.kutipanAsli.replace(/\n/g, ' / ')}"`
    : 'contoh personal linimasa tidak ada',
)
check(
  'Personal: linimasa versi perbaikan terbaru→terlama + placeholder jeda & peran terkini, tanpa karangan',
  !!pTimeline &&
    pTimeline.versiPerbaikan.indexOf('Staf Gudang') < pTimeline.versiPerbaikan.indexOf('Kasir') &&
    pTimeline.versiPerbaikan.includes('2016–2021: [tulis aktivitasmu selama jeda ini') &&
    pTimeline.versiPerbaikan.includes('[peran terkinimu') &&
    !pTimeline.versiPerbaikan.toLowerCase().includes('toko online') &&
    !pTimeline.versiPerbaikan.includes('Mengelola') &&
    numbersIn(pTimeline.versiPerbaikan).every((n) => GAP_CV.includes(n)),
  pTimeline
    ? `sesudah: "${pTimeline.versiPerbaikan.replace(/\n/g, ' / ').slice(0, 110)}…"`
    : 'contoh personal linimasa tidak ada',
)

// --- Proyek/magang sebagai bukti pengalaman ---
const FRESH_CV = `Sinta Dewi
sinta.dewi@gmail.com | 0813-7777-8888 | Bandung

Ringkasan
Lulusan baru SMK yang aktif berorganisasi dan pernah mengerjakan beberapa proyek sekolah di bidang administrasi dan data.

Proyek
- Membuat sistem arsip digital untuk perpustakaan sekolah menggunakan Microsoft Excel dan Google Drive, dipakai oleh 300 siswa.
- Mengelola media sosial OSIS selama satu tahun dan meningkatkan pengikut sebesar 40%.

Pendidikan
SMK Negeri 2 Bandung — Jurusan Administrasi Perkantoran (2021 - 2024)

Keahlian
Microsoft Word, Microsoft Excel, Google Workspace, Canva, Input Data, Pengarsipan, Komunikasi, Kerja Tim`
const fresh = analyzeCv(FRESH_CV)
check(
  'Standar 2026-11-21: proyek beruraian = bukti pengalaman fresh graduate; tanpa formal & tanpa proyek = 0',
  checkOf(fresh, 'proyek')?.score === 2 &&
    weakCheck('proyek')?.score === 0 &&
    mediumCheck('proyek')?.score === 2 &&
    (fresh.aspects.find((a) => a.name === 'Pengalaman')?.score ?? 0) >= 8,
  `fresh (hanya proyek) proyek ${checkOf(fresh, 'proyek')?.score}/2 & Pengalaman total ${fresh.aspects.find((a) => a.name === 'Pengalaman')?.score}/28, lemah proyek ${weakCheck('proyek')?.score}/2, menengah (formal ada, tanpa bagian proyek → netral) ${mediumCheck('proyek')?.score}/2`,
)

// --- Regresi bug 2026-11-21: judul entri "Proyek Kuliah / Proyek Akhir /
// Proyek Pribadi" mengandung kata heading "proyek" sehingga ekstraksi
// bagian Proyek terpotong kosong dan nilai proyek 0/2 — padahal CV yang
// sama berjudul "Tugas Akhir" mendapat 2/2. Ekstraktor khusus
// getProjectSection mengabaikan baris entri (bullet/tahun) sebagai batas.
const PROYEK_KULIAH_CV = `Sinta Dewi
sinta.dewi@gmail.com | 0813-7777-8888 | Bandung

Ringkasan
Lulusan baru SMK yang aktif berorganisasi dan pernah mengerjakan proyek sekolah.

Proyek
Dashboard Harga Bahan Pokok — Proyek Kuliah (2025)
- Membangun dashboard harga bahan pokok Indonesia yang diperbarui setiap hari.
- Mengolah data survei harga dari 30 pasar tradisional.

Pendidikan
SMK Negeri 2 Bandung — Jurusan Administrasi Perkantoran (2021 - 2024)

Keahlian
Microsoft Word, Microsoft Excel, Google Workspace, Canva, Input Data, Pengarsipan, Komunikasi, Kerja Tim`
const proyekKuliah = analyzeCv(PROYEK_KULIAH_CV)
check(
  'Regresi 2026-11-21: entri "Proyek Kuliah (2025)" tidak memotong bagian Proyek → proyek 2/2',
  checkOf(proyekKuliah, 'proyek')?.score === 2 &&
    checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Proyek Kuliah', 'Proyek Akhir')), 'proyek')?.score === 2 &&
    checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Proyek Kuliah', 'Proyek Pribadi')), 'proyek')?.score === 2 &&
    checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Dashboard Harga Bahan Pokok — Proyek Kuliah (2025)', 'Tugas Akhir (2025)')), 'proyek')?.score === 2,
  `"Proyek Kuliah" ${checkOf(proyekKuliah, 'proyek')?.score}/2, "Proyek Akhir" ${checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Proyek Kuliah', 'Proyek Akhir')), 'proyek')?.score}/2, "Proyek Pribadi" ${checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Proyek Kuliah', 'Proyek Pribadi')), 'proyek')?.score}/2, "Tugas Akhir" ${checkOf(analyzeCv(PROYEK_KULIAH_CV.replace('Dashboard Harga Bahan Pokok — Proyek Kuliah (2025)', 'Tugas Akhir (2025)')), 'proyek')?.score}/2`,
)

// --- Regresi ulasan eksternal 2026-11-28: pesan pengalaman bertentangan.
// CV yang hanya MENYEBUT kata "pengalaman" di ringkasan (tanpa bagian
// Pengalaman terstruktur) dulu tampil sebagai "Bagian pengalaman kerja
// ditemukan" di Kekuatan (regex longgar seluruh teks) SEKALIGUS "Bagian
// pengalaman tidak ditemukan" di Prioritas kedalaman entri (ekstraktor
// terstruktur). Kini keduanya membaca sumber yang sama.
const KONTRADIKSI_CV = `Budi Hartono
budi.hartono@gmail.com | 0812-3456-7890 | Jakarta | linkedin.com/in/budihartono

Ringkasan
Saya memiliki pengalaman sebagai kasir selama dua tahun dan terbiasa melayani pelanggan dengan ramah.

Pendidikan
SMA Negeri 3 Jakarta (2018 - 2021)

Keahlian
Microsoft Excel, Microsoft Word, Kasir, Pelayanan Pelanggan, Komunikasi, Kerja Tim, Ketelitian, Manajemen Waktu`
const kontradiksi = analyzeCv(KONTRADIKSI_CV)
check(
  'Regresi 2026-11-28: sebutan "pengalaman" tanpa bagian terstruktur → heading & kedalaman sepakat tidak ditemukan',
  checkOf(kontradiksi, 'pengalaman-heading')?.score === 0 &&
    !kontradiksi.strengths.some((c) => c.message.includes('Bagian pengalaman kerja ditemukan')) &&
    kontradiksi.priorities.some(
      (c) => c.id === 'kedalaman-entri' && c.message.includes('Bagian pengalaman tidak ditemukan'),
    ),
  `heading ${checkOf(kontradiksi, 'pengalaman-heading')?.score}/4 "${checkOf(kontradiksi, 'pengalaman-heading')?.message}", kedalaman ${checkOf(kontradiksi, 'kedalaman-entri')?.score}/3`,
)
check(
  'Penjaga kontradiksi 2026-11-28: tidak ada hasil fixture yang menyatakan bagian pengalaman dua arah berlawanan',
  [strong, medium, weak, fresh, proyekKuliah, kontradiksi].every(
    (r) =>
      !(
        r.strengths.some((c) => c.message.includes('Bagian pengalaman kerja ditemukan')) &&
        r.priorities.some((c) => c.message.includes('Bagian pengalaman tidak ditemukan'))
      ),
  ),
  'semua fixture konsisten satu arah',
)

// --- Regresi ulasan eksternal 2026-11-28: label bagian inline.
// Baris "Keahlian: Python, SQL, Microsoft Excel" dulu tidak terbaca
// sebagai bagian sama sekali (aspek Keahlian 0/10) karena ekstraktor
// hanya mengenali judul terstruktur. Kini getSection punya fallback
// label inline (label persis dari daftar target; heading terstruktur
// selalu menang).
const INLINE_SKILL_CV = `Andi Pratama
andi.pratama@gmail.com | 0813-2222-3333 | Surabaya | linkedin.com/in/andipratama

Ringkasan
Lulusan S1 Teknik Informatika yang teliti dan terbiasa bekerja dengan data.

Pengalaman Kerja
Data Entry — PT Maju Bersama (2022 - 2024)
- Memasukkan 500 data pelanggan per hari ke sistem dengan akurasi 99%.
- Mengurangi waktu rekap laporan sebesar 25% dengan template Excel baru.

Pendidikan
S1 Teknik Informatika — Universitas Airlangga (2018 - 2022), IPK 3.55

Keahlian: Python, SQL, Microsoft Excel`
const inlineSkill = analyzeCv(INLINE_SKILL_CV)
check(
  'Regresi 2026-11-28: label inline "Keahlian: …" terbaca → 3 item, pemeriksaan keahlian 3/8 (dulu 0)',
  getSkillItems(INLINE_SKILL_CV).join('|') === 'Python|SQL|Microsoft Excel' &&
    checkOf(inlineSkill, 'keahlian')?.score === 3,
  `item: ${getSkillItems(INLINE_SKILL_CV).join(', ')}; keahlian ${checkOf(inlineSkill, 'keahlian')?.score}/8`,
)
check(
  'Penjaga inline 2026-11-28: kalimat narasi bertitik dua ("Tujuan: …") tidak menjadi bagian',
  getSummarySection(
    'Nama Orang\nnama@gmail.com | 0812-0000-0000\n\nTujuan: menjadi staf administrasi yang handal dan berkembang bersama perusahaan.',
  ) === '',
  'bagian ringkasan tetap kosong',
)
check(
  'Penjaga inline 2026-11-28: heading terstruktur tetap menang atas label inline',
  getSkillItems(
    'Nama Orang\nnama@gmail.com\n\nKeahlian: Python\n\nKeahlian\nMicrosoft Excel, Microsoft Word, Google Workspace, Canva, Input Data, Pengarsipan, Komunikasi, Kerja Tim',
  ).length === 8,
  'item diambil dari bagian terstruktur (8), bukan baris inline (1)',
)

// --- Relevansi pengalaman terhadap posisi target ---
check(
  'Standar 2026-11-21: relevansi pengalaman — jabatan menyebut bidang target (positif) vs tak berkaitan (negatif)',
  checkOf(strongRole, 'relevansi-pengalaman')?.score === 3 &&
    checkOf(mediumWrongRole, 'relevansi-pengalaman')?.score === 0 &&
    strongCheck('relevansi-pengalaman') === undefined,
  `kuat+Data Analyst ${checkOf(strongRole, 'relevansi-pengalaman')?.score}/3, menengah+Akuntansi ${checkOf(mediumWrongRole, 'relevansi-pengalaman')?.score}/3, tanpa peran: pemeriksaan tidak ada`,
)

// --- Kecocokan lowongan masuk skor ---
const strongJobMatch = analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA })
const strongJobMismatch = analyzeCv(SAMPLE_CV, { jobDesc: JOB_MARKETING })
const mediumJobMatch = analyzeCv(MEDIUM_CV, { jobDesc: JOB_ADMIN })
const mediumJobMismatch = analyzeCv(MEDIUM_CV, { jobDesc: JOB_MARKETING })
const jobAspectOf = (r: ReturnType<typeof analyzeCv>) =>
  r.aspects.find((a) => a.name === 'Kecocokan dengan Lowongan')
check(
  'Standar 2026-11-21: tanpa deskripsi lowongan → aspek kecocokan tidak muncul, jobMatchApplied=false',
  strong.jobMatchApplied === false && jobAspectOf(strong) === undefined && strong.aspects.length === 6,
  `jobMatchApplied ${strong.jobMatchApplied}, jumlah aspek ${strong.aspects.length}`,
)
check(
  'Standar 2026-11-21: mode lowongan — total maks 100 untuk unggahan berkas (6 aspek diskalakan 80 + kecocokan 20); teks tempel 98 karena nama file tidak terpakai, total tetap dinormalisasi ke skala 100 (keputusan 2026-11-29)',
  strongJobMatch.jobMatchApplied === true &&
    strongJobMatch.aspects.reduce((s, a) => s + a.max, 0) === 98 &&
    analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA, fileName: 'CV_Budi_Santoso.pdf' }).aspects.reduce((s, a) => s + a.max, 0) === 100 &&
    jobAspectOf(strongJobMatch)?.max === 20 &&
    strongJobMatch.aspects.length === 7,
  `maks total tempel ${strongJobMatch.aspects.reduce((s, a) => s + a.max, 0)}, maks total unggahan ${analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA, fileName: 'CV_Budi_Santoso.pdf' }).aspects.reduce((s, a) => s + a.max, 0)}, aspek ${strongJobMatch.aspects.map((a) => `${a.name} ${a.score}/${a.max}`).join(' | ')}`,
)
check(
  'Standar 2026-11-21: CV kuat yang TIDAK cocok dengan lowongan turun, terjelaskan aspek lowongan',
  strongJobMatch.total === 89 &&
    strongJobMismatch.total === 79 &&
    (jobAspectOf(strongJobMatch)?.score ?? -1) === 12 &&
    (jobAspectOf(strongJobMismatch)?.score ?? -1) === 2 &&
    strongJobMismatch.total < strong.total - 10,
  `kuat+data ${strongJobMatch.total} (kecocokan ${jobAspectOf(strongJobMatch)?.score}/20, ${strongJobMatch.keywords?.percent}%), kuat+marketing ${strongJobMismatch.total} (kecocokan ${jobAspectOf(strongJobMismatch)?.score}/20, ${strongJobMismatch.keywords?.percent}%), tanpa lowongan ${strong.total}`,
)
check(
  'Standar 2026-11-21: CV menengah yang cocok dengan lowongan > yang tidak cocok',
  mediumJobMatch.total === 61 &&
    mediumJobMismatch.total === 49 &&
    (jobAspectOf(mediumJobMatch)?.score ?? 0) > (jobAspectOf(mediumJobMismatch)?.score ?? 0),
  `menengah+admin ${mediumJobMatch.total} (kecocokan ${jobAspectOf(mediumJobMatch)?.score}/20, ${mediumJobMatch.keywords?.percent}%), menengah+marketing ${mediumJobMismatch.total} (kecocokan ${jobAspectOf(mediumJobMismatch)?.score}/20, ${mediumJobMismatch.keywords?.percent}%)`,
)

// --- Riwayat: komposisi aspek berbeda ditangani anggun ---
const jobEntry = entryFromResult(strongJobMatch, '', new Date('2026-11-21T10:00:00.000Z'))
const baseEntry = entryFromResult(strong, '', new Date('2026-11-20T10:00:00.000Z'))
let historyMixOk = false
try {
  const deltas = aspectDeltas(baseEntry, jobEntry)
  const kecocokanDelta = deltas.find((a) => a.name === 'Kecocokan dengan Lowongan')
  historyMixOk =
    jobEntry.aspects.length === 7 &&
    kecocokanDelta !== undefined &&
    kecocokanDelta.previous === null &&
    kecocokanDelta.delta === null &&
    compositionDiffers(baseEntry, jobEntry) === true &&
    compositionDiffers(baseEntry, entryFromResult(strong, '')) === false
} catch {
  historyMixOk = false
}
check(
  'Standar 2026-11-21: riwayat lintas komposisi (dengan/tanpa aspek lowongan) tidak crash & terdeteksi berbeda',
  historyMixOk,
  `entri mode lowongan punya ${jobEntry.aspects.length} aspek; aspek baru berdelta null; compositionDiffers bekerja dua arah`,
)

// --- Contoh Fase 2 untuk pemeriksaan baru ---
check(
  'Standar 2026-11-21: contoh tersedia untuk kecocokan-lowongan, linimasa, relevansi-pengalaman, lokasi, proyek',
  ['kecocokan-lowongan', 'linimasa', 'relevansi-pengalaman', 'lokasi', 'proyek'].every(
    (id) => getCheckExample(id) !== null,
  ),
  ['kecocokan-lowongan', 'linimasa', 'relevansi-pengalaman', 'lokasi', 'proyek']
    .map((id) => `${id}: ${getCheckExample(id) ? 'ada' : 'TIDAK ADA'}`)
    .join(' | '),
)

// ---------- Uji pembayaran QRIS manual: kredit AI (2026-11-21) ----------
check('QRIS manual: harga satu Analisis AI', AI_PRICE === 5000, `AI_PRICE = ${AI_PRICE}`)
check(
  'QRIS manual: format Rupiah id-ID',
  formatRupiah(5000) === 'Rp5.000' && formatRupiah(5037) === 'Rp5.037' && formatRupiah(0) === 'Rp0',
  `${formatRupiah(5000)} | ${formatRupiah(5037)}`,
)

const payStore = new MockStorage()
check('QRIS manual: saldo awal 0', getCredits(payStore) === 0, `saldo ${getCredits(payStore)}`)
check(
  'QRIS manual: pakai kredit saat saldo 0 gagal & saldo tetap 0',
  consumeCredit(payStore) === false && getCredits(payStore) === 0,
  `saldo ${getCredits(payStore)}`,
)
check(
  'QRIS manual: tambah kredit 1 → saldo 1, tambah lagi → saldo 2',
  addCredit(payStore) === 1 && addCredit(payStore) === 2 && getCredits(payStore) === 2,
  `saldo ${getCredits(payStore)}`,
)
check(
  'QRIS manual: pakai kredit mengurangi tepat 1',
  consumeCredit(payStore) === true && getCredits(payStore) === 1,
  `saldo ${getCredits(payStore)}`,
)
check(
  'QRIS manual: kunci storage kredit sesuai kontrak',
  payStore.getItem(AI_CREDITS_STORAGE_KEY) === '1',
  `isi storage: ${payStore.getItem(AI_CREDITS_STORAGE_KEY)}`,
)

const corruptStore = new MockStorage()
corruptStore.setItem(AI_CREDITS_STORAGE_KEY, 'bukan-json{{{')
let payCorruptOk = false
try {
  payCorruptOk =
    getCredits(corruptStore) === 0 &&
    consumeCredit(corruptStore) === false &&
    addCredit(corruptStore) === 1
} catch {
  payCorruptOk = false
}
check('QRIS manual: data kredit rusak → 0, tidak crash, bisa pulih', payCorruptOk, 'parsing defensif bekerja')

const negativeStore = new MockStorage()
negativeStore.setItem(AI_CREDITS_STORAGE_KEY, '-5')
check(
  'QRIS manual: saldo negatif tersimpan diperlakukan 0',
  getCredits(negativeStore) === 0 && consumeCredit(negativeStore) === false,
  `saldo terbaca ${getCredits(negativeStore)}`,
)
check(
  'QRIS manual: storage null aman (0 & tidak crash)',
  getCredits(null) === 0 && consumeCredit(null) === false,
  'tanpa localStorage tetap aman',
)

const codeStore = new MockStorage()
const codeMin = getOrCreatePendingCode(codeStore, () => 0)
const codeMaxStore = new MockStorage()
const codeMax = getOrCreatePendingCode(codeMaxStore, () => 0.999999)
check(
  'QRIS manual: kode unik selalu dalam rentang 1–99',
  codeMin === 1 && codeMax === 99 && codeMin >= 1 && codeMax <= 99,
  `rng 0 → ${codeMin}, rng ~1 → ${codeMax}`,
)
check(
  'QRIS manual: kode unik stabil selama belum dikonfirmasi (tersimpan)',
  getOrCreatePendingCode(codeStore, () => 0.5) === codeMin &&
    codeStore.getItem(AI_PENDING_CODE_STORAGE_KEY) === String(codeMin),
  `kode tetap ${codeMin} walau rng berubah`,
)
check(
  'QRIS manual: nominal bayar = harga + kode unik',
  amountForCode(37) === 5037 && amountForCode(codeMin) === AI_PRICE + codeMin,
  `kode 37 → ${formatRupiah(amountForCode(37))}`,
)
clearPendingCode(codeStore)
const codeAfterClear = getOrCreatePendingCode(codeStore, () => 0.5)
check(
  'QRIS manual: setelah dibersihkan, kode baru dibuat dari rng',
  codeAfterClear === 1 + Math.floor(0.5 * 99),
  `kode baru ${codeAfterClear}`,
)

const corruptCodeStore = new MockStorage()
corruptCodeStore.setItem(AI_PENDING_CODE_STORAGE_KEY, 'rusak{{{')
const codeFromCorrupt = getOrCreatePendingCode(corruptCodeStore, () => 0)
check(
  'QRIS manual: kode unik rusak → dibuat ulang, tidak crash',
  codeFromCorrupt === 1,
  `kode ${codeFromCorrupt}`,
)

// ---------- Uji kode token sekali pakai (redeem, 2026-11-21) ----------
check(
  'Token: daftar hash batch 1 berisi 50 hash SHA-256 unik',
  TOKEN_CODE_HASHES.length === 50 &&
    new Set(TOKEN_CODE_HASHES).size === 50 &&
    TOKEN_CODE_HASHES.every((h) => /^[0-9a-f]{64}$/.test(h)),
  `${TOKEN_CODE_HASHES.length} hash`,
)
check(
  'Token: kontak admin berupa string (kosong = UI tanpa tautan)',
  typeof ADMIN_CONTACT_URL === 'string',
  `ADMIN_CONTACT_URL = "${ADMIN_CONTACT_URL}"`,
)
check(
  'Token: tautan WhatsApp admin = wa.me pemilik + teks awal berisi nominal tepat berkode unik',
  ADMIN_CONTACT_URL === 'https://wa.me/62895613048006' &&
    adminContactHref(37).startsWith(`${ADMIN_CONTACT_URL}?text=`) &&
    decodeURIComponent(adminContactHref(37).split('?text=')[1]).includes(
      `sebesar ${formatRupiah(amountForCode(37))}`,
    ) &&
    decodeURIComponent(adminContactHref(37).split('?text=')[1]).includes('kode token'),
  `href kode 37 → ${adminContactHref(37).slice(0, 80)}…`,
)
check(
  'Token: tautan WhatsApp tanpa kode unik → teks umum tanpa nominal',
  decodeURIComponent(adminContactHref().split('?text=')[1]).includes('kode token') &&
    !decodeURIComponent(adminContactHref().split('?text=')[1]).includes('sebesar'),
  'teks umum dipakai bila nominal belum tersedia',
)

// Kode asli batch #1 dibaca dari daftar pemilik di LUAR repo
// (~/workspace/token-ai-codes-batch1.txt) — tidak pernah masuk repo.
const batchFilePath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../token-ai-codes-batch1.txt',
)
const batchText = readFileSync(batchFilePath, 'utf8')
const batchCode1 = batchText.match(/CVAI-[A-Z2-9]{6}/)?.[0] ?? ''
const batchCode1Hash = createHash('sha256').update(batchCode1, 'utf8').digest('hex')
check(
  'Token: kode batch #1 tervalidasi (hash SHA-256-nya ada di daftar situs)',
  batchCode1 !== '' && TOKEN_CODE_HASHES.includes(batchCode1Hash),
  `kode #1 ${batchCode1} → hash ${batchCode1Hash.slice(0, 12)}…`,
)
check(
  'Token: normalisasi input = trim + uppercase',
  normalizeTokenCode(`  ${batchCode1.toLowerCase()} `) === batchCode1 &&
    normalizeTokenCode('') === '',
  'huruf kecil & spasi tepi diterima',
)

// ---------- Uji penukaran sisi klien via server (cutover 2026-11-29) ----------
// Klien tidak lagi memvalidasi kode sendiri (daftar hash keluar dari
// bundle): ia POST ke /api/redeem-token dan memetakan jawaban server
// ke hasil + saldo. Fetch tiruan meniru jawaban endpoint; logika
// server sungguhan diuji pada blok endpoint sesudah ini.
function mockRedeemFetch(status: number, body: unknown, capture?: { url?: string; body?: string }): RedeemFetchFn {
  return async (url, init) => {
    if (capture) {
      capture.url = url
      capture.body = init.body
    }
    return { status, json: async () => body }
  }
}
const clientStore = new MockStorage()
const redeemCapture: { url?: string; body?: string } = {}
const cliOk = await redeemTokenCode(` ${batchCode1.toLowerCase()} `, {
  storage: clientStore,
  fetchFn: mockRedeemFetch(200, { ok: true }, redeemCapture),
})
check(
  'Token klien: jawaban server 200 ok → token bertambah tepat 1; permintaan POST berisi kode ternormalisasi + lang',
  cliOk.ok === true &&
    cliOk.balance === 1 &&
    getCredits(clientStore) === 1 &&
    redeemCapture.url === '/api/redeem-token' &&
    (redeemCapture.body ?? '').includes(batchCode1) &&
    (redeemCapture.body ?? '').includes('"lang":"id"'),
  `hasil ${JSON.stringify(cliOk)}, body ${redeemCapture.body}`,
)
// Kode untuk skenario-skenario pemetaan jawaban server di bawah ini
// sengaja BUKAN batchCode1: kode itu baru saja berhasil ditukar pada
// clientStore yang sama, jadi penanda lokal "sudah ditukar di
// perangkat ini" (sapuan bug 2026-11-29) akan menjawabnya secara
// lokal sebelum fetch tiruan dipanggil — perilaku baru itu diuji
// tersendiri di blok sapuan bug.
const cliUsed = await redeemTokenCode('CVAI-USED01', {
  storage: clientStore,
  fetchFn: mockRedeemFetch(409, { ok: false, code: 'used', error: 'PESAN-SERVER-USED' }),
})
check(
  'Token klien: 409 used → gagal berkode used dengan pesan server apa adanya, saldo tetap',
  cliUsed.ok === false &&
    cliUsed.code === 'used' &&
    cliUsed.message === 'PESAN-SERVER-USED' &&
    getCredits(clientStore) === 1,
  `hasil ${JSON.stringify(cliUsed)}`,
)
const cliInvalid = await redeemTokenCode('CVAI-ZZZZZZ', {
  storage: clientStore,
  fetchFn: mockRedeemFetch(400, { ok: false, code: 'invalid', error: 'PESAN-SERVER-INVALID' }),
})
const cliRate = await redeemTokenCode('CVAI-ZZZZZZ', {
  storage: clientStore,
  fetchFn: mockRedeemFetch(429, { ok: false, code: 'rate_limited' }),
})
check(
  'Token klien: 400 invalid → kode invalid + pesan server; 429 tanpa pesan → katalog klien dwibahasa',
  cliInvalid.ok === false &&
    cliInvalid.code === 'invalid' &&
    cliInvalid.message === 'PESAN-SERVER-INVALID' &&
    cliRate.ok === false &&
    cliRate.code === 'rate_limited' &&
    cliRate.message.includes('Terlalu banyak percobaan') &&
    getCredits(clientStore) === 1,
  `invalid ${JSON.stringify(cliInvalid)}, rate ${JSON.stringify(cliRate)}`,
)
const cliUnavailable = await redeemTokenCode('CVAI-DOWN01', {
  storage: clientStore,
  fetchFn: mockRedeemFetch(503, { ok: false, code: 'unavailable' }),
})
const cliNetworkDown = await redeemTokenCode('CVAI-DOWN01', {
  storage: clientStore,
  fetchFn: async () => {
    throw new Error('jaringan putus')
  },
})
check(
  'Token klien: 503 unavailable & jaringan putus → kode unavailable (pesan "kode tidak hangus"), saldo tetap, TANPA fallback lokal',
  cliUnavailable.ok === false &&
    cliUnavailable.code === 'unavailable' &&
    cliUnavailable.message.includes('tidak hangus') &&
    cliNetworkDown.ok === false &&
    cliNetworkDown.code === 'unavailable' &&
    getCredits(clientStore) === 1,
  `unavailable ${JSON.stringify(cliUnavailable)}, jaringan ${JSON.stringify(cliNetworkDown)}`,
)
// not_configured = endpoint hidup tetapi store belum terhubung. Kode
// yang dipakai di sini SAH menurut daftar lama — di alur lokal lama ia
// akan berhasil; di alur baru ia TIDAK boleh menambah saldo, karena
// daftar hash memang sudah tidak ada di klien sama sekali. (Kode
// batch #2, bukan #1: #1 sudah tertandai lokal sebagai tertukar pada
// clientStore yang sama — lihat catatan di atas.)
const batchCode2 = (batchText.match(/CVAI-[A-Z2-9]{6}/g) ?? [])[1] ?? ''
const cliNotConfigured = await redeemTokenCode(batchCode2, {
  storage: clientStore,
  fetchFn: mockRedeemFetch(503, { ok: false, code: 'not_configured', error: 'PESAN-BELUM-AKTIF' }),
})
check(
  'Token klien: 503 not_configured → gagal berkode not_configured dengan pesan server; kode sah pun tidak menukar secara lokal',
  cliNotConfigured.ok === false &&
    cliNotConfigured.code === 'not_configured' &&
    cliNotConfigured.message === 'PESAN-BELUM-AKTIF' &&
    getCredits(clientStore) === 1,
  `hasil ${JSON.stringify(cliNotConfigured)}`,
)
const cliInvalidEn = await redeemTokenCode('CVAI-ZZZZZZ', {
  storage: clientStore,
  lang: 'en',
  fetchFn: mockRedeemFetch(400, { ok: false, code: 'invalid' }),
})
check(
  'Token klien: lang en → pesan katalog klien berbahasa Inggris bila server tidak mengirim teks',
  cliInvalidEn.ok === false &&
    cliInvalidEn.code === 'invalid' &&
    cliInvalidEn.message.includes('not recognized'),
  `pesan "${cliInvalidEn.ok === false ? cliInvalidEn.message.slice(0, 50) : ''}…"`,
)

// ---------- Uji validasi token di server (endpoint redeem, 2026-11-29) ----------
// Keputusan pengguna: penukaran kode diputus server (POST
// /api/redeem-token) dengan catatan terpakai pusat, menggantikan
// batas per perangkat di atas. Uji di sini memakai store memori +
// daftar induk yang sama (dibaca dari luar repo); store Upstash
// sungguhan diuji lewat fetch tiruan.
const batchCodesOrdered = [...batchText.matchAll(/^\s*(\d+)\.\s+(CVAI-[A-Z2-9]{6})\s*$/gm)]
  .map((m) => ({ n: Number(m[1]), code: m[2] }))
  .sort((a, b) => a.n - b.n)
  .map((e) => e.code)
const batchCode15 = batchCodesOrdered[14] ?? ''
const batchCode16 = batchCodesOrdered[15] ?? ''
check(
  'Token server: daftar induk terbaca 50 kode terurut; #15/#16 tersedia untuk uji',
  batchCodesOrdered.length === 50 && batchCode15 !== '' && batchCode16 !== '' && batchCode15 !== batchCode16,
  `${batchCodesOrdered.length} kode`,
)
check(
  'Token server: awalan terpakai = 14 kode pertama; hash #1 di dalamnya, #15 di luarnya',
  PRE_USED_CODE_COUNT === 14 &&
    TOKEN_CODE_HASHES.slice(0, PRE_USED_CODE_COUNT).includes(batchCode1Hash) &&
    !TOKEN_CODE_HASHES.slice(0, PRE_USED_CODE_COUNT).includes(sha256HexServer(batchCode15)),
  'nomor 1–14 tertolak sebagai terpakai sejak hari pertama',
)
check(
  'Token server: normalisasi & hash server identik dengan sisi klien',
  normalizeTokenCodeServer(`  ${batchCode15.toLowerCase()} `) === batchCode15 &&
    sha256HexServer(batchCode15) === createHash('sha256').update(batchCode15, 'utf8').digest('hex'),
  'trim + uppercase + SHA-256 hex',
)

const serverStore = new MemoryRedeemStore()
const srvUsed1 = await redeemTokenOnServer(batchCode1, '10.0.0.1', { store: serverStore })
check(
  'Token server: kode #1 (sudah dibagikan sebelum server ada) → used, tanpa menyentuh store',
  srvUsed1.outcome === 'used' && serverStore.claimedHashes().length === 0,
  `hasil ${srvUsed1.outcome}`,
)
const srvOk15 = await redeemTokenOnServer(` ${batchCode15.toLowerCase()} `, '10.0.0.2', { store: serverStore })
const srvAgain15 = await redeemTokenOnServer(batchCode15, '10.0.0.3', { store: serverStore })
check(
  'Token server: kode #15 sah → ok; penukaran ulang dari IP/perangkat lain → used (satu kali pakai global)',
  srvOk15.outcome === 'ok' && srvAgain15.outcome === 'used' &&
    serverStore.claimedHashes().includes(sha256HexServer(batchCode15)),
  `pertama ${srvOk15.outcome}, kedua ${srvAgain15.outcome}`,
)
const srvOk16 = await redeemTokenOnServer(batchCode16, '10.0.0.2', { store: serverStore })
const srvInvalid = await redeemTokenOnServer('CVAI-ZZZZZZ', '10.0.0.2', { store: serverStore })
const srvGarbage = await redeemTokenOnServer('bukan-kode-sama-sekali', '10.0.0.2', { store: serverStore })
check(
  'Token server: kode #16 independen → ok; kode tak dikenal / bukan kode → invalid',
  srvOk16.outcome === 'ok' && srvInvalid.outcome === 'invalid' && srvGarbage.outcome === 'invalid',
  `#16 ${srvOk16.outcome}, asing ${srvInvalid.outcome}, sampah ${srvGarbage.outcome}`,
)

// Batas percobaan per IP: jatah habis oleh percobaan apa pun (termasuk
// kode salah bentuk), IP lain tidak ikut terbakar.
const rlStore = new MemoryRedeemStore()
let rlLast = ''
for (let i = 0; i < REDEEM_RATE_LIMIT_MAX; i++) {
  rlLast = (await redeemTokenOnServer('CVAI-ZZZZZZ', '192.0.2.9', { store: rlStore })).outcome
}
const rlOver = await redeemTokenOnServer('CVAI-ZZZZZZ', '192.0.2.9', { store: rlStore })
const rlOtherIp = await redeemTokenOnServer('CVAI-ZZZZZZ', '192.0.2.10', { store: rlStore })
check(
  'Token server: percobaan ke-(maks+1) dari satu IP → rate_limited; IP lain tetap dilayani',
  rlLast === 'invalid' && rlOver.outcome === 'rate_limited' && rlOtherIp.outcome === 'invalid',
  `maks ${REDEEM_RATE_LIMIT_MAX}/10 mnt`,
)

// Konfigurasi store dari env: tanpa env → null (endpoint 503); kedua
// pasang nama integrasi Upstash diterima.
check(
  'Token server: tokenStoreFromEnv — kosong → null; KV_* dan UPSTASH_* → store Upstash',
  tokenStoreFromEnv({}) === null &&
    tokenStoreFromEnv({ KV_REST_API_URL: 'https://contoh.upstash.io', KV_REST_API_TOKEN: 'tok' }) instanceof UpstashRedeemStore &&
    tokenStoreFromEnv({ UPSTASH_REDIS_REST_URL: 'https://contoh.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' }) instanceof UpstashRedeemStore &&
    tokenStoreFromEnv({ KV_REST_API_URL: 'https://contoh.upstash.io' }) === null,
  'pasangan URL+token wajib lengkap',
)

// Store Upstash lewat fetch tiruan: SET NX atomik + pemulihan GET bila
// jawaban SET hilang setelah perintah tercatat.
function fakeUpstashFetch(state: Map<string, string>, opts: { loseFirstSetReply?: boolean } = {}) {
  let setCalls = 0
  return async (_url: unknown, init: { body?: unknown }) => {
    const cmd = JSON.parse(String(init?.body ?? '[]')) as string[]
    const respond = (result: unknown) => ({
      ok: true,
      status: 200,
      json: async () => ({ result }),
    })
    if (cmd[0] === 'SET') {
      setCalls += 1
      const [, key, value] = cmd
      if (state.has(key)) return respond(null)
      state.set(key, value)
      if (opts.loseFirstSetReply && setCalls === 1) throw new Error('jawaban hilang')
      return respond('OK')
    }
    if (cmd[0] === 'GET') return respond(state.get(cmd[1]) ?? null)
    if (cmd[0] === 'INCR') {
      const next = Number(state.get(cmd[1]) ?? 0) + 1
      state.set(cmd[1], String(next))
      return respond(next)
    }
    return respond(1) // EXPIRE
  }
}
const upState = new Map<string, string>()
const upStore = new UpstashRedeemStore('https://contoh.upstash.io', 'tok', fakeUpstashFetch(upState) as typeof fetch)
const upClaim1 = await upStore.claim('hashuji', 'attempt-1')
const upClaim2 = await upStore.claim('hashuji', 'attempt-2')
const upState2 = new Map<string, string>()
const upStore2 = new UpstashRedeemStore('https://contoh.upstash.io', 'tok', fakeUpstashFetch(upState2, { loseFirstSetReply: true }) as typeof fetch)
const upRecovered = await upStore2.claim('hashuji2', 'attempt-x')
check(
  'Token server: klaim Upstash atomik (pertama claimed, kedua already) + pemulihan jawaban SET yang hilang',
  upClaim1 === 'claimed' && upClaim2 === 'already' && upRecovered === 'claimed',
  `klaim ${upClaim1}/${upClaim2}, pulih ${upRecovered}`,
)

// Handler tanpa store terkonfigurasi → 503 not_configured (fitur belum
// aktif, tidak menukar apa pun); metode selain POST → 405.
function fakeRedeemRes() {
  const r = {
    statusCode: 0,
    body: null as unknown,
    status(c: number) {
      r.statusCode = c
      return r
    },
    json(d: unknown) {
      r.body = d
    },
    setHeader() {},
  }
  return r
}
const savedEnv: Record<string, string | undefined> = {}
for (const k of ['KV_REST_API_URL', 'KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) {
  savedEnv[k] = process.env[k]
  delete process.env[k]
}
try {
  const res503 = fakeRedeemRes()
  await redeemHandler(
    { method: 'POST', headers: {}, body: { code: batchCode15 } },
    res503 as never,
  )
  const res405 = fakeRedeemRes()
  await redeemHandler({ method: 'GET', headers: {}, body: {} }, res405 as never)
  check(
    'Token server: handler tanpa env store → 503 not_configured (dormant aman); GET → 405',
    res503.statusCode === 503 &&
      (res503.body as { code?: string }).code === 'not_configured' &&
      res405.statusCode === 405,
    `POST ${res503.statusCode}, GET ${res405.statusCode}`,
  )
} finally {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
}
check(
  "Token server: endpoint mengimpor daftar hash dengan ekstensi .js (aturan serverless)",
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../api/redeem-token.ts'), 'utf8').includes(
    "from '../src/lib/tokenCodes.js'",
  ),
  'rantai impor serverless bersih',
)

// ---------- Uji laporan unduhan (PDF langsung, jsPDF) ----------
const REPORT_DATE = new Date(2026, 10, 21, 21, 47)
const reportBase = buildReportText(analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA }), {
  targetRole: 'Data Analyst',
  date: REPORT_DATE,
})
check(
  'Laporan: kepala memuat tanggal, posisi target, skor & label',
  reportBase.startsWith('HASIL SCREENING CV') &&
    reportBase.includes(`Tanggal analisis: ${formatReportDate(REPORT_DATE)}`) &&
    reportBase.includes('Posisi target: Data Analyst') &&
    reportBase.includes(`/100 — `) &&
    reportBase.includes('Total kata:'),
  'kepala laporan lengkap',
)
check(
  'Laporan: memuat skor per aspek, kekuatan & prioritas perbaikan',
  reportBase.includes('SKOR PER ASPEK:') &&
    reportBase.includes('- Kontak:') &&
    reportBase.includes('- Pengalaman:') &&
    reportBase.includes('KEKUATAN:') &&
    reportBase.includes('PRIORITAS PERBAIKAN:') &&
    reportBase.includes('KECOCOKAN KATA KUNCI LOWONGAN:'),
  'bagian inti laporan lengkap termasuk kata kunci lowongan',
)
check(
  'Laporan: tanpa hasil AI tidak ada bagian Analisis AI',
  !reportBase.includes('ANALISIS AI:'),
  'bagian AI hanya muncul bila hasil AI ada',
)
const FAKE_AI: AiAnalysis = {
  ringkasan: 'CV cukup kuat untuk posisi data analyst pemula.',
  penilaianPosisi:
    'Kecocokan kuat untuk Data Analyst: bukti SQL dan dashboard sudah ada; celah paling kritisnya sertifikasi yang belum dicantumkan.',
  saranPenulisanUlang: [
    {
      asli: 'Membuat laporan penjualan',
      saran: 'Menyusun laporan penjualan mingguan untuk 3 cabang dengan Excel',
      alasan: 'Tambahkan frekuensi dan alat yang dipakai.',
    },
  ],
  kekurangan: ['Belum ada sertifikasi pendukung.'],
  saranRingkasan: 'Data analyst pemula yang terbiasa mengolah data penjualan.',
  perbaikanLengkap: [
    {
      idPemeriksaan: 'hasil-terukur',
      judul: 'Hasil terukur',
      sebelum: 'Membuat laporan penjualan',
      sesudah: 'Menyusun laporan penjualan mingguan untuk [jumlah] cabang dengan Microsoft Excel',
      catatan: 'Isi [jumlah] dengan angka aslimu.',
    },
    {
      idPemeriksaan: 'linkedin',
      judul: 'LinkedIn',
      sebelum: '',
      sesudah: 'linkedin.com/in/[nama-kamu] — cantumkan di bawah nama, sejajar email & nomor HP',
      catatan: 'Buat/aktifkan profil LinkedIn lalu salin tautannya persis seperti format ini.',
    },
  ],
}
const reportAi = buildReportText(analyzeCv(SAMPLE_CV), { ai: FAKE_AI, date: REPORT_DATE })
check(
  'Laporan: bagian AI lengkap bila hasil AI ada',
  reportAi.includes('ANALISIS AI:') &&
    reportAi.includes('Ringkasan: CV cukup kuat untuk posisi data analyst pemula.') &&
    reportAi.includes('Asli: Membuat laporan penjualan') &&
    reportAi.includes('Saran: Menyusun laporan penjualan mingguan') &&
    reportAi.includes('- Belum ada sertifikasi pendukung.') &&
    reportAi.includes('Contoh Ringkasan Profil: Data analyst pemula'),
  'ringkasan, saran penulisan ulang, kekurangan & contoh ringkasan tercantum',
)
check(
  'Laporan: Penilaian Posisi tercantum bila terisi, absen bila kosong',
  reportAi.includes('Penilaian Posisi: Kecocokan kuat untuk Data Analyst') &&
    !buildReportText(analyzeCv(SAMPLE_CV), {
      ai: { ...FAKE_AI, penilaianPosisi: '' },
      date: REPORT_DATE,
    }).includes('Penilaian Posisi:'),
  'bidang opsional penilaianPosisi masuk laporan (dan PDF) hanya bila model mengisinya',
)
check(
  'Laporan: bagian Perbaikan Lengkap dari AI tercantum bila ada isinya',
  reportAi.includes('PERBAIKAN LENGKAP DARI AI:') &&
    reportAi.includes('1. Hasil terukur') &&
    reportAi.includes('Sebelum: Membuat laporan penjualan') &&
    reportAi.includes('Sesudah: Menyusun laporan penjualan mingguan untuk [jumlah] cabang') &&
    reportAi.includes('Catatan: Isi [jumlah] dengan angka aslimu.') &&
    reportAi.includes('2. LinkedIn') &&
    reportAi.includes('Sesudah: linkedin.com/in/[nama-kamu]'),
  'judul, sebelum, sesudah & catatan tiap item perbaikan masuk laporan (item ketiadaan tanpa baris Sebelum)',
)

// ---------- Uji Perbaikan Lengkap AI (2026-11-24) ----------
// Keputusan pengguna: TIDAK ada teaser AI gratis; sebagai gantinya AI
// berbayar wajib memperbaiki SEMUA pemeriksaan standar yang gagal.
// Frontend mengirim konteks pemeriksa yang gagal; backend memvalidasinya
// dan memasukkannya ke prompt; parser menerima bagian skema baru.
const parsedFullFix = parseAiJson(
  JSON.stringify({
    ringkasan: 'CV menengah dengan beberapa kekurangan struktural.',
    saranPenulisanUlang: [],
    kekurangan: ['Belum ada hasil terukur.'],
    saranRingkasan: 'Lulusan baru administrasi.',
    perbaikanLengkap: [
      {
        idPemeriksaan: 'hasil-terukur',
        judul: 'Hasil terukur',
        sebelum: 'Membantu mengelola arsip dokumen perusahaan setiap hari.',
        sesudah: 'Mengelola arsip [jumlah] dokumen perusahaan setiap hari dengan sistem pengindeksan rapi.',
        catatan: 'Isi [jumlah] dengan angka aslimu.',
      },
      {
        idPemeriksaan: 'linkedin',
        judul: 'LinkedIn',
        sebelum: '',
        sesudah: 'linkedin.com/in/[nama-kamu]',
        catatan: 'Aktifkan profil LinkedIn lalu cantumkan tautannya.',
      },
      { idPemeriksaan: 'tanpa-sesudah', judul: 'Item rusak', sebelum: 'x', sesudah: '  ', catatan: '' },
      'bukan objek',
    ],
  }),
)
check(
  'AI lengkap: parser menerima bagian perbaikanLengkap & membuang item tanpa sesudah',
  parsedFullFix !== null &&
    parsedFullFix.perbaikanLengkap.length === 2 &&
    parsedFullFix.perbaikanLengkap[0].idPemeriksaan === 'hasil-terukur' &&
    parsedFullFix.perbaikanLengkap[0].sesudah.includes('[jumlah] dokumen') &&
    parsedFullFix.perbaikanLengkap[1].sebelum === '',
  `terparse ${parsedFullFix?.perbaikanLengkap.length ?? 'null'} item valid dari 4 mentah`,
)
const parsedOldSchema = parseAiJson(
  JSON.stringify({
    ringkasan: 'Jawaban skema lama.',
    saranPenulisanUlang: [{ asli: 'a', saran: 'b', alasan: 'c' }],
    kekurangan: [],
    saranRingkasan: 'Ringkasan lama.',
  }),
)
check(
  'AI lengkap: skema lama tanpa perbaikanLengkap tetap terparse (array kosong)',
  parsedOldSchema !== null &&
    parsedOldSchema.perbaikanLengkap.length === 0 &&
    parsedOldSchema.saranPenulisanUlang.length === 1,
  'kompatibilitas mundur parser terjaga',
)
const sanitizedChecks = parseFailedChecks([
  { id: 'hasil-terukur', judul: 'Hasil terukur', pesan: 'Belum ada angka.', kutipan: 'Membantu arsip.' },
  { id: '', judul: 'Tanpa id' },
  { judul: 'Tanpa id juga' },
  'bukan objek',
  { id: 'linkedin', judul: 'LinkedIn' },
])
check(
  'AI lengkap: parseFailedChecks membuang item tak valid & menoleransi field hilang',
  sanitizedChecks.length === 2 &&
    sanitizedChecks[0].kutipan === 'Membantu arsip.' &&
    sanitizedChecks[1].id === 'linkedin' &&
    sanitizedChecks[1].pesan === '' &&
    parseFailedChecks('bukan array').length === 0 &&
    parseFailedChecks(undefined).length === 0,
  `${sanitizedChecks.length} item valid dari 5 mentah`,
)
const mediumPersonal = buildPersonalExamples(medium, MEDIUM_CV, '')
const fixContext = buildAiFixContext(medium, mediumPersonal)
const failedCheckIds = new Set<string>()
for (const aspect of medium.aspects) {
  for (const c of aspect.checks) if (c.status !== 'baik') failedCheckIds.add(c.id)
}
check(
  'AI lengkap: konteks frontend memuat SEMUA pemeriksaan gagal, prioritas lebih dulu',
  fixContext.length === failedCheckIds.size &&
    fixContext.every((c) => failedCheckIds.has(c.id)) &&
    medium.priorities.every((p, i) => fixContext[i]?.id === p.id) &&
    fixContext.every((c) => c.judul.length > 0 && c.pesan.length > 0),
  `${fixContext.length} konteks terkirim untuk ${failedCheckIds.size} pemeriksaan gagal; urutan awal = prioritas`,
)
check(
  'AI lengkap: kutipan konteks berasal dari contoh personal CV pengguna sendiri',
  fixContext.some((c) => c.kutipan.length > 0) &&
    fixContext
      .filter((c) => c.kutipan.length > 0)
      .every((c) => mediumPersonal[c.id]?.kutipanAsli === c.kutipan),
  'kutipan terisi hanya dari lapisan contoh personal, tidak dikarang di ai.ts',
)

check(
  'Laporan: nama berkas unduhan berpola laporan-cv-<tanggal>.pdf',
  reportFileName(REPORT_DATE) === 'laporan-cv-2026-11-21.pdf' &&
    reportFileName(new Date(2026, 0, 5)) === 'laporan-cv-2026-01-05.pdf',
  reportFileName(REPORT_DATE),
)
const pdfBytes = buildReportPdfBytes(analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA }), {
  ai: FAKE_AI,
  targetRole: 'Data Analyst',
  date: REPORT_DATE,
})
check(
  'Laporan PDF: berkas sungguhan berawalan %PDF dan berukuran wajar',
  new TextDecoder().decode(pdfBytes.slice(0, 4)) === '%PDF' &&
    pdfBytes.length > 2000 &&
    pdfBytes.length < 500_000,
  `${pdfBytes.length} byte`,
)
const pdfFile = buildReportPdf(analyzeCv(SAMPLE_CV), { date: REPORT_DATE })
check(
  'Laporan PDF: Blob bertipe application/pdf + nama berkas .pdf',
  pdfFile.blob.type === 'application/pdf' &&
    pdfFile.fileName === 'laporan-cv-2026-11-21.pdf',
  `${pdfFile.blob.type}, ${pdfFile.fileName}`,
)
const appCssText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/App.css'),
  'utf8',
)
check(
  'Laporan: mode cetak sudah dihapus dari App.css (keputusan 2026-11-21)',
  !appCssText.includes('@media print') && !appCssText.includes('.print-report'),
  'tidak ada lagi stylesheet cetak / bagian laporan cetak',
)
const appTsxText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/App.tsx'),
  'utf8',
)
const aiTsText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/ai.ts'),
  'utf8',
)
check(
  'Laporan: baris tombol kartu hasil dihapus (Salin/.txt/print hilang)',
  !appTsxText.includes('Salin Laporan') &&
    !appTsxText.includes('Unduh .txt') &&
    !appTsxText.includes('window.print()') &&
    !appTsxText.includes('print-report') &&
    !appTsxText.includes('handlePrintReport'),
  'tidak ada lagi tombol salin, unduh .txt, atau handler cetak di App.tsx',
)
check(
  'Tampilan hasil: bagian Kekuatan memakai baris ringkas StrengthRow (keputusan 2026-11-29)',
  appTsxText.includes('function StrengthRow') &&
    appTsxText.includes('result.strengths.map((c) => <StrengthRow') &&
    !appTsxText.includes('result.strengths.map((c) => <CheckRow'),
  'daftar Kekuatan tidak lagi dirender sebagai kartu penuh CheckRow',
)
check(
  'Tampilan hasil: detail Kekuatan tersembunyi sampai baris dibuka, teks detail tetap check.message',
  appTsxText.includes('className="strength-toggle"') &&
    appTsxText.includes('aria-expanded={open}') &&
    appTsxText.includes('{open && (') &&
    appTsxText.includes('className="strength-detail" id={detailId}>{check.message}</p>'),
  'baris Kekuatan adalah tombol aria-expanded; kalimat detail yang sama dirender hanya saat terbuka',
)
check(
  'Tampilan hasil: baris ringkas Kekuatan punya target sentuh >= 44px di App.css',
  appCssText.includes('.strength-toggle') &&
    appCssText.includes('min-height: 44px'),
  'gaya .strength-toggle menjaga target sentuh minimum 44px',
)
check(
  'Tampilan hasil: bagian Prioritas Perbaikan memakai baris ringkas yang bisa dibuka (keputusan 2026-11-29)',
  appTsxText.includes('className="priority-toggle"') &&
    appTsxText.includes('aria-expanded={rowOpen}') &&
    appTsxText.includes('aria-controls={detailId}') &&
    appTsxText.includes('`priority-detail-${check.id}`') &&
    appTsxText.includes('className="priority-num"'),
  'baris Prioritas adalah tombol aria-expanded dengan nomor urut, judul, meta poin, dan aria-controls ke detailnya',
)
check(
  'Tampilan hasil: isi Prioritas (pesan + contoh) hanya dirender saat baris dibuka, isi tidak berubah',
  appTsxText.includes('{rowOpen && (') &&
    appTsxText.includes('className="priority-detail" id={detailId}') &&
    appTsxText.includes('<p>{check.message}</p>') &&
    appTsxText.includes('className="example-toggle"') &&
    appTsxText.includes('example-box example-box-personal'),
  'pesan pemeriksaan dan blok contoh (personal & generik) tetap sama persis, hanya visibilitasnya yang berubah',
)
check(
  'Tampilan hasil: baris ringkas Prioritas punya target sentuh >= 44px di App.css',
  /\.priority-toggle\s*\{[^}]*min-height: 44px/.test(appCssText),
  'gaya .priority-toggle menjaga target sentuh minimum 44px',
)
check(
  'Tampilan hasil: kartu Template, Kata Kunci, dan Riwayat memakai CollapsibleCard yang bisa dilipat (keputusan 2026-11-29)',
  appTsxText.includes('function CollapsibleCard') &&
    appTsxText.includes('<CollapsibleCard id="template" iconD={I.book} title={t.templateCardTitle}>') &&
    appTsxText.includes('<CollapsibleCard id="keywords" iconD={I.target} title={t.keywordsTitle}>') &&
    appTsxText.includes('<CollapsibleCard id="history" className="history-card" iconD={I.clock} title={t.historyTitle}>') &&
    !appTsxText.includes('<h3><Icon d={I.book} size={18} /> {t.templateCardTitle}</h3>') &&
    !appTsxText.includes('<h3><Icon d={I.target} size={18} /> {t.keywordsTitle}</h3>') &&
    !appTsxText.includes('<h3><Icon d={I.clock} size={18} /> {t.historyTitle}</h3>'),
  'ketiga kartu panjang dirender lewat CollapsibleCard, bukan lagi kartu statis berjudul h3 polos',
)
check(
  'Tampilan hasil: judul kartu lipat adalah tombol aria-expanded dan isinya hanya dirender saat terbuka',
  appTsxText.includes('className="fold-toggle"') &&
    appTsxText.includes('aria-expanded={open}') &&
    appTsxText.includes('aria-controls={bodyId}') &&
    appTsxText.includes('`fold-body-${id}`') &&
    appTsxText.includes('className="fold-body" id={bodyId}'),
  'CollapsibleCard: tombol judul membawa aria-expanded + aria-controls ke fold-body; isi dibungkus kondisional {open && ...}',
)
check(
  'Tampilan hasil: keadaan awal kartu lipat mengikuti breakpoint satu kolom 960px lewat matchMedia',
  appTsxText.includes("const FOLD_CARD_MQ = '(max-width: 960px)'") &&
    appTsxText.includes('window.matchMedia(FOLD_CARD_MQ).matches') &&
    appCssText.includes('@media (max-width: 960px)'),
  'state awal CollapsibleCard tertutup hanya bila matchMedia (max-width: 960px) cocok — breakpoint yang sama dengan .layout satu kolom di App.css',
)
check(
  'Tampilan hasil: tombol lipat kartu punya target sentuh >= 44px di App.css',
  /\.fold-toggle\s*\{[^}]*min-height: 44px/.test(appCssText),
  'gaya .fold-toggle menjaga target sentuh minimum 44px',
)
check(
  'Tampilan hasil: isi kartu lipat tidak berubah (daftar skill, riwayat, hapus riwayat tetap sama)',
  appTsxText.includes('className="skill-list"') &&
    appTsxText.includes('className="history-list"') &&
    appTsxText.includes('onClick={handleClearHistory}') &&
    appTsxText.includes('className="chips-group"'),
  'seluruh isi ketiga kartu — termasuk tombol Hapus Riwayat di dalam kartu riwayat — tetap dirender seperti sebelumnya, hanya visibilitasnya yang diatur CollapsibleCard',
)
check(
  'Laporan: satu tombol Unduh Laporan (PDF) di kartu AI, unduh langsung',
  appTsxText.includes('Unduh Laporan (PDF)') &&
    appTsxText.includes('ai-report-actions') &&
    appTsxText.includes('onClick={handleDownloadPdf}') &&
    appTsxText.includes("await import('./lib/pdf')"),
  'tombol PDF di kartu AI memakai handler unduh PDF langsung (jsPDF)',
)
check(
  'Laporan: tombol unduh hanya muncul setelah Analisis AI selesai',
  appTsxText.includes('Tombol unduh laporan akan muncul setelah Analisis AI selesai.') &&
    /aiResult \? \([\s\S]{0,700}Unduh Laporan \(PDF\)/.test(appTsxText),
  'blok .ai-report-actions dirender kondisional pada aiResult; sebelum itu tampil petunjuk pengganti',
)
// Regresi 2026-11-26: pengguna melaporkan klik "Unduh Laporan (PDF)"
// tidak bereaksi sama sekali. Akarnya terbukti: tab pengguna masih
// menjalankan build lama saat deployment baru mendarat, chunk PDF
// hash lama berstatus 404 di domain live, impor dinamis di handler
// lama (tanpa try/catch) menolak janji tanpa jejak UI. Jalur data PDF
// sendiri sehat (uji Blob di bawah), jadi yang dijaga di sini adalah
// ketahanan handler: galat TIDAK boleh diam lagi + pra-muat chunk.
const downloadHandlerSrc = appTsxText.slice(
  appTsxText.indexOf('async function handleDownloadPdf'),
  appTsxText.indexOf('async function handleDownloadPdf') + 1800,
)
check(
  'Laporan: kegagalan unduh PDF tidak diam — try/catch + pesan galat terlihat (regresi 2026-11-26)',
  downloadHandlerSrc.includes('try {') &&
    downloadHandlerSrc.includes('catch') &&
    downloadHandlerSrc.includes('setDownloadError(') &&
    appTsxText.includes('downloadError &&') &&
    appTsxText.includes('Berkas PDF gagal dibuat.'),
  'handler unduh membungkus impor + pembuatan PDF dalam try/catch dan merender pesan galat di kartu AI',
)
check(
  'Laporan: modul PDF dipra-muat saat hasil AI tampil (cegah chunk basi 404)',
  appTsxText.includes('pdfLibRef') &&
    /useEffect\(\(\) => \{\s*if \(!aiResult\) return/.test(appTsxText) &&
    appTsxText.includes('loadPdfLib().catch(() => {})'),
  'efek pra-muat mengimpor lib/pdf segera setelah aiResult ada, selagi deployment tab masih aktif',
)
check(
  'Placeholder hasil: tanpa skor ilustrasi — ringkas berisi daftar isi hasil (keputusan pengguna 2026-11-26)',
  !appTsxText.includes('Contoh hasil — ilustrasi') &&
    !appTsxText.includes('Seperti ini tampilan hasilmu nanti') &&
    !appTsxText.includes('score={78}') &&
    !appTsxText.includes('empty-flex') &&
    appTsxText.includes('Hasil analisismu akan muncul di sini') &&
    appTsxText.includes('empty-list') &&
    appTsxText.includes('Cek kata kunci lowongan (bila deskripsi lowongan diisi)') &&
    !appCssText.includes('.empty-flex') &&
    /\.empty-card \{\s*display: none;/.test(appCssText),
  'placeholder lama (cincin 78/100 + label ilustrasi) hilang; placeholder baru tanpa angka, tersembunyi di lebar bertumpuk',
)
check(
  'Panel AI: penalaran mentah TIDAK ditampilkan — tahapan loading + satu pil status (keputusan pengguna 2026-11-26, membalikkan pilihan 2026-11-18)',
  !appTsxText.includes('aiThinking') &&
    !appTsxText.includes('thinking-body') &&
    !appTsxText.includes('thinking-time') &&
    !appTsxText.includes('thinking-summary') &&
    appTsxText.includes('AI sedang memproses · Mohon tunggu') &&
    appTsxText.includes('thinking-stages') &&
    appTsxText.includes('Menghubungi model AI') &&
    appTsxText.includes('AI membaca CV-mu') &&
    appTsxText.includes('Menilai CV-mu berdasarkan posisi') &&
    appTsxText.includes('Menilai kekuatan & kekurangan CV-mu') &&
    appTsxText.includes('Menyusun perbaikan lengkap untuk semua prioritasmu') &&
    appTsxText.includes('Analisis selesai') &&
    appTsxText.includes('onActivity') &&
    aiTsText.includes('onReasoning: () => {}') &&
    appCssText.includes('.thinking-stages') &&
    !appCssText.includes('.thinking-body'),
  'state/render penalaran mentah hilang; panel menampilkan 5 tahapan + pil status tunggal; aliran streaming tetap berjalan lewat onActivity (pengkabelan kini di orkestrator ai.ts)',
)
const pdfFileAi = buildReportPdf(analyzeCv(SAMPLE_CV, { targetRole: 'Data Analyst' }), {
  ai: FAKE_AI,
  targetRole: 'Data Analyst',
  date: REPORT_DATE,
})
check(
  'Laporan PDF: panggilan persis produksi (AI lengkap, penilaianPosisi terisi) menghasilkan Blob PDF',
  pdfFileAi.blob.type === 'application/pdf' && pdfFileAi.blob.size > 2000,
  `${pdfFileAi.blob.type}, ${pdfFileAi.blob.size} byte`,
)
check(
  'AI lengkap: kartu AI menampilkan bagian Perbaikan Lengkap + janji token tidak hangus',
  appTsxText.includes('Perbaikan Lengkap dari AI') &&
    appTsxText.includes('aiResult.perbaikanLengkap') &&
    appTsxText.includes('buildAiFixContext') &&
    appTsxText.includes('token tidak hangus') &&
    appTsxText.includes('bukan langganan'),
  'bagian baru dirender dari aiResult.perbaikanLengkap; teks nilai jual + garansi token ada di kartu AI',
)
check(
  'AI lengkap: kegagalan streaming di tengah aliran pun dicoba cadangan non-streaming',
  !appTsxText.includes('if (!receivedEvent)') &&
    !appTsxText.includes('receivedEvent') &&
    !aiTsText.includes('receivedEvent') &&
    aiTsText.includes('core = await transport.corePlain(input)') &&
    appTsxText.includes('const data = await runAiAnalysis(input, {'),
  'gerbang receivedEvent dihapus; orkestrator ai.ts selalu mencoba jalur non-streaming sekali pada kegagalan streaming inti; App memanggil runAiAnalysis',
)
check(
  'Template ringkasan: seluruh bagian template sudah dihapus dari kartu hasil (keputusan 2026-11-29; tombol Salin Template lebih dulu dihapus 2026-11-21)',
  !appTsxText.includes('Salin Template') &&
    !appTsxText.includes('handleCopyTemplate') &&
    !appTsxText.includes('copiedTemplate') &&
    !appTsxText.includes('template-box') &&
    !appTsxText.includes('buildSummaryTemplate') &&
    !appTsxText.includes('templateSub') &&
    !appTsxText.includes('templateIntro') &&
    !appTsxText.includes('Pakai template ini, lalu ganti') &&
    appTsxText.includes("templateCardTitle: 'Daftar Skill'") &&
    appTsxText.includes("templateCardTitle: 'Skill List'"),
  'tidak ada lagi tombol salin, subjudul, petunjuk, maupun kotak teks template; judul kartu kini "Daftar Skill" / "Skill List" dan Daftar Skill tetap dirender',
)

// ---------- Uji contoh hasil beranda + artikel SEO (2026-11-24) ----------
// Patokan mesin atas dua teks contoh. Section "Lihat Contoh Hasil" yang
// dulu merendernya di beranda DIHAPUS atas perintah pengguna 2026-11-29;
// patokan mesinnya (58 → 96) tetap dijaga di sini sebagai patokan mesin,
// bukan tampilan.
const demoBefore = analyzeCv(DEMO_WEAK_CV)
const demoAfter = analyzeCv(SAMPLE_CV)
check(
  'Contoh hasil: skor "Sebelum" < "Sesudah" dan "Sesudah" = patokan CV kuat',
  demoBefore.total < demoAfter.total && demoAfter.total === strong.total && demoAfter.total === 96,
  `sebelum ${demoBefore.total} (${demoBefore.label}), sesudah ${demoAfter.total} (${demoAfter.label})`,
)
check(
  'Contoh hasil: section demo sudah dihapus dari App.tsx & App.css (keputusan pengguna 2026-11-29)',
  !appTsxText.includes('Lihat Contoh Hasil') &&
    !appTsxText.includes('DemoSection') &&
    !appTsxText.includes('demo-section') &&
    !appCssText.includes('.demo-'),
  'tidak ada lagi section contoh hasil, komponen demo, atau gaya .demo-*',
)
const artikelPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../public/artikel/kesalahan-cv-fresh-graduate.html',
)
const artikelText = existsSync(artikelPath) ? readFileSync(artikelPath, 'utf8') : ''
check(
  'Artikel SEO: berkas ada, memuat judul + meta description + OG + tautan balik',
  artikelText.includes('7 Kesalahan CV Fresh Graduate yang Membuatmu Tidak Dipanggil Interview') &&
    artikelText.includes('name="description"') &&
    artikelText.includes('property="og:title"') &&
    artikelText.includes('href="/"'),
  'public/artikel/kesalahan-cv-fresh-graduate.html',
)
const sitemapText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../public/sitemap.xml'),
  'utf8',
)
check(
  'Artikel SEO: URL artikel terdaftar di sitemap; tautan footer sudah dihapus (keputusan pengguna 2026-11-29)',
  sitemapText.includes(
    'https://screening-cv-app.vercel.app/artikel/kesalahan-cv-fresh-graduate.html',
  ) &&
    !appTsxText.includes('/artikel/kesalahan-cv-fresh-graduate.html') &&
    !appTsxText.includes('Artikel: Kesalahan CV Fresh Graduate') &&
    !appTsxText.includes('articleLink'),
  'sitemap.xml tetap memuat URL artikel; footer tidak lagi menautkannya',
)

// ---------- Uji penanda selaras prioritas perbaikan (2026-11-24) ----------
// Peringkat pada tanda berasal dari SATU sumber bersama: selectPriorities
// memilih daftarnya di dalam analyzeCv, priorityRanks menurunkan
// peringkatnya, dan daftar "Prioritas Perbaikan" + penanda sama-sama
// memakainya — tidak ada kriteria/urutan kedua di mana pun.
const srcText = (rel: string) =>
  readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), rel), 'utf8')
const analyzeTsText = srcText('../src/lib/analyze.ts')

// CV uji untuk dua pemeriksaan sumber prioritas bersama di bawah.
const MARKED_CV = `Rina Wijaya
rina.wijaya@gmail.com | 0812-3456-7890 | linkedin.com/in/rinawijaya | Jakarta

Ringkasan
Saya pekerja keras, mampu bekerja di bawah tekanan, dan bertanggung jawab atas kebersihan toko selama bekerja.

Pengalaman
Kasir — Toko Berkah (2023–2024)
- Saya melayani pembeli setiap hari di kasir.
- Saya merubah jadwal piket kasir setiap minggu.
- Saya melakukan aktifitas pencatatan stok barang.
- Saya mengecek uang kas setiap malam.

Staf Administrasi — PT Sinar Abadi (2024–Sekarang)
- Meningkatkan penjualan sebesar 30% dalam 6 bulan.
- Mengelola 15 orang anggota tim gudang.

Pendidikan
SMA Negeri 1 Jakarta (2019–2022)

Keahlian
Microsoft Word, Microsoft Excel, Kasir, Komunikasi`

const markedResult = analyzeCv(MARKED_CV)

const recomputedPriorities = selectPriorities(
  markedResult.aspects.flatMap((a) => a.checks),
  markedResult.aspects,
)
check(
  'Prioritas bersama: selectPriorities mereproduksi daftar prioritas hasil analisis persis',
  recomputedPriorities.map((c) => c.id).join(',') ===
    markedResult.priorities.map((c) => c.id).join(',') &&
    analyzeTsText.includes('export function selectPriorities') &&
    analyzeTsText.includes('selectPriorities(allChecks, aspects)'),
  `urutan: ${markedResult.priorities.map((c) => c.id).join(' > ')}`,
)
const priorityRankOf = (list: typeof markedResult.priorities, id: string) =>
  list.findIndex((c) => c.id === id) + 1
const markedRanks = priorityRanks(markedResult.priorities)
check(
  'Prioritas bersama: priorityRanks memberi peringkat sesuai urutan daftar (1 = teratas)',
  markedResult.priorities.every((c, i) => markedRanks.get(c.id) === i + 1) &&
    markedRanks.get('frasa-lemah') === priorityRankOf(markedResult.priorities, 'frasa-lemah') &&
    markedRanks.get('kerapian-bahasa') ===
      priorityRankOf(markedResult.priorities, 'kerapian-bahasa') &&
    !markedRanks.has('hasil-terukur'),
  `frasa-lemah #${markedRanks.get('frasa-lemah')}, kerapian-bahasa #${markedRanks.get('kerapian-bahasa')}; hasil-terukur tidak termasuk prioritas CV uji ini`,
)

// ---------- Uji penghapusan fitur penanda teks CV (2026-11-24) ----------
// Perintah pengguna: fitur "Teks CV dengan Tanda" dihapus total karena
// dinilai tidak efektif — panel, modul marks.ts, unduhan PDF bertanda,
// dan cuplikan bertanda di demo tidak boleh tersisa; fitur hasil lain
// (daftar Prioritas Perbaikan, unduh laporan PDF) tetap utuh.
check(
  'Penghapusan penanda: patokan skor tidak digerakkan penghapusan itu (patokan berjalan kini 96/62/14, fresh graduate 52 — pergerakan sejak penghapusan berasal dari keputusan penjaga naratif & pengetatan lima dimensi 2026-11-24 serta keputusan "poin hanya dari bukti" 2026-11-29, bukan dari penghapusan penanda)',
  strong.total === 96 && medium.total === 62 && weak.total === 14 && fresh.total === 52,
  `kuat ${strong.total}, menengah ${medium.total}, lemah ${weak.total}, fresh ${fresh.total}`,
)
check(
  'Penghapusan penanda: App.tsx bebas panel & unduhan bertanda',
  !appTsxText.includes('Teks CV dengan Tanda') &&
    !appTsxText.includes('Unduh Teks Bertanda') &&
    !appTsxText.includes("from './lib/marks'") &&
    !appTsxText.includes('handleDownloadMarkedPdf'),
  'tidak ada panel, tombol, impor marks, atau handler unduh bertanda',
)
check(
  'Penghapusan penanda: modul marks.ts sudah tidak ada & pdf/report bersih',
  !existsSync(resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/marks.ts')) &&
    !srcText('../src/lib/pdf.ts').includes('buildMarkedTextPdf') &&
    !srcText('../src/lib/report.ts').includes('markedTextFileName'),
  'marks.ts terhapus; builder PDF bertanda & helper nama berkasnya ikut hilang',
)
check(
  'Penghapusan penanda: App.css bebas gaya penanda',
  !appCssText.includes('.marked-text') &&
    !appCssText.includes('.mark-priority') &&
    !appCssText.includes('.mark-explain') &&
    !appCssText.includes('.marks-legend'),
  'kelas .marked-text/.mark-priority/.mark-explain/.marks-legend tidak ada lagi',
)
check(
  'Penghapusan penanda: fitur hasil lain tetap terpasang',
  appTsxText.includes('Prioritas Perbaikan') &&
    appTsxText.includes('Unduh Laporan (PDF)'),
  'daftar prioritas dan unduh laporan PDF tetap ada',
)

// ---------- Uji penghapusan bagian "Bagaimana skor dihitung?" (2026-11-24) ----------
// Perintah pengguna: section penjelasan cara hitung skor dihapus dari
// halaman — hanya tampilannya; logika penilaian tidak berubah sama sekali.
check(
  'Penghapusan transparansi: App.tsx bebas bagian "Bagaimana skor dihitung?"',
  !appTsxText.includes('Bagaimana skor dihitung') &&
    !appTsxText.includes('rules-list') &&
    !appCssText.includes('.rules-list'),
  'tidak ada judul section, daftar aturan, atau gaya .rules-list',
)

// ---------- Uji penghapusan section penjelasan lepas (2026-11-24) ----------
// Perintah pengguna: section penjelasan yang tidak penting ikut dihapus —
// langkah "Cara kerja" (alur sudah jelas dari formulir) dan "Tips lolos
// ATS" (tips generik; saran personal sudah ada di hasil pemeriksaan).
// Yang fungsional/penopang kepercayaan (hero, pembayaran token,
// persetujuan AI, janji privasi, isi hasil) TIDAK boleh ikut hilang.
// (Section contoh hasil waktu itu masih dipertahankan; ia dihapus
// terpisah atas perintah pengguna 2026-11-29.)
check(
  'Penghapusan section lepas: tidak ada lagi langkah Cara Kerja & Tips ATS',
  !appTsxText.includes('CARA KERJA') &&
    !appTsxText.includes('step-card') &&
    !appTsxText.includes('Tips lolos ATS') &&
    !appTsxText.includes('ATS_TIPS') &&
    !appCssText.includes('.step-card') &&
    !appCssText.includes('.tips-list'),
  'tidak ada markup, konstanta, atau gaya untuk kedua section itu',
)
check(
  'Penghapusan section lepas: bagian penting tetap terpasang',
  appTsxText.includes('Skor Jujur, Saran Perbaikan Jelas') &&
    appTsxText.includes('berjalan 100% di browser') &&
    appTsxText.includes('Minta Kode Token via WhatsApp') &&
    appTsxText.includes('Saya setuju teks CV dikirim ke OpenRouter'),
  'hero + janji privasi, instruksi token, dan persetujuan AI tetap ada',
)

// ---------- Regresi audit menyeluruh (2026-11-24) ----------
// Setiap uji di bawah mengunci satu bug yang dibuktikan probe audit
// sebelum diperbaiki. Perbaikan-perbaikan audit ini sendiri TIDAK
// menggerakkan patokan (terverifikasi oleh uji patokan di atas);
// patokan lemah 16 → 14 terjadi sesudahnya atas keputusan pengguna —
// lihat blok "Keputusan audit lanjutan" di akhir berkas.

// --- Audit 1: heading palsu dari kalimat naratif (BUG-1) ---
// Kalimat ringkasan "Saya profesional berpengalaman." sebelumnya
// diperlakukan sebagai heading "Pengalaman" karena pencocokan substring,
// sehingga bagian ringkasan terpotong dan bagian sesudahnya hilang.
const AUDIT_HEADING_CV = [
  'Budi', 'budi@example.com', '081234567890',
  'Ringkasan',
  'Saya profesional berpengalaman.',
  'Pengalaman',
  'Staff — PT Maju (2020-2022)',
  '- Mengelola stok barang setiap hari',
].join('\n')
check(
  'Audit: kalimat naratif bukan heading — ringkasan utuh & pengalaman terbaca',
  getSummarySection(AUDIT_HEADING_CV).includes('profesional berpengalaman') &&
    getExperienceEntryDetails(AUDIT_HEADING_CV).length === 1,
  `ringkasan: "${getSummarySection(AUDIT_HEADING_CV).slice(0, 50)}", entri: ${getExperienceEntryDetails(AUDIT_HEADING_CV).length}`,
)
// Bullet "- Led training…" tidak boleh menjadi heading sertifikasi palsu.
const AUDIT_BULLET_HEADING_CV = [
  'Budi', 'budi@example.com', '081234567890',
  'Pengalaman',
  'Staff — PT Maju (2020-2022)',
  '- Led training untuk 5 staf baru di gudang',
  '- Mengelola stok barang setiap hari',
  'Pendidikan',
  'SMA Negeri 1 (2015-2018)',
].join('\n')
check(
  'Audit: bullet "Led training" bukan heading sertifikasi (skor sertifikasi tetap 0)',
  checkOf(analyzeCv(AUDIT_BULLET_HEADING_CV), 'sertifikasi')?.score === 0,
  `sertifikasi ${checkOf(analyzeCv(AUDIT_BULLET_HEADING_CV), 'sertifikasi')?.score}/3`,
)

// --- Audit 2: HP sebaris sesudah periode (BUG-2) ---
check(
  'Audit: HP sesudah periode di baris yang sama terdeteksi',
  findPhone('Staff 2020 - 2022 081234567890') !== null &&
    findPhone('Periode 2015-2020 saja') === null,
  `0812… sesudah periode: ${findPhone('Staff 2020 - 2022 081234567890')}, rentang tahun murni: ${findPhone('Periode 2015-2020 saja')}`,
)

// --- Audit 3: "Jan 2020 - Present" satu keluarga periode (BUG-3) ---
const AUDIT_MONTH_CV = [
  'Budi', 'budi@example.com', '081234567890',
  'Pengalaman',
  'Staff — PT A (Jan 2023 - Present)',
  '- Mengelola stok',
  'Staff — PT B (Jan 2020 - Des 2022)',
  '- Mengelola stok',
].join('\n')
check(
  'Audit: periode bulan tidak terhitung ganda — konsistensi penuh',
  getPeriodExprs('Jan 2020 - Present').length === 1 &&
    checkOf(analyzeCv(AUDIT_MONTH_CV), 'konsistensi-format')?.score === 3,
  `ekspresi: ${getPeriodExprs('Jan 2020 - Present').length}, konsistensi ${checkOf(analyzeCv(AUDIT_MONTH_CV), 'konsistensi-format')?.score}/3`,
)

// --- Audit 4: dua bagian Pengalaman sama-sama dibaca (BUG-5) ---
const AUDIT_TWO_SECTION_CV = [
  'Budi', 'budi@example.com', '081234567890',
  'Pengalaman Kerja',
  'Staff — PT A (2020-2021)',
  '- Mengelola stok barang',
  'Pengalaman Organisasi',
  'Manager — PT B (2023-2024)',
  '- Memimpin tim acara kampus',
].join('\n')
check(
  'Audit: bagian Pengalaman kedua tidak diabaikan',
  getExperienceEntryDetails(AUDIT_TWO_SECTION_CV).length === 2,
  `entri terbaca: ${getExperienceEntryDetails(AUDIT_TWO_SECTION_CV).length} (harus 2)`,
)

// --- Audit 5: pengelompokan entri paragraf tidak bergeser ---
// Baris uraian paragraf entri pertama sebelumnya dicuri sebagai "judul"
// entri berikutnya, mengacaukan kutipan kedalaman/hasil-terukur.
const AUDIT_PARA_CV = [
  'Budi', 'budi@example.com', '081234567890',
  'Pengalaman',
  'Kasir — Toko Berkah (Jan 2021 - Des 2022)',
  'Saya melayani pembeli dan mencatat penjualan setiap hari.',
  'Membuat laporan penjualan bulanan untuk pemilik toko.',
  'Staf Gudang — PT Logistik Jaya (2023-2024)',
  'Mengelola stok masuk dan keluar gudang.',
].join('\n')
const auditParaEntries = getExperienceEntryDetails(AUDIT_PARA_CV)
check(
  'Audit: entri paragraf terkelompok benar (Kasir 3 baris, lalu Staf Gudang)',
  auditParaEntries.length === 2 &&
    auditParaEntries[0].lines.length === 3 &&
    auditParaEntries[0].lines[0].includes('Kasir') &&
    auditParaEntries[1].lines[0].includes('Staf Gudang'),
  `entri: ${auditParaEntries.map((e) => `${e.lines[0].slice(0, 20)} (${e.lines.length} baris)`).join(' | ')}`,
)

// --- Audit 6: email berstruktur rusak ditolak (DIDUGA-9) ---
const AUDIT_BAD_EMAIL_CV = [
  'Budi', 'budi@gmail..com', '081234567890',
  'Pengalaman',
  'Staff — PT A (2020-2021)',
  '- Mengelola stok barang setiap hari dengan teliti dan rapi',
].join('\n')
check(
  'Audit: email "gmail..com" tidak diterima sebagai email sah',
  checkOf(analyzeCv(AUDIT_BAD_EMAIL_CV), 'email')?.score === 0,
  `email ${checkOf(analyzeCv(AUDIT_BAD_EMAIL_CV), 'email')?.score}`,
)

// --- Audit 7: teks kosong total 0, tanpa poin gratis (DIDUGA-6) ---
check(
  'Audit: teks kosong/spasi saja → total 0 dan tidak NaN',
  analyzeCv('').total === 0 && analyzeCv('   \n  ').total === 0 &&
    Number.isFinite(analyzeCv('').total),
  `kosong ${analyzeCv('').total}, spasi ${analyzeCv('   \n  ').total}`,
)

// --- Audit 8: glosarium — duplikasi ekor & singkatan bertanda hubung ---
check(
  'Audit glosarium: tidak ada duplikasi kata ekor pada perluasan judul',
  expandJobTitle('DevOps Engineer') === 'DevOps Engineer' &&
    expandJobTitle('SMM Specialist') === 'Social Media Specialist' &&
    expandJobTitle('QC Control') === 'Quality Control' &&
    expandJobTitle('QA Assurance') === 'Quality Assurance' &&
    expandJobTitle('PM Manager') === 'Product Manager' &&
    expandJobTitle('WH Gudang') === 'Staf Gudang',
  `DevOps→"${expandJobTitle('DevOps Engineer')}", SMM→"${expandJobTitle('SMM Specialist')}", QC Control→"${expandJobTitle('QC Control')}"`,
)
check(
  'Audit glosarium: singkatan bertanda hubung ikut mengembang; IT tetap apa adanya',
  expandJobTitle('QC-Inspector') === 'Quality Control-Inspector' &&
    expandJobTitle('SPV-Produksi') === 'Supervisor-Produksi' &&
    expandJobTitle('QA/QC') === 'Quality Assurance / Quality Control' &&
    expandJobTitle('tim IT Support') === 'tim IT Support',
  `QC-Inspector→"${expandJobTitle('QC-Inspector')}", SPV-Produksi→"${expandJobTitle('SPV-Produksi')}"`,
)

// --- Audit 9: contoh personal kata-kerja-aksi untuk bullet kata kerja sah ---
// Bullet berawalan kata kerja me- yang sah (Melayani, Mencatat, …)
// sebelumnya TIDAK PERNAH menghasilkan contoh personal walau
// pemeriksaannya gagal — generator hanya mengenali awalan lemah.
const AUDIT_VERB_CV = [
  'Sari Dewi', 'sari@example.com', '081298765432',
  'Ringkasan',
  'Lulusan SMA yang teliti dan siap bekerja di bidang ritel maupun gudang untuk jangka panjang.',
  'Pengalaman',
  'Pramuniaga — Toko Sinar (2022-2024)',
  '• Melayani pelanggan yang datang ke toko setiap hari',
  '• Mencatat penjualan harian ke buku kas toko',
  '• Menjawab pertanyaan pelanggan tentang produk',
  '• Merapikan rak display agar terlihat menarik',
  '• Menghitung uang kas di akhir jam kerja',
  'Pendidikan',
  'SMA Negeri 2 (2019-2022)',
  'Keahlian',
  'Kasir, Komunikasi, Melayani pelanggan, Mencatat stok, Menghitung uang, Merapikan display, Menjawab telepon, Kerja tim',
].join('\n')
const auditVerbResult = analyzeCv(AUDIT_VERB_CV)
const auditVerbExample = buildPersonalExamples(auditVerbResult, AUDIT_VERB_CV, '')['kata-kerja-aksi']
check(
  'Audit personal: contoh kata-kerja-aksi muncul untuk bullet kata kerja sah',
  checkOf(auditVerbResult, 'kata-kerja-aksi')?.status !== 'baik' &&
    !!auditVerbExample &&
    AUDIT_VERB_CV.includes(auditVerbExample.kutipanAsli) &&
    auditVerbExample.versiPerbaikan.includes('['),
  auditVerbExample ? `kutipan: "${auditVerbExample.kutipanAsli.slice(0, 50)}…"` : 'contoh tidak ada',
)

// --- Audit 10: contoh kerapian memperbaiki SEMUA salah eja sebaris ---
const AUDIT_TYPO_CV = [
  'Rina', 'rina@example.com', '081298765433',
  'Pengalaman',
  'Kasir — Toko Berkah (2021-2023)',
  '• Melakukan aktifitas kasir dan merubah jadwal piket setiap minggu',
  'Pendidikan',
  'SMA Negeri 1 (2018-2021)',
].join('\n')
const auditTypoExample = buildPersonalExamples(analyzeCv(AUDIT_TYPO_CV), AUDIT_TYPO_CV, '')['kerapian-bahasa']
check(
  'Audit personal: dua salah eja dalam satu kutipan sama-sama diperbaiki',
  !!auditTypoExample &&
    auditTypoExample.versiPerbaikan.includes('aktivitas') &&
    auditTypoExample.versiPerbaikan.includes('mengubah') &&
    !/\baktifitas\b/.test(auditTypoExample.versiPerbaikan) &&
    !/\bmerubah\b/.test(auditTypoExample.versiPerbaikan),
  auditTypoExample ? `sesudah: "${auditTypoExample.versiPerbaikan.slice(0, 70)}…"` : 'contoh tidak ada',
)

// --- Audit 11: parser AI menolak hasil hampa & merekonsiliasi perbaikan ---
check(
  'Audit AI: hasil hampa (ringkasan kosong / semua bidang kosong) ditolak parser',
  parseAiJson('{"ringkasan":""}') === null &&
    parseAiJson('{"ringkasan":"","saranPenulisanUlang":[{}],"kekurangan":[],"saranRingkasan":"","perbaikanLengkap":[]}') === null &&
    parseAiJson('{"ringkasan":"Cukup baik."}') !== null,
  'jawaban kosong tidak boleh lolos sebagai sukses (token aman)',
)
const AUDIT_FIX_JSON = JSON.stringify({
  ringkasan: 'Ok.',
  perbaikanLengkap: [
    { idPemeriksaan: 'email', judul: 'Email', sebelum: '', sesudah: 'Tambahkan email', catatan: '' },
    { idPemeriksaan: 'karangan', judul: 'X', sebelum: '', sesudah: 'Ngawur', catatan: '' },
    { idPemeriksaan: 'email', judul: 'Email', sebelum: '', sesudah: 'Duplikat', catatan: '' },
  ],
})
const auditFixParsed = parseAiJson(AUDIT_FIX_JSON, ['email', 'linkedin'])
check(
  'Audit AI: perbaikanLengkap direkonsiliasi — id asing & duplikat dibuang, nol valid = gagal',
  auditFixParsed !== null &&
    auditFixParsed.perbaikanLengkap.length === 1 &&
    auditFixParsed.perbaikanLengkap[0].sesudah === 'Tambahkan email' &&
    parseAiJson(JSON.stringify({ ringkasan: 'Ok.', perbaikanLengkap: [{ idPemeriksaan: 'asing', sesudah: 'x' }] }), ['email']) === null,
  `tersisa: ${auditFixParsed?.perbaikanLengkap.map((f) => f.idPemeriksaan).join(', ')}`,
)
check(
  'Audit AI: parseFailedChecks membuang id duplikat',
  parseFailedChecks([
    { id: 'email', judul: 'Email' },
    { id: 'email', judul: 'Email lagi' },
    { id: 'hp', judul: 'HP' },
  ]).length === 2,
  'id yang sama hanya boleh masuk prompt satu kali',
)

// --- Audit 12: validasi hasil AI di sisi klien ---
let auditClientThrew = 0
for (const bad of [null, 'teks', [], { ringkasan: '' }, { ringkasan: '  ', saranPenulisanUlang: [{}] }]) {
  try {
    validateAiAnalysis(bad)
  } catch {
    auditClientThrew++
  }
}
let auditClientFixThrew = false
try {
  validateAiAnalysis({ ringkasan: 'Ok.' }, 3)
} catch {
  auditClientFixThrew = true
}
check(
  'Audit klien AI: hasil sampah/kosong ditolak; diminta perbaikan tapi kosong ditolak; hasil sah lolos',
  auditClientThrew === 5 &&
    auditClientFixThrew &&
    validateAiAnalysis({ ringkasan: 'Bagus.', perbaikanLengkap: [{ idPemeriksaan: 'email', sesudah: 'Tambahkan email' }] }, 1)
      .perbaikanLengkap.length === 1,
  `ditolak ${auditClientThrew}/5 bentuk sampah`,
)

// ---------- Uji penyesuaian posisi Analisis AI (2026-11-26) ----------
// Keputusan pengguna: pembahasan AI disesuaikan dengan posisi yang
// dilamar. Klien menurunkan konteks posisi dari kamus situs sendiri,
// server membersihkannya seperti konteks pemeriksaan, prompt menilai
// dari kacamata posisi itu, dan bidang baru "penilaianPosisi" bersifat
// opsional-toleran di semua validasi.
const roleCtx = buildAiRoleContext(SAMPLE_CV, 'Data Analyst')
const daftarSkillStatus = checkSkills(SAMPLE_CV, getRoleSkills('Data Analyst').skills)
check(
  'Posisi AI: konteks Data Analyst memilah skill ada/belum persis seperti kartu Daftar Skill',
  roleCtx !== null &&
    roleCtx.posisi === 'Data Analyst' &&
    roleCtx.skillDiharapkan.length === 10 &&
    roleCtx.skillAda.includes('SQL') &&
    roleCtx.skillAda.includes('Python') &&
    roleCtx.skillAda.includes('Power BI') &&
    roleCtx.skillBelum.includes('Statistik') &&
    roleCtx.skillBelum.includes('Visualisasi Data') &&
    roleCtx.skillBelum.includes('PivotTable') &&
    roleCtx.skillAda.every(
      (s) => daftarSkillStatus.find((d) => d.skill === s)?.present === true,
    ) &&
    roleCtx.skillBelum.every(
      (s) => daftarSkillStatus.find((d) => d.skill === s)?.present === false,
    ) &&
    roleCtx.skillAda.length + roleCtx.skillBelum.length === roleCtx.skillDiharapkan.length,
  `ada: ${roleCtx?.skillAda.join(', ')}; belum: ${roleCtx?.skillBelum.join(', ')}`,
)
check(
  'Posisi AI: posisi kosong → tanpa konteks; singkatan tampil sebagai nama lengkap glosarium',
  buildAiRoleContext(SAMPLE_CV, '') === null &&
    buildAiRoleContext(SAMPLE_CV, '   ') === null &&
    buildAiRoleContext(SAMPLE_CV, 'QC')?.posisi === 'Quality Control / Quality Assurance' &&
    buildAiRoleContext(SAMPLE_CV, 'fullstack')?.posisi === 'Full Stack Developer',
  'label konteks = label kartu Daftar Skill, termasuk perluasan glosarium & kamus peran',
)
const parsedRoleCtx = parseRoleContext({
  posisi: 'Data Analyst',
  skillDiharapkan: ['SQL', 'Python'],
  skillAda: ['SQL', 'sql', 42, ''],
  skillBelum: ['Python', 'SQL', 'Tableau'],
})
check(
  'Posisi AI: parseRoleContext membersihkan daftar (duplikat, non-string, tumpang tindih ada/belum)',
  parsedRoleCtx !== null &&
    parsedRoleCtx.posisi === 'Data Analyst' &&
    parsedRoleCtx.skillAda.length === 1 &&
    parsedRoleCtx.skillBelum.join(',') === 'Python,Tableau' &&
    parseRoleContext(null) === null &&
    parseRoleContext('Data Analyst') === null &&
    parseRoleContext({ posisi: '  ' }) === null &&
    parseRoleContext({ skillAda: ['SQL'] }) === null,
  'konteks tak sah → null (perilaku lama); skill yang terbukti ada dimenangkan atas daftar belum',
)
check(
  'Posisi AI: parseRoleContext membatasi jumlah & panjang item',
  (() => {
    const many = parseRoleContext({
      posisi: 'Data Analyst',
      skillDiharapkan: Array.from({ length: 20 }, (_, i) => `Skill ${i}`),
      skillAda: ['x'.repeat(120)],
      skillBelum: [],
    })
    return (
      many !== null &&
      many.skillDiharapkan.length === 15 &&
      many.skillAda[0].length === 60
    )
  })(),
  'maksimal 15 skill per daftar, tiap nama maks 60 karakter',
)
const parsedWithVerdict = parseAiJson(
  JSON.stringify({
    ringkasan: 'CV kuat.',
    penilaianPosisi: 'Sangat cocok untuk Data Analyst: SQL dan Power BI terbukti; celah kritisnya PivotTable belum muncul.',
  }),
)
const parsedNoVerdict = parseAiJson(JSON.stringify({ ringkasan: 'CV kuat.' }))
const parsedBadVerdict = parseAiJson(
  JSON.stringify({ ringkasan: 'CV kuat.', penilaianPosisi: { aneh: true } }),
)
check(
  'Posisi AI: parser server menoleransi penilaianPosisi (ada terbawa, absen/aneh jadi kosong, hasil tetap sah)',
  parsedWithVerdict !== null &&
    parsedWithVerdict.penilaianPosisi.includes('Sangat cocok untuk Data Analyst') &&
    parsedNoVerdict !== null &&
    parsedNoVerdict.penilaianPosisi === '' &&
    parsedBadVerdict !== null &&
    parsedBadVerdict.penilaianPosisi === '' &&
    parseAiJson(JSON.stringify({ penilaianPosisi: 'Hanya bidang ini.' })) === null,
  'bidang opsional tidak menggagalkan hasil, dan isinya sendirian tidak menyatakan hasil berhasil',
)
check(
  'Posisi AI: validasi klien menoleransi penilaianPosisi (ada terbawa, absen/aneh jadi kosong)',
  validateAiAnalysis({ ringkasan: 'Ok.', penilaianPosisi: 'Cocok untuk posisi itu.' })
    .penilaianPosisi === 'Cocok untuk posisi itu.' &&
    validateAiAnalysis({ ringkasan: 'Ok.' }).penilaianPosisi === '' &&
    validateAiAnalysis({ ringkasan: 'Ok.', penilaianPosisi: 42 }).penilaianPosisi === '',
  'variansi model pada bidang opsional tidak membakar token pengguna',
)
check(
  'Posisi AI: kartu AI menampilkan label posisi + blok penilaian posisi, konteks dibangun dari snapshot',
  appTsxText.includes('Disesuaikan untuk posisi:') &&
    appTsxText.includes('Penilaian untuk Posisi') &&
    // 2026-11-28: konteks kini banyak peran dari daftar snapshot.
    appTsxText.includes('buildAiRoleContexts(sourceText, sourceRoles)') &&
    appTsxText.includes('aiResult.penilaianPosisi'),
  'label memakai label snapshot analisis (aiRoleLabels), bukan isi kolom posisi saat ini',
)
check(
  'Kartu AI: harga & "bukan langganan" hanya di kotak pembayaran; paragraf kepala tanpa harga',
  !appTsxText.includes('per analisis</strong> lewat') &&
    appTsxText.includes('sekali analisis, <strong>bukan langganan</strong>') &&
    appTsxText.includes('print + fotokopi CV') &&
    appTsxText.includes('token tidak hangus') &&
    appTsxText.includes('FAKHRI, DIGITAL &amp; KREATIF'),
  'pesan harga satu kali di pay-intro; janji token tidak hangus tetap di paragraf kepala',
)

// ---------- Standar kualitas ringkasan & kekurangan AI (2026-11-26) ----------
// Permintaan pengguna dari hasil analisis CV-nya sendiri (Data Analyst):
// saranRingkasan mengikuti alur 4 langkah (kualifikasi terkuat → skill
// disertai bukti/alat → pencapaian/proyek/publikasi teratas → posisi
// tujuan + nilai tawar) dan bebas frasa lemah; setiap butir kekurangan
// berpola spesifik + alasan + tindakan dan tidak mengulang persis isi
// perbaikanLengkap. Yang dikunci di sini adalah ATURAN di dalam prompt
// (buildPrompt) — kepatuhan modelnya diverifikasi lewat uji live.
const promptRoleStandar = buildPrompt(MEDIUM_CV, 'Data Analyst', '', [], roleCtx)
const promptPolosStandar = buildPrompt(MEDIUM_CV, '', '', [], null)
check(
  'Prompt AI: saranRingkasan dikunci ke alur 4 langkah + anti-klise + fakta CV saja',
  promptRoleStandar.includes('alur WAJIB') &&
    promptRoleStandar.includes('kualifikasi terkuat lebih dulu') &&
    promptRoleStandar.includes('pencapaian, proyek, atau publikasi paling menonjol') &&
    promptRoleStandar.includes('nilai konkret yang ditawarkan ke pemberi kerja') &&
    promptRoleStandar.includes('TANPA frasa lemah/klise') &&
    promptRoleStandar.includes('pekerja keras') &&
    promptPolosStandar.includes('alur WAJIB'),
  'struktur ringkasan wajib ada di prompt berposisi maupun tanpa posisi',
)
check(
  'Prompt AI: kekurangan berpola spesifik + alasan + tindakan, terpisah dari perbaikanLengkap',
  promptRoleStandar.includes('SPESIFIK') &&
    promptRoleStandar.includes('ALASAN') &&
    promptRoleStandar.includes('TINDAKAN') &&
    promptRoleStandar.includes('terutama untuk posisi target') &&
    promptRoleStandar.includes('JANGAN mengulang persis isi "perbaikanLengkap"') &&
    promptPolosStandar.includes('SPESIFIK') &&
    !promptPolosStandar.includes('terutama untuk posisi target'),
  'pola tiga unsur selalu ada; penekanan posisi target hanya bila konteks posisi ada',
)

// ---------- Orkestrasi multi-panggilan AI (2026-11-26; paralel 2026-11-27) ----------
// Satu panggilan gabungan (inti + perbaikan untuk semua pemeriksaan
// gagal) berulang melewati batas waktu model gratis. Analisis dipecah:
// panggilan inti ringan + batch perbaikan ≤6 id, masing-masing dengan
// satu percobaan ulang pada kegagalan sisi model. Batch berjalan
// PARALEL maks 3 bersamaan (pilihan pengguna 2026-11-27) — yang
// dikunci di sini: plafon konkurensi, penggabungan tetap urutan
// prioritas walau selesai acak, kelengkapan per batch, kebijakan
// ulang, dan kegagalan total run — App hanya memotong token SETELAH
// runAiAnalysis berhasil, jadi run yang gagal berarti token aman dan
// tidak ada hasil parsial yang tampil.
const ORCH_CHECKS: AiCheckContext[] = Array.from({ length: 13 }, (_, i) => ({
  id: `cek-${i + 1}`,
  judul: `Pemeriksaan ${i + 1}`,
  pesan: '',
  kutipan: '',
}))
const orchFixFor = (c: AiCheckContext): AiFix => ({
  idPemeriksaan: c.id,
  judul: c.judul,
  sebelum: '',
  sesudah: `Versi perbaikan ${c.id}`,
  catatan: '',
})
const ORCH_CORE: AiAnalysis = {
  ringkasan: 'CV cukup baik.',
  saranPenulisanUlang: [],
  kekurangan: [],
  saranRingkasan: '',
  perbaikanLengkap: [],
  penilaianPosisi: '',
}
const orchInput = { cvText: MEDIUM_CV, perbaikan: ORCH_CHECKS }
function orchTransport(overrides: Partial<AiTransport>): AiTransport {
  return {
    coreStreaming: async () => ORCH_CORE,
    corePlain: async () => ORCH_CORE,
    fixBatch: async (_input, batch) => batch.map(orchFixFor),
    ...overrides,
  }
}

check(
  'Orkestrasi AI: batch perbaikan dibagi maksimal 6 id per panggilan',
  FIX_BATCH_SIZE === 6 &&
    SERVER_FIX_BATCH_SIZE === 6 &&
    JSON.stringify(splitFixBatches(ORCH_CHECKS).map((b) => b.length)) === '[6,6,1]' &&
    splitFixBatches([]).length === 0 &&
    splitFixBatches(ORCH_CHECKS.slice(0, 6)).length === 1,
  '13 pemeriksaan → batch 6/6/1; kosong → tanpa batch; plafon klien sama dengan plafon server',
)
check(
  'Orkestrasi AI: penggabungan mengikuti urutan prioritas; id asing & duplikat dibuang',
  (() => {
    const shuffled = [ORCH_CHECKS[5], ORCH_CHECKS[0], ORCH_CHECKS[5], ORCH_CHECKS[12]].map(orchFixFor)
    const foreign: AiFix = { idPemeriksaan: 'asing', judul: 'Asing', sebelum: '', sesudah: 'x', catatan: '' }
    const merged = mergeAiFixes(ORCH_CHECKS, [...shuffled, foreign])
    return merged.map((f) => f.idPemeriksaan).join(',') === 'cek-1,cek-6,cek-13'
  })(),
  'item yang tiba acak dari batch-batch dinormalkan ke urutan daftar yang diminta',
)

const orchFull = await runAiAnalysis(orchInput, {}, orchTransport({}))
check(
  'Orkestrasi AI: run penuh menggabungkan inti + semua batch secara utuh dalam urutan prioritas',
  orchFull.perbaikanLengkap.length === 13 &&
    orchFull.perbaikanLengkap.map((f) => f.idPemeriksaan).join(',') ===
      ORCH_CHECKS.map((c) => c.id).join(',') &&
    orchFull.ringkasan === ORCH_CORE.ringkasan,
  '13/13 item perbaikan kembali dalam urutan prioritas, bidang inti dari panggilan inti',
)
const orchProgressSeen: string[] = []
await runAiAnalysis(
  orchInput,
  { onProgress: (p) => orchProgressSeen.push(`${p.phase}:${p.batchIndex}/${p.batchTotal}`) },
  orchTransport({}),
)
check(
  'Orkestrasi AI: kemajuan dilaporkan per penyelesaian batch (inti, lalu bagian 1..3)',
  orchProgressSeen.join(' ') === 'core:0/3 fixes:1/3 fixes:2/3 fixes:3/3',
  'batchIndex = batch selesai + 1 selama masih berjalan — urutan kejadian deterministik walau batch paralel',
)

// Konkurensi paralel: 19 pemeriksaan → 4 batch (6/6/6/1). Transport
// menahan setiap batch sampai uji melepaskannya, agar terbukti:
// (a) maksimal 3 batch berjalan bersamaan dan batch ke-4 TIDAK mulai
// sebelum ada yang selesai; (b) hasil akhir tetap urutan prioritas
// walau batch dilepas selesai dalam urutan acak.
const ORCH_CHECKS_19: AiCheckContext[] = Array.from({ length: 19 }, (_, i) => ({
  id: `cek-${i + 1}`,
  judul: `Pemeriksaan ${i + 1}`,
  pesan: '',
  kutipan: '',
}))
interface PendingBatch {
  firstId: string
  release: () => void
}
const pendingBatches: PendingBatch[] = []
const startedBatchIds: string[] = []
let activeBatches = 0
let maxActiveBatches = 0
const concProgressSeen: string[] = []
const concRun = runAiAnalysis(
  { cvText: MEDIUM_CV, perbaikan: ORCH_CHECKS_19 },
  { onProgress: (p) => concProgressSeen.push(`${p.phase}:${p.batchIndex}/${p.batchTotal}`) },
  orchTransport({
    fixBatch: (_input, batch) => {
      activeBatches += 1
      maxActiveBatches = Math.max(maxActiveBatches, activeBatches)
      startedBatchIds.push(batch[0].id)
      return new Promise<AiFix[]>((resolve) => {
        pendingBatches.push({
          firstId: batch[0].id,
          release: () => {
            activeBatches -= 1
            resolve(batch.map(orchFixFor))
          },
        })
      })
    },
  }),
)
const concTick = () => new Promise((r) => setTimeout(r, 10))
await concTick()
await concTick()
const concStartedBeforeAnyDone = startedBatchIds.join(',')
const releaseBatch = (firstId: string) => {
  const idx = pendingBatches.findIndex((p) => p.firstId === firstId)
  if (idx < 0) throw new Error(`batch ${firstId} tidak sedang menunggu`)
  pendingBatches.splice(idx, 1)[0].release()
}
releaseBatch('cek-7')
await concTick()
await concTick()
const concStartedAfterOneDone = startedBatchIds.join(',')
releaseBatch('cek-19')
releaseBatch('cek-1')
releaseBatch('cek-13')
const concResult = await concRun
check(
  'Orkestrasi AI: batch berjalan paralel maks 3 — batch ke-4 menunggu satu selesai',
  FIX_BATCH_CONCURRENCY === 3 &&
    maxActiveBatches === 3 &&
    concStartedBeforeAnyDone === 'cek-1,cek-7,cek-13' &&
    concStartedAfterOneDone === 'cek-1,cek-7,cek-13,cek-19',
  `serentak terbanyak ${maxActiveBatches}; mulai awal: ${concStartedBeforeAnyDone}; setelah satu selesai: ${concStartedAfterOneDone}`,
)
check(
  'Orkestrasi AI: penggabungan paralel tetap urutan prioritas walau selesai acak',
  concResult.perbaikanLengkap.map((f) => f.idPemeriksaan).join(',') ===
    ORCH_CHECKS_19.map((c) => c.id).join(',') &&
    concProgressSeen.join(' ') === 'core:0/4 fixes:1/4 fixes:2/4 fixes:3/4 fixes:4/4',
  `19/19 item dalam urutan prioritas; kemajuan per penyelesaian: ${concProgressSeen.join(' ')}`,
)

let flakyCalls = 0
const orchFlaky = await runAiAnalysis(
  orchInput,
  {},
  orchTransport({
    fixBatch: async (_input, batch) => {
      flakyCalls++
      if (flakyCalls === 2) throw new Error('Layanan AI terlalu lama merespons.')
      return batch.map(orchFixFor)
    },
  }),
)
check(
  'Orkestrasi AI: kegagalan sisi model pada satu batch diulang sekali dan run pulih',
  orchFlaky.perbaikanLengkap.length === 13 && flakyCalls === 4,
  `batch ke-2 gagal sekali lalu berhasil; total panggilan batch ${flakyCalls} (3 batch + 1 ulang)`,
)

let incompleteCalls = 0
const orchIncomplete = await runAiAnalysis(
  orchInput,
  {},
  orchTransport({
    fixBatch: async (_input, batch) => {
      incompleteCalls++
      if (incompleteCalls === 1) return batch.slice(1).map(orchFixFor)
      return batch.map(orchFixFor)
    },
  }),
)
check(
  'Orkestrasi AI: batch yang menjawab tidak lengkap diperlakukan sebagai kegagalan dan diulang',
  orchIncomplete.perbaikanLengkap.length === 13 && incompleteCalls === 4,
  'satu id hilang pada jawaban pertama → batch diulang dan akhirnya lengkap 13/13',
)

let deadCalls = 0
let orchDeadError: unknown = null
try {
  await runAiAnalysis(
    orchInput,
    {},
    orchTransport({
      fixBatch: async () => {
        deadCalls++
        throw new Error('Layanan AI terlalu lama merespons.')
      },
    }),
  )
} catch (err) {
  orchDeadError = err
}
check(
  'Orkestrasi AI: batch gagal pada kedua percobaan → seluruh run gagal (token aman, parsial dibuang)',
  orchDeadError instanceof Error && deadCalls === 6,
  'ketiga batch dalam jendela konkurensi masing-masing mencoba 2× (6 panggilan) lalu run melempar; tidak ada hasil parsial yang dinyatakan sukses',
)

let badReqCalls = 0
let orchBadReqError: unknown = null
try {
  await runAiAnalysis(
    orchInput,
    {},
    orchTransport({
      fixBatch: async () => {
        badReqCalls++
        throw Object.assign(new Error('Permintaan tidak sah.'), { status: 400 })
      },
    }),
  )
} catch (err) {
  orchBadReqError = err
}
check(
  'Orkestrasi AI: penolakan 4xx tidak diulang; error jaringan/5xx layak diulang',
  orchBadReqError instanceof Error &&
    badReqCalls === 3 &&
    isRetryableAiError(orchBadReqError) === false &&
    isRetryableAiError(new Error('jaringan putus')) === true &&
    isRetryableAiError(Object.assign(new Error('server'), { status: 502 })) === true,
  'ketiga batch dalam jendela konkurensi telanjur terpanggil 1× dan tidak satu pun diulang untuk 4xx; klasifikasi ulang sesuai status HTTP',
)

let plainUsed = false
const orchCoreFallback = await runAiAnalysis(
  orchInput,
  {},
  orchTransport({
    coreStreaming: async () => {
      throw new Error('aliran terputus')
    },
    corePlain: async () => {
      plainUsed = true
      return ORCH_CORE
    },
  }),
)
check(
  'Orkestrasi AI: kegagalan streaming inti jatuh ke cadangan non-streaming',
  plainUsed && orchCoreFallback.perbaikanLengkap.length === 13,
  'inti pulih lewat jalur biasa; batch sesudahnya tetap lengkap',
)

let noCheckBatchCalls = 0
const orchNoChecks = await runAiAnalysis(
  { cvText: MEDIUM_CV },
  {},
  orchTransport({
    fixBatch: async () => {
      noCheckBatchCalls++
      return []
    },
  }),
)
check(
  'Orkestrasi AI: tanpa daftar perbaikan hanya panggilan inti yang berjalan',
  noCheckBatchCalls === 0 && orchNoChecks.perbaikanLengkap.length === 0,
  'batch dilewati seluruhnya; perbaikanLengkap kosong seperti perilaku lama',
)

const promptCoreMode = buildPrompt(MEDIUM_CV, 'Data Analyst', '', ORCH_CHECKS, roleCtx, 'core')
check(
  'Prompt AI: mode core ringan — tanpa daftar/skema perbaikan, perbaikanLengkap wajib kosong',
  promptCoreMode.includes('"perbaikanLengkap": []') &&
    promptCoreMode.includes('diminta pada panggilan terpisah') &&
    !promptCoreMode.includes('[id: cek-1]') &&
    !promptCoreMode.includes('buat SATU item untuk SETIAP pemeriksaan') &&
    promptCoreMode.includes('alur WAJIB'),
  'panggilan inti hanya bidang inti; standar saranRingkasan tetap terkunci di dalamnya',
)
const fixPromptText = buildFixPrompt(MEDIUM_CV, 'Data Analyst', ORCH_CHECKS.slice(0, 2), roleCtx)
check(
  'Prompt AI: prompt batch hanya meminta perbaikanLengkap untuk id pada batch itu',
  fixPromptText.includes('"perbaikanLengkap"') &&
    fixPromptText.includes('[id: cek-1]') &&
    fixPromptText.includes('[id: cek-2]') &&
    !fixPromptText.includes('[id: cek-3]') &&
    fixPromptText.includes('buat SATU item untuk SETIAP pemeriksaan') &&
    !fixPromptText.includes('"saranRingkasan"') &&
    fixPromptText.includes('KONTEKS POSISI'),
  'skema tunggal perbaikanLengkap + konteks posisi; id di luar batch tidak ikut terkirim',
)
check(
  'Prompt AI: pembentukan hasil per mode memisahkan keluaran inti dan batch',
  (() => {
    const full = parseAiJson(
      JSON.stringify({ ringkasan: 'Ok.', perbaikanLengkap: [{ idPemeriksaan: 'cek-1', sesudah: 'Jadi.' }] }),
      ['cek-1'],
    )
    if (!full) return false
    const coreShaped = shapeResultForMode(full, 'core')
    const fixesShaped = shapeResultForMode(full, 'fixes')
    return (
      coreShaped.perbaikanLengkap.length === 0 &&
      coreShaped.ringkasan === 'Ok.' &&
      fixesShaped.perbaikanLengkap.length === 1 &&
      fixesShaped.ringkasan === ''
    )
  })(),
  'mode core membuang perbaikan; mode fixes hanya membawa perbaikanLengkap',
)
check(
  'Panel AI: label tahap terakhir menyebut bagian yang sedang dikerjakan (bagian X dari Y)',
  appTsxText.includes('runAiAnalysis(input, {') &&
    appTsxText.includes('(bagian ${aiFixBatch.current} dari ${aiFixBatch.total})') &&
    appTsxText.includes('setAiFixBatch({ current: progress.batchIndex, total: progress.batchTotal })'),
  'kemajuan per penyelesaian batch dari orkestrator (batch selesai + 1) menggerakkan label tahap "Menyusun perbaikan lengkap…"',
)

// ---------- Rate limit endpoint AI (2026-11-26) ----------
// Batas dinaikkan 5 → 36 per 10 menit per IP agar pola multi-panggilan
// (1 inti + ≤5 batch, masing-masing boleh diulang sekali = terburuk 12
// permintaan per analisis) tidak mengunci pengguna wajar, sambil tetap
// menjadi plafon keras pembakaran kuota. Diuji lewat handler sungguhan
// TANPA API key: permintaan yang lolos batas berhenti di 500 (key
// belum terpasang), yang melewati batas berhenti di 429 — tanpa satu
// pun panggilan upstream.
check(
  'Rate limit AI: plafon 36 permintaan per 10 menit per IP',
  RATE_LIMIT_MAX === 36,
  `RATE_LIMIT_MAX = ${RATE_LIMIT_MAX} (cukup untuk ±3 analisis penuh terburuk termasuk pengulangan)`,
)
async function callHandlerForRateLimit(ip: string): Promise<number> {
  let status = 0
  const res = {
    status(code: number) {
      status = code
      return this
    },
    json() {},
    setHeader() {},
    write() {
      return true
    },
    end() {},
  }
  await handler(
    { method: 'POST', headers: { 'x-real-ip': ip }, body: { cvText: MEDIUM_CV }, socket: {} } as never,
    res as never,
  )
  return status
}
const savedOpenRouterKey = process.env.OPENROUTER_API_KEY
delete process.env.OPENROUTER_API_KEY
const rlStatuses: number[] = []
for (let i = 0; i < RATE_LIMIT_MAX + 1; i++) {
  rlStatuses.push(await callHandlerForRateLimit('198.51.100.23'))
}
const rlOtherIpStatus = await callHandlerForRateLimit('198.51.100.24')
if (savedOpenRouterKey !== undefined) process.env.OPENROUTER_API_KEY = savedOpenRouterKey
check(
  'Timeout AI: panggilan terpecah (core/fixes) berbatas upstream 110 detik, di atas kebutuhan model teramati',
  SPLIT_CALL_TIMEOUT_MS === 110_000,
  'bukti live 2026-11-26: batch non-streaming berbatas 75 detik selalu 502 (model butuh ±90 dtk/panggilan) sementara streaming 150 detik berhasil — plafon panggilan terpecah dinaikkan ke 110 dtk, tetap di bawah batas klien 240 dtk',
)
check(
  'Rate limit AI: permintaan ke-37 dari IP yang sama ditolak 429; IP lain tidak ikut terkunci',
  rlStatuses.slice(0, RATE_LIMIT_MAX).every((s) => s === 500) &&
    rlStatuses[RATE_LIMIT_MAX] === 429 &&
    rlOtherIpStatus === 500,
  '36 pertama lolos batas (berhenti di pemeriksaan key → 500); ke-37 → 429; bucket per IP terpisah',
)

// ---------- Uji label posisi Riwayat Skor (2026-11-26) ----------
// Data tersimpan tetap teks mentah pengguna; hanya TAMPILAN yang
// dinormalisasi lewat resolusi nama kartu Daftar Skill.
check(
  'Riwayat: label posisi tampilan diresolusi seperti judul kartu Daftar Skill',
  historyRoleLabel('fullstack') === 'Full Stack Developer' &&
    historyRoleLabel('data analyst') === 'Data Analyst' &&
    historyRoleLabel('Data Analyst') === 'Data Analyst' &&
    historyRoleLabel('QC') === 'Quality Control / Quality Assurance' &&
    historyRoleLabel('') === '',
  `"fullstack"→"${historyRoleLabel('fullstack')}", "data analyst"→"${historyRoleLabel('data analyst')}", "QC"→"${historyRoleLabel('QC')}"`,
)
check(
  'Riwayat: posisi tak dikenal tampil apa adanya; ketikan serba kecil dirapikan kapitalnya',
  historyRoleLabel('petugas parkir') === 'Petugas Parkir' &&
    historyRoleLabel('Staff Gudang') === 'Staff Gudang' &&
    historyRoleLabel('WH') === 'Staf Gudang' &&
    historyRoleLabel('SPV Produksi') === 'Operator Produksi',
  'teks kustom tidak diganti (WH→perluasan glosarium); "SPV Produksi" cocok langsung ke kamus lewat kata "produksi" — persis perilaku kartu Daftar Skill',
)
check(
  'Riwayat: kesamaan posisi untuk spanduk dihitung dari label resolusi',
  historyRolesMatch('data analyst', 'Data Analyst') === true &&
    historyRolesMatch('fullstack', 'Full Stack Developer') === true &&
    historyRolesMatch('fullstack', 'Data Analyst') === false &&
    historyRolesMatch('', '') === true &&
    historyRolesMatch('Data Analyst', '') === false,
  'beda ejaan posisi yang sama tetap cocok; beda posisi (atau satu kosong) tidak',
)
check(
  'Riwayat: spanduk perbandingan sadar-posisi (label resolusi + cabang Beda posisi)',
  // 2026-11-28: perbandingan kini berbasis HIMPUNAN posisi
  // (historyRoleSetsMatch atas entryRoles) — himpunan berbeda = Beda
  // posisi, persis maksud uji ini sebelumnya untuk posisi tunggal.
  appTsxText.includes('historyRoleSetsMatch(') &&
    appTsxText.includes('entryRoles(prevEntry)') &&
    appTsxText.includes('Beda posisi') &&
    appTsxText.includes('historyRoleLabel(e.role)') &&
    appTsxText.includes('Posisi targetnya berbeda dari cek terakhir'),
  'delta skor & per aspek hanya untuk himpunan posisi sama; baris riwayat memakai historyRoleLabel',
)

// --- Audit 13: sanitasi teks PDF (encoding WinAnsi jsPDF) ---
check(
  'Audit PDF: karakter di luar WinAnsi dipetakan aman, karakter sah utuh',
  sanitizePdfText('a → b') === 'a -> b' &&
    sanitizePdfText('✓ selesai') === 'v selesai' &&
    sanitizePdfText('★5') === '*5' &&
    sanitizePdfText('3×4') === '3x4' &&
    !sanitizePdfText('kerja 🚀 keras').includes('🚀') &&
    sanitizePdfText('Halo — dunia • “kutip” é') === 'Halo — dunia • “kutip” é',
  `"→"→"${sanitizePdfText('→')}", "✓"→"${sanitizePdfText('✓')}", emoji hilang`,
)

// --- Audit 14: readFile berbatas ukuran + pesan ramah (teks sumber) ---
// readFile.ts tidak bisa diimpor di lingkungan uji Node (impor worker
// "?url" khas Vite), jadi kuncinya berupa pemeriksaan teks sumber —
// perilaku runtime-nya terverifikasi lewat build Vite + probe manual.
const readFileTsText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/readFile.ts'),
  'utf8',
)
check(
  'Audit readFile: batas 10 MB + pesan error Bahasa Indonesia terpasang',
  readFileTsText.includes('MAX_FILE_BYTES = 10 * 1024 * 1024') &&
    readFileTsText.includes('File terlalu besar') &&
    readFileTsText.includes('File PDF tidak bisa dibaca') &&
    readFileTsText.includes('File DOCX tidak bisa dibaca'),
  'berkas raksasa ditolak sebelum diurai; error parser mentah tidak tampil ke pengguna',
)

// --- Audit 15: halaman privasi sesuai alur QRIS manual (bukan Midtrans) ---
const privacyHtmlText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../public/privacy.html'),
  'utf8',
)
check(
  'Audit privasi: tidak lagi menyebut Midtrans; alur QRIS manual + kode sekali pakai dijelaskan',
  !privacyHtmlText.includes('Midtrans') &&
    privacyHtmlText.includes('QRIS merchant GoPay pemilik situs') &&
    privacyHtmlText.includes('kode sekali pakai') &&
    privacyHtmlText.includes('29 November 2026'),
  'halaman privasi publik harus cocok dengan alur pembayaran yang benar-benar berjalan',
)

// ---------- Keputusan audit lanjutan (2026-11-24) ----------
// Tiga temuan audit yang saat audit sengaja TIDAK diubah kini
// diterapkan atas persetujuan pengguna ("Ya, perbaiki ketiganya
// seperti rekomendasimu"): (1) periode terbalik & masa depan tidak
// lagi berpoin linimasa penuh, (2) peringatan lowongan terlalu
// singkat — skor kecocokan TIDAK berubah, (3) penjaga luas CV
// naratif tanpa bagian — patokan CV lemah 16 → 14; patokan lain
// wajib tetap persis (dikunci uji patokan di atas).

// --- Keputusan 1: periode terbalik & masa depan (linimasa) ---
const PERIOD_CV = (entries: string) => `Rudi Hartono
rudi.hartono@gmail.com | 0812-1111-2222

Pengalaman
${entries}

Pendidikan
SMA Negeri 1 Jakarta (2010 - 2013)`

const reversedPeriod = analyzeCv(
  PERIOD_CV('Kasir — Toko Berkah (2024–2020)\n- Melayani pembeli setiap hari.'),
)
check(
  'Keputusan audit 1: periode terbalik (2024–2020) kehilangan poin linimasa + pesan menyebut masalahnya',
  checkOf(reversedPeriod, 'linimasa')?.score === 0 &&
    (checkOf(reversedPeriod, 'linimasa')?.message.includes('2024') ?? false) &&
    (checkOf(reversedPeriod, 'linimasa')?.message.includes('terbalik') ?? false),
  `skor ${checkOf(reversedPeriod, 'linimasa')?.score}/3; pesan: ${checkOf(reversedPeriod, 'linimasa')?.message.slice(0, 110)}…`,
)
const futurePeriod = analyzeCv(
  PERIOD_CV('Staf Gudang — PT Logistik Jaya (2030–2032)\n- Mengelola stok barang.'),
)
check(
  'Keputusan audit 1: periode masa depan (2030–2032) kehilangan poin linimasa + pesan menyebut masalahnya',
  checkOf(futurePeriod, 'linimasa')?.score === 0 &&
    (checkOf(futurePeriod, 'linimasa')?.message.includes('2030') ?? false) &&
    (checkOf(futurePeriod, 'linimasa')?.message.includes('masa depan') ?? false),
  `skor ${checkOf(futurePeriod, 'linimasa')?.score}/3; pesan: ${checkOf(futurePeriod, 'linimasa')?.message.slice(0, 110)}…`,
)
const normalPeriod = analyzeCv(
  PERIOD_CV('Kasir — Toko Berkah (2022–2024)\n- Melayani pembeli setiap hari.'),
)
const currentPeriod = analyzeCv(
  PERIOD_CV('Kasir — Toko Berkah (2022–Sekarang)\n- Melayani pembeli setiap hari.'),
)
check(
  'Keputusan audit 1: periode normal & "Sekarang" tetap berpoin linimasa penuh (tidak berubah)',
  checkOf(normalPeriod, 'linimasa')?.score === 3 &&
    checkOf(currentPeriod, 'linimasa')?.score === 3,
  `normal ${checkOf(normalPeriod, 'linimasa')?.score}/3, sekarang ${checkOf(currentPeriod, 'linimasa')?.score}/3`,
)

// --- Keputusan 2: peringatan lowongan terlalu singkat (skor tetap) ---
const tinyJob = analyzeCv(
  PERIOD_CV('Kasir — Toko Berkah (2022–2024)\n- Melayani pembeli setiap hari.'),
  { jobDesc: 'Kasir.' },
)
check(
  'Keputusan audit 2: lowongan 1 kata kunci memunculkan peringatan, skor kecocokan tetap penuh (20/20)',
  tinyJob.keywords?.total === 1 &&
    jobAspectOf(tinyJob)?.score === 20 &&
    (checkOf(tinyJob, 'kecocokan-lowongan')?.message.includes('Peringatan: teks lowongan yang kamu tempel sangat singkat') ?? false),
  `kata kunci ${tinyJob.keywords?.total}, kecocokan ${jobAspectOf(tinyJob)?.score}/20 (${tinyJob.keywords?.percent}%), peringatan ${checkOf(tinyJob, 'kecocokan-lowongan')?.message.includes('Peringatan') ? 'ada' : 'TIDAK ADA'}`,
)
check(
  'Keputusan audit 2: lowongan normal tidak memunculkan peringatan',
  !(checkOf(mediumJobMatch, 'kecocokan-lowongan')?.message.includes('Peringatan: teks lowongan') ?? true),
  `kata kunci lowongan admin ${mediumJobMatch.keywords?.total} (> 2) → tanpa peringatan`,
)

// --- Keputusan 3: penjaga luas CV naratif tanpa bagian ---
check(
  'Keputusan audit 3 + "poin hanya dari bukti" 2026-11-29: CV lemah tanpa bagian — panjang 0, kerapian 0, klaim 0, nama file tidak terpakai (total kini 14)',
  weak.total === 14 &&
    weakCheck('panjang')?.score === 0 &&
    weakCheck('kerapian-bahasa')?.score === 0 &&
    weakCheck('konsistensi-klaim')?.score === 0 &&
    weakCheck('nama-file') === undefined &&
    !weak.strengths.some((c) => c.id === 'kerapian-bahasa'),
  `total ${weak.total} (komposisi lama 19 kehilangan seluruh poin dari ketiadaan bukti: klaim netral +2 → 0 karena tanpa klaim & tanpa entri berperiode, nama file netral +2 → tidak terpakai untuk teks tempel, kerapian 1 → 0 karena tanpa bagian tidak ada bukti berbahasa yang bisa dinilai; sisa mentah 14/98 dinormalisasi ke skala 100), panjang ${weakCheck('panjang')?.score}/7, kerapian ${weakCheck('kerapian-bahasa')?.score}/2, klaim ${weakCheck('konsistensi-klaim')?.score}/2`,
)
const SECTIONLESS_TYPO_CV = `Andi Pratama
andi.pratama@gmail.com
Saya Andi. Saya pernah bekerja di toko pakaian. Aktifitas saya melayani pembeli setiap hari dan menjaga kasir toko.`
const sectionlessTypo = analyzeCv(SECTIONLESS_TYPO_CV)
check(
  'Keputusan audit 3: CV tanpa bagian yang mengandung salah eja — kerapian 0 (komponen eja tetap dinilai dari teks)',
  checkOf(sectionlessTypo, 'kerapian-bahasa')?.score === 0 &&
    checkOf(sectionlessTypo, 'panjang')?.score === 0,
  `kerapian ${checkOf(sectionlessTypo, 'kerapian-bahasa')?.score}/2, panjang ${checkOf(sectionlessTypo, 'panjang')?.score}/7`,
)
check(
  'Keputusan audit 3: CV terstruktur tetap mendapat poin panjang & kerapian seperti sebelumnya',
  (mediumCheck('panjang')?.score ?? 0) > 0 && mediumCheck('kerapian-bahasa')?.score === 2,
  `menengah panjang ${mediumCheck('panjang')?.score}/7, kerapian ${mediumCheck('kerapian-bahasa')?.score}/2`,
)

// ---------- Keputusan pengguna 2026-11-29: "poin hanya dari bukti" ----------
// Pengguna memasukkan kata asal-asalan "hsadbashdiasdksandsandsajndkas"
// dan memperoleh skor 5 — kelimanya bocor dari pemeriksaan yang lulus
// karena ketiadaan pelanggaran (klaim netral +2, nama file netral +2,
// kerapian tanpa bagian +1). Kini: klaim hanya berpoin bila ada yang
// terverifikasi (klaim cocok, atau linimasa berperiode sebagai bukti),
// nama file tidak terpakai untuk teks tempel, dan kerapian tanpa
// bagian bernilai 0.
check(
  'Keputusan 2026-11-29: kata asal-asalan persis laporan pengguna → total 0',
  analyzeCv('hsadbashdiasdksandsandsajndkas').total === 0 &&
    checkOf(analyzeCv('hsadbashdiasdksandsandsajndkas'), 'konsistensi-klaim')?.score === 0 &&
    checkOf(analyzeCv('hsadbashdiasdksandsandsajndkas'), 'kerapian-bahasa')?.score === 0 &&
    checkOf(analyzeCv('hsadbashdiasdksandsandsajndkas'), 'nama-file') === undefined,
  `total ${analyzeCv('hsadbashdiasdksandsandsajndkas').total}, klaim ${checkOf(analyzeCv('hsadbashdiasdksandsandsajndkas'), 'konsistensi-klaim')?.score}/2, kerapian ${checkOf(analyzeCv('hsadbashdiasdksandsandsajndkas'), 'kerapian-bahasa')?.score}/2`,
)
check(
  'Keputusan 2026-11-29: baterai input degeneratif — tidak ada poin dari pemeriksaan berbasis-ketiadaan',
  analyzeCv('halo').total === 0 &&
    analyzeCv('1234567890').total === 0 &&
    analyzeCv('Budi kerja di toko').total === 0 &&
    checkOf(analyzeCv('meja kursi langit batu sungai kertas'), 'konsistensi-klaim')?.score === 0 &&
    checkOf(analyzeCv('meja kursi langit batu sungai kertas'), 'kerapian-bahasa')?.score === 0 &&
    checkOf(analyzeCv('meja kursi langit batu sungai kertas'), 'nama-file') === undefined,
  `halo ${analyzeCv('halo').total}, angka ${analyzeCv('1234567890').total}, pendek ${analyzeCv('Budi kerja di toko').total}, acak berjeda ${analyzeCv('meja kursi langit batu sungai kertas').total} (satu-satunya poin dari deteksi keberadaan kata kota "batu" pada pemeriksaan lokasi — deteksi keberadaan, bukan ketiadaan)`,
)
const KLAIM_MINI_CV = (ringkasan: string, entries: string) => `Klaim Nama
klaim.nama@gmail.com | 0812-8888-9999

Ringkasan
${ringkasan}

Pengalaman
${entries}

Pendidikan
SMA Negeri 1 Jakarta (2010 - 2013)`
check(
  'Keputusan 2026-11-29: konsistensi klaim — klaim tanpa entri berperiode → 0 (tak terverifikasi); tanpa klaim & tanpa entri → 0; tanpa klaim dengan entri berperiode → 2 (bukti linimasa)',
  checkOf(
    analyzeCv(KLAIM_MINI_CV('Staf administrasi dengan pengalaman 5 tahun.', 'Admin — PT C\n- Mengelola arsip dokumen.')),
    'konsistensi-klaim',
  )?.score === 0 &&
    checkOf(
      analyzeCv(KLAIM_MINI_CV('Staf administrasi di bidang perkantoran.', 'Admin — PT C\n- Mengelola arsip dokumen.')),
      'konsistensi-klaim',
    )?.score === 0 &&
    checkOf(
      analyzeCv(KLAIM_MINI_CV('Staf administrasi di bidang perkantoran.', 'Admin — PT C (2021–2024)\n- Mengelola arsip dokumen.')),
      'konsistensi-klaim',
    )?.score === 2,
  `klaim tanpa periode ${checkOf(analyzeCv(KLAIM_MINI_CV('Staf administrasi dengan pengalaman 5 tahun.', 'Admin — PT C\n- Mengelola arsip dokumen.')), 'konsistensi-klaim')?.score}/2, tanpa keduanya ${checkOf(analyzeCv(KLAIM_MINI_CV('Staf administrasi di bidang perkantoran.', 'Admin — PT C\n- Mengelola arsip dokumen.')), 'konsistensi-klaim')?.score}/2, berlinimasa tanpa klaim ${checkOf(analyzeCv(KLAIM_MINI_CV('Staf administrasi di bidang perkantoran.', 'Admin — PT C (2021–2024)\n- Mengelola arsip dokumen.')), 'konsistensi-klaim')?.score}/2`,
)
check(
  'Keputusan 2026-11-29: CV asli minimal (nama + email + satu entri berperiode) tetap berpoin wajar dan tidak terkena gerbang',
  analyzeCv(`Andi Pratama
andi.pratama@gmail.com

Pengalaman
Kasir — Toko Berkah (2022–2024)
- Melayani pembeli dan mengelola kasir setiap hari.`).total > 0 &&
    checkOf(
      analyzeCv(`Andi Pratama
andi.pratama@gmail.com

Pengalaman
Kasir — Toko Berkah (2022–2024)
- Melayani pembeli dan mengelola kasir setiap hari.`),
      'konsistensi-klaim',
    )?.score === 2,
  `total ${analyzeCv(`Andi Pratama
andi.pratama@gmail.com

Pengalaman
Kasir — Toko Berkah (2022–2024)
- Melayani pembeli dan mengelola kasir setiap hari.`).total}`,
)

// ---------- Pengetatan lima dimensi baru (2026-11-24) ----------
// Persetujuan pengguna: "Ya, tambahkan pemeriksaan baru itu" — lima
// dimensi yang sebelumnya tidak dinilai (profesionalitas email,
// job hopping, tumpang tindih periode, konsistensi klaim pengalaman,
// nama file CV) kini diperiksa; keketatan dari keluasan aspek, bukan
// kuota pemeriksaan lama. Job hopping + tumpang tindih digabung dalam
// satu pemeriksaan "kestabilan-karier" karena keduanya membaca fakta
// linimasa yang sama. Bobot didanai dari dalam aspeknya (lihat tabel
// komposisi di ROADMAP.md); patokan terkunci kini 96/62/14 (bergerak
// dari 96/63/19 oleh keputusan "poin hanya dari bukti" 2026-11-29).

// --- Komposisi: maks per pemeriksaan sesuai tabel; jumlah maks 100
// untuk unggahan berkas dan 98 untuk teks tempel (nama file tidak
// terpakai) sejak keputusan 2026-11-29 ---
check(
  'Pengetatan 2026-11-24 + 2026-11-29: komposisi aspek dengan bobot baru — unggahan 100, teks tempel 98 (Format 18, tanpa nama file)',
  strong.aspects.reduce((s, a) => s + a.max, 0) === 98 &&
    analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }).aspects.reduce((s, a) => s + a.max, 0) === 100 &&
    strongCheck('email')?.max === 6 &&
    strongCheck('hp')?.max === 5 &&
    strongCheck('email-profesional')?.max === 2 &&
    strongCheck('pengalaman-heading')?.max === 4 &&
    strongCheck('hasil-terukur')?.max === 5 &&
    strongCheck('kedalaman-entri')?.max === 3 &&
    strongCheck('frasa-lemah')?.max === 2 &&
    strongCheck('kestabilan-karier')?.max === 2 &&
    strongCheck('konsistensi-klaim')?.max === 2 &&
    strongCheck('panjang')?.max === 7 &&
    strongCheck('periode')?.max === 3 &&
    strongCheck('nama-file') === undefined &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }), 'nama-file')?.max === 2 &&
    (strong.aspects.find((a) => a.name === 'Kontak')?.max ?? 0) === 20 &&
    (strong.aspects.find((a) => a.name === 'Pengalaman')?.max ?? 0) === 28 &&
    (strong.aspects.find((a) => a.name === 'Format & ATS')?.max ?? 0) === 18 &&
    (analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }).aspects.find((a) => a.name === 'Format & ATS')?.max ?? 0) === 20,
  `maks tempel: ${strong.aspects.map((a) => `${a.name} ${a.max}`).join(' | ')}; maks unggahan: ${analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }).aspects.map((a) => `${a.name} ${a.max}`).join(' | ')}`,
)
check(
  'Pengetatan 2026-11-24: CV kuat lulus PENUH semua pemeriksaan baru (nama file lulus pada jalur unggahan; teks tempel tidak memuatnya)',
  strongCheck('email-profesional')?.score === 2 &&
    strongCheck('kestabilan-karier')?.score === 2 &&
    strongCheck('konsistensi-klaim')?.score === 2 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }), 'nama-file')?.score === 2,
  `kuat: email-profesional ${strongCheck('email-profesional')?.score}/2, kestabilan ${strongCheck('kestabilan-karier')?.score}/2, klaim ${strongCheck('konsistensi-klaim')?.score}/2, nama-file unggahan ${checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }), 'nama-file')?.score}/2, nama-file tempel ${strongCheck('nama-file')?.score}`,
)
check(
  'Pengetatan 2026-11-24: contoh generik tersedia untuk keempat id pemeriksaan baru',
  ['email-profesional', 'kestabilan-karier', 'konsistensi-klaim', 'nama-file'].every(
    (id) => getCheckExample(id) !== null,
  ),
  ['email-profesional', 'kestabilan-karier', 'konsistensi-klaim', 'nama-file']
    .map((id) => `${id}: ${getCheckExample(id) ? 'ada' : 'TIDAK ADA'}`)
    .join(' | '),
)

// --- 1. Profesionalitas email ---
const EMAIL_CV = (email: string) => `Uji Nama
${email} | 0812-3456-7890

Pengalaman
Kasir — Toko Berkah (2022–2024)
- Melayani pembeli setiap hari.`
check(
  'Email profesional: email pemilik situs (mfakhri338 — 3 digit) WAJIB lulus',
  checkOf(analyzeCv(EMAIL_CV('mfakhri338@gmail.com')), 'email-profesional')?.score === 2 &&
    strongCheck('email-profesional')?.score === 2,
  `mfakhri338 ${checkOf(analyzeCv(EMAIL_CV('mfakhri338@gmail.com')), 'email-profesional')?.score}/2`,
)
check(
  'Email profesional: nama + 2 digit tahun (budi.santoso95) lulus; nama asli "Cantika" tidak tertandai kata "cantik"',
  checkOf(analyzeCv(EMAIL_CV('budi.santoso95@gmail.com')), 'email-profesional')?.score === 2 &&
    checkOf(analyzeCv(EMAIL_CV('cantika.sari@gmail.com')), 'email-profesional')?.score === 2,
  `budi.santoso95 ${checkOf(analyzeCv(EMAIL_CV('budi.santoso95@gmail.com')), 'email-profesional')?.score}/2, cantika.sari ${checkOf(analyzeCv(EMAIL_CV('cantika.sari@gmail.com')), 'email-profesional')?.score}/2`,
)
check(
  'Email profesional: kata alay (budi.cakepz123) tertandai + pesan menyebut katanya',
  checkOf(analyzeCv(EMAIL_CV('budi.cakepz123@gmail.com')), 'email-profesional')?.score === 0 &&
    (checkOf(analyzeCv(EMAIL_CV('budi.cakepz123@gmail.com')), 'email-profesional')?.message.includes('cakep') ?? false),
  `skor ${checkOf(analyzeCv(EMAIL_CV('budi.cakepz123@gmail.com')), 'email-profesional')?.score}/2`,
)
check(
  'Email profesional: deretan ≥5 digit (andi12345) tertandai; tanpa email → 0',
  checkOf(analyzeCv(EMAIL_CV('andi12345@gmail.com')), 'email-profesional')?.score === 0 &&
    checkOf(analyzeCv('Tanpa email sama sekali.\n\nPengalaman\nKasir — Toko Berkah (2022–2024)\n- Melayani pembeli.'), 'email-profesional')?.score === 0,
  `andi12345 ${checkOf(analyzeCv(EMAIL_CV('andi12345@gmail.com')), 'email-profesional')?.score}/2`,
)

// --- 2+3. Kestabilan karier: job hopping & tumpang tindih ---
const HOPPING_CV = `Joko Pindah
joko.pindah@gmail.com | 0812-9999-8888

Pengalaman
Kasir — Toko A (2020)
- Melayani pembeli.
Staf Toko — Toko B (2021)
- Menata barang.
Admin — PT C (2022)
- Input data harian.
Operator — PT D (2023)
- Mengoperasikan mesin.`
check(
  'Kestabilan karier: 4 peran formal <12 bulan beruntun → job hopping tertandai, jumlah disebut',
  checkOf(analyzeCv(HOPPING_CV), 'kestabilan-karier')?.score === 1 &&
    (checkOf(analyzeCv(HOPPING_CV), 'kestabilan-karier')?.message.includes('4 dari 4 peran formalmu berdurasi singkat') ?? false),
  `skor ${checkOf(analyzeCv(HOPPING_CV), 'kestabilan-karier')?.score}/2`,
)
const OVERLAP_CV = `Rina Ganda
rina.ganda@gmail.com | 0812-9999-7777

Pengalaman
Staf Administrasi — PT Alpha (2020–2023)
- Mengelola arsip dokumen.
Supervisor Gudang — PT Beta (2022–Sekarang)
- Mengawasi tim gudang.`
check(
  'Kestabilan karier: dua peran formal tumpang tindih substansial → tertandai, pasangan disebut',
  checkOf(analyzeCv(OVERLAP_CV), 'kestabilan-karier')?.score === 1 &&
    (checkOf(analyzeCv(OVERLAP_CV), 'kestabilan-karier')?.message.includes('tumpang tindih') ?? false) &&
    (checkOf(analyzeCv(OVERLAP_CV), 'kestabilan-karier')?.message.includes('PT Alpha') ?? false) &&
    (checkOf(analyzeCv(OVERLAP_CV), 'kestabilan-karier')?.message.includes('PT Beta') ?? false),
  `skor ${checkOf(analyzeCv(OVERLAP_CV), 'kestabilan-karier')?.score}/2`,
)
const HOPPING_OVERLAP_CV = `Dedi Kacau
dedi.kacau@gmail.com | 0812-9999-6666

Pengalaman
Kasir — Toko A (2020)
- Melayani pembeli.
Staf — Toko B (2021)
- Menata barang.
Admin — PT C (2022)
- Input data.
Analis — PT D (2022–2024)
- Menganalisis data.
Analis Senior — PT E (2023–2025)
- Memimpin analisis.`
check(
  'Kestabilan karier: job hopping + tumpang tindih bersamaan → 0',
  checkOf(analyzeCv(HOPPING_OVERLAP_CV), 'kestabilan-karier')?.score === 0,
  `skor ${checkOf(analyzeCv(HOPPING_OVERLAP_CV), 'kestabilan-karier')?.score}/2`,
)
const MAGANG_HEAVY_CV = `Sari Magang
sari.magang@gmail.com | 0812-9999-5555

Pengalaman
Magang Administrasi — PT Alpha (2023)
- Membantu arsip dokumen.
Magang Data Entry — PT Beta (2023)
- Menginput data pelanggan.
Staf Administrasi — PT Gamma (2022–2024)
- Mengelola arsip dan laporan.`
check(
  'Kestabilan karier: magang singkat berulang TIDAK dihitung job hopping (penjaga positif-palsu)',
  checkOf(analyzeCv(MAGANG_HEAVY_CV), 'kestabilan-karier')?.score === 2,
  `skor ${checkOf(analyzeCv(MAGANG_HEAVY_CV), 'kestabilan-karier')?.score}/2`,
)
const FREELANCE_OVERLAP_CV = `Tono Lepas
tono.lepas@gmail.com | 0812-9999-4444

Pengalaman
Desainer Grafis — PT Kreatif (2021–2024)
- Membuat materi promosi.
Freelance Desainer (2022–2023)
- Mengerjakan proyek logo klien.`
check(
  'Kestabilan karier: freelance eksplisit yang tumpang tindih dengan pekerjaan utama TIDAK ditandai',
  checkOf(analyzeCv(FREELANCE_OVERLAP_CV), 'kestabilan-karier')?.score === 2,
  `skor ${checkOf(analyzeCv(FREELANCE_OVERLAP_CV), 'kestabilan-karier')?.score}/2`,
)
const PM_CV = `Rudi Manajer
rudi.manajer@gmail.com | 0812-9999-3333

Pengalaman
Project Manager — PT Alpha (2023)
- Memimpin proyek migrasi.
Project Manager — PT Beta (2023)
- Memimpin proyek aplikasi.
Project Manager — PT Gamma (2024)
- Memimpin proyek integrasi.`
check(
  'Kestabilan karier: jabatan "Project Manager" adalah peran formal (bukan entri proyek) — 3 peran singkatnya tetap tertandai',
  checkOf(analyzeCv(PM_CV), 'kestabilan-karier')?.score === 1,
  `skor ${checkOf(analyzeCv(PM_CV), 'kestabilan-karier')?.score}/2`,
)
check(
  'Kestabilan karier: kuat & menengah bersih (2/2); lemah tanpa entri bertanggal → 0',
  strongCheck('kestabilan-karier')?.score === 2 &&
    mediumCheck('kestabilan-karier')?.score === 2 &&
    weakCheck('kestabilan-karier')?.score === 0,
  `kuat ${strongCheck('kestabilan-karier')?.score}/2, menengah ${mediumCheck('kestabilan-karier')?.score}/2 (magangnya tidak dihitung), lemah ${weakCheck('kestabilan-karier')?.score}/2`,
)

// --- 4. Konsistensi klaim pengalaman ---
const CLAIM_CV = (ringkasan: string, entries: string) => `Klaim Nama
klaim.nama@gmail.com | 0812-8888-9999

Ringkasan
${ringkasan}

Pengalaman
${entries}

Pendidikan
SMA Negeri 1 Jakarta (2010 - 2013)`
const claimOver = analyzeCv(
  CLAIM_CV(
    'Staf administrasi dengan pengalaman 10 tahun di bidang perkantoran.',
    'Admin — PT C (2023–2024)\n- Mengelola arsip dokumen.',
  ),
)
check(
  'Konsistensi klaim: klaim 10 tahun vs linimasa ±1 tahun → 0, pesan menyebut klaim vs hitungan',
  checkOf(claimOver, 'konsistensi-klaim')?.score === 0 &&
    (checkOf(claimOver, 'konsistensi-klaim')?.message.includes('10 tahun') ?? false) &&
    (checkOf(claimOver, 'konsistensi-klaim')?.message.includes('sekitar 1 tahun') ?? false),
  `skor ${checkOf(claimOver, 'konsistensi-klaim')?.score}/2`,
)
check(
  'Konsistensi klaim: klaim sesuai linimasa lulus; klaim kata bilangan ("dua tahun") terbaca & lulus',
  checkOf(
    analyzeCv(CLAIM_CV('Staf administrasi dengan pengalaman 3 tahun.', 'Admin — PT C (2021–2024)\n- Mengelola arsip.')),
    'konsistensi-klaim',
  )?.score === 2 &&
    strongCheck('konsistensi-klaim')?.score === 2,
  `klaim 3 vs 3 tahun: ${checkOf(analyzeCv(CLAIM_CV('Staf administrasi dengan pengalaman 3 tahun.', 'Admin — PT C (2021–2024)\n- Mengelola arsip.')), 'konsistensi-klaim')?.score}/2; kuat (klaim "dua tahun" ≤ linimasa 4 tahun): ${strongCheck('konsistensi-klaim')?.score}/2`,
)
check(
  'Konsistensi klaim: tumpang tindih TIDAK dihitung ganda (klaim 7 vs gabungan 2020–2025 = 5 → tertandai)',
  checkOf(
    analyzeCv(
      CLAIM_CV(
        'Analis dengan pengalaman 7 tahun.',
        'Analis — PT A (2020–2023)\n- Menganalisis data.\nAnalis — PT B (2022–2025)\n- Menganalisis data.',
      ),
    ),
    'konsistensi-klaim',
  )?.score === 0,
  'durasi gabungan interval dipakai, bukan jumlah mentah per entri',
)
check(
  'Konsistensi klaim: klaim Inggris "5 years of experience" vs linimasa 0 tahun → 0; tanpa klaim tetapi linimasa berperiode terbaca → lulus 2 dari bukti linimasa (kasus b, keputusan 2026-11-29)',
  checkOf(
    analyzeCv(CLAIM_CV('Data entry specialist with 5 years of experience.', 'Admin — PT C (2024)\n- Input data.')),
    'konsistensi-klaim',
  )?.score === 0 &&
    mediumCheck('konsistensi-klaim')?.score === 2,
  `klaim Inggris ${checkOf(analyzeCv(CLAIM_CV('Data entry specialist with 5 years of experience.', 'Admin — PT C (2024)\n- Input data.')), 'konsistensi-klaim')?.score}/2, menengah (tanpa klaim, berlinimasa) ${mediumCheck('konsistensi-klaim')?.score}/2`,
)

// --- 5. Nama file CV ---
check(
  'Nama file: nama wajar lulus penuh (CV_Budi_Santoso.pdf & BudiSantoso_DataAnalyst.pdf)',
  checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }), 'nama-file')?.score === 2 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'BudiSantoso_DataAnalyst.pdf' }), 'nama-file')?.score === 2,
  `CV_Budi_Santoso ${checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_Santoso.pdf' }), 'nama-file')?.score}/2, BudiSantoso_DataAnalyst ${checkOf(analyzeCv(SAMPLE_CV, { fileName: 'BudiSantoso_DataAnalyst.pdf' }), 'nama-file')?.score}/2`,
)
check(
  'Nama file: generik/asal unduh tertandai 0 (document(1), untitled, CV final bangettt, scan_2024, CV saja)',
  checkOf(analyzeCv(SAMPLE_CV, { fileName: 'document(1).pdf' }), 'nama-file')?.score === 0 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'untitled.pdf' }), 'nama-file')?.score === 0 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV final bangettt.pdf' }), 'nama-file')?.score === 0 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'scan_2024.pdf' }), 'nama-file')?.score === 0 &&
    checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV.pdf' }), 'nama-file')?.score === 0,
  'semua pola nama generik tertandai',
)
check(
  'Nama file: ada nama tetapi sisa penanda draf (CV_Budi_final) → 1; teks tempel tanpa nama file → pemeriksaan tidak terpakai (tidak muncul sama sekali, keputusan 2026-11-29)',
  checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_final.pdf' }), 'nama-file')?.score === 1 &&
    strongCheck('nama-file') === undefined &&
    !strong.strengths.some((c) => c.id === 'nama-file') &&
    !strong.priorities.some((c) => c.id === 'nama-file'),
  `CV_Budi_final ${checkOf(analyzeCv(SAMPLE_CV, { fileName: 'CV_Budi_final.pdf' }), 'nama-file')?.score}/2, tanpa file: pemeriksaan ${strongCheck('nama-file') === undefined ? 'tidak ada' : 'MASIH ADA'}`,
)

// ---------- Kamus bahasa Inggris (persetujuan pengguna 2026-11-25) ----------
// CV berbahasa Inggris dinilai dengan kamus yang setara: kata kerja
// aksi Inggris diperluas, klise Inggris masuk WEAK_PHRASES, salah eja
// Inggris masuk TYPO_WORDS, dan kata ganti "I" berlebihan dinilai
// dengan tiga penjaga anti-positif-palsu. Patokan Indonesia di atas
// sudah terkunci TIDAK bergerak oleh penambahan ini.

const EN_STRONG_CV = `Sarah Wijaya
sarah.wijaya@gmail.com | 0812-3456-7890 | linkedin.com/in/sarahwijaya | github.com/sarahwijaya
Jakarta, Indonesia

Summary
Data analyst with 4 years of experience turning raw operational data into dashboards and decisions for retail and logistics teams. Known for careful validation, clear documentation, and close collaboration with business users across Jakarta and Surabaya offices.

Experience
Data Analyst — PT Nusantara Retail (2022 - Present)
- Built automated sales dashboards in Power BI used by 40 store managers across the region.
- Increased reporting accuracy by 30% by redesigning the data validation pipeline in SQL.
- Delivered a customer churn model that reduced churn by 12% within two quarters.
- Coordinated with the finance team to streamline monthly closing reports, cutting preparation time by 25%.
- Trained 15 new analysts on the internal analytics toolkit and documentation standards.

Junior Data Analyst — PT Logistik Cepat (2020 - 2022)
- Implemented data cleaning scripts in Python that processed 50,000 records per day.
- Produced weekly performance reports for the operations team and presented findings to managers.
- Resolved data discrepancies between warehouse and finance systems through systematic audits.
- Optimized SQL queries that supported the main tracking dashboard, improving load time by 40%.

Education
Bachelor of Statistics — Universitas Indonesia (2016 - 2020)
GPA: 3.85/4.00

Skills
SQL, Python, Power BI, Tableau, Microsoft Excel, Data Modeling, Statistics

Languages
Indonesian (Native), English (Fluent)`

const enStrong = analyzeCv(EN_STRONG_CV)
check(
  'Inggris: CV kuat berbahasa Inggris memperoleh skor tinggi yang wajar',
  enStrong.total >= 85 && enStrong.total <= 98,
  `skor ${enStrong.total}/100 (${enStrong.label})`,
)
check(
  'Inggris: kata kerja aksi Inggris (termasuk delivered/coordinated/implemented/optimized) terhitung penuh',
  checkOf(enStrong, 'kata-kerja-aksi')?.score === 5 &&
    (checkOf(enStrong, 'kata-kerja-aksi')?.message.includes('12 kata kerja aksi berbeda') ?? false),
  `skor ${checkOf(enStrong, 'kata-kerja-aksi')?.score}/5; pesan: ${checkOf(enStrong, 'kata-kerja-aksi')?.message.slice(0, 60)}…`,
)
check(
  'Inggris: CV kuat bersih dari klise & salah eja Inggris (frasa 2/2, kerapian 2/2)',
  checkOf(enStrong, 'frasa-lemah')?.score === 2 && checkOf(enStrong, 'kerapian-bahasa')?.score === 2,
  `frasa ${checkOf(enStrong, 'frasa-lemah')?.score}/2, kerapian ${checkOf(enStrong, 'kerapian-bahasa')?.score}/2`,
)

const EN_CLICHE_CV = `John Doe
john.doe@gmail.com | 0813-1111-2222

Summary
I am a hard worker and a team player. I am a fast learner, self-motivated and detail-oriented. I can work under pressure and I am willing to be placed anywhere.

Experience
Administrative Staff — PT Maju Bersama (2021 - 2023)
- Responsible for data entry and filing documents.
- Responsible for preparing monthly reports for the manager.
- Handled incoming phone calls and emails from customers.

Education
Senior High School — SMA Negeri 2 Bandung (2018 - 2021)

Skills
Microsoft Word, Microsoft Excel, Typing`

const enCliche = analyzeCv(EN_CLICHE_CV)
check(
  'Inggris: CV sarat klise Inggris kehilangan poin frasa lemah (0/2, frasa disebut)',
  checkOf(enCliche, 'frasa-lemah')?.score === 0 &&
    (checkOf(enCliche, 'frasa-lemah')?.message.includes('"responsible for"') ?? false) &&
    (checkOf(enCliche, 'frasa-lemah')?.message.includes('"team player"') ?? false) &&
    (checkOf(enCliche, 'frasa-lemah')?.message.includes('"hard worker"') ?? false),
  `skor ${checkOf(enCliche, 'frasa-lemah')?.score}/2; pesan: ${checkOf(enCliche, 'frasa-lemah')?.message.slice(0, 130)}…`,
)

check(
  'Inggris: salah eja Inggris terdeteksi findTypos dengan koreksi yang benar',
  (() => {
    const found = findTypos('recieve managment experince seperate goverment')
    const byWrong = new Map(found.map((t) => [t.wrong, t.right]))
    return (
      byWrong.get('recieve') === 'receive' &&
      byWrong.get('managment') === 'management' &&
      byWrong.get('experince') === 'experience' &&
      byWrong.get('seperate') === 'separate' &&
      byWrong.get('goverment') === 'government'
    )
  })(),
  'recieve/managment/experince/seperate/goverment tertandai dengan baku yang benar',
)

const EN_TYPO_CV = `Jane Smith
jane.smith@gmail.com | 0813-2222-3333

Summary
Administrative staff with three years of office experience in Jakarta, supporting daily operations and document control for the management team and other departments in the company office environment.

Experience
Administrative Staff — PT Bina Karya (2021 - 2024)
- Recieve and record incoming documents from clients every day.
- Prepared reports for the managment team each week.
- Used my experince to train new staff members on office procedures.

Education
Diploma in Office Administration — Politeknik Negeri Jakarta (2018 - 2021)

Skills
Microsoft Word, Microsoft Excel, Filing, Data Entry`

check(
  'Inggris: salah eja Inggris mengurangi kerapian bahasa (1/2, kata disebut)',
  checkOf(analyzeCv(EN_TYPO_CV), 'kerapian-bahasa')?.score === 1 &&
    (checkOf(analyzeCv(EN_TYPO_CV), 'kerapian-bahasa')?.message.includes('"recieve"') ?? false) &&
    (checkOf(analyzeCv(EN_TYPO_CV), 'kerapian-bahasa')?.message.includes('"managment"') ?? false),
  `skor ${checkOf(analyzeCv(EN_TYPO_CV), 'kerapian-bahasa')?.score}/2; pesan: ${checkOf(analyzeCv(EN_TYPO_CV), 'kerapian-bahasa')?.message.slice(0, 120)}…`,
)

check(
  'Penjaga tabrakan: kata "teh" yang sah dalam kalimat Indonesia TIDAK tertandai salah eja',
  findTypos(
    'setiap pagi saya menyajikan teh manis dan kopi untuk tamu kantor, lalu mencatat kebutuhan dapur dan menyusun laporan harian',
  ).length === 0,
  'kalimat berisi "teh" sebagai minuman menghasilkan 0 temuan typo',
)

const ID_ROMAN_CV = `Rina Amelia
rina.amelia@gmail.com | 0812-7777-8888

Ringkasan
Staf administrasi berpengalaman dengan rekam jejak lomba dan pelatihan yang konsisten selama bekerja di kantor layanan publik daerah.

Pengalaman
Staf Administrasi — Dinas Pendidikan Kota Bandung (2019 - 2024)
- Meraih Juara I lomba administrasi perkantoran tingkat kota pada tahun pertama bekerja.
- Mengikuti pelatihan Tahap I dan Tahap II untuk peningkatan kompetensi staf.
- Menyelesaikan pendidikan Semester I program pelatihan dengan nilai terbaik di kelas.
- Mendapat Peringkat I pada seleksi staf teladan kantor tahun 2022.
- Mengelola arsip dokumen dan melayani tamu yang datang ke kantor setiap hari.

Pendidikan
SMA Negeri 5 Bandung (2016 - 2019)

Keahlian
Microsoft Word, Microsoft Excel, Arsip, Pelayanan`

check(
  'Penjaga "I": CV Indonesia dengan angka Romawi "I" berulang TIDAK dihukum (bukan teks dominan Inggris)',
  !isDominantEnglish(ID_ROMAN_CV) &&
    findFirstPersonIOccurrences(ID_ROMAN_CV).length === 0 &&
    checkOf(analyzeCv(ID_ROMAN_CV), 'kerapian-bahasa')?.score === 2,
  `dominan Inggris: ${isDominantEnglish(ID_ROMAN_CV)}, kemunculan "I" terhitung: ${findFirstPersonIOccurrences(ID_ROMAN_CV).length}, kerapian ${checkOf(analyzeCv(ID_ROMAN_CV), 'kerapian-bahasa')?.score}/2`,
)

const EN_ROMAN_CV = `Michael Chen
michael.chen@gmail.com | 0812-9999-0000

Summary
Training coordinator with experience designing multi-phase programs for the operations team at a logistics company, working with mentors and participants across the region.

Experience
Training Coordinator — PT Global Logistik (2020 - 2024)
- Coordinated Phase I orientation for new staff members in the Jakarta office.
- Designed Part I training modules for the warehouse team and the drivers.
- Delivered Level I certification sessions for supervisors across the company.
- Prepared Semester I coursework for the internal academy program in 2021.

Education
Bachelor of Education — Universitas Negeri Jakarta (2015 - 2019)

Skills
Training Design, Facilitation, Microsoft PowerPoint, Public Speaking`

check(
  'Penjaga "I": CV Inggris dengan angka Romawi "I" (Phase I, Part I, Level I, Semester I) TIDAK terhitung sebagai kata ganti',
  isDominantEnglish(EN_ROMAN_CV) &&
    findFirstPersonIOccurrences(EN_ROMAN_CV).length === 0 &&
    checkOf(analyzeCv(EN_ROMAN_CV), 'kerapian-bahasa')?.score === 2,
  `dominan Inggris: ${isDominantEnglish(EN_ROMAN_CV)}, kemunculan "I" terhitung: ${findFirstPersonIOccurrences(EN_ROMAN_CV).length}, kerapian ${checkOf(analyzeCv(EN_ROMAN_CV), 'kerapian-bahasa')?.score}/2`,
)

const EN_I_OVERUSE_CV = `David Lee
david.lee@gmail.com | 0813-4444-5555

Summary
Sales executive with five years of experience in retail distribution, covering modern trade accounts across Java with a focus on the beverage category and key account management for the company.

Experience
Sales Executive — PT Sumber Minuman (2019 - 2024)
- I managed a portfolio of 25 retail accounts in the Jakarta area.
- I increased sales by 20% in my second year with the company.
- I built strong relationships with store owners and distributors.
- I created monthly sales reports for the regional manager.
- I trained new sales representatives on the ordering system.

Education
Bachelor of Management — Universitas Bina Nusantara (2014 - 2018)

Skills
Sales, Negotiation, Microsoft Excel, Distribution`

check(
  'Inggris: kata ganti "I" berlebihan (5× "I + kata kerja") mengurangi kerapian (1/2, jumlah disebut)',
  isDominantEnglish(EN_I_OVERUSE_CV) &&
    findFirstPersonIOccurrences(EN_I_OVERUSE_CV).length === 5 &&
    checkOf(analyzeCv(EN_I_OVERUSE_CV), 'kerapian-bahasa')?.score === 1 &&
    (checkOf(analyzeCv(EN_I_OVERUSE_CV), 'kerapian-bahasa')?.message.includes('"I" muncul 5 kali') ?? false),
  `kemunculan terhitung: ${findFirstPersonIOccurrences(EN_I_OVERUSE_CV).length}, kerapian ${checkOf(analyzeCv(EN_I_OVERUSE_CV), 'kerapian-bahasa')?.score}/2`,
)
check(
  'Inggris: deteksi bahasa dominan tidak menyala untuk CV Indonesia (contoh bawaan & lemah)',
  !isDominantEnglish(SAMPLE_CV) && !isDominantEnglish(WEAK_CV) && isDominantEnglish(EN_STRONG_CV),
  `kuat ID: ${isDominantEnglish(SAMPLE_CV)}, lemah ID: ${isDominantEnglish(WEAK_CV)}, kuat EN: ${isDominantEnglish(EN_STRONG_CV)}`,
)

// ---------- Bahasa keluaran AI mengikuti bahasa CV (2026-11-28) ----------
// Permintaan pengguna: CV dominan bahasa Inggris → seluruh keluaran AI
// berbahasa Inggris; selain itu tetap bahasa Indonesia seperti sekarang.
// Deteksi tinggal di server (detectCvLanguage pada endpoint) dan
// memakai ulang isDominantEnglish di atas — ambang konservatif yang
// sama, jadi CV campuran/ambigu jatuh ke 'id'. Yang dikunci di sini:
// keputusan detektor, konstruksi prompt per bahasa (standar Inggris
// sejajar standar Indonesia yang dikunci di section prompt), prompt
// bawaan Indonesia yang tidak berubah, dan handler sungguhan yang
// meneruskan prompt + system prompt Inggris ke upstream untuk CV
// Inggris (fetch distub — tanpa panggilan jaringan).
const MIXED_LANG_CV = `Andi Pratama
andi.pratama@gmail.com | 0812-1111-2222 | Jakarta

Ringkasan
Lulusan administrasi yang terbiasa bekerja dengan data dan dokumen untuk tim operasional di perusahaan distribusi, dan saya bertanggung jawab atas laporan yang rapi untuk atasan setiap minggu.

Pengalaman
Staf Administrasi — PT Karya Distribusi (2021 - 2023)
- Mengelola arsip dokumen perusahaan dan membuat laporan untuk tim setiap hari.
- Membantu proses data dengan teliti selama periode audit tahunan.

Pendidikan
SMK Negeri 2 Jakarta — Administrasi Perkantoran (2018 - 2021)

Keahlian
Microsoft Excel, Microsoft Word, Data Entry. Skills include data analysis and reporting for the team with dashboards.`
check(
  'Bahasa AI: detektor server — CV Inggris dominan → en; Indonesia & campuran ambigu → id',
  detectCvLanguage(EN_STRONG_CV) === 'en' &&
    detectCvLanguage(MEDIUM_CV) === 'id' &&
    detectCvLanguage(SAMPLE_CV) === 'id' &&
    detectCvLanguage(WEAK_CV) === 'id' &&
    detectCvLanguage(MIXED_LANG_CV) === 'id' &&
    !isDominantEnglish(MIXED_LANG_CV),
  `kuat EN: ${detectCvLanguage(EN_STRONG_CV)}, menengah ID: ${detectCvLanguage(MEDIUM_CV)}, campuran: ${detectCvLanguage(MIXED_LANG_CV)}`,
)
const promptEnFull = buildPrompt(EN_STRONG_CV, 'Data Analyst', '', ORCH_CHECKS.slice(0, 2), roleCtx, 'full', 'en')
const promptEnCore = buildPrompt(EN_STRONG_CV, 'Data Analyst', '', ORCH_CHECKS, roleCtx, 'core', 'en')
const fixPromptEn = buildFixPrompt(EN_STRONG_CV, 'Data Analyst', ORCH_CHECKS.slice(0, 2), roleCtx, 'en')
check(
  'Bahasa AI: prompt Inggris mengunci keluaran Inggris penuh + standar kualitas yang sama',
  promptEnFull.includes('Write the ENTIRE response in clear, supportive English') &&
    promptEnFull.includes('strongest qualification first') &&
    promptEnFull.includes('MANDATORY flow') &&
    promptEnFull.includes('SPECIFIC') &&
    promptEnFull.includes('REASON') &&
    promptEnFull.includes('ACTION') &&
    promptEnFull.includes('NO weak phrases/clichés') &&
    promptEnFull.includes('hard worker') &&
    promptEnFull.includes('[id: cek-1]') &&
    !promptEnFull.includes('Seluruh jawaban dalam Bahasa Indonesia') &&
    promptEnCore.includes('"perbaikanLengkap": []') &&
    promptEnCore.includes('MANDATORY flow') &&
    fixPromptEn.includes('Write the ENTIRE response in clear, supportive English') &&
    fixPromptEn.includes('[id: cek-2]') &&
    !fixPromptEn.includes('[id: cek-3]') &&
    !fixPromptEn.includes('Seluruh jawaban dalam Bahasa Indonesia'),
  'alur 4 langkah, pola kekurangan tiga unsur, anti-klise Inggris, dan perintah bahasa penuh ada di prompt inti maupun batch',
)
check(
  'Bahasa AI: jalur bawaan tetap Indonesia persis seperti sebelumnya; system prompt mengikuti bahasa',
  buildPrompt(MEDIUM_CV, 'Data Analyst', '', [], roleCtx).includes(
    'Seluruh jawaban dalam Bahasa Indonesia yang jelas dan suportif.',
  ) &&
    buildFixPrompt(MEDIUM_CV, 'Data Analyst', ORCH_CHECKS.slice(0, 1), roleCtx).includes(
      'Seluruh jawaban dalam Bahasa Indonesia yang jelas dan suportif.',
    ) &&
    buildPrompt(MEDIUM_CV, '', '', [], null, 'full', 'id') === buildPrompt(MEDIUM_CV, '', '', [], null) &&
    systemPromptFor('id').includes('berbahasa Indonesia') &&
    systemPromptFor('en').includes('Write every string value in English'),
  'parameter bahasa bawaan id menghasilkan prompt yang identik dengan perilaku lama',
)
check(
  'Bahasa AI: kartu AI menyebut bahasa hasil mengikuti bahasa CV',
  appTsxText.includes('Bahasa hasil mengikuti bahasa CV-mu'),
  'satu baris jujur di paragraf kepala kartu Analisis AI',
)
// Handler sungguhan dengan fetch distub: CV Inggris harus mengirim
// system prompt + prompt Inggris ke upstream, CV Indonesia sebaliknya.
const langSavedKey = process.env.OPENROUTER_API_KEY
process.env.OPENROUTER_API_KEY = 'kunci-uji-bahasa'
const langCaptured: { system: string; user: string }[] = []
const originalFetch = globalThis.fetch
globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
  const body = JSON.parse(String(init?.body ?? '{}')) as {
    messages?: { role: string; content: string }[]
  }
  langCaptured.push({
    system: body.messages?.find((m) => m.role === 'system')?.content ?? '',
    user: body.messages?.find((m) => m.role === 'user')?.content ?? '',
  })
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              ringkasan: 'A solid CV with quantified achievements.',
              saranPenulisanUlang: [],
              kekurangan: [],
              saranRingkasan: '',
              perbaikanLengkap: [],
              penilaianPosisi: '',
            }),
          },
        },
      ],
    }),
  }
}) as typeof fetch
async function callHandlerForLanguage(ip: string, cvText: string): Promise<number> {
  let status = 0
  const res = {
    status(code: number) {
      status = code
      return this
    },
    json() {},
    setHeader() {},
    write() {
      return true
    },
    end() {},
  }
  await handler(
    { method: 'POST', headers: { 'x-real-ip': ip }, body: { cvText, mode: 'core' }, socket: {} } as never,
    res as never,
  )
  return status
}
const langStatusEn = await callHandlerForLanguage('203.0.113.10', EN_STRONG_CV)
const langStatusId = await callHandlerForLanguage('203.0.113.11', MEDIUM_CV)
globalThis.fetch = originalFetch
if (langSavedKey === undefined) delete process.env.OPENROUTER_API_KEY
else process.env.OPENROUTER_API_KEY = langSavedKey
check(
  'Bahasa AI: handler meneruskan prompt Inggris untuk CV Inggris, Indonesia untuk CV Indonesia',
  langStatusEn === 200 &&
    langStatusId === 200 &&
    langCaptured.length === 2 &&
    langCaptured[0].system.includes('Write every string value in English') &&
    langCaptured[0].user.includes('Write the ENTIRE response in clear, supportive English') &&
    langCaptured[1].system.includes('berbahasa Indonesia') &&
    langCaptured[1].user.includes('Seluruh jawaban dalam Bahasa Indonesia'),
  `status EN ${langStatusEn}/ID ${langStatusId}; panggilan upstream tertangkap: ${langCaptured.length}`,
)

// ---------- Satuan & format Inggris pada hasil terukur (2026-11-25) ----------
// Penghitung hasil terukur kini juga mengenali satuan Inggris (users,
// records, downloads, ...), angka ribuan koma (50,000 / 1,200,000),
// nominal $/USD, notasi K (50K users, $10K), dan pengganda Nx — sejajar
// perlakuan satuan Indonesia & Rp yang sudah ada, TANPA mengubah ambang
// pemeriksaan (≥3 tetap penuh) dan tanpa mengubah hitungan teks
// Indonesia. Patokan Indonesia di atas sudah terkunci TIDAK bergerak.

const EN_MEASURABLE_CV = `David Chen
david.chen@gmail.com | 0813-4444-5555 | linkedin.com/in/davidchen
Jakarta, Indonesia

Summary
Operations specialist with broad experience in data processing, user support, and community program administration for growing companies in Indonesia.

Experience
Operations Specialist — PT Data Karya (2021 - Present)
- Processed 50,000 records per day for the operations team.
- Supported 15 users across two office branches.
- Managed an annual community budget of $20,000 with full accountability.
- Grew the help-center channel to 50K downloads in the first year.

Education
Bachelor of Information Systems — Universitas Gadjah Mada (2015 - 2019)

Skills
Data Entry, Microsoft Excel, SQL, Customer Support`

const enMeasurable = analyzeCv(EN_MEASURABLE_CV)
check(
  'Inggris: satuan & format Inggris terhitung sebagai hasil terukur (50,000 records; 15 users; $20,000; 50K downloads = 4)',
  checkOf(enMeasurable, 'hasil-terukur')?.score === 5 &&
    (checkOf(enMeasurable, 'hasil-terukur')?.message.includes('Ditemukan 4 angka pencapaian') ?? false),
  `skor ${checkOf(enMeasurable, 'hasil-terukur')?.score}/5; pesan: ${checkOf(enMeasurable, 'hasil-terukur')?.message.slice(0, 60)}…`,
)

const EN_MULTIPLIER_CV = `Tom Reed
tom.reed@gmail.com | 0813-7777-8888

Summary
Growth staff with experience in reseller partnerships and onboarding improvements for digital products in Indonesia.

Experience
Growth Staff — PT Tumbuh Bersama (2022 - Present)
- Grew revenue 3x year over year through reseller partnerships.
- Improved activation 2x within one quarter after onboarding changes.

Education
Bachelor of Business — Universitas Padjadjaran (2016 - 2020)

Skills
Marketing, Partnerships, Microsoft Excel`

check(
  'Inggris: pengganda Nx terhitung sebagai hasil terukur (3x & 2x = 2)',
  checkOf(analyzeCv(EN_MULTIPLIER_CV), 'hasil-terukur')?.score === 3 &&
    (checkOf(analyzeCv(EN_MULTIPLIER_CV), 'hasil-terukur')?.message.includes('Ditemukan 2 angka pencapaian') ?? false),
  `skor ${checkOf(analyzeCv(EN_MULTIPLIER_CV), 'hasil-terukur')?.score}/5; pesan: ${checkOf(analyzeCv(EN_MULTIPLIER_CV), 'hasil-terukur')?.message.slice(0, 60)}…`,
)

const EN_GUARD_CV = `Anna Cole
anna.cole@gmail.com | 0813-8888-9999

Summary
Administrative assistant with experience in document filing, front desk support, and archive work for offices in Jakarta.

Experience
Admin Assistant — PT Arsip (2019 - 2021)
- Filed documents for the class of 2020 students archive project.
- Used version 2.0 of the internal filing application every day.
- Prepared 3x4 ID photos for new employee files.
- Updated the 24x7 service desk documentation binder.

Education
Senior High School — SMA Negeri 5 Jakarta (2016 - 2019)

Skills
Filing, Microsoft Word, Microsoft Excel`

check(
  'Penjaga Inggris: tahun polos (2020 students), nomor versi (2.0), pas foto 3x4, dan 24x7 TIDAK terhitung hasil terukur',
  checkOf(analyzeCv(EN_GUARD_CV), 'hasil-terukur')?.score === 0 &&
    (checkOf(analyzeCv(EN_GUARD_CV), 'hasil-terukur')?.message.includes('Ditemukan 0 angka pencapaian') ?? false),
  `skor ${checkOf(analyzeCv(EN_GUARD_CV), 'hasil-terukur')?.score}/5; pesan: ${checkOf(analyzeCv(EN_GUARD_CV), 'hasil-terukur')?.message.slice(0, 60)}…`,
)

const ID_FORMAT_GUARD_CV = `Bambang Sutrisno
bambang.s@gmail.com | 0812-1212-3434

Ringkasan
Staf penjualan berpengalaman melayani pelanggan ritel dan mengelola anggaran promosi toko.

Pengalaman
Staf Penjualan — PT Ritel Jaya (2022 - 2024)
- Melayani 50,5 ribu pelanggan dan mengelola anggaran Rp 2.500.000 untuk 15 orang.

Pendidikan
SMA Negeri 3 Semarang (2016 - 2019)

Keahlian
Penjualan, Microsoft Excel, Kasir`

check(
  'Penjaga Indonesia: hitungan format khas Indonesia TIDAK berubah (50,5 ribu + 15 orang = 2; Rp titik-ribuan seperti perilaku lama)',
  checkOf(analyzeCv(ID_FORMAT_GUARD_CV), 'hasil-terukur')?.score === 3 &&
    (checkOf(analyzeCv(ID_FORMAT_GUARD_CV), 'hasil-terukur')?.message.includes('Ditemukan 2 angka pencapaian') ?? false),
  `skor ${checkOf(analyzeCv(ID_FORMAT_GUARD_CV), 'hasil-terukur')?.score}/5; pesan: ${checkOf(analyzeCv(ID_FORMAT_GUARD_CV), 'hasil-terukur')?.message.slice(0, 60)}…`,
)

const EN_PERSONAL_MEAS_CV = `Lisa Park
lisa.park@gmail.com | 0813-6666-7777

Summary
Data entry specialist with experience in high-volume document processing and archive management for logistics companies in Jakarta and Bekasi.

Experience
Data Entry Specialist — PT Arsip Data (2022 - Present)
- Processed 50,000 records per day for the logistics documentation team.
- Verified document completeness before forwarding files to the archive team.

Archive Assistant — PT Simpan Karya (2020 - 2022)
- Filed incoming documents into the company archive system.
- Helped coworkers locate archived files whenever they requested them.

Education
Bachelor of Library Science — Universitas Indonesia (2016 - 2020)

Skills
Data Entry, Microsoft Excel, Archive Management`

const enPersonalEntries = getExperienceEntryDetails(EN_PERSONAL_MEAS_CV)
const enPersonalMeas = buildPersonalExamples(
  analyzeCv(EN_PERSONAL_MEAS_CV),
  EN_PERSONAL_MEAS_CV,
  '',
)['hasil-terukur']
check(
  'Inggris: contoh personal hasil-terukur memakai penemu yang sama (entri berangka Inggris terhitung; contoh mengutip entri tanpa angka)',
  enPersonalEntries[0]?.measurableCount === 1 &&
    enPersonalEntries[1]?.measurableCount === 0 &&
    !!enPersonalMeas &&
    enPersonalMeas.kutipanAsli.includes('Filed incoming documents') &&
    !enPersonalMeas.kutipanAsli.includes('50,000'),
  `entri per entri: ${enPersonalEntries.map((e) => e.measurableCount).join(', ')}; kutipan: ${enPersonalMeas?.kutipanAsli ?? '(tidak ada)'}`,
)

// ---------- Combobox posisi: daftar pilihan turunan + pemfilteran ----------
// Pilihan berasal dari kamus skill (examples.ts) + glosarium
// (jobGlossary.ts); tidak boleh ada duplikat, harus terurut alfabetis,
// dan label fallback "Umum / Fresh Graduate" bukan posisi — tidak ikut.
{
  const keys = ROLE_OPTIONS.map((o) => o.value.toLowerCase())
  check(
    'Combobox: pilihan tanpa duplikat & terurut alfabetis',
    new Set(keys).size === keys.length &&
      keys.every((k, i) => i === 0 || keys[i - 1] < k),
    `${ROLE_OPTIONS.length} pilihan unik terurut`,
  )
  check(
    'Combobox: memuat peran kamus & nama lengkap glosarium, tanpa label fallback',
    ROLE_OPTIONS.some((o) => o.value === 'Data Analyst') &&
      ROLE_OPTIONS.some((o) => o.value === 'Quality Control') &&
      !ROLE_OPTIONS.some((o) => o.value.includes('Umum')),
    'Data Analyst & Quality Control ada; "Umum / Fresh Graduate" tidak ikut',
  )
  check(
    'Combobox: singkatan tergabung per nama (R&D + RND satu pilihan)',
    ROLE_OPTIONS.filter((o) => o.value === 'Research and Development').length === 1 &&
      ROLE_OPTIONS.find((o) => o.value === 'Research and Development')!.abbrs.length === 2,
    'satu entri "Research and Development" membawa dua singkatan',
  )
  check(
    'Combobox: ketik "qc" menemukan Quality Control lewat singkatan',
    filterRoleOptions('qc')[0]?.value === 'Quality Control',
    `hasil: ${filterRoleOptions('qc').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: ketik "spv" menemukan Supervisor lewat singkatan',
    filterRoleOptions('spv')[0]?.value === 'Supervisor',
    `hasil: ${filterRoleOptions('spv').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: ketik "rnd" menemukan Research and Development',
    filterRoleOptions('rnd')[0]?.value === 'Research and Development',
    `hasil: ${filterRoleOptions('rnd').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: ketik nama menemukan peran terkait, terurut',
    JSON.stringify(filterRoleOptions('quality').map((o) => o.value)) ===
      JSON.stringify(['Quality Assurance', 'Quality Control', 'Quality Engineer']),
    `hasil: ${filterRoleOptions('quality').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: "fullstack"/"full stack"/"full-stack" menemukan Full Stack Developer (regresi laporan 2026-11-25)',
    filterRoleOptions('fullstack')[0]?.value === 'Full Stack Developer' &&
      filterRoleOptions('full stack')[0]?.value === 'Full Stack Developer' &&
      filterRoleOptions('full-stack')[0]?.value === 'Full Stack Developer' &&
      filterRoleOptions('full')[0]?.value === 'Full Stack Developer' &&
      getRoleSkills('Full Stack Developer').id === 'full-stack' &&
      getRoleSkills('fullstack').id === 'full-stack',
    `fullstack: ${filterRoleOptions('fullstack').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: ketikan tanpa spasi menemukan peran multi-kata lain ("dataanalyst", "qualitycontrol")',
    filterRoleOptions('dataanalyst')[0]?.value === 'Data Analyst' &&
      filterRoleOptions('qualitycontrol')[0]?.value === 'Quality Control' &&
      filterRoleOptions('backenddeveloper')[0]?.value === 'Backend Developer',
    `dataanalyst: ${filterRoleOptions('dataanalyst').map((o) => o.value).join(', ')}`,
  )
  check(
    'Combobox: ketikan kosong mengembalikan semua pilihan; ketikan asing kosong',
    filterRoleOptions('').length === ROLE_OPTIONS.length &&
      filterRoleOptions('xyzqq-tidak-ada').length === 0,
    'kosong = daftar penuh (teks bebas tetap sah di luar daftar)',
  )
  check(
    'Peran Mobile Developer: variasi masukan terdeteksi ke peran mobile (persetujuan pengguna 2026-11-25)',
    getRoleSkills('Mobile Developer').id === 'mobile-developer' &&
      getRoleSkills('mobile').id === 'mobile-developer' &&
      getRoleSkills('Android').id === 'mobile-developer' &&
      getRoleSkills('iOS Developer').id === 'mobile-developer' &&
      getRoleSkills('React Native Developer').id === 'mobile-developer' &&
      getRoleSkills('Mobile Developer').label === 'Mobile Developer' &&
      getRoleSkills('Mobile Developer').skills.length === 10 &&
      getRoleSkills('Mobile Developer').skills.includes('Flutter & Dart') &&
      getRoleSkills('Mobile Developer').skills.includes('Kotlin'),
    `Mobile→${getRoleSkills('Mobile Developer').id}, Android→${getRoleSkills('Android Developer').id}, iOS→${getRoleSkills('iOS Developer').id}`,
  )
  check(
    'Combobox: "Mobile Developer" pilihan ke-100; "mobile"/"mobiledeveloper"/"android" menemukannya',
    ROLE_OPTIONS.length === 100 &&
      ROLE_OPTIONS.some((o) => o.value === 'Mobile Developer') &&
      filterRoleOptions('mobile')[0]?.value === 'Mobile Developer' &&
      filterRoleOptions('mobiledeveloper')[0]?.value === 'Mobile Developer' &&
      filterRoleOptions('android')[0]?.value === 'Mobile Developer',
    `jumlah: ${ROLE_OPTIONS.length}; android: ${filterRoleOptions('android').map((o) => o.value).join(', ')}`,
  )
}

// ---------- Saklar bahasa antarmuka (i18n) — 2026-11-28 ----------
// Invarian: mode 'id' byte-identical (seluruh uji lama di atas), mode
// 'en' hanya mengganti teks — skor & rincian per aspek identik.
{
  const parityFixtures: { name: string; cv: string; opts?: object }[] = [
    { name: 'kuat', cv: SAMPLE_CV },
    { name: 'menengah', cv: MEDIUM_CV },
    { name: 'lemah', cv: WEAK_CV },
    { name: 'demo lemah', cv: DEMO_WEAK_CV },
    { name: 'klise', cv: CLICHE_CV },
    { name: 'dangkal', cv: SHALLOW_CV },
    { name: 'format campur', cv: MIXED_FORMAT_CV },
    { name: 'bahasa berantakan', cv: MESSY_LANG_CV },
    { name: 'sertifikasi+bahasa', cv: CERT_LANG_CV },
    { name: 'saya berlebihan', cv: SAYA_CV },
    { name: 'bullet naratif', cv: BULLET_CV },
    { name: 'panjang berlebih', cv: LONG_CV },
    { name: 'inggris kuat', cv: EN_STRONG_CV },
    { name: 'kuat + peran', cv: SAMPLE_CV, opts: { targetRole: 'Data Analyst' } },
    { name: 'demo + peran', cv: DEMO_WEAK_CV, opts: { targetRole: 'Kasir' } },
    {
      name: 'kuat + lowongan',
      cv: SAMPLE_CV,
      opts: {
        targetRole: 'Data Analyst',
        jobDesc:
          'Dicari Data Analyst: menguasai SQL, Python, Excel, dashboard, visualisasi data, dan analisis statistik untuk kebutuhan bisnis.',
      },
    },
  ]
  const parityBreaks: string[] = []
  for (const f of parityFixtures) {
    const idR = analyzeCv(f.cv, f.opts)
    const enR = analyzeCv(f.cv, { ...f.opts, lang: 'en' })
    const sameShape =
      idR.total === enR.total &&
      idR.wordCount === enR.wordCount &&
      idR.jobMatchApplied === enR.jobMatchApplied &&
      idR.aspects.length === enR.aspects.length &&
      idR.aspects.every(
        (a, i) =>
          a.score === enR.aspects[i].score &&
          a.max === enR.aspects[i].max &&
          a.checks.length === enR.aspects[i].checks.length &&
          a.checks.every(
            (c, j) =>
              c.id === enR.aspects[i].checks[j].id &&
              c.score === enR.aspects[i].checks[j].score &&
              c.max === enR.aspects[i].checks[j].max &&
              c.status === enR.aspects[i].checks[j].status,
          ),
      )
    if (!sameShape) parityBreaks.push(f.name)
  }
  check(
    'i18n: paritas skor id/en untuk semua CV fixture (total, per aspek, per pemeriksaan identik)',
    parityBreaks.length === 0,
    parityBreaks.length ? `berbeda: ${parityBreaks.join(', ')}` : `${parityFixtures.length} fixture identik`,
  )

  const enStrong = analyzeCv(EN_STRONG_CV, { lang: 'en' })
  const enAspects = enStrong.aspects.map((a) => a.name)
  check(
    'i18n: mode en menghasilkan nama aspek & label putusan bahasa Inggris',
    JSON.stringify(enAspects) ===
      JSON.stringify(['Contact', 'Summary', 'Experience', 'Education', 'Skills', 'Format & ATS']) &&
      enStrong.label === 'Ready to Apply' &&
      enStrong.aspects[0].checks[0].title === 'Valid email',
    `aspek: ${enAspects.join(' | ')}; label: ${enStrong.label}`,
  )

  const ID_MARKERS = [
    'tidak ditemukan', 'Ditemukan', 'Cantumkan', 'Ringkasan', 'Pengalaman',
    'Keahlian', 'Pendidikan', 'Kecocokan', 'Sangat Siap', 'Perlu Perbaikan',
    'Sudah Bagus', 'Dirombak', 'Belum ada', 'Bagian pengalaman', 'rekruter',
    'Idealnya', 'Gunakan minimal', 'poin penuh', 'Bahasa Inggris —',
  ]
  const enBlob = [
    enStrong.label,
    enStrong.roleWarning ?? '',
    ...enStrong.aspects.flatMap((a) => [
      a.name,
      ...a.checks.flatMap((c) => [c.title, c.message]),
    ]),
  ].join('\n')
  const leaked = ID_MARKERS.filter((m) => enBlob.includes(m))
  check(
    'i18n: keluaran en untuk CV Inggris bersih dari frasa penanda Indonesia (di luar kutipan CV)',
    leaked.length === 0,
    leaked.length ? `bocor: ${leaked.join(' | ')}` : 'tidak ada frasa Indonesia pada label/aspek/judul/pesan',
  )

  const enSample = analyzeCv(SAMPLE_CV, { lang: 'en', targetRole: 'Data Analyst' })
  const enSampleBlob = enSample.aspects
    .flatMap((a) => a.checks.map((c) => `${c.title}: ${c.message}`))
    .join('\n')
  check(
    'i18n: mode en untuk CV Indonesia — judul & pesan pemeriksaan lintas aspek berbahasa Inggris',
    enSample.aspects.map((a) => a.name).join('|') ===
      'Contact|Summary|Experience|Education|Skills|Format & ATS' &&
      enSampleBlob.includes('Valid email') &&
      !enSampleBlob.includes('Email terbaca') &&
      !enSampleBlob.includes('Bagian pengalaman kerja ditemukan'),
    `label: ${enSample.label}; aspek pertama: ${enSample.aspects[0].name}`,
  )

  check(
    'i18n: contoh generik mengikuti bahasa',
    getCheckExample('hasil-terukur', 'en') !== null &&
      getCheckExample('hasil-terukur', 'en')!.catatan.includes('square brackets') &&
      getCheckExample('hasil-terukur')!.catatan.includes('kurung siku') &&
      Object.keys(CHECK_EXAMPLES_EN).length === Object.keys(CHECK_EXAMPLES).length,
    `contoh en: ${Object.keys(CHECK_EXAMPLES_EN).length}/${Object.keys(CHECK_EXAMPLES).length} entri`,
  )

  const allSkills = [...ROLE_SKILLS, FALLBACK_ROLE_SKILLS].flatMap((r) => r.skills)
  const untranslated = [...new Set(allSkills)].filter((s) => !(s in SKILL_DISPLAY_EN))
  check(
    'i18n: label peran & nama skill tampilan Inggris tersedia tanpa mengubah data pencocokan',
    getRoleSkills('Staff Administrasi', 'en').label === 'Administration / Office Admin' &&
      getRoleSkills('', 'en').label === 'General / Fresh Graduate' &&
      getRoleSkills('QC', 'en').label === 'Quality Control / Quality Assurance' &&
      JSON.stringify(getRoleSkills('Data Analyst', 'en').skills) ===
        JSON.stringify(getRoleSkills('Data Analyst').skills) &&
      skillDisplayName('Visualisasi Data', 'en') === 'Data Visualization' &&
      skillDisplayName('Visualisasi Data', 'id') === 'Visualisasi Data' &&
      untranslated.length === 0,
    untranslated.length ? `skill tanpa padanan: ${untranslated.join(', ')}` : `${new Set(allSkills).size} skill punya padanan tampilan`,
  )

  check(
    'i18n: glosarium — perluasan Inggris hanya untuk tampilan, mode id tidak berubah',
    expandJobTitle('K3', 'en') === 'Occupational Health and Safety' &&
      expandJobTitle('WH', 'en') === 'Warehouse Staff' &&
      expandJobTitle('K3') === 'Keselamatan dan Kesehatan Kerja' &&
      historyRoleLabel('WH', 'en') === 'Warehouse Staff' &&
      historyRoleLabel('WH') === 'Staf Gudang',
    `K3 en: ${expandJobTitle('K3', 'en')}; WH en: ${expandJobTitle('WH', 'en')}`,
  )

  const demoEnResult = analyzeCv(DEMO_WEAK_CV, { lang: 'en' })
  const pEn = buildPersonalExamples(demoEnResult, DEMO_WEAK_CV, '', 'en')
  const pId = buildPersonalExamples(demoResult, DEMO_WEAK_CV, '')
  const sharedIds = Object.keys(pId).filter((id) => id in pEn)
  check(
    'i18n: contoh personal mode en — catatan Inggris, kutipan CV tetap apa adanya',
    sharedIds.length > 0 &&
      sharedIds.every((id) => pEn[id]!.kutipanAsli === pId[id]!.kutipanAsli) &&
      Object.values(pEn).every((e) => !e.catatan.includes('kurung siku')) &&
      Object.values(pEn).some((e) => e.catatan.includes('square brackets')),
    `${sharedIds.length} contoh personal dibandingkan; kutipan identik`,
  )

  check(
    'i18n: riwayat — kata delta, tanggal, dan perbandingan lintas bahasa',
    scoreDelta(57, 73, 'en').word === 'Up' &&
      scoreDelta(73, 57, 'en').word === 'Down' &&
      scoreDelta(60, 60, 'en').word === 'Unchanged' &&
      formatHistoryDate('2026-05-21T10:00:00', 'en').includes('May') &&
      formatHistoryDate('2026-05-21T10:00:00').includes('Mei'),
    `en: ${formatHistoryDate('2026-05-21T10:00:00', 'en')}; id: ${formatHistoryDate('2026-05-21T10:00:00')}`,
  )

  const idEntry = entryFromResult(strong, 'Data Analyst')
  const enEntry = entryFromResult(analyzeCv(SAMPLE_CV, { lang: 'en' }), 'Data Analyst')
  const crossDeltas = aspectDeltas(idEntry, enEntry)
  check(
    'i18n: entri riwayat lintas bahasa tetap terbandingkan (nama aspek kanonik)',
    crossDeltas.every((a) => a.previous !== null && a.delta === 0) &&
      !compositionDiffers(idEntry, enEntry),
    `${crossDeltas.length} aspek terpasangkan lintas bahasa`,
  )

  check(
    'i18n: teks WhatsApp & laporan mengikuti bahasa antarmuka, nominal tidak berubah',
    decodeURIComponent(adminContactHref(7, 'en')).includes('I have paid Rp5.007') &&
      decodeURIComponent(adminContactHref(7)).includes('Saya sudah membayar') &&
      decodeURIComponent(adminContactHref(7, 'en')).includes('token code') &&
      buildReportText(enStrong, { lang: 'en' }).includes('CV SCREENING RESULTS') &&
      buildReportText(enStrong, { lang: 'en' }).includes('TOP FIXES') &&
      buildReportText(strong).includes('HASIL SCREENING CV') &&
      buildReportText(strong).includes('PRIORITAS PERBAIKAN'),
    'wa en memuat nominal Rp5.007 yang sama; heading laporan dwibahasa',
  )

  check(
    'i18n: saklar bahasa terpasang di App (kunci penyimpanan + segmented control + judul dokumen)',
    appTsxText.includes('screening-cv:ui-lang:v1') &&
      appTsxText.includes('lang-switch') &&
      appTsxText.includes('document.title') &&
      appTsxText.includes('setLang'),
    'saklar ID|EN persisten di localStorage screening-cv:ui-lang:v1',
  )
}

// ---------- Banyak posisi (maks 3, skor best-match) — 2026-11-28 ----------
// Keputusan pengguna: posisi yang dilamar bisa dipilih lebih dari satu;
// skor relevansi mengikuti posisi yang PALING COCOK. Pembuktian memakai
// CV menengah (Budi, administrasi): 'Administrasi' cocok kuat,
// 'Data Analyst' tidak — jadi run dua posisi harus sama persis dengan
// run posisi terbaiknya saja, dari urutan mana pun.
{
  const relScore = (r: typeof medium, id: string) =>
    r.aspects.flatMap((a) => a.checks).find((c) => c.id === id)?.score

  const adminOnly = analyzeCv(MEDIUM_CV, { targetRole: 'Administrasi' })
  const daOnly = analyzeCv(MEDIUM_CV, { targetRole: 'Data Analyst' })
  check(
    'Banyak posisi: prasyarat pembuktian — Administrasi memang lebih cocok dari Data Analyst untuk CV ini',
    (relScore(adminOnly, 'relevansi-pengalaman') ?? 0) >
      (relScore(daOnly, 'relevansi-pengalaman') ?? 0),
    `pengalaman: admin ${relScore(adminOnly, 'relevansi-pengalaman')} vs data analyst ${relScore(daOnly, 'relevansi-pengalaman')}`,
  )

  // (a) Posisi kedua lebih cocok → sama dengan run posisi kedua saja.
  const multiSecondBest = analyzeCv(MEDIUM_CV, {
    targetRoles: ['Data Analyst', 'Administrasi'],
  })
  check(
    'Banyak posisi (a): posisi kedua terbaik → skor relevansi & total = run posisi kedua saja',
    relScore(multiSecondBest, 'relevansi-ringkasan') ===
      relScore(adminOnly, 'relevansi-ringkasan') &&
      relScore(multiSecondBest, 'relevansi-pengalaman') ===
        relScore(adminOnly, 'relevansi-pengalaman') &&
      multiSecondBest.total === adminOnly.total &&
      multiSecondBest.relevanceWinners.pengalaman === 'Administrasi',
    `total multi ${multiSecondBest.total} vs admin-saja ${adminOnly.total}; pemenang pengalaman: ${multiSecondBest.relevanceWinners.pengalaman}`,
  )

  // (b) Posisi pertama yang terbaik → sama dengan run posisi pertama saja.
  const multiFirstBest = analyzeCv(MEDIUM_CV, {
    targetRoles: ['Administrasi', 'Data Analyst'],
  })
  check(
    'Banyak posisi (b): posisi pertama terbaik → skor relevansi & total = run posisi pertama saja',
    relScore(multiFirstBest, 'relevansi-ringkasan') ===
      relScore(adminOnly, 'relevansi-ringkasan') &&
      relScore(multiFirstBest, 'relevansi-pengalaman') ===
        relScore(adminOnly, 'relevansi-pengalaman') &&
      multiFirstBest.total === adminOnly.total &&
      multiFirstBest.relevanceWinners.pengalaman === 'Administrasi' &&
      multiFirstBest.relevanceWinners.ringkasan === 'Administrasi',
    `total multi ${multiFirstBest.total} vs admin-saja ${adminOnly.total}; pemenang: ringkasan ${multiFirstBest.relevanceWinners.ringkasan}, pengalaman ${multiFirstBest.relevanceWinners.pengalaman}`,
  )

  // Daftar satu elemen lewat targetRoles === jalur targetRole lama,
  // byte-identical (termasuk relevanceWinners).
  check(
    'Banyak posisi: targetRoles 1 elemen identik dengan targetRole lama',
    JSON.stringify(analyzeCv(MEDIUM_CV, { targetRoles: ['Administrasi'] })) ===
      JSON.stringify(adminOnly) &&
      JSON.stringify(analyzeCv(MEDIUM_CV, { targetRoles: [] })) ===
        JSON.stringify(analyzeCv(MEDIUM_CV)),
    'jalur lama tidak berubah sedikit pun',
  )

  // Contoh personal mengikuti best-match: pemeriksaan yang lolos karena
  // posisi kedua tidak lagi menghasilkan contoh perbaikan.
  check(
    'Banyak posisi: contoh personal mengikuti hasil best-match',
    buildPersonalExamples(daOnly, MEDIUM_CV, 'Data Analyst')['relevansi-pengalaman'] !==
      undefined &&
      buildPersonalExamples(multiSecondBest, MEDIUM_CV, 'Data Analyst')[
        'relevansi-pengalaman'
      ] === undefined,
    'relevansi-pengalaman gagal di run Data Analyst saja, lolos di run dua posisi',
  )

  // (c) Rincian skill per posisi hadir untuk kedua posisi.
  const skillsAdmin = getRoleSkills('Administrasi')
  const skillsDa = getRoleSkills('Data Analyst')
  const statusAdmin = checkSkills(MEDIUM_CV, skillsAdmin.skills)
  const statusDa = checkSkills(MEDIUM_CV, skillsDa.skills)
  check(
    'Banyak posisi (c): rincian skill per posisi tersedia untuk kedua posisi',
    skillsAdmin.label !== skillsDa.label &&
      statusAdmin.length === skillsAdmin.skills.length &&
      statusDa.length === skillsDa.skills.length &&
      statusAdmin.some((s) => s.present) &&
      appTsxText.includes('analyzedRoles.length ? analyzedRoles : [\'\']'),
    `label: "${skillsAdmin.label}" (${statusAdmin.filter((s) => s.present).length}/${statusAdmin.length}) vs "${skillsDa.label}" (${statusDa.filter((s) => s.present).length}/${statusDa.length}); kartu dirender per posisi snapshot analisis`,
  )

  // (d) Konteks AI banyak peran + parser server dua bentuk.
  const ctxs = buildAiRoleContexts(MEDIUM_CV, ['Data Analyst', 'Administrasi'])
  check(
    'Banyak posisi (d): konteks AI banyak peran terbentuk benar',
    ctxs.length === 2 &&
      ctxs[0].posisi === 'Data Analyst' &&
      ctxs[1].posisi === 'Administrasi / Admin Kantor' &&
      ctxs.every(
        (c) =>
          c.skillDiharapkan.length > 0 &&
          c.skillAda.length + c.skillBelum.length === c.skillDiharapkan.length,
      ) &&
      JSON.stringify(buildAiRoleContext(MEDIUM_CV, 'Data Analyst')) ===
        JSON.stringify(ctxs[0]),
    `label konteks: ${ctxs.map((c) => c.posisi).join(' | ')}; konteks tunggal lama utuh`,
  )
  check(
    'Banyak posisi (d): parser server menerima bentuk daftar baru DAN bentuk tunggal lama',
    parseRoleContexts(ctxs).length === 2 &&
      parseRoleContexts(ctxs[0]).length === 1 &&
      parseRoleContexts(ctxs[0])[0].posisi === 'Data Analyst' &&
      parseRoleContexts(null).length === 0 &&
      parseRoleContexts([ctxs[0], { posisi: '' }, ctxs[1], ctxs[0]]).length === 3 &&
      parseRoleContext(ctxs[0])?.posisi === 'Data Analyst' &&
      parseRoleContext(null) === null,
    'bentuk tunggal lama (tab basi) tetap terbaca; entri tidak sah dibuang; daftar dibatasi 3',
  )
  check(
    'Banyak posisi (d): prompt menilai SETIAP posisi; satu konteks byte-identical dengan bentuk lama',
    buildPrompt(MEDIUM_CV, 'Data Analyst, Administrasi', '', [], ctxs, 'core').includes(
      'SETIAP posisi',
    ) &&
      buildPrompt(MEDIUM_CV, 'Data Analyst, Administrasi', '', [], ctxs, 'core').includes(
        'KONTEKS POSISI "Data Analyst"',
      ) &&
      buildPrompt(MEDIUM_CV, 'Data Analyst, Administrasi', '', [], ctxs, 'core').includes(
        'KONTEKS POSISI "Administrasi / Admin Kantor"',
      ) &&
      buildPrompt(MEDIUM_CV, 'Data Analyst', '', [], ctxs[0], 'core') ===
        buildPrompt(MEDIUM_CV, 'Data Analyst', '', [], [ctxs[0]], 'core') &&
      buildFixPrompt(MEDIUM_CV, 'Data Analyst', [], ctxs[0]) ===
        buildFixPrompt(MEDIUM_CV, 'Data Analyst', [], [ctxs[0]]) &&
      buildPrompt(MEDIUM_CV, 'Data Analyst, Administrasi', '', [], ctxs, 'core', 'en').includes(
        'EACH role',
      ),
    'penilaianPosisi wajib satu paragraf per posisi (ID & EN); jalur satu posisi tidak berubah',
  )

  // (e) Batas 3 & anti-duplikat pada logika pemilih.
  check(
    'Banyak posisi (e): normalizeTargetRoles menegakkan batas 3 + anti-duplikat',
    MAX_TARGET_ROLES === 3 &&
      normalizeTargetRoles(['A', 'B', 'C', 'D']).length === 3 &&
      JSON.stringify(normalizeTargetRoles(['Data Analyst', 'data analyst', ' DATA  ANALYST '])) ===
        JSON.stringify(['Data Analyst']) &&
      JSON.stringify(normalizeTargetRoles(['', '  ', 'Admin'])) ===
        JSON.stringify(['Admin']) &&
      JSON.stringify(normalizeTargetRoles([])) === JSON.stringify([]),
    'maks 3; duplikat (huruf/spasi berbeda) dibuang, ejaan pertama menang; kosong dibuang',
  )
  check(
    'Banyak posisi (e): pemilih banyak terpasang di App (chip + pesan batas/duplikat dwibahasa)',
    appTsxText.includes('RoleMultiCombobox') &&
      appTsxText.includes('roleLimitMsg') &&
      appTsxText.includes('roleDupMsg') &&
      appTsxText.includes('roleMultiHint') &&
      appTsxText.includes('targetRoles: roles') &&
      appTsxText.includes('relevanceWinners.ringkasan') &&
      appTsxText.includes('winnerNote'),
    'chip terpilih + draf; catatan pemenang tampil di kartu hasil',
  )
  // Perbaikan 2026-11-29 (laporan pengguna): pada 3 chip kolom "Tambah
  // posisi lain…" tetap aktif — input tidak pernah dinonaktifkan,
  // dropdown tetap membuka, dan draf yang diketik diam-diam dibuang
  // normalizeTargetRoles. Kini kolom & tombol dropdown TERKUNCI
  // (disabled) selama penuh, daftar tidak dirender, dan teks batas
  // tampil permanen; menghapus satu chip membukanya lagi.
  check(
    'Banyak posisi (e): kolom pemilih TERKUNCI saat 3 posisi terpilih (tidak ada jalur chip ke-4)',
    appTsxText.includes('MAX_TARGET_ROLES') &&
      appTsxText.includes('const full = values.length >= MAX_TARGET_ROLES') &&
      appTsxText.split('disabled={full}').length - 1 >= 2 &&
      appTsxText.includes('open && !full') &&
      appTsxText.includes('roleFullPlaceholder') &&
      appTsxText.includes("'Maksimal 3 posisi'") &&
      appTsxText.includes("'Maximum of 3 positions'") &&
      appTsxText.includes("full || notice === 'limit'") &&
      appCssText.includes('.role-box input:disabled') &&
      appCssText.includes('.combo-toggle:disabled'),
    'input + tombol dropdown disabled, daftar dijaga !full, placeholder & pesan batas dwibahasa tampil selama penuh',
  )
  // (f) TEMPEL ber-koma — uji PERILAKU (perbaikan 2026-11-29 malam,
  // terbukti lewat uji klik live): versi sapuan memanggil tryAdd
  // berulang dalam satu event dari potret `values` yang sama, jadi
  // tiap segmen menimpa segmen sebelumnya dan hanya segmen TERAKHIR
  // yang menjadi chip ("Data Analyst, Administrasi" → hanya
  // "Administrasi"). Asersi struktural lama yang mengunci loop itu
  // (`segments.forEach` pada blok sapuan S8) LOLOS padahal perilaku
  // salah — sudah dicabut dari S8. Logika tambah kini fungsi murni
  // addRolesFromSegments (lib/roleOptions) dengan daftar berjalan;
  // yang diuji di sini adalah hasil nyatanya, bukan bentuk kodenya.
  const pasteTwo = addRolesFromSegments([], 'Data Analyst, Administrasi'.split(','))
  const pasteTwoRev = addRolesFromSegments([], 'Administrasi, Data Analyst'.split(','))
  const pasteThree = addRolesFromSegments(
    [],
    'Data Analyst, Administrasi, Akuntansi'.split(','),
  )
  check(
    'Banyak posisi (f): tempel 2–3 segmen dari kosong → SEMUA segmen jadi chip berurutan (kedua arah urutan)',
    JSON.stringify(pasteTwo.values) ===
      JSON.stringify(['Data Analyst', 'Administrasi']) &&
      JSON.stringify(pasteTwo.added) ===
        JSON.stringify(['Data Analyst', 'Administrasi']) &&
      pasteTwo.leftover === '' &&
      pasteTwo.notice === null &&
      JSON.stringify(pasteTwoRev.values) ===
        JSON.stringify(['Administrasi', 'Data Analyst']) &&
      JSON.stringify(pasteThree.values) ===
        JSON.stringify(['Data Analyst', 'Administrasi', 'Akuntansi']) &&
      pasteThree.leftover === '' &&
      pasteThree.notice === null,
    `dua: ${JSON.stringify(pasteTwo.values)}; terbalik: ${JSON.stringify(pasteTwoRev.values)}; tiga: ${JSON.stringify(pasteThree.values)}`,
  )
  const pasteOverLimit = addRolesFromSegments(
    ['IT Support', 'Full Stack Developer'],
    'Data Analyst, Administrasi'.split(','),
  )
  const pasteFour = addRolesFromSegments([], 'A, B, C, D'.split(','))
  check(
    'Banyak posisi (f): tempel melewati batas → berhenti di 3 chip, segmen sisa jadi draf + pesan batas (tidak hilang diam-diam)',
    JSON.stringify(pasteOverLimit.values) ===
      JSON.stringify(['IT Support', 'Full Stack Developer', 'Data Analyst']) &&
      pasteOverLimit.leftover === 'Administrasi' &&
      pasteOverLimit.notice === 'limit' &&
      pasteFour.values.length === 3 &&
      pasteFour.leftover === 'D' &&
      pasteFour.notice === 'limit',
    `2 chip + 2 segmen: ${JSON.stringify(pasteOverLimit.values)} sisa "${pasteOverLimit.leftover}"; 0 + 4 segmen: ${JSON.stringify(pasteFour.values)} sisa "${pasteFour.leftover}"`,
  )
  const pasteDup = addRolesFromSegments([], 'Data Analyst, data analyst'.split(','))
  const pasteDupExisting = addRolesFromSegments(
    ['Data Analyst'],
    'Administrasi, Data Analyst'.split(','),
  )
  check(
    'Banyak posisi (f): duplikat di dalam tempelan & terhadap chip lama tidak menggandakan chip; segmen sah tetap masuk, duplikat jadi draf + pesan duplikat',
    JSON.stringify(pasteDup.values) === JSON.stringify(['Data Analyst']) &&
      pasteDup.leftover === 'data analyst' &&
      pasteDup.notice === 'dup' &&
      JSON.stringify(pasteDupExisting.values) ===
        JSON.stringify(['Data Analyst', 'Administrasi']) &&
      pasteDupExisting.leftover === 'Data Analyst' &&
      pasteDupExisting.notice === 'dup',
    `dup internal: ${JSON.stringify(pasteDup.values)} sisa "${pasteDup.leftover}"; dup terhadap chip lama: ${JSON.stringify(pasteDupExisting.values)} sisa "${pasteDupExisting.leftover}"`,
  )
  const pasteTrailing = addRolesFromSegments([], 'Data Analyst,'.split(','))
  check(
    'Banyak posisi (f): koma di akhir tidak menghasilkan chip/draf hantu; App memakai fungsi murni yang sama untuk tempel & tambah tunggal',
    JSON.stringify(pasteTrailing.values) === JSON.stringify(['Data Analyst']) &&
      pasteTrailing.leftover === '' &&
      pasteTrailing.notice === null &&
      appTsxText.includes("addRolesFromSegments(values, v.split(','))") &&
      appTsxText.includes('addRolesFromSegments(values, [raw])'),
    `koma akhir: ${JSON.stringify(pasteTrailing.values)} sisa "${pasteTrailing.leftover}"`,
  )
  // Verifikasi sampingan (uji klik live 2026-11-29): kartu "Kata
  // Kunci" tidak muncul pada hasil tanpa deskripsi lowongan — itu
  // BUKAN bug, melainkan perilaku yang diharapkan: analyzeCv hanya
  // mengisi keywords bila jobDesc diberikan (analyze.ts: keywords =
  // jobDesc ? extractJobKeywords(...) : null) dan App merender
  // kartunya hanya bila result.keywords tidak null. Kedua arah
  // dibuktikan di sini.
  check(
    'Kata Kunci: kartu hanya untuk analisis ber-lowongan — keywords null tanpa jobDesc, terisi bila jobDesc diberikan (bukan bug)',
    analyzeCv(SAMPLE_CV).keywords === null &&
      analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA }).keywords !== null &&
      appTsxText.includes('{result.keywords && ('),
    `tanpa lowongan: keywords ${analyzeCv(SAMPLE_CV).keywords}; dengan lowongan: ${analyzeCv(SAMPLE_CV, { jobDesc: JOB_DATA }).keywords?.total} kata kunci`,
  )

  // Riwayat: entri menyimpan seluruh daftar; himpunan dibandingkan utuh.
  const multiEntry = entryFromResult(
    multiSecondBest,
    'Data Analyst',
    new Date('2026-11-28T10:00:00.000Z'),
    ['Data Analyst', 'Administrasi'],
  )
  const legacyEntry: ScoreHistoryEntry = {
    at: '2026-11-20T10:00:00.000Z',
    total: 50,
    label: 'Perlu Perbaikan',
    role: 'Data Analyst',
    aspects: [],
  }
  check(
    'Banyak posisi: riwayat menyimpan seluruh daftar posisi; entri lama terbaca dari role',
    JSON.stringify(multiEntry.roles) === JSON.stringify(['Data Analyst', 'Administrasi']) &&
      multiEntry.role === 'Data Analyst' &&
      JSON.stringify(entryRoles(multiEntry)) ===
        JSON.stringify(['Data Analyst', 'Administrasi']) &&
      JSON.stringify(entryRoles(legacyEntry)) === JSON.stringify(['Data Analyst']) &&
      historyRoleSetsMatch(['Data Analyst', 'Administrasi'], ['Administrasi', 'Data Analyst']) &&
      !historyRoleSetsMatch(['Data Analyst', 'Administrasi'], ['Data Analyst']) &&
      historyRoleSetsMatch(['data analyst'], ['Data Analyst']) &&
      historyRoleSetsMatch([], []),
    'urutan tidak penting; beda himpunan = beda posisi; label glosarium disamakan',
  )
}

// ---------- Perbandingan per posisi (total hipotetis per posisi) — 2026-11-29 ----------
// Keputusan pengguna: bila >1 posisi dipilih, kartu hasil menampilkan
// perbandingan per posisi — nilai relevansi tiap posisi + total yang
// diperoleh bila CV dinilai sepenuhnya untuk posisi itu. Invarian
// kuncinya: total per posisi pada lari banyak posisi HARUS sama dengan
// total lari posisi-tunggal posisi itu (agregasi yang sama di dalam
// analyzeCv, bukan rumus terpisah di UI), termasuk saat mode lowongan
// (penskalaan ×0,8) aktif.
{
  const relScore = (r: ReturnType<typeof analyzeCv>, id: string) =>
    r.aspects.flatMap((a) => a.checks).find((c) => c.id === id)?.score
  const relMax = (r: ReturnType<typeof analyzeCv>, id: string) =>
    r.aspects.flatMap((a) => a.checks).find((c) => c.id === id)?.max

  const assertInvariant = (
    label: string,
    cv: string,
    roles: string[],
    extra: { jobDesc?: string } = {},
  ) => {
    const multi = analyzeCv(cv, { targetRoles: roles, ...extra })
    const comps = multi.roleComparisons ?? []
    let ok = comps.length === roles.length && comps.every((c, i) => c.role === roles[i])
    let detail = `total utama ${multi.total}`
    for (const c of comps) {
      const single = analyzeCv(cv, { targetRole: c.role, ...extra })
      ok =
        ok &&
        c.total === single.total &&
        c.ringkasan?.score === relScore(single, 'relevansi-ringkasan') &&
        c.pengalaman?.score === relScore(single, 'relevansi-pengalaman') &&
        c.ringkasan?.max === relMax(single, 'relevansi-ringkasan') &&
        c.pengalaman?.max === relMax(single, 'relevansi-pengalaman') &&
        multi.total >= c.total
      detail += `; ${c.role}: total ${c.total} (tunggal ${single.total})`
    }
    check(
      `Perbandingan posisi: invarian total per posisi = lari tunggal (${label})`,
      ok,
      detail,
    )
  }

  assertInvariant('CV menengah, 2 posisi', MEDIUM_CV, ['Data Analyst', 'Administrasi'])
  assertInvariant('CV menengah, urutan dibalik', MEDIUM_CV, ['Administrasi', 'Data Analyst'])
  assertInvariant('CV menengah, 3 posisi', MEDIUM_CV, ['Data Analyst', 'Administrasi', 'Kasir'])
  assertInvariant('CV kuat, 2 posisi', SAMPLE_CV, ['Data Analyst', 'Administrasi'])
  assertInvariant('CV lemah, 2 posisi', WEAK_CV, ['Administrasi', 'Data Analyst'])
  assertInvariant('CV menengah + lowongan, 2 posisi', MEDIUM_CV, ['Data Analyst', 'Administrasi'], {
    jobDesc: JOB_ADMIN,
  })
  assertInvariant('CV kuat + lowongan, 2 posisi', SAMPLE_CV, ['Data Analyst', 'Administrasi'], {
    jobDesc: JOB_DATA,
  })

  // Pemenang terpisah: ringkasan mengikuti satu posisi, pengalaman
  // posisi lain — total utama menggabungkan kedua pemenang sehingga
  // LEBIH TINGGI dari semua total per posisi. Itu benar dan memang
  // begitu yang ditampilkan (tidak dipaksa sama dengan salah satunya).
  const SPLIT_CV = `Sari Wulandari
sari.wulandari@gmail.com | 0813-1111-2222 | linkedin.com/in/sariwulandari

Ringkasan
Data analyst yang terampil mengolah data penjualan menjadi laporan dan visualisasi untuk membantu keputusan bisnis perusahaan setiap bulan.

Pengalaman
Staff Administrasi — PT Maju Bersama (2021 - 2024)
- Mengarsipkan dokumen dan surat masuk perusahaan.
- Mengetik laporan administrasi untuk keperluan kantor.
- Melayani tamu yang datang ke kantor.

Pendidikan
SMA Negeri 2 Bandung (2018 - 2021)

Keahlian
Microsoft Word, Microsoft Excel, Mengetik, Pengarsipan, Administrasi`
  const split = analyzeCv(SPLIT_CV, { targetRoles: ['Data Analyst', 'Administrasi'] })
  check(
    'Perbandingan posisi: pemenang terpisah → total utama di atas semua total per posisi',
    split.relevanceWinners.ringkasan === 'Data Analyst' &&
      split.relevanceWinners.pengalaman === 'Administrasi' &&
      (split.roleComparisons ?? []).length === 2 &&
      (split.roleComparisons ?? []).every((c) => split.total > c.total),
    `pemenang: ringkasan ${split.relevanceWinners.ringkasan}, pengalaman ${split.relevanceWinners.pengalaman}; total utama ${split.total} vs per posisi ${(split.roleComparisons ?? []).map((c) => `${c.role} ${c.total}`).join(', ')}`,
  )

  // 0/1 posisi efektif: bidang tidak disertakan sama sekali (hasil
  // lama byte-identical) — termasuk campuran satu posisi berkriteria
  // dengan satu posisi tanpa kata bermakna ("IT" tidak ditebak
  // glosarium, jadi tidak bisa dinilai relevansinya).
  check(
    'Perbandingan posisi: 0/1 posisi efektif → tanpa bidang roleComparisons',
    analyzeCv(MEDIUM_CV).roleComparisons === undefined &&
      !('roleComparisons' in analyzeCv(MEDIUM_CV)) &&
      analyzeCv(MEDIUM_CV, { targetRole: 'Administrasi' }).roleComparisons === undefined &&
      analyzeCv(MEDIUM_CV, { targetRoles: ['IT', 'Data Analyst'] }).roleComparisons ===
        undefined,
    'bidang hanya ada bila ≥2 posisi efektif',
  )

  // Blok tampil di kartu hasil dari bidang hasil, dwibahasa.
  check(
    'Perbandingan posisi: blok terpasang di App (judul dwibahasa + penanda pemenang)',
    appTsxText.includes('result.roleComparisons') &&
      appTsxText.includes('roleCompareTitle') &&
      appTsxText.includes("'Perbandingan per Posisi'") &&
      appTsxText.includes("'Comparison by Position'") &&
      appTsxText.includes('rc-win'),
    'kartu hasil merender roleComparisons; nilai penentu skor utama ditebalkan',
  )
}

// ---------- Regresi audit menyeluruh (2026-11-29) ----------
// Setiap uji di bagian ini mengunci satu celah yang TERBUKTI sebelum
// diperbaiki pada audit 2026-11-29. Patokan skor tidak berubah oleh
// satu pun perbaikan ini (dibuktikan suite penuh di atas).
{
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const readSrc = (rel: string) => readFileSync(resolve(root, rel), 'utf8')

  // (1) Kata kerja aksi & hasil terukur hanya dihitung dari wilayah
  // bukti (ringkasan + pengalaman + proyek) — blok sampah di luar
  // bagian tidak lagi bisa menggelembungkan Pengalaman ke nilai penuh.
  const junkBlock = `\n\nCatatan Tambahan
mengelola memimpin mengembangkan meningkatkan merancang menganalisis mengoordinasikan melatih menegosiasikan mengawasi membangun mengoptimalkan menyusun mengevaluasi mengimplementasikan memfasilitasi memantau mengurangi mempercepat meluncurkan menyelesaikan membuat menciptakan memproses memverifikasi mendokumentasikan mengarsipkan
Meningkatkan penjualan 250% dan memotong biaya Rp50.000.000 dalam 3 bulan untuk 500 pelanggan dengan efisiensi 99,9%.`
  const medBase = analyzeCv(MEDIUM_CV)
  const medJunk = analyzeCv(MEDIUM_CV + junkBlock)
  check(
    'Audit 2026-11-29: blok sampah di luar bagian tidak menaikkan kata kerja aksi & hasil terukur',
    checkOf(medBase, 'kata-kerja-aksi')?.score === checkOf(medJunk, 'kata-kerja-aksi')?.score &&
      checkOf(medBase, 'hasil-terukur')?.score === checkOf(medJunk, 'hasil-terukur')?.score,
    `kata kerja ${checkOf(medBase, 'kata-kerja-aksi')?.score} → ${checkOf(medJunk, 'kata-kerja-aksi')?.score}; hasil terukur ${checkOf(medBase, 'hasil-terukur')?.score} → ${checkOf(medJunk, 'hasil-terukur')?.score} (sebelum perbaikan: blok sampah menaikkan CV jujur 72 → 84)`,
  )

  // (2) Relevansi memakai kata utuh: "pendataan" bukan "data".
  const pendataan = analyzeCv(
    `Dodi Saputra
dodi.saputra@gmail.com | 0813-1111-2222

Ringkasan
Berpengalaman dalam pendataan arsip dan pendataan inventaris kantor selama bertahun-tahun.

Pengalaman
Staf Administrasi — PT Arsip Nusantara (2021 - 2024)
- Melakukan pendataan dokumen masuk dan keluar setiap hari.
- Menyusun arsip berdasarkan kategori.

Pendidikan
SMA Negeri 2 Bandung (2018 - 2021)

Keahlian
Microsoft Excel, Microsoft Word`,
    { targetRole: 'Data Analyst' },
  )
  check(
    'Audit 2026-11-29: relevansi kata utuh — "pendataan" tidak memenuhi kata kunci "data"',
    checkOf(pendataan, 'relevansi-ringkasan')?.score === 0,
    `relevansi ringkasan ${checkOf(pendataan, 'relevansi-ringkasan')?.score}/3 (sebelum perbaikan: 3/3 lewat substring)`,
  )

  // (3) Peringatan posisi memakai kata peran hasil perluasan glosarium:
  // target "QC" pada CV Quality Control tidak lagi diperingatkan
  // "posisi tidak disebut" padahal relevansinya penuh.
  const qcCv = analyzeCv(
    `Sari Wulandari
sari.wulandari@gmail.com | 0813-2222-3333

Ringkasan
Quality Control berpengalaman memeriksa kualitas produk manufaktur.

Pengalaman
Quality Control — PT Maju Bersama (2020 - 2024)
- Memeriksa kualitas produk sesuai standar perusahaan.
- Mencatat hasil inspeksi harian.

Pendidikan
SMK Negeri 3 Surabaya (2017 - 2020)

Keahlian
Inspeksi Visual, Kalibrasi Alat Ukur`,
    { targetRole: 'QC' },
  )
  check(
    'Audit 2026-11-29: peringatan posisi mengikuti perluasan glosarium (QC)',
    qcCv.roleWarning === null,
    `roleWarning: ${JSON.stringify(qcCv.roleWarning)} (sebelum perbaikan: peringatan kontradiktif padahal relevansi 3/3)`,
  )

  // (4) Heading bernomor ("1. Ringkasan") terbaca sebagai heading —
  // hasil identik dengan versi tanpa nomor, termasuk struktur bullet
  // (heading bernomor bukan bullet isi).
  const numberedBody = (heads: string[]) => `Budi Santoso
budi.santoso@gmail.com | 0812-9876-5432 | linkedin.com/in/budisantoso

${heads[0]}Ringkasan
Saya lulusan baru yang tertarik di bidang administrasi dan data entry, terbiasa menggunakan komputer.

${heads[1]}Pengalaman
Magang Administrasi — PT Sinar Abadi (2023)
- Membantu mengelola arsip dokumen perusahaan setiap hari.
- Membuat laporan sederhana untuk tim administrasi.
- Melayani pelanggan yang datang ke kantor.

${heads[2]}Pendidikan
SMK Negeri 1 Jakarta — Jurusan Administrasi Perkantoran (2020 - 2023)

${heads[3]}Keahlian
Microsoft Word, Microsoft Excel, Mengetik, Internet`
  const plainHeads = analyzeCv(numberedBody(['', '', '', '']))
  const numberedHeads = analyzeCv(numberedBody(['1. ', '2. ', '3. ', '4. ']))
  check(
    'Audit 2026-11-29: heading bernomor dinilai identik dengan heading biasa',
    plainHeads.total === numberedHeads.total &&
      checkOf(plainHeads, 'bullet')?.score === checkOf(numberedHeads, 'bullet')?.score,
    `total ${plainHeads.total} vs ${numberedHeads.total}; bullet ${checkOf(plainHeads, 'bullet')?.score} vs ${checkOf(numberedHeads, 'bullet')?.score} (sebelum perbaikan: contoh kuat anjlok 96 → 76)`,
  )

  // (5) Frasa lemah tidak lagi lolos lewat tanda hubung/spasi ganda/
  // kata menyatu.
  const clicheVariants = analyzeCv(
    `Rina Amelia
rina.amelia@gmail.com | 0812-3333-4444

Ringkasan
Saya pekerja-keras, teamplayer, mampu bekerja dibawah tekanan, dan bersedia ditempatkan di mana pun.

Pengalaman
Kasir — Toko Berkah (2022 - 2024)
- Melayani pembeli dan mengoperasikan mesin kasir setiap hari.

Pendidikan
SMA Negeri 1 Semarang (2019 - 2022)

Keahlian
Mesin Kasir, Microsoft Excel`,
  )
  check(
    'Audit 2026-11-29: varian ejaan frasa lemah tetap tertangkap (pekerja-keras, teamplayer, dst.)',
    checkOf(clicheVariants, 'frasa-lemah')?.score === 0,
    `frasa-lemah ${checkOf(clicheVariants, 'frasa-lemah')?.score}/2; pesan: ${checkOf(clicheVariants, 'frasa-lemah')?.message.slice(0, 80)}…`,
  )

  // (6) IPK: angka mirip IPK di luar konteks nilai ("Biaya SPP 3,75
  // juta") dan nilai mustahil ("IPK 4,99") tidak lagi bernilai penuh;
  // IPK sah tetap terbaca.
  const eduCv = (edu: string) => `Tono Wijaya
tono.wijaya@gmail.com | 0812-4444-5555

Ringkasan
Lulusan baru yang teliti dan terbiasa bekerja dengan data.

Pengalaman
Magang — PT Data Cipta (2023)
- Membantu entri data harian ke spreadsheet.

Pendidikan
${edu}

Keahlian
Microsoft Excel, Microsoft Word`
  const gpaFee = analyzeCv(eduCv('Universitas Contoh — S1 Informatika (2019 - 2023)\nBiaya SPP 3,75 juta per semester dibayar tepat waktu.'))
  const gpaImpossible = analyzeCv(eduCv('Universitas Contoh — S1 Informatika (2019 - 2023)\nIPK 4,99 dari skala 4,00.'))
  const gpaValid = analyzeCv(eduCv('Universitas Contoh — S1 Informatika (2019 - 2023)\nIPK 3,75 dari skala 4,00.'))
  check(
    'Audit 2026-11-29: IPK divalidasi — biaya SPP & IPK 4,99 tidak bernilai, IPK 3,75 tetap terbaca',
    checkOf(gpaFee, 'ipk')?.score === 0 &&
      checkOf(gpaImpossible, 'ipk')?.score === 0 &&
      checkOf(gpaValid, 'ipk')?.score === 3,
    `SPP ${checkOf(gpaFee, 'ipk')?.score}/3; 4,99 ${checkOf(gpaImpossible, 'ipk')?.score}/3; 3,75 ${checkOf(gpaValid, 'ipk')?.score}/3`,
  )

  // (7) Penyebutan sertifikat dalam kalimat negasi tidak menghasilkan
  // poin penyebutan.
  const negCert = analyzeCv(
    `Joko Prasetyo
joko.prasetyo@gmail.com | 0812-5555-6666

Ringkasan
Lulusan SMK yang siap bekerja di bidang produksi.

Pengalaman
Operator — PT Karya Logam (2022 - 2024)
- Mengoperasikan mesin produksi sesuai prosedur.

Pendidikan
SMK Negeri 1 Bekasi (2019 - 2022)

Keahlian
Mesin Produksi, K3 Dasar

Catatan
Saya belum memiliki sertifikat apa pun saat ini.`,
  )
  check(
    'Audit 2026-11-29: "belum memiliki sertifikat" tidak lagi menghasilkan poin sertifikasi',
    checkOf(negCert, 'sertifikasi')?.score === 0,
    `sertifikasi ${checkOf(negCert, 'sertifikasi')?.score}/3 (sebelum perbaikan: 1/3 dari kalimat negasi)`,
  )

  // (8) Cabang pesan kedalaman entri yang mati hidup lagi: entri
  // berkedalaman penuh menerima pesan "sudah baik", bukan saran
  // perbaikan.
  check(
    'Audit 2026-11-29: pesan kedalaman entri nilai penuh menyatakan sudah baik',
    (checkOf(strong, 'kedalaman-entri')?.message.endsWith('Kedalaman entrinya sudah baik.') ?? false) &&
      checkOf(strong, 'kedalaman-entri')?.score === 3,
    `pesan berakhir: "…${checkOf(strong, 'kedalaman-entri')?.message.slice(-35)}"`,
  )

  // (9) Nama file tidak dinilai untuk teks tempel tanpa bagian
  // terstruktur (gerbang nama-file); CV berbagian tetap dinilai.
  const sectionlessWithName = analyzeCv(WEAK_CV, { fileName: 'cv-final-terbaru.pdf' })
  const sectionedWithName = analyzeCv(MEDIUM_CV, { fileName: 'CV_Budi_Santoso.pdf' })
  check(
    'Audit 2026-11-29: gerbang nama file — CV tanpa bagian tidak dinilai nama filenya',
    checkOf(sectionlessWithName, 'nama-file')?.score === 0 &&
      checkOf(sectionedWithName, 'nama-file')?.score === 2,
    `tanpa bagian ${checkOf(sectionlessWithName, 'nama-file')?.score}/2; berbagian ${checkOf(sectionedWithName, 'nama-file')?.score}/2`,
  )

  // (10) Tata bahasa Inggris: tidak ada lagi "1 years/entries/roles/
  // keywords" pada pesan mode EN untuk CV dengan tepat 1 entri.
  const enMed = analyzeCv(MEDIUM_CV, { lang: 'en' })
  const enMessages = enMed.aspects.flatMap((a) => a.checks).map((c) => c.message).join('\n')
  check(
    'Audit 2026-11-29: pesan EN memakai bentuk tunggal untuk jumlah 1',
    !/\b1 (years|entries|roles|keywords|months)\b/.test(enMessages) &&
      enMessages.includes('1 complete entry'),
    'tidak ada "1 years/1 entries/1 roles/1 keywords"; "1 complete entry" berbentuk tunggal',
  )

  // (11) Kamus tampilan EN lengkap: 'Negosiasi' kini 'Negotiation'.
  check(
    'Audit 2026-11-29: SKILL_DISPLAY_EN menerjemahkan Negosiasi',
    SKILL_DISPLAY_EN['Negosiasi'] === 'Negotiation',
    `Negosiasi → ${SKILL_DISPLAY_EN['Negosiasi']}`,
  )

  // (12) Template ringkasan EN — asersinya dicabut bersama penghapusan
  // fitur Template Ringkasan (keputusan pengguna 2026-11-29).

  // (13) Label vonis riwayat diterjemahkan saat dirender, dua arah,
  // label tak dikenal diteruskan apa adanya.
  check(
    'Audit 2026-11-29: label vonis riwayat mengikuti bahasa tampilan',
    historyVerdictLabel('Sangat Siap Dilamar', 'en') === 'Ready to Apply' &&
      historyVerdictLabel('Ready to Apply', 'id') === 'Sangat Siap Dilamar' &&
      historyVerdictLabel('Label Lain', 'en') === 'Label Lain',
    'ID→EN, EN→ID, dan label asing diteruskan utuh',
  )

  // (14) adminContactHref menolak kode nominal di luar 1–99: kode 150
  // menghasilkan tautan yang sama dengan tanpa kode (bukan "Rp5.150").
  check(
    'Audit 2026-11-29: adminContactHref memvalidasi rentang kode unik 1–99',
    adminContactHref(150) === adminContactHref() &&
      decodeURIComponent(adminContactHref(37)).includes('Rp5.037'),
    'kode 150 → pesan tanpa nominal; kode 37 → Rp5.037 seperti sebelumnya',
  )

  // (15) Aset QRIS yang dirujuk App benar-benar ada di public/ —
  // build baru tidak lagi bisa kehilangan gambar pembayaran.
  check(
    'Audit 2026-11-29: berkas QRIS yang dirujuk App ada di public/',
    existsSync(resolve(root, 'public/QRIS.jpeg')) && readSrc('src/App.tsx').includes('/QRIS.jpeg'),
    'public/QRIS.jpeg ada; App merujuk /QRIS.jpeg',
  )

  // (16) Kepala bagian AI pada laporan mengikuti bahasa: EN memakai
  // "AI ANALYSIS:", ID tetap "ANALISIS AI:".
  const fakeAi = {
    ringkasan: 'Ringkasan uji.',
    saranPenulisanUlang: [],
    kekurangan: [],
    saranRingkasan: 'Contoh ringkasan.',
    perbaikanLengkap: [],
  } as unknown as AiAnalysis
  check(
    'Audit 2026-11-29: kepala laporan AI dwibahasa',
    buildReportText(strong, { lang: 'en', ai: fakeAi }).includes('AI ANALYSIS:') &&
      buildReportText(strong, { lang: 'id', ai: fakeAi }).includes('ANALISIS AI:'),
    'EN "AI ANALYSIS:"; ID "ANALISIS AI:"',
  )

  // (17) Dropdown posisi: label EN tampil & bisa dicari, nilai yang
  // masuk kolom tetap kanonis; "Content Writer" kini peran pembuat
  // konten, bukan Marketing.
  const kasirOpt = filterRoleOptions('kasir')[0]
  check(
    'Audit 2026-11-29: pilihan posisi dwibahasa (label EN + pencarian EN, nilai kanonis)',
    filterRoleOptions('cashier').some((o) => o.value === 'Kasir') &&
      kasirOpt !== undefined &&
      roleOptionLabel(kasirOpt, 'en') === 'Cashier' &&
      roleOptionLabel(kasirOpt, 'id') === 'Kasir' &&
      getRoleSkills('Content Writer').id === 'content-creator',
    `cashier → ${filterRoleOptions('cashier').map((o) => o.value).join(', ')}; Content Writer → ${getRoleSkills('Content Writer').id}`,
  )

  // (18) Parser berkas: TXT UTF-16LE terbaca benar; berkas OLE
  // (Word lama) bernama .txt ditolak dengan pesan panduan dwibahasa;
  // sampah biner ditolak dengan pesan encoding.
  const sampleTxt = 'Budi Santoso\nbudi.santoso@gmail.com\n\nPengalaman\nMagang Administrasi — PT Sinar Abadi (2023)\n- Membantu mengelola arsip dokumen perusahaan setiap hari.'
  const u16 = new Uint8Array(2 + sampleTxt.length * 2)
  u16[0] = 0xff
  u16[1] = 0xfe
  for (let i = 0; i < sampleTxt.length; i++) {
    const c = sampleTxt.charCodeAt(i)
    u16[2 + i * 2] = c & 0xff
    u16[3 + i * 2] = (c >> 8) & 0xff
  }
  const decoded16 = await extractTextFromFile(new File([u16], 'cv.txt'))
  const oleBytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(64).fill(0)])
  let oleMsgId = ''
  let oleMsgEn = ''
  try {
    await extractTextFromFile(new File([oleBytes], 'cv.txt'))
  } catch (e) {
    oleMsgId = (e as Error).message
  }
  try {
    await extractTextFromFile(new File([oleBytes], 'cv.txt'), 'en')
  } catch (e) {
    oleMsgEn = (e as Error).message
  }
  const garbageBytes = new Uint8Array(200).map((_, i) => (i * 37 + 0xe9) % 256)
  let garbageMsg = ''
  try {
    await extractTextFromFile(new File([garbageBytes], 'cv.txt'))
  } catch (e) {
    garbageMsg = (e as Error).message
  }
  check(
    'Audit 2026-11-29: parser berkas — UTF-16 terbaca, .doc lama & sampah biner ditolak dengan pesan jelas dwibahasa',
    decoded16.includes('Budi Santoso') &&
      oleMsgId.includes('Format Word lama (.doc) tidak didukung') &&
      oleMsgEn.includes('The old Word format (.doc) is not supported') &&
      garbageMsg.includes('encoding'),
    `UTF-16: "${decoded16.slice(0, 20)}…"; OLE id/en terdeteksi dari magic bytes; sampah → pesan encoding`,
  )

  // (19) Endpoint AI: pesan validasi mengikuti bahasa klien (bidang
  // lang), default tetap Indonesia.
  async function callHandlerLang(body: Record<string, unknown>, ip: string) {
    let status = 0
    let payload: Record<string, unknown> = {}
    const res = {
      status(code: number) {
        status = code
        return this
      },
      json(obj: Record<string, unknown>) {
        payload = obj
      },
      setHeader() {},
      write() {
        return true
      },
      end() {},
    }
    await handler(
      { method: 'POST', headers: { 'x-real-ip': ip }, body, socket: {} } as never,
      res as never,
    )
    return { status, error: typeof payload.error === 'string' ? payload.error : '' }
  }
  const savedKey2 = process.env.OPENROUTER_API_KEY
  delete process.env.OPENROUTER_API_KEY
  const shortEn = await callHandlerLang({ cvText: 'pendek', lang: 'en' }, '198.51.100.77')
  const shortId = await callHandlerLang({ cvText: 'pendek' }, '198.51.100.78')
  if (savedKey2 !== undefined) process.env.OPENROUTER_API_KEY = savedKey2
  check(
    'Audit 2026-11-29: pesan galat endpoint AI mengikuti bahasa klien',
    shortEn.status === 400 &&
      shortEn.error.startsWith('Your CV text is too short') &&
      shortId.status === 400 &&
      shortId.error.startsWith('Teks CV terlalu pendek'),
    `EN: "${shortEn.error.slice(0, 40)}…"; ID: "${shortId.error.slice(0, 40)}…"`,
  )

  // (20) Kunci-kunci sumber perbaikan sisi klien/server (pola yang
  // tidak bisa diuji perilaku dari Node): token dipotong SEBELUM hasil
  // tampil; dropzone bisa dioperasikan papan ketik; pemulihan tab basi
  // dibatasi + dibersihkan; log server tanpa cuplikan jawaban model;
  // sejak cutover 2026-11-29 payment.ts TIDAK lagi mengimpor daftar
  // hash token (hash keluar dari bundle klien; hanya endpoint server
  // yang mengimpornya, dengan ekstensi .js — diuji di blok server).
  const appText = readSrc('src/App.tsx')
  const mainText = readSrc('src/main.tsx')
  const apiText = readSrc('api/analyze-ai.ts')
  const paymentText = readSrc('src/lib/payment.ts')
  check(
    'Audit 2026-11-29: perbaikan struktural terpasang (konsumsi token, dropzone, tab basi, log, hash token keluar dari klien)',
    appText.includes('aiTokenUsedElsewhere') &&
      appText.includes('onKeyDown') &&
      mainText.includes('MAX_CHUNK_RELOADS') &&
      mainText.includes('chunk-reload-notice') &&
      !apiText.includes('cuplikan:') &&
      !paymentText.includes("from './tokenCodes") &&
      !paymentText.includes('TOKEN_CODE_HASHES') &&
      appText.includes('redeemTokenCode(redeemInput, { lang })'),
    'token hanya terpotong sebelum hasil tampil; dropzone merespons Enter/Spasi; muat ulang basi maks 2× + pemberitahuan; log tanpa isi jawaban; klien menukar kode lewat server tanpa daftar hash',
  )

  // (21) Halaman statis jujur & lengkap: artikel tidak lagi menjanjikan
  // fitur penanda yang sudah dihapus; sitemap memuat halaman
  // privasi/syarat; privasi menyebut preferensi bahasa.
  const articleText = readSrc('public/artikel/kesalahan-cv-fresh-graduate.html')
  const sitemapText = readSrc('public/sitemap.xml')
  const privacyText = readSrc('public/privacy.html')
  const privacyEnText = readSrc('public/privacy-en.html')
  check(
    'Audit 2026-11-29: halaman statis — klaim artikel jujur, sitemap lengkap, privasi utuh',
    !articleText.includes('ditandai') &&
      articleText.includes('lebih dari 20 pemeriksaan lainnya') &&
      sitemapText.includes('/privacy.html') &&
      sitemapText.includes('/privacy-en.html') &&
      sitemapText.includes('/terms.html') &&
      privacyText.includes('Preferensi bahasa') &&
      privacyEnText.includes('Language preference') &&
      privacyText.includes('hreflang') &&
      privacyEnText.includes('hreflang'),
    'artikel tanpa janji fitur terhapus; sitemap 5 URL; daftar localStorage privasi memuat preferensi bahasa; hreflang dua arah',
  )
}

// ---------- Sapuan bug menyeluruh 2026-11-29 (perintah pengguna:
// "fix segala bug secara keseluruhan") ----------
// Regresi untuk temuan-temuan sapuan: kontrol yang berbohong dan
// kegagalan diam di App.tsx, ai.ts, payment.ts, readFile.ts,
// report.ts, dan kedua endpoint. Patokan skor tidak berubah oleh
// satu pun perbaikan ini.

// (S1) Fallback inti AI: galat 4xx dari streaming TIDAK dicoba ulang
// lewat non-streaming; galat 5xx tetap dicoba ulang sekali.
let sweepPlainCalls400 = 0
let sweepCaught400: unknown = null
try {
  await runAiAnalysis(
    orchInput,
    {},
    orchTransport({
      coreStreaming: async () => {
        throw Object.assign(new Error('Teks CV terlalu panjang (maksimal 12.000 karakter).'), { status: 400 })
      },
      corePlain: async () => {
        sweepPlainCalls400 += 1
        return ORCH_CORE
      },
    }),
  )
} catch (e) {
  sweepCaught400 = e
}
let sweepPlainCalls500 = 0
const sweepOkAfter500 = await runAiAnalysis(
  orchInput,
  {},
  orchTransport({
    coreStreaming: async () => {
      throw Object.assign(new Error('upstream sibuk'), { status: 503 })
    },
    corePlain: async () => {
      sweepPlainCalls500 += 1
      return ORCH_CORE
    },
  }),
)
check(
  'Sapuan bug: fallback inti AI tidak mengulang galat 4xx (langsung gagal), 5xx tetap dicoba ulang',
  sweepCaught400 instanceof Error &&
    (sweepCaught400 as { status?: number }).status === 400 &&
    sweepPlainCalls400 === 0 &&
    sweepPlainCalls500 === 1 &&
    sweepOkAfter500.ringkasan === ORCH_CORE.ringkasan,
  `plain dipanggil ${sweepPlainCalls400}× untuk 400 (harus 0), ${sweepPlainCalls500}× untuk 503 (harus 1)`,
)

// (S2) Penanda lokal kode yang sudah ditukar di perangkat ini:
// percobaan kedua dijawab lokal 'already_redeemed' TANPA memanggil
// server lagi dan tanpa mengubah saldo.
const sweepLocalStore = new MockStorage()
let sweepRedeemFetchCalls = 0
const sweepCountingFetch: RedeemFetchFn = async () => {
  sweepRedeemFetchCalls += 1
  return { status: 200, json: async () => ({ ok: true }) }
}
const sweepFirstRedeem = await redeemTokenCode('CVAI-LOKAL1', {
  storage: sweepLocalStore,
  fetchFn: sweepCountingFetch,
})
const sweepSecondRedeem = await redeemTokenCode('CVAI-LOKAL1', {
  storage: sweepLocalStore,
  fetchFn: sweepCountingFetch,
})
check(
  'Sapuan bug: kode yang baru ditukar di perangkat ini dijawab lokal (already_redeemed), server tidak dipanggil dua kali',
  sweepFirstRedeem.ok === true &&
    sweepSecondRedeem.ok === false &&
    sweepSecondRedeem.code === 'already_redeemed' &&
    sweepRedeemFetchCalls === 1 &&
    getCredits(sweepLocalStore) === 1,
  `fetch ${sweepRedeemFetchCalls}×, hasil kedua ${JSON.stringify(sweepSecondRedeem)}`,
)

// (S3) Tanpa penyimpanan lokal: pesannya jujur soal penyimpanan,
// BUKAN "kode tidak dikenal", dan server tidak dihubungi.
const sweepNoStorage = await redeemTokenCode('CVAI-LOKAL1', {
  storage: null,
  fetchFn: sweepCountingFetch,
})
check(
  'Sapuan bug: redeem tanpa penyimpanan lokal → unavailable dengan pesan penyimpanan (bukan invalid)',
  sweepNoStorage.ok === false &&
    sweepNoStorage.code === 'unavailable' &&
    sweepNoStorage.message.includes('penyimpanan lokal') &&
    sweepRedeemFetchCalls === 1,
  `hasil ${JSON.stringify(sweepNoStorage)}`,
)

// (S4) Kegagalan MENYIMPAN saldo dilaporkan: consumeCredit false dan
// redeem (server 200) gagal jujur menyebut kode sudah tercatat
// terpakai — bukan sukses semu.
const sweepThrowingStorage: StorageLike = {
  getItem: (k) => (k === AI_CREDITS_STORAGE_KEY ? '3' : null),
  setItem: () => {
    throw new Error('QuotaExceededError')
  },
  removeItem: () => {},
}
const sweepConsumeFailed = consumeCredit(sweepThrowingStorage)
const sweepRedeemSaveFailed = await redeemTokenCode('CVAI-SIMPAN', {
  storage: sweepThrowingStorage,
  fetchFn: mockRedeemFetch(200, { ok: true }),
})
check(
  'Sapuan bug: saldo yang gagal disimpan tidak dilaporkan sukses (consumeCredit & redeem jujur)',
  sweepConsumeFailed === false &&
    sweepRedeemSaveFailed.ok === false &&
    sweepRedeemSaveFailed.code === 'unavailable' &&
    sweepRedeemSaveFailed.message.includes('tercatat terpakai'),
  `consume ${sweepConsumeFailed}, redeem ${JSON.stringify(sweepRedeemSaveFailed)}`,
)

// (S5) Rate-limit redeem: EXPIRE pertama yang gagal tidak lagi
// mengunci IP selamanya — percobaan berikutnya memasang TTL yang
// hilang (TTL -1) dan kunci berjendela pulih.
const sweepRlValues = new Map<string, string>()
const sweepRlTtls = new Map<string, number>()
let sweepExpireCalls = 0
const sweepFlakyExpireFetch = async (_url: unknown, init: { body?: unknown }) => {
  const cmd = JSON.parse(String(init?.body ?? '[]')) as (string | number)[]
  const respond = (result: unknown) => ({
    ok: true,
    status: 200,
    json: async () => ({ result }),
  })
  if (cmd[0] === 'INCR') {
    const next = Number(sweepRlValues.get(String(cmd[1])) ?? 0) + 1
    sweepRlValues.set(String(cmd[1]), String(next))
    return respond(next)
  }
  if (cmd[0] === 'TTL') return respond(sweepRlTtls.get(String(cmd[1])) ?? -1)
  if (cmd[0] === 'EXPIRE') {
    sweepExpireCalls += 1
    if (sweepExpireCalls === 1) throw new Error('perintah EXPIRE hilang di jaringan')
    sweepRlTtls.set(String(cmd[1]), Number(cmd[2]))
    return respond(1)
  }
  return respond(1)
}
const sweepRlStore = new UpstashRedeemStore(
  'https://contoh.upstash.io',
  'tok',
  sweepFlakyExpireFetch as typeof fetch,
)
let sweepFirstAttemptThrew = false
try {
  await sweepRlStore.registerAttempt('203.0.113.7')
} catch {
  sweepFirstAttemptThrew = true
}
const sweepSecondLimited = await sweepRlStore.registerAttempt('203.0.113.7')
check(
  'Sapuan bug: TTL rate-limit redeem yang hilang terpasang ulang pada percobaan berikutnya (tidak terkunci permanen)',
  sweepFirstAttemptThrew === true &&
    sweepSecondLimited === false &&
    [...sweepRlTtls.values()].some((v) => v > 0),
  `percobaan pertama melempar: ${sweepFirstAttemptThrew}; TTL terpasang: ${JSON.stringify([...sweepRlTtls.values()])}`,
)

// (S6) DOCX: teks header (tempat kontak sering tinggal) ikut terbaca;
// ZIP yang bukan dokumen Word ditolak dengan pesan yang jujur.
const sweepDocxZip = new JSZip()
sweepDocxZip.file(
  '[Content_Types].xml',
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
)
sweepDocxZip.file(
  'word/document.xml',
  '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Pengalaman kerja sebagai staf administrasi selama lima tahun, mengelola dokumen dan jadwal kantor.</w:t></w:r></w:p></w:body></w:document>',
)
sweepDocxZip.file(
  'word/header1.xml',
  '<?xml version="1.0"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>Budi Santoso | budi.santoso@example.com | 0812-3456-7890</w:t></w:r></w:p></w:hdr>',
)
const sweepDocxBuf = await sweepDocxZip.generateAsync({ type: 'arraybuffer' })
// Ekstraksi header diuji lewat readDocxExtras langsung: build Node
// mammoth menolak masukan arrayBuffer (hanya build browser yang
// menerimanya), jadi jalur DOCX penuh tidak bisa dijalankan di Node
// — komposisi header+isi+footer di extractDocx dijaga secara
// struktural oleh urutan pemanggilan di readFile.ts.
const sweepDocxExtras = await readDocxExtras(sweepDocxBuf, 'id')
const sweepXlsxZip = new JSZip()
sweepXlsxZip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook/>')
const sweepXlsxBuf = await sweepXlsxZip.generateAsync({ type: 'arraybuffer' })
let sweepXlsxError = ''
try {
  await extractTextFromFile(new File([sweepXlsxBuf], 'cv.docx'))
} catch (e) {
  sweepXlsxError = e instanceof Error ? e.message : ''
}
check(
  'Sapuan bug: DOCX membaca header/footer (kontak tidak hilang diam-diam); ZIP bukan Word ditolak apa adanya',
  sweepDocxExtras.headers.join('\n').includes('budi.santoso@example.com') &&
    sweepXlsxError.includes('bukan dokumen Word'),
  `header terbaca: "${sweepDocxExtras.headers[0]?.slice(0, 60)}…"; galat xlsx: "${sweepXlsxError.slice(0, 60)}…"`,
)

// (S7) Laporan: objek AI yang semua bidangnya kosong tidak lagi
// menghasilkan kepala "ANALISIS AI:" yang menggantung.
const sweepEmptyAi: AiAnalysis = {
  ringkasan: '',
  saranPenulisanUlang: [],
  kekurangan: [],
  saranRingkasan: '',
  perbaikanLengkap: [],
  penilaianPosisi: '',
}
const sweepReportEmptyAi = buildReportText(analyzeCv(MEDIUM_CV), { ai: sweepEmptyAi })
const sweepReportWithAi = buildReportText(analyzeCv(MEDIUM_CV), {
  ai: { ...sweepEmptyAi, ringkasan: 'Ringkasan AI contoh.' },
})
check(
  'Sapuan bug: laporan tidak mencetak kepala ANALISIS AI kosong',
  !sweepReportEmptyAi.includes('ANALISIS AI:') && sweepReportWithAi.includes('ANALISIS AI:'),
  'kepala hanya tercetak bila ada isi AI',
)

// (S8) Struktural: perbaikan interaksi App.tsx terpasang.
const sweepHandleAnalyzeSrc = appTsxText.slice(
  appTsxText.indexOf('function handleAnalyze'),
  appTsxText.indexOf('function handleClearHistory'),
)
const sweepHandleResetSrc = appTsxText.slice(
  appTsxText.indexOf('function handleReset'),
  appTsxText.indexOf('async function handleRedeemCode'),
)
const sweepHandleRedeemSrc = appTsxText.slice(
  appTsxText.indexOf('async function handleRedeemCode'),
  appTsxText.indexOf('async function handleAiAnalyze'),
)
check(
  'Sapuan bug: App — hasil AI direset saat analisis baru, riwayat anti-duplikat, skill dari snapshot, analisis terkunci saat baca berkas, redeem punya catch + Enter, ganti bahasa menganalisis ulang',
  sweepHandleAnalyzeSrc.includes('setAiResult(null)') &&
    sweepHandleAnalyzeSrc.includes('aiRunRef.current += 1') &&
    sweepHandleAnalyzeSrc.includes('isSameAsTop') &&
    sweepHandleResetSrc.includes('fileReadSeq.current += 1') &&
    sweepHandleRedeemSrc.includes('} catch {') &&
    appTsxText.includes('checkSkills(analyzedText, roleSkills.skills)') &&
    appTsxText.includes('disabled={loadingFile}') &&
    // Kondisi `segments.forEach` DICABUT 2026-11-29 malam: ia hanya
    // membuktikan loop tempel ADA, dan lolos padahal perilakunya
    // salah (hanya segmen terakhir yang jadi chip). Perilaku tempel
    // kini dibuktikan uji perilaku "Banyak posisi (f)" atas fungsi
    // murni addRolesFromSegments.
    appTsxText.includes("e.key === 'Enter' && !redeemLocked") &&
    appTsxText.includes('fileName: analyzedFileName') &&
    appTsxText.includes('const aiSourceLength') &&
    appTsxText.includes('AI_MAX_CV_CHARS') &&
    appTsxText.includes('disabled={downloadBusy}'),
  'seluruh perbaikan struktural sapuan terpasang di App.tsx',
)

// (S9) Struktural: timeout non-streaming mencakup baca body; galat
// paling awal kedua endpoint dwibahasa.
const sweepReqAiSrc = aiTsText.slice(
  aiTsText.indexOf('export async function requestAiAnalysis'),
  aiTsText.indexOf('export interface AiStreamHandlers'),
)
const sweepAnalyzeApiText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../api/analyze-ai.ts'),
  'utf8',
)
const sweepRedeemApiText = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../api/redeem-token.ts'),
  'utf8',
)
check(
  'Sapuan bug: timeout AI mencakup pembacaan body; galat awal endpoint dwibahasa; komentar tokenCodes aman',
  sweepReqAiSrc.indexOf('response.json()') !== -1 &&
    sweepReqAiSrc.indexOf('response.json()') < sweepReqAiSrc.indexOf('clearTimeout(timer)') &&
    sweepAnalyzeApiText.includes('Method not allowed. Use POST.') &&
    sweepRedeemApiText.includes('Method not allowed. Use POST.') &&
    sweepRedeemApiText.includes("ttl === -1") &&
    readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/tokenCodes.ts'),
      'utf8',
    ).includes('HANYA boleh diimpor oleh endpoint server'),
  'body dibaca sebelum clearTimeout; pesan 405 dwibahasa di kedua endpoint; TTL -1 diperbaiki; tokenCodes bertanda server-saja',
)

// (S10) Probe mesin 2026-11-29: heading jamak Inggris. "Skills" &
// "Certifications" (bentuk paling umum di CV Inggris) sebelumnya tidak
// dikenali sebagai heading — bagian keahlian hilang (0/8) dan total
// turun 8 poin dari CV yang identik berheading "Skill".
const sweepEnSkillsCv = `Sarah Wijaya
sarah.wijaya@gmail.com | 0812-3456-7890 | linkedin.com/in/sarahwijaya | github.com/sarahwijaya

Summary
Data analyst with experience in business reporting and dashboarding for retail operations over the last few years.

Experience
Data Analyst — PT Maju Bersama (2022–Present)
- Analysed sales data and built monthly dashboards for management, increasing reporting speed significantly.

Education
Bachelor of Statistics — Universitas Indonesia (2014–2018), GPA 3.75

Skills
Excel, SQL, Python, Tableau, Power BI, Statistics, Data Visualization, Data Analysis

Certifications
Google Data Analytics Certificate, 2023`
const sweepEnSkills = analyzeCv(sweepEnSkillsCv, { lang: 'en' })
check(
  'Probe mesin: heading "Skills"/"Certifications" dikenali (keahlian & sertifikasi tidak hilang)',
  getSkillItems(sweepEnSkillsCv).length >= 8 &&
    (checkOf(sweepEnSkills, 'keahlian')?.score ?? 0) >= 8 &&
    (checkOf(sweepEnSkills, 'sertifikasi')?.score ?? 0) >= 1,
  `item skill: ${getSkillItems(sweepEnSkillsCv).length}, keahlian: ${checkOf(sweepEnSkills, 'keahlian')?.score}, sertifikasi: ${checkOf(sweepEnSkills, 'sertifikasi')?.score}`,
)

// (S11) Probe mesin: poin periode digerbang hasAnySection — teks angka
// & tahun lepas tanpa bagian terstruktur tidak lagi memperoleh 3/3.
const sweepNumbersOnly = analyzeCv('12345 67890 2020 2024 100 200 300')
check(
  'Probe mesin: teks hanya angka/tahun tanpa bagian = periode 0 dan total 0',
  sweepNumbersOnly.total === 0 &&
    (checkOf(sweepNumbersOnly, 'periode')?.score ?? -1) === 0,
  `total: ${sweepNumbersOnly.total}, periode: ${checkOf(sweepNumbersOnly, 'periode')?.score}`,
)

// (S12) Probe mesin: nama file pindaian/kamera & penanda draf/salinan.
check(
  'Probe mesin: scan.pdf & IMG_2024_scan_final2.pdf = 0; revisi2 & "(1)" = 1; nama wajar tetap 2',
  assessFileName('scan.pdf').score2 === 0 &&
    assessFileName('IMG_2024_scan_final2.pdf').score2 === 0 &&
    assessFileName('CV_Budi_revisi2.pdf').score2 === 1 &&
    assessFileName('CV Budi (1).pdf').score2 === 1 &&
    assessFileName('CV_Budi_Santoso.pdf').score2 === 2,
  `scan: ${assessFileName('scan.pdf').score2}, img: ${assessFileName('IMG_2024_scan_final2.pdf').score2}, revisi2: ${assessFileName('CV_Budi_revisi2.pdf').score2}, (1): ${assessFileName('CV Budi (1).pdf').score2}`,
)

// (S13) Probe mesin: LinkedIn wajib jalur profil — penyebutan
// "linkedin.com" di kalimat narasi tidak lagi berpoin penuh.
const sweepLinkedinNarrative = analyzeCv(
  SAMPLE_CV.replace('linkedin.com/in/mfakhri', 'linkedin.com'),
)
const sweepLinkedinBare = analyzeCv(
  SAMPLE_CV.replace('| linkedin.com/in/mfakhri', ''),
)
check(
  'Probe mesin: "linkedin.com" tanpa jalur profil = 0 (bukan 4/4)',
  (checkOf(sweepLinkedinNarrative, 'linkedin')?.score ?? -1) === 0 &&
    (checkOf(sweepLinkedinBare, 'linkedin')?.score ?? -1) === 0 &&
    (strongCheck('linkedin')?.score ?? -1) === 4,
  `narasi: ${checkOf(sweepLinkedinNarrative, 'linkedin')?.score}, kuat: ${strongCheck('linkedin')?.score}`,
)

// (S14) Probe mesin: penanda peran berjalan EN "now" dalam konteks
// periode dikenali; "hingga kini" konsisten di format periode.
const sweepNowCv = SAMPLE_CV.replace('2022 - Sekarang', '2022 - now')
const sweepNow = analyzeCv(sweepNowCv)
check(
  'Probe mesin: entri "(2022 - now)" terbaca peran berjalan (linimasa penuh)',
  (checkOf(sweepNow, 'linimasa')?.score ?? -1) === 3,
  `linimasa: ${checkOf(sweepNow, 'linimasa')?.score} — ${checkOf(sweepNow, 'linimasa')?.message}`,
)

// (S15) Probe mesin: posisi tanpa kata bermakna ("IT") kini memicu
// peringatan jujur bahwa relevansinya tidak dinilai (bukan diam).
const sweepItRole = analyzeCv(SAMPLE_CV, { targetRole: 'IT' })
check(
  'Probe mesin: posisi "IT" → roleWarning jujur (relevansi tidak dinilai), bukan diam',
  typeof sweepItRole.roleWarning === 'string' &&
    sweepItRole.roleWarning.includes('tidak ikut dinilai') &&
    analyzeCv(SAMPLE_CV, { targetRole: 'Data Analyst' }).roleWarning === null,
  `roleWarning IT: ${JSON.stringify(sweepItRole.roleWarning)}`,
)

if (failures > 0) {
  console.error(`\n${failures} uji GAGAL`)
  process.exit(1)
}
console.log('\nSemua uji lolos.')
