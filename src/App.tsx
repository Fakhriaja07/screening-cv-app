import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import './App.css'
import {
  analyzeCv,
  countWords,
  MAX_TARGET_ROLES,
  normalizeTargetRoles,
  type AnalysisResult,
  type CheckItem,
} from './lib/analyze'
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
  loadHistory,
  scoreDelta,
  type ScoreHistoryEntry,
} from './lib/history'
import {
  buildAiFixContext,
  buildAiRoleContexts,
  runAiAnalysis,
  type AiAnalysis,
} from './lib/ai'
import {
  ADMIN_CONTACT_URL,
  AI_PRICE,
  adminContactHref,
  amountForCode,
  clearPendingCode,
  consumeCredit,
  formatRupiah,
  getCredits,
  getOrCreatePendingCode,
  redeemTokenCode,
} from './lib/payment'
import {
  checkSkills,
  getCheckExample,
  getRoleSkills,
  skillDisplayName,
} from './lib/examples'
import {
  buildPersonalExamples,
  type PersonalExample,
} from './lib/personalExamples'
import {
  addRolesFromSegments,
  filterRoleOptions,
  roleOptionLabel,
  type RoleOption,
} from './lib/roleOptions'
import type { Lang } from './lib/lang'


// Batas panjang Analisis AI — cermin dari MAX_CV_CHARS dan
// MAX_JOBDESC_CHARS di api/analyze-ai.ts (jaga agar tetap sama).
// Ditampilkan di formulir agar pengguna tahu SEBELUM mengklik
// (sapuan bug 2026-11-29): sebelumnya batas ini hanya ditegakkan
// server, dan pengguna CV panjang baru mengetahuinya setelah
// panggilan AI-nya ditolak.
const AI_MAX_CV_CHARS = 12_000
const AI_MAX_JOBDESC_CHARS = 6_000

// ---------- Kamus teks antarmuka (saklar bahasa ID/EN) ----------
// String polos UI tinggal di sini; blok JSX kaya (pengantar kartu AI,
// pay-intro QRIS, catatan hero, footer, langkah bayar) dirender
// kondisional lang === 'id' ? … : … di tempatnya masing-masing agar
// teks Indonesia lama tetap persis seperti sebelumnya.
const UI_TEXT = {
  id: {
    navAnalyze: 'Analisis CV',
    heroTitleA: 'CV-mu sudah siap',
    heroTitleAccent: 'dikirim?',
    heroSub:
      'Unggah atau tempel CV-mu di sini, lalu lihat skornya: 0–100 dari 6 aspek lewat 27 pemeriksaan. Kamu juga dapat daftar bagian yang perlu diperbaiki, jadi tahu harus mulai dari mana. Ada deskripsi lowongannya? Tempel sekalian — kecocokan CV-mu dengan lowongan itu ikut dinilai.',
    heroStart: 'Mulai Analisis',
    statPoints: 'total poin',
    statAspects: 'aspek dinilai',
    statChecks: 'pemeriksaan',
    points: 'poin',
    formTitle: 'Data CV',
    step1: 'Isi CV kamu',
    dropzoneStrong: 'Tarik & letakkan file CV di sini',
    dropzoneRest: 'atau klik untuk memilih file (PDF, DOCX, TXT, maks 10 MB)',
    readingFile: 'Membaca file…',
    cvTextLabel: 'Teks CV',
    cvPlaceholder:
      'Tempel teks CV di sini, atau upload file di atas.\n\nContoh format kontak yang terbaca:\nemail@contoh.com | +62 812-3456-7890 | linkedin.com/in/namamu | github.com/namamu',
    step2: 'Posisi & lowongan',
    optional: 'Opsional',
    roleLabel: 'Posisi yang dilamar',
    rolePlaceholder: 'Ketik atau pilih posisi, mis. Data Analyst',
    roleComboLabel: 'Posisi yang dilamar',
    roleToggleLabel: 'Tampilkan atau sembunyikan pilihan pekerjaan',
    roleListLabel: 'Pilihan pekerjaan',
    roleEmpty:
      'Tidak ada pilihan yang cocok. Posisi yang kamu ketik tetap bisa dipakai apa adanya.',
    roleMultiHint:
      'Bisa sampai 3 posisi. Skor relevansi mengikuti posisi yang paling cocok. Posisi lain tetap dirinci di bawah.',
    roleAddPlaceholder: 'Tambah posisi lain…',
    roleFullPlaceholder: 'Maksimal 3 posisi',
    roleLimitMsg: 'Maksimal 3 posisi. Hapus salah satu posisi di atas untuk menggantinya.',
    roleDupMsg: 'Posisi itu sudah ada di pilihanmu.',
    winnerNote: (role: string) =>
      `Skor relevansi mengikuti posisi: ${role} — posisi lain tetap dirinci di bawah.`,
    winnerNoteTwo: (summaryRole: string, experienceRole: string) =>
      `Skor relevansi ringkasan mengikuti posisi: ${summaryRole}; relevansi pengalaman mengikuti posisi: ${experienceRole} — posisi lain tetap dirinci di bawah.`,
    winnerNoteSingle: (role: string) =>
      `Skor relevansi dinilai untuk posisi: ${role}.`,
    roleCompareTitle: 'Perbandingan per Posisi',
    roleCompareSummary: 'Ringkasan',
    roleCompareExperience: 'Pengalaman',
    roleCompareTotal: 'Total',
    jobDescLabel: 'Deskripsi lowongan',
    jobDescPlaceholder:
      'Tempel deskripsi lowongan untuk mengecek kecocokan kata kunci dengan CV-mu.',
    step3: 'Lihat hasil',
    analyzeBtn: 'Analisis CV',
    resetBtn: 'Reset',
    emptyTitle: 'Hasil analisismu akan muncul di sini',
    emptyItems: [
      'Skor keseluruhan & label kesiapan',
      'Rincian skor per aspek',
      'Kekuatan CV-mu',
      'Prioritas perbaikan, dari yang paling berdampak',
      'Cek kata kunci lowongan (bila deskripsi lowongan diisi)',
      'Hasil Analisis AI (bila kamu memakainya)',
    ],
    resultBadge: 'Hasil analisis',
    top3Title: '3 Hal Terpenting',
    top3Hint:
      'Kalau waktumu terbatas, mulai dari tiga ini — dampaknya paling besar ke skormu. Rincian lengkapnya ada di bagian Prioritas Perbaikan di bawah.',
    historyTitle: 'Riwayat Skor',
    lastCheck: 'Cek terakhir',
    now: 'Sekarang',
    diffRole: 'Beda posisi',
    noRole: 'tanpa posisi target',
    forRole: 'untuk',
    aspectsSame: 'Semua aspek sama seperti cek terakhir.',
    historyNote:
      'Riwayat hanya menyimpan skor dan tanggal — tanpa teks CV. Riwayat tersimpan di perangkat ini saja (localStorage) dan tidak dikirim ke server.',
    clearHistory: 'Hapus riwayat',
    strengthsTitle: 'Kekuatan',
    prioritiesTitle: 'Prioritas Perbaikan',
    prioritiesEmpty:
      'Semua pemeriksaan lolos dengan poin penuh. CV-mu sudah kuat — tinggal sesuaikan kata kunci untuk tiap lowongan.',
    prioritiesHint: 'Diurutkan dari yang paling berdampak ke skormu — kerjakan dari nomor 1.',
    hideExample: 'Sembunyikan contoh',
    viewExample: 'Lihat contoh',
    personalLabel: 'Contoh dari CV-mu:',
    genericLabel: 'Contoh:',
    beforeTag: 'Sebelum:',
    afterTag: 'Sesudah:',
    templateCardTitle: 'Daftar Skill',
    skillNote:
      'Pencocokan dilakukan sederhana dari teks CV — skill yang kamu tulis dengan nama lain bisa saja tidak tertangkap di daftar ini.',
    skillPresent: 'Sudah ada di CV',
    skillMissing: 'Belum ada',
    keywordsTitle: 'Kecocokan Kata Kunci Lowongan',
    foundTitle: 'Sudah ada:',
    missingTitle: 'Belum ada:',
    aiTitle: 'Analisis AI (OpenRouter)',
    paidChip: 'Berbayar',
    buyClose: 'Tutup pembelian',
    buyMore: 'Beli token lagi',
    aiRunning: 'Menganalisis dengan AI…',
    aiRerun: 'Analisis Ulang dengan AI',
    aiRun: 'Analisis dengan AI',
    aiMinHint: 'Teks CV minimal 50 karakter untuk analisis AI.',
    aiTokenUsedElsewhere:
      'Token terakhirmu sudah terpakai oleh analisis di tab lain yang selesai lebih dulu, jadi hasil ini tidak ditampilkan.',
    reportHint:
      'Laporan langsung terunduh sebagai berkas PDF — mencakup skor standar dan hasil Analisis AI.',
    thinkingTitle: 'Proses Berpikir AI',
    thinkingStatus: 'AI sedang memproses · Mohon tunggu',
    doneLabel: 'Analisis selesai',
    aiSummaryTitle: 'Ringkasan Penilaian AI',
    aiFixesTitle: 'Perbaikan Lengkap dari AI',
    aiFixesNote:
      'Satu versi perbaikan jadi untuk setiap prioritas perbaikanmu — salin ke CV, lalu isi bagian dalam [kurung siku] dengan fakta aslimu.',
    beforeLabel: 'Sebelum',
    afterLabel: 'Sesudah',
    rewriteTitle: 'Saran Penulisan Ulang',
    originalLabel: 'Asli',
    suggestionLabel: 'Saran',
    rewriteNote:
      'Saran di atas adalah contoh — sesuaikan angka dan fakta dengan pengalaman aslimu. Jangan memakai angka yang tidak benar.',
    shortcomingsTitle: 'Kekurangan Menurut AI',
    sampleSummaryTitle: 'Contoh Ringkasan Profil',
    qrisFallback: 'Gambar QRIS belum tersedia. Coba muat ulang halaman ini beberapa saat lagi.',
    qrisAlt: 'Kode QRIS GoPay Merchant FAKHRI, DIGITAL & KREATIF untuk pembayaran Analisis AI',
    redeemLabel: 'Kode token dari admin',
    redeemChecking: 'Memeriksa…',
    redeemBtn: 'Tukarkan Kode',
    privacyLink: 'Kebijakan Privasi',
    termsLink: 'Syarat & Ketentuan',
  },
  en: {
    navAnalyze: 'Analyze CV',
    heroTitleA: 'Is your CV ready to',
    heroTitleAccent: 'send?',
    heroSub:
      "Upload or paste your CV here and see its score: 0–100 across 6 aspects and 27 checks. You'll also get a list of what to fix, so you know exactly where to start. Got the job posting? Paste it too — how well your CV matches it gets scored as well.",
    heroStart: 'Start Analysis',
    statPoints: 'total points',
    statAspects: 'aspects assessed',
    statChecks: 'checks',
    points: 'points',
    formTitle: 'CV Details',
    step1: 'Add your CV',
    dropzoneStrong: 'Drag & drop your CV file here',
    dropzoneRest: 'or click to choose a file (PDF, DOCX, TXT, max 10 MB)',
    readingFile: 'Reading file…',
    cvTextLabel: 'CV Text',
    cvPlaceholder:
      'Paste your CV text here, or upload a file above.\n\nContact formats that get detected:\nyou@example.com | +62 812-3456-7890 | linkedin.com/in/yourname | github.com/yourname',
    step2: 'Position & job posting',
    optional: 'Optional',
    roleLabel: "Position you're applying for",
    rolePlaceholder: 'Type or pick a position, e.g. Data Analyst',
    roleComboLabel: "Position you're applying for",
    roleToggleLabel: 'Show or hide job options',
    roleListLabel: 'Job options',
    roleEmpty:
      "No matching options. The position you typed can still be used exactly as written.",
    roleMultiHint:
      'You can pick up to 3 positions. The relevance score follows the best-matching one. The others are still broken down below.',
    roleAddPlaceholder: 'Add another position…',
    roleFullPlaceholder: 'Maximum of 3 positions',
    roleLimitMsg: 'Maximum of 3 positions. Remove one above to replace it.',
    roleDupMsg: 'That position is already in your selection.',
    winnerNote: (role: string) =>
      `The relevance score follows the position: ${role} — the other positions are still broken down below.`,
    winnerNoteTwo: (summaryRole: string, experienceRole: string) =>
      `Summary relevance follows the position: ${summaryRole}; experience relevance follows the position: ${experienceRole} — the other positions are still broken down below.`,
    winnerNoteSingle: (role: string) =>
      `Relevance scores are assessed for the position: ${role}.`,
    roleCompareTitle: 'Comparison by Position',
    roleCompareSummary: 'Summary',
    roleCompareExperience: 'Experience',
    roleCompareTotal: 'Total',
    jobDescLabel: 'Job description',
    jobDescPlaceholder:
      "Paste the job description to check how well its keywords match your CV.",
    step3: 'See your results',
    analyzeBtn: 'Analyze CV',
    resetBtn: 'Reset',
    emptyTitle: 'Your analysis results will appear here',
    emptyItems: [
      'Overall score & readiness label',
      'Score breakdown by aspect',
      "Your CV's strengths",
      'Fix priorities, biggest impact first',
      'Job keyword check (when you add a job description)',
      'AI Analysis results (if you use it)',
    ],
    resultBadge: 'Analysis results',
    top3Title: 'Top 3 Things That Matter Most',
    top3Hint:
      'Short on time? Start with these three — they move your score the most. The full details are in the Top Fixes section below.',
    historyTitle: 'Score History',
    lastCheck: 'Last check',
    now: 'Now',
    diffRole: 'Different position',
    noRole: 'with no target position',
    forRole: 'for',
    aspectsSame: 'Every aspect is the same as your last check.',
    historyNote:
      'History only stores scores and dates — never your CV text. It is kept on this device only (localStorage) and is not sent to a server.',
    clearHistory: 'Clear history',
    strengthsTitle: 'Strengths',
    prioritiesTitle: 'Top Fixes',
    prioritiesEmpty:
      'Every check passed with full points. Your CV is already strong — just tailor the keywords for each job you apply to.',
    prioritiesHint: 'Sorted by impact on your score — start at number 1.',
    hideExample: 'Hide example',
    viewExample: 'View example',
    personalLabel: 'Example from your CV:',
    genericLabel: 'Example:',
    beforeTag: 'Before:',
    afterTag: 'After:',
    templateCardTitle: 'Skill List',
    skillNote:
      'Matching is done simply from your CV text — a skill you wrote under a different name may not show up in this list.',
    skillPresent: 'Already in your CV',
    skillMissing: 'Not yet',
    keywordsTitle: 'Job Keyword Match',
    foundTitle: 'Found:',
    missingTitle: 'Missing:',
    aiTitle: 'AI Analysis (OpenRouter)',
    paidChip: 'Paid',
    buyClose: 'Close',
    buyMore: 'Buy more tokens',
    aiRunning: 'Analyzing with AI…',
    aiRerun: 'Run AI Analysis Again',
    aiRun: 'Analyze with AI',
    aiMinHint: 'Your CV text needs at least 50 characters for AI analysis.',
    aiTokenUsedElsewhere:
      'Your last token was used by an analysis in another tab that finished first, so this result is not shown.',
    reportHint:
      'The report downloads straight away as a PDF file — it covers the standard score and the AI Analysis results.',
    thinkingTitle: 'AI Thinking Process',
    thinkingStatus: 'AI is working · Please wait',
    doneLabel: 'Analysis complete',
    aiSummaryTitle: 'AI Assessment Summary',
    aiFixesTitle: 'Full Fixes from the AI',
    aiFixesNote:
      'One finished rewrite for each of your fix priorities — copy it into your CV, then fill in the parts in [square brackets] with your real facts.',
    beforeLabel: 'Before',
    afterLabel: 'After',
    rewriteTitle: 'Rewrite Suggestions',
    originalLabel: 'Original',
    suggestionLabel: 'Suggestion',
    rewriteNote:
      'The suggestions above are examples — adjust the numbers and facts to your real experience. Never use numbers that are not true.',
    shortcomingsTitle: 'Shortcomings According to the AI',
    sampleSummaryTitle: 'Sample Profile Summary',
    qrisFallback: 'The QRIS image is not available yet. Try reloading this page in a moment.',
    qrisAlt: 'GoPay Merchant QRIS code of FAKHRI, DIGITAL & KREATIF for AI Analysis payment',
    redeemLabel: 'Token code from the admin',
    redeemChecking: 'Checking…',
    redeemBtn: 'Redeem Code',
    privacyLink: 'Privacy Policy',
    // Halaman syarat masih berbahasa Indonesia — labelnya mengakuinya
    // dengan jujur (audit 2026-11-29), seperti pasangan privasi yang
    // memang sudah dwibahasa.
    termsLink: 'Terms & Conditions (in Indonesian)',
  },
} as const

// ---------- Ikon SVG inline ----------
function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}
const I = {
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8',
  chart: 'M3 3v18h18M18 17V9M13 17V5M8 17v-3',
  check: 'M20 6L9 17l-5-5',
  alert: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  copy: 'M8 8h14v14H8zM4 4h14v14H4z',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
  target: 'M12 12h.01M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zM12 6a6 6 0 1 0 6 6 6 6 0 0 0-6-6z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  zap: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  chev: 'M6 9l6 6 6-6',
  spark: 'M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z',
  trendUp: 'M23 6L13.5 15.5L8.5 10.5L1 18M17 6h6v6',
  trendDown: 'M23 18L13.5 8.5L8.5 13.5L1 6M17 18h6v-6',
  minus: 'M5 12h14',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6',
}

// ---------- Ring skor beranimasi ----------
function ScoreRing({ score, size = 150 }: { score: number; size?: number }) {
  const [display, setDisplay] = useState(0)
  useEffect(() => {
    let raf = 0
    const start = performance.now()
    const duration = 900
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration)
      setDisplay(Math.round(score * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [score])
  const r = 52
  const c = 2 * Math.PI * r
  const color = score >= 85 ? '#16a34a' : score >= 70 ? '#0ea5e9' : score >= 50 ? '#f59e0b' : '#dc2626'
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size}>
        <circle cx="60" cy="60" r={r} fill="none" stroke="#e2e8f0" strokeWidth="11" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="11"
          strokeLinecap="round" strokeDasharray={c}
          strokeDashoffset={c - (display / 100) * c}
          transform="rotate(-90 60 60)" />
      </svg>
      <div className="ring-center">
        <span className="ring-num">{display}</span>
        <span className="ring-max">/ 100</span>
      </div>
    </div>
  )
}

// Baris ringkas bagian Kekuatan (keputusan pengguna 2026-11-29): daftar kartu
// penuh terlalu panjang, jadi yang selalu tampil hanya ikon + judul + meta
// poin. Kalimat detailnya TIDAK berubah isinya — teks yang sama persis,
// hanya disembunyikan sampai barisnya dibuka (klik/ketuk/Enter/Spasi).
// Semua baris mulai dalam keadaan tertutup.
function StrengthRow({ check, lang = 'id' }: { check: CheckItem; lang?: Lang }) {
  const [open, setOpen] = useState(false)
  const detailId = `strength-detail-${check.id}`
  return (
    <li className={`check-row strength-row status-${check.status}`}>
      <button
        type="button"
        className="strength-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={detailId}
      >
        <span className="check-icon">
          {check.status === 'baik' ? <Icon d={I.check} size={15} /> : <Icon d={I.alert} size={15} />}
        </span>
        <strong className="strength-title">{check.title}</strong>
        <span className="check-meta">{check.aspect} • {check.score}/{check.max} {lang === 'en' ? 'points' : 'poin'}</span>
        <span className={`strength-chev${open ? ' open' : ''}`} aria-hidden="true">
          <Icon d={I.chev} size={16} />
        </span>
      </button>
      {open && (
        <p className="strength-detail" id={detailId}>{check.message}</p>
      )}
    </li>
  )
}

// Baris prioritas perbaikan + contoh kalimat "sebelum → sesudah" (Fase 2).
// Bila contoh PERSONAL tersedia untuk pemeriksaan ini (kutipan dari CV
// pengguna sendiri, dari modul personalExamples.ts), contoh generik
// digantikan blok "Contoh dari CV-mu". Bila tidak, contoh generik dari
// examples.ts tampil seperti sebelumnya.
// Sejak keputusan pengguna 2026-11-29 baris ini ringkas seperti Kekuatan
// (StrengthRow): yang selalu tampil hanya nomor urut + judul + meta poin.
// ISI TIDAK berubah — pesan pemeriksaan dan blok contoh yang sama persis,
// hanya disembunyikan sampai barisnya dibuka (klik/ketuk/Enter/Spasi).
// Semua baris mulai dalam keadaan tertutup.
function PriorityRow({
  check,
  personal,
  index,
  lang = 'id',
}: {
  check: CheckItem
  personal?: PersonalExample | null
  index?: number
  lang?: Lang
}) {
  const [rowOpen, setRowOpen] = useState(false)
  const [open, setOpen] = useState(false)
  const t = UI_TEXT[lang]
  const generic = getCheckExample(check.id, lang)
  const example = personal ?? generic
  const detailId = `priority-detail-${check.id}`
  const exampleId = `priority-example-${check.id}`
  return (
    <li className={`check-row priority-row status-${check.status}`}>
      <button
        type="button"
        className="priority-toggle"
        onClick={() => setRowOpen((o) => !o)}
        aria-expanded={rowOpen}
        aria-controls={detailId}
      >
        {typeof index === 'number' ? (
          <span className="priority-num" aria-hidden="true">{index + 1}</span>
        ) : (
          <span className="check-icon">
            {check.status === 'baik' ? <Icon d={I.check} size={15} /> : <Icon d={I.alert} size={15} />}
          </span>
        )}
        <strong className="priority-title">{check.title}</strong>
        <span className="check-meta">{check.aspect} • {check.score}/{check.max} {t.points}</span>
        <span className={`priority-chev${rowOpen ? ' open' : ''}`} aria-hidden="true">
          <Icon d={I.chev} size={16} />
        </span>
      </button>
      {rowOpen && (
        <div className="priority-detail" id={detailId}>
          <div className="check-body">
            <p>{check.message}</p>
            {example && (
              <div className="example-wrap">
                <button
                  type="button"
                  className="example-toggle"
                  onClick={() => setOpen((o) => !o)}
                  aria-expanded={open}
                  aria-controls={exampleId}
                >
                  {open ? t.hideExample : t.viewExample}
                </button>
                {open &&
                  (personal ? (
                    <div className="example-box example-box-personal" id={exampleId}>
                      <span className="example-label">{t.personalLabel}</span>
                      <p className="example-before">
                        <span className="example-tag">{t.beforeTag}</span> {personal.kutipanAsli}
                      </p>
                      <p className="example-after">
                        <span className="example-tag">{t.afterTag}</span> {personal.versiPerbaikan}
                      </p>
                      <p className="example-note">{personal.catatan}</p>
                    </div>
                  ) : generic ? (
                    <div className="example-box" id={exampleId}>
                      <span className="example-label">{t.genericLabel}</span>
                      <p className="example-before">
                        <span className="example-tag">{t.beforeTag}</span> {generic.sebelum}
                      </p>
                      <p className="example-after">
                        <span className="example-tag">{t.afterTag}</span> {generic.sesudah}
                      </p>
                      <p className="example-note">{generic.catatan}</p>
                    </div>
                  ) : null)}
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

// ---------- Kartu hasil yang bisa dilipat ----------
// Keputusan pengguna 2026-11-29: kartu hasil yang panjang (Template &
// Daftar Skill, Kata Kunci Lowongan, Riwayat Skor) bisa dilipat agar
// pengguna HP tidak perlu menggulir panjang — pola yang sama dengan
// StrengthRow / PriorityRow. Judul kartu menjadi tombol selebar kartu;
// ISI kartu tidak berubah sama sekali, hanya dirender saat terbuka.
// Keadaan awal: tertutup di layar sempit (breakpoint 960px yang sama
// dengan tata letak satu kolom di App.css), terbuka di layar lebar
// seperti sebelumnya. Tombolnya berfungsi di semua lebar layar.
const FOLD_CARD_MQ = '(max-width: 960px)'

function CollapsibleCard({
  id,
  className,
  iconD,
  title,
  children,
}: {
  id: string
  className?: string
  iconD: string
  title: string
  children: ReactNode
}) {
  const [open, setOpen] = useState<boolean>(
    () =>
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function' ||
      !window.matchMedia(FOLD_CARD_MQ).matches,
  )
  const bodyId = `fold-body-${id}`
  return (
    <div className={`card fold-card${className ? ` ${className}` : ''}`}>
      <h3 className="fold-head">
        <button
          type="button"
          className="fold-toggle"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={bodyId}
        >
          <Icon d={iconD} size={18} />
          <span className="fold-title">{title}</span>
          <span className={`fold-chev${open ? ' open' : ''}`} aria-hidden="true">
            <Icon d={I.chev} size={16} />
          </span>
        </button>
      </h3>
      {open && (
        <div className="fold-body" id={bodyId}>
          {children}
        </div>
      )}
    </div>
  )
}

// ---------- Pemilih banyak posisi yang dilamar ----------
// Perkembangan combobox posisi (2026-11-25) menjadi pemilih BANYAK
// (keputusan pengguna 2026-11-28: posisi bisa dipilih lebih dari satu,
// maksimal 3, skor mengikuti posisi yang paling cocok). Posisi terpilih
// tampil sebagai chip yang bisa dihapus; kolom ketik di sebelahnya
// tetap teks bebas dengan dropdown terfilter dari lib/roleOptions —
// memilih pilihan ATAU menekan Enter/koma memasukkan teks kolom
// sebagai chip baru. Duplikat ditolak dan batas 3 ditegakkan lewat
// normalizeTargetRoles (lib/analyze); begitu chip mencapai 3, kolom
// ketik & tombol dropdown TERKUNCI (disabled) dan teks batas tampil
// permanen di bawah kolom, sampai satu chip dihapus (perbaikan
// 2026-11-29: sebelumnya kolom tetap aktif walau sudah penuh).
// Satu posisi tetap cara pakai utama: tanpa chip, tampilannya
// sama seperti combobox lama.
function RoleMultiCombobox({
  values,
  draft,
  onValuesChange,
  onDraftChange,
  lang = 'id',
}: {
  values: string[]
  draft: string
  onValuesChange: (v: string[]) => void
  onDraftChange: (v: string) => void
  lang?: Lang
}) {
  const t = UI_TEXT[lang]
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const [notice, setNotice] = useState<'limit' | 'dup' | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const optionRefs = useRef<(HTMLLIElement | null)[]>([])
  const options = useMemo(() => filterRoleOptions(draft), [draft])
  const listId = 'role-combo-list'
  // Penuh = chip sudah mencapai batas: kolom & dropdown dikunci
  // total agar tidak ada jalur tambah yang tersisa (lihat komentar
  // komponen di atas).
  const full = values.length >= MAX_TARGET_ROLES

  // Baris tersorot selalu terlihat: gulir daftar internal mengikuti
  // navigasi keyboard, tanpa menggeser halaman.
  useEffect(() => {
    if (!open || highlight < 0) return
    const el = optionRefs.current[highlight]
    const list = listRef.current
    if (!el || !list) return
    if (el.offsetTop < list.scrollTop) {
      list.scrollTop = el.offsetTop
    } else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight
    }
  }, [highlight, open])

  // Masukkan satu posisi sebagai chip. Mengembalikan true bila chip
  // benar-benar bertambah; duplikat/batas penuh ditolak dengan pesan.
  // Logika penambahannya hidup di addRolesFromSegments
  // (lib/roleOptions) yang MURNI dan teruji perilaku — jalur tunggal
  // di sini dan jalur banyak segmen pada tempel memakai fungsi yang
  // sama persis, jadi keduanya tidak bisa berbeda perilaku.
  function tryAdd(raw: string): boolean {
    if (!raw.trim()) return false
    const outcome = addRolesFromSegments(values, [raw])
    if (outcome.added.length === 0) {
      setNotice(outcome.notice)
      return false
    }
    setNotice(null)
    onValuesChange(outcome.values)
    if (outcome.values.length >= MAX_TARGET_ROLES) {
      // Chip ke-3 baru masuk: tutup dropdown; render daftar juga
      // dijaga !full, dan kolom terkunci lewat disabled.
      setOpen(false)
      setHighlight(-1)
    }
    return true
  }

  function choose(opt: RoleOption) {
    if (tryAdd(opt.value)) {
      onDraftChange('')
      setHighlight(-1)
    }
    inputRef.current?.focus()
  }

  function commitDraft() {
    if (tryAdd(draft)) onDraftChange('')
  }

  function removeRole(role: string) {
    setNotice(null)
    onValuesChange(values.filter((v) => v !== role))
    inputRef.current?.focus()
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) setOpen(true)
      else setHighlight((h) => (h < 0 ? 0 : Math.min(h + 1, options.length - 1)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) setOpen(true)
      else
        setHighlight((h) =>
          h < 0 ? options.length - 1 : Math.max(h - 1, 0),
        )
    } else if (e.key === 'Enter') {
      if (open && highlight >= 0 && options[highlight]) {
        e.preventDefault()
        choose(options[highlight])
      } else if (draft.trim()) {
        // Enter tanpa sorotan: teks bebas di kolom menjadi chip.
        e.preventDefault()
        commitDraft()
      }
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault()
        setOpen(false)
        setHighlight(-1)
      }
    } else if (e.key === 'Backspace' && draft === '' && values.length > 0) {
      // Backspace pada kolom kosong menghapus chip terakhir.
      removeRole(values[values.length - 1])
    }
  }

  return (
    <div
      className="combo"
      onBlur={(e) => {
        // Tutup bila fokus benar-benar meninggalkan combobox; klik pada
        // pilihan ditangani onMouseDown (mencegah blur) sebelum ini.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setOpen(false)
          setHighlight(-1)
        }
      }}
    >
      <div className="role-box">
        {values.map((role) => (
          <span className="role-chip" key={role}>
            <span className="role-chip-name">{role}</span>
            <button
              type="button"
              className="role-chip-x"
              aria-label={`${lang === 'en' ? 'Remove position' : 'Hapus posisi'}: ${role}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => removeRole(role)}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-label={t.roleComboLabel}
          aria-expanded={open && !full}
          aria-controls={listId}
          aria-activedescendant={
            open && highlight >= 0 ? `${listId}-${highlight}` : undefined
          }
          aria-autocomplete="list"
          autoComplete="off"
          value={draft}
          onChange={(e) => {
            const v = e.target.value
            if (v.includes(',')) {
              // Koma menyelesaikan chip — SEMUA segmen diproses
              // terhadap daftar BERJALAN lewat addRolesFromSegments
              // (fungsi murni di lib/roleOptions, dibuktikan oleh uji
              // perilaku di run-tests). Perbaikan 2026-11-29 malam:
              // versi sapuan sebelumnya memanggil tryAdd berulang
              // dalam satu event, tetapi tryAdd membaca potret
              // `values` dari render yang sama — tiap segmen dihitung
              // dari daftar lama dan onValuesChange terakhir menimpa
              // semuanya, jadi menempel "Data Analyst, Administrasi"
              // hanya menyisakan chip terakhir. Kini semua segmen
              // yang sah menjadi chip berurutan; segmen yang gagal
              // (duplikat/penuh) kembali sebagai draf lewat leftover
              // dan pesannya tampil — tidak ada yang hilang diam-diam.
              const outcome = addRolesFromSegments(values, v.split(','))
              if (outcome.added.length > 0) onValuesChange(outcome.values)
              onDraftChange(outcome.leftover)
              setNotice(outcome.notice)
              if (outcome.values.length >= MAX_TARGET_ROLES) {
                setOpen(false)
                setHighlight(-1)
              }
              return
            }
            onDraftChange(v)
            setNotice(null)
            setOpen(true)
            setHighlight(-1)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          disabled={full}
          placeholder={
            full
              ? t.roleFullPlaceholder
              : values.length
                ? t.roleAddPlaceholder
                : t.rolePlaceholder
          }
        />
        <button
          type="button"
          className={`combo-toggle${open ? ' open' : ''}`}
          aria-label={t.roleToggleLabel}
          disabled={full}
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setOpen((o) => !o)
            inputRef.current?.focus()
          }}
        >
          <Icon d={I.chev} size={18} />
        </button>
        {open && !full && (
          <ul
            className="combo-list"
            role="listbox"
            id={listId}
            ref={listRef}
            aria-label={t.roleListLabel}
          >
            {options.map((opt, i) => (
              <li
                key={opt.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === highlight}
                ref={(el) => {
                  optionRefs.current[i] = el
                }}
                className={`combo-option${i === highlight ? ' active' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(opt)
                }}
                onMouseEnter={() => setHighlight(i)}
              >
                <span className="combo-name">{roleOptionLabel(opt, lang)}</span>
                {opt.abbrs.length > 0 && (
                  <span className="combo-abbr">{opt.abbrs.join(' · ')}</span>
                )}
              </li>
            ))}
            {options.length === 0 && (
              <li className="combo-empty">{t.roleEmpty}</li>
            )}
          </ul>
        )}
      </div>
      {(full || notice === 'limit') && (
        <p className="role-notice">{t.roleLimitMsg}</p>
      )}
      {notice === 'dup' && <p className="role-notice">{t.roleDupMsg}</p>}
    </div>
  )
}

export default function App() {
  // Saklar bahasa antarmuka: bawaan 'id'; pilihan tersimpan di
  // localStorage perangkat ini saja. Hanya 'en' yang valid selain 'id'.
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return window.localStorage.getItem('screening-cv:ui-lang:v1') === 'en' ? 'en' : 'id'
    } catch {
      return 'id'
    }
  })
  const t = UI_TEXT[lang]
  useEffect(() => {
    try {
      window.localStorage.setItem('screening-cv:ui-lang:v1', lang)
    } catch {
      // Penyimpanan tidak tersedia: saklar tetap bekerja untuk sesi ini.
    }
  }, [lang])
  useEffect(() => {
    document.title =
      lang === 'en'
        ? 'Screening CV — Honest Scores, Clear Improvement Advice'
        : 'Screening CV — Skor Jujur, Saran Perbaikan Jelas'
    document.documentElement.lang = lang
  }, [lang])
  const [cvText, setCvText] = useState('')
  // Posisi yang dilamar kini bisa LEBIH DARI SATU (maks 3, keputusan
  // pengguna 2026-11-28): chip terpilih di targetRoles, teks yang
  // sedang diketik (belum menjadi chip) di roleDraft. Posisi efektif
  // untuk analisis = gabungan keduanya lewat normalizeTargetRoles —
  // teks bebas yang belum ter-chip tidak pernah hilang.
  const [targetRoles, setTargetRoles] = useState<string[]>([])
  const [roleDraft, setRoleDraft] = useState('')
  const [jobDesc, setJobDesc] = useState('')
  const [result, setResult] = useState<AnalysisResult | null>(null)
  // Snapshot teks CV + posisi target PERSIS saat analisis dijalankan —
  // contoh personal di "Lihat contoh" dikutip dari snapshot ini, jadi
  // tetap cocok dengan hasil walau kotak teks diedit sesudahnya. Hanya
  // di memori halaman (state), tidak pernah disimpan ke localStorage.
  const [analyzedText, setAnalyzedText] = useState('')
  // Seluruh daftar posisi snapshot analisis (urutan pilihan pengguna);
  // posisi utama = elemen pertama (analyzedRole di bawah).
  const [analyzedRoles, setAnalyzedRoles] = useState<string[]>([])
  const [analyzedJobDesc, setAnalyzedJobDesc] = useState('')
  // Nama berkas yang diteruskan ke analyzeCv saat analisis terakhir
  // (undefined untuk teks tempel) — disimpan agar analisis ulang
  // karena ganti bahasa memakai masukan yang persis sama.
  const [analyzedFileName, setAnalyzedFileName] = useState<string | undefined>(undefined)
  // Tanggal analisis terakhir — dipakai di kepala laporan PDF unduhan.
  const [analysisDate, setAnalysisDate] = useState<Date | null>(null)
  const [fileName, setFileName] = useState('')
  // Teks persis seperti yang dibaca dari berkas terakhir — nama berkas
  // hanya diteruskan ke analyzeCv (untuk pemeriksaan nama file) bila
  // teks yang dianalisis masih teks dari berkas itu; teks yang diketik/
  // diedit manual tidak dinilai nama filenya.
  const [fileText, setFileText] = useState('')
  const [error, setError] = useState('')
  const [loadingFile, setLoadingFile] = useState(false)
  // Nomor urut pembacaan berkas: dua pembacaan yang berjalan bersamaan
  // (dropzone diklik lagi saat membaca) selesai menurut kecepatan
  // parser, bukan urutan pilihan pengguna — hasil yang basi dibuang
  // (audit 2026-11-29).
  const fileReadSeq = useRef(0)
  const [dragging, setDragging] = useState(false)
  const [aiConsent, setAiConsent] = useState(false)
  const [aiLoading, setAiLoading] = useState(false)
  const [aiResult, setAiResult] = useState<AiAnalysis | null>(null)
  // Label posisi tampilan (perluasan glosarium, sama seperti judul
  // kartu Daftar Skill) yang dipakai analisis AI yang sedang tampil —
  // disimpan sebagai snapshot saat analisis berhasil, agar label
  // "Disesuaikan untuk posisi: …" tidak berubah bila kolom posisi
  // diedit sesudahnya. Satu label per posisi yang dikirim ke AI;
  // kosong bila analisis dijalankan tanpa posisi.
  const [aiRoleLabels, setAiRoleLabels] = useState<string[]>([])
  // Daftar posisi efektif dari formulir saat ini (chip + draf teks
  // bebas), dinormalkan (maks 3, tanpa duplikat) — dipakai jalur AI
  // tanpa hasil standar. (Kartu Daftar Skill memakai snapshot
  // analyzedRoles sejak sapuan bug 2026-11-29.)
  const effectiveRoles = useMemo(
    () => normalizeTargetRoles([...targetRoles, roleDraft]),
    [targetRoles, roleDraft],
  )
  // Posisi utama dari snapshot analisis (elemen pertama daftar) —
  // konsumen lama yang memang tunggal (template ringkasan, kepala
  // laporan) memakai ini; daftar penuhnya di analyzedRoles.
  const analyzedRole = analyzedRoles[0] ?? ''
  const [aiError, setAiError] = useState('')
  const [downloadError, setDownloadError] = useState('')
  // Keadaan sibuk tombol unduh laporan (sapuan bug 2026-11-29):
  // tanpa ini klik ganda menghasilkan dua unduhan berkas yang sama.
  const [downloadBusy, setDownloadBusy] = useState(false)
  // Sinyal aliran streaming: event pertama sudah tiba (pemicu tahapan
  // loading panel AI). Teks penalaran mentah model TIDAK disimpan dan
  // TIDAK ditampilkan lagi (keputusan pengguna 2026-11-26) — panel
  // menampilkan tahapan loading, bukan penalaran mentah.
  const [aiConnected, setAiConnected] = useState(false)
  // Kemajuan tahap perbaikan pada orkestrasi multi-panggilan
  // ({ current, total }) — menggerakkan label tahap terakhir panel
  // ("… (bagian 2 dari 3)"). Batch berjalan paralel, jadi current =
  // jumlah batch yang sudah selesai + 1 selama masih ada yang
  // berjalan (bagian yang sedang dikerjakan), bukan nomor urut satu
  // batch tunggal. Null selama panggilan inti.
  const [aiFixBatch, setAiFixBatch] = useState<{ current: number; total: number } | null>(null)
  const [aiStageRole, setAiStageRole] = useState('')
  const [aiRunDone, setAiRunDone] = useState(false)
  const [aiElapsed, setAiElapsed] = useState(0)
  const [aiCredits, setAiCredits] = useState<number>(() => getCredits())
  const [pendingCode, setPendingCode] = useState<number>(() => getOrCreatePendingCode())
  const [payOpen, setPayOpen] = useState(false)
  const [qrisError, setQrisError] = useState(false)
  // Penukaran kode token: input pengguna, pesan hasil, dan penghitung
  // kegagalan berturut-turut dalam sesi ini (kolom dikunci setelah 5×
  // gagal sampai halaman dimuat ulang).
  const [redeemInput, setRedeemInput] = useState('')
  const [redeemMsg, setRedeemMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [redeemFails, setRedeemFails] = useState(0)
  const [redeemBusy, setRedeemBusy] = useState(false)
  const [history, setHistory] = useState<ScoreHistoryEntry[]>(() => loadHistory())
  const [prevEntry, setPrevEntry] = useState<ScoreHistoryEntry | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const resultRef = useRef<HTMLDivElement>(null)
  const aiStartRef = useRef(0)
  // Penanda generasi analisis AI yang sedang berjalan: handleReset
  // menaikkannya, sehingga hasil AI yang tiba SETELAH pengguna menekan
  // reset dibuang (tidak tampil, token tidak terpotong) — audit 2026-11-24.
  const aiRunRef = useRef(0)
  // Modul PDF (jsPDF) yang sudah berhasil dimuat, disimpan agar klik
  // unduh tidak perlu mengambil chunk-nya lagi (lihat loadPdfLib).
  const pdfLibRef = useRef<typeof import('./lib/pdf') | null>(null)

  // Penghitung detik berjalan selama analisis AI berlangsung.
  useEffect(() => {
    if (!aiLoading) return
    const id = window.setInterval(() => {
      setAiElapsed(Math.floor((Date.now() - aiStartRef.current) / 1000))
    }, 500)
    return () => window.clearInterval(id)
  }, [aiLoading])

  // Ganti bahasa di tengah hasil: hasil standar adalah snapshot yang
  // dibuat dengan bahasa saat analisis, jadi tanpa ini layar menjadi
  // campuran dua bahasa (judul kartu berbahasa baru, isi prioritas &
  // pesan pemeriksaan tetap bahasa lama) — sapuan bug 2026-11-29.
  // analyzeCv murni dan paritas skor ID/EN teruji identik, jadi
  // analisis ulang dari snapshot yang sama aman: skor tidak berubah,
  // hanya bahasanya. Hasil AI tidak disentuh — bahasanya memang
  // mengikuti bahasa CV, bukan saklar.
  useEffect(() => {
    if (!result) return
    setResult(
      analyzeCv(analyzedText, {
        targetRoles: analyzedRoles,
        jobDesc: analyzedJobDesc,
        fileName: analyzedFileName,
        lang,
      }),
    )
    // Hanya berjalan saat bahasa berubah; snapshot lain sengaja
    // bukan dependensi agar analisis baru tidak memicu lingkar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang])

  // Pra-muat modul PDF begitu hasil AI tampil: chunk-nya diambil selagi
  // deployment yang memuat tab ini masih aktif. Tanpa ini, deploy baru
  // di tengah sesi membuat chunk lama berstatus 404 dan klik unduh
  // gagal total tanpa pesan apa pun (bug yang dilaporkan 2026-11-26).
  // Kegagalan pra-muat diabaikan di sini — klik unduh akan mencoba lagi
  // dan menampilkan galat secara terlihat bila tetap gagal.
  useEffect(() => {
    if (!aiResult) return
    setDownloadError('')
    loadPdfLib().catch(() => {})
  }, [aiResult])

  async function handleFile(file: File) {
    const seq = ++fileReadSeq.current
    setError('')
    setLoadingFile(true)
    try {
      // Modul baca-berkas (pdf.js/mammoth, ±0,9 MB) dimuat dinamis HANYA
      // saat pengguna benar-benar mengunggah berkas — pola yang sama
      // seperti chunk jsPDF — agar bundle awal tetap ringan untuk HP
      // kelas bawah (ulasan eksternal 2026-11-28).
      const { extractTextFromFile } = await import('./lib/readFile')
      const text = await extractTextFromFile(file, lang)
      if (seq !== fileReadSeq.current) return // digantikan pembacaan yang lebih baru
      if (!text.trim()) {
        setError(
          lang === 'en'
            ? 'The file contained no text. If it is a scanned/image PDF, please paste your CV text manually.'
            : 'Teks dari file kosong. Jika PDF hasil scan/gambar, tempel teks CV secara manual.',
        )
      } else {
        setCvText(text)
        setFileName(file.name)
        setFileText(text)
      }
    } catch (e) {
      if (seq !== fileReadSeq.current) return // digantikan pembacaan yang lebih baru
      setError(e instanceof Error ? e.message : lang === 'en' ? 'Could not read the file.' : 'Gagal membaca file.')
    } finally {
      if (seq === fileReadSeq.current) setLoadingFile(false)
    }
  }

  function handleAnalyze() {
    setError('')
    if (cvText.trim().length < 20) {
      setError(
        lang === 'en'
          ? 'Your CV text is still too short. Upload your CV file or paste the CV text first.'
          : 'Teks CV masih terlalu pendek. Upload file CV atau tempel teks CV terlebih dahulu.',
      )
      return
    }
    // Posisi efektif: chip terpilih + draf teks bebas yang belum
    // sempat menjadi chip — keduanya dinormalkan (maks 3, tanpa
    // duplikat). Formulir lalu diselaraskan ke daftar ini agar yang
    // tampil persis yang dianalisis.
    const roles = normalizeTargetRoles([...targetRoles, roleDraft])
    setTargetRoles(roles)
    setRoleDraft('')
    const usedFileName = fileText !== '' && cvText === fileText ? fileName : undefined
    const res = analyzeCv(cvText, {
      targetRoles: roles,
      jobDesc,
      fileName: usedFileName,
      lang,
    })
    // Hasil AI milik analisis sebelumnya TIDAK boleh menempel ke
    // hasil baru (sapuan bug 2026-11-29): sebelumnya blok AI, label
    // posisi AI, bilah "Analisis selesai", dan isi PDF unduhan tetap
    // milik CV lama sementara skor sudah milik CV baru — pengguna
    // bisa mengunduh laporan gabungan dua CV berbeda. Naikkan juga
    // penanda generasi agar AI yang masih berjalan untuk CV lama
    // dibuang saat tiba (tokennya tidak terpotong, sama seperti
    // jalur Reset).
    aiRunRef.current += 1
    setAiResult(null)
    setAiRoleLabels([])
    setAiRunDone(false)
    setAiError('')
    setDownloadError('')
    setResult(res)
    setAnalyzedText(cvText)
    setAnalyzedRoles(roles)
    setAnalyzedJobDesc(jobDesc)
    setAnalyzedFileName(usedFileName)
    setAnalysisDate(new Date())
    // Fase 1: simpan skor ke riwayat perangkat (hanya skor — teks CV tidak
    // disimpan) dan ingat entri sebelumnya untuk perbandingan sebelum → sesudah.
    // Entri kini menyimpan SELURUH daftar posisi (roles), bukan hanya utama.
    // Analisis yang hasilnya PERSIS sama dengan entri teratas (klik
    // ganda / klik ulang tanpa perubahan) tidak ditambahkan lagi
    // (sapuan bug 2026-11-29): duplikatnya memenuhi riwayat dan
    // mendorong entri lama yang berguna keluar dari batas 10.
    const newEntry = entryFromResult(res, roles[0] ?? '', new Date(), roles)
    const currentHistory = loadHistory()
    const topEntry = currentHistory[0] ?? null
    setPrevEntry(topEntry)
    const isSameAsTop =
      topEntry !== null &&
      topEntry.total === newEntry.total &&
      historyRoleSetsMatch(entryRoles(topEntry), roles) &&
      topEntry.aspects.length === newEntry.aspects.length &&
      topEntry.aspects.every(
        (a, i) => a.score === newEntry.aspects[i].score && a.max === newEntry.aspects[i].max,
      )
    setHistory(isSameAsTop ? currentHistory : addHistoryEntry(newEntry))
    requestAnimationFrame(() => {
      resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function handleClearHistory() {
    clearHistory()
    setHistory([])
    setPrevEntry(null)
  }

  function handleReset() {
    // Batalkan secara logis analisis AI yang mungkin masih berjalan:
    // hasilnya akan dibuang saat tiba (lihat handleAiAnalyze).
    aiRunRef.current += 1
    // Batalkan juga pembacaan berkas yang mungkin masih berjalan
    // (sapuan bug 2026-11-29): tanpa ini, pembacaan yang selesai
    // sesudah Reset mengisi kembali teks CV yang baru dikosongkan.
    fileReadSeq.current += 1
    setLoadingFile(false)
    setCvText('')
    setTargetRoles([])
    setRoleDraft('')
    setJobDesc('')
    setResult(null)
    setAnalyzedText('')
    setAnalyzedRoles([])
    setAnalyzedJobDesc('')
    setAnalyzedFileName(undefined)
    setAnalysisDate(null)
    setFileName('')
    setFileText('')
    setError('')
    setAiConsent(false)
    setAiResult(null)
    setAiRoleLabels([])
    setAiError('')
    setAiConnected(false)
    setAiStageRole('')
    setAiRunDone(false)
    setAiElapsed(0)
    setPrevEntry(null)
  }

  // QRIS manual + kode token: pengguna membayar, menghubungi admin dengan
  // bukti bayar, menerima 1 kode token dari admin, lalu menukarkannya di
  // sini. Sejak cutover 2026-11-29 kode divalidasi SERVER
  // (POST /api/redeem-token, catatan terpakai pusat — satu kode satu
  // kali pakai di perangkat mana pun); pesan kegagalan datang dari
  // server mengikuti bahasa antarmuka. Sukses menambah tepat 1 token
  // dan kode unik nominal dibersihkan agar pembelian berikutnya
  // mendapat kode baru. (Tombol konfirmasi kepercayaan lama dihapus
  // 2026-11-21 karena bisa diklaim tanpa membayar.)
  async function handleRedeemCode() {
    if (redeemBusy || redeemFails >= 5) return
    setRedeemBusy(true)
    try {
      // Serialkan penukaran antar-tab lewat Web Locks bila tersedia
      // (audit 2026-11-29): memastikan dua tab tidak menukarkan kode
      // yang sama pada saat yang bersamaan. Peramban tanpa Web Locks
      // jatuh ke jalur langsung seperti sebelumnya.
      const runRedeem = () => redeemTokenCode(redeemInput, { lang })
      const locks = (navigator as Navigator & { locks?: LockManager }).locks
      const res = await (locks ? locks.request('screening-cv:redeem', runRedeem) : runRedeem())
      if (res.ok) {
        setAiCredits(res.balance)
        setRedeemInput('')
        setRedeemFails(0)
        setRedeemMsg({
          ok: true,
          text:
            lang === 'en'
              ? `Code accepted — you now have 1 more AI token (${res.balance} in total). Tick the consent box below, then run the AI Analysis.`
              : `Kode diterima — token AI kamu bertambah 1 (total sekarang ${res.balance}). Centang persetujuan di bawah, lalu jalankan Analisis AI.`,
        })
        clearPendingCode()
        setPendingCode(getOrCreatePendingCode())
        setPayOpen(false)
      } else {
        // Kegagalan sisi pengguna (kode salah/sudah dipakai/dibatas)
        // menghitung ke kunci lokal 5×; gangguan layanan, keadaan
        // belum-terkonfigurasi, dan kode yang ternyata sudah ditukar
        // sendiri di perangkat ini BUKAN kesalahan pengguna, jadi
        // tidak ikut mengunci formulir.
        if (
          res.code !== 'unavailable' &&
          res.code !== 'not_configured' &&
          res.code !== 'already_redeemed'
        ) {
          setRedeemFails((f) => f + 1)
        }
        setRedeemMsg({ ok: false, text: res.message })
      }
    } catch {
      // redeemTokenCode mengubah semua kegagalannya menjadi hasil,
      // jadi lemparan hanya bisa datang dari lapisan di luarnya
      // (mis. Web Locks menolak permintaan kunci) — sebelumnya
      // penolakan itu menjadi unhandled rejection tanpa pesan apa
      // pun (sapuan bug 2026-11-29). Tampilkan pesan gangguan yang
      // jujur; kode tidak terpakai oleh kegagalan ini.
      setRedeemMsg({
        ok: false,
        text:
          lang === 'en'
            ? 'Something went wrong while redeeming the code. Your code has not been used — please try again.'
            : 'Terjadi gangguan saat menukarkan kode. Kodemu belum terpakai — silakan coba lagi.',
      })
    } finally {
      setRedeemBusy(false)
    }
  }

  async function handleAiAnalyze() {
    if (!aiConsent || aiLoading) return
    if (getCredits() <= 0) {
      setAiError(
        lang === 'en'
          ? 'You are out of AI tokens. Pay via the QRIS above to top up.'
          : 'Token AI kamu habis. Bayar lewat QRIS di atas untuk menambah token.',
      )
      return
    }
    // Audit 2026-11-24: bila hasil standar sedang tampil, AI menganalisis
    // SNAPSHOT yang menghasilkan hasil itu (analyzedText/analyzedRole/
    // analyzedJobDesc) — bukan isi kotak teks saat ini yang mungkin sudah
    // diedit pengguna sesudahnya. Tanpa ini, konteks perbaikan (dari hasil
    // tampil) bisa tidak cocok dengan teks yang dikirim ke AI.
    const sourceText = result ? analyzedText : cvText
    // Daftar posisi dari snapshot yang sama (seluruhnya, bukan hanya
    // posisi utama) — konteks AI kini banyak peran.
    const sourceRoles = result ? analyzedRoles : effectiveRoles
    const sourceRole = sourceRoles.join(', ')
    const sourceJobDesc = result ? analyzedJobDesc : jobDesc
    if (sourceText.trim().length < 50) {
      setAiError(
        lang === 'en'
          ? 'Your CV text is too short for AI analysis. Please complete the CV text first.'
          : 'Teks CV terlalu pendek untuk dianalisis AI. Lengkapi dulu teks CV-nya.',
      )
      return
    }
    const runId = ++aiRunRef.current
    const isStale = () => aiRunRef.current !== runId
    setAiLoading(true)
    setAiError('')
    setAiConnected(false)
    setAiFixBatch(null)
    setAiStageRole('')
    setAiRunDone(false)
    setAiElapsed(0)
    aiStartRef.current = Date.now()
    // Konteks pemeriksaan yang gagal dari hasil standar yang sedang
    // tampil: AI wajib memperbaiki semuanya satu per satu (bagian
    // "Perbaikan Lengkap dari AI"), bukan menebak ulang dari nol.
    // Contoh personal untuk konteks perbaikan: teks yang menyebut satu
    // posisi memakai POSISI PENENTU skor pemeriksaan terkait (dari
    // result.relevanceWinners), bukan selalu posisi utama.
    const winners = result?.relevanceWinners
    const roleByCheck = winners
      ? {
          ringkasan: winners.ringkasan ?? undefined,
          relevansiRingkasan: winners.ringkasan ?? undefined,
          relevansiPengalaman: winners.pengalaman ?? undefined,
        }
      : undefined
    const perbaikan = result
      ? buildAiFixContext(
          result,
          buildPersonalExamples(result, analyzedText, analyzedRole, undefined, roleByCheck),
        )
      : []
    // Konteks posisi terstruktur dari snapshot yang sama (teks + posisi
    // saat analisis standar dijalankan): AI menilai dari kacamata
    // SETIAP posisi itu dengan rujukan skill kamus situs. Daftar kosong
    // bila posisi kosong — permintaan terkirim tanpa konteks, persis
    // seperti sebelumnya.
    const konteksPosisi = buildAiRoleContexts(sourceText, sourceRoles)
    // Label TAMPILAN mengikuti bahasa antarmuka (audit 2026-11-29):
    // konteks yang dikirim ke server tetap label kamus kanonis,
    // tetapi chip "Disesuaikan untuk posisi: …" dan judul penilaian
    // posisi tidak boleh berbahasa Indonesia di mode Inggris.
    const roleLabels = sourceRoles.map((r) => getRoleSkills(r, lang).label)
    setAiStageRole(roleLabels.join(', '))
    const input = {
      cvText: sourceText,
      targetRole: sourceRole,
      jobDesc: sourceJobDesc,
      lang,
      ...(perbaikan.length ? { perbaikan } : {}),
      ...(konteksPosisi.length ? { konteksPosisi } : {}),
    }
    try {
      // Orkestrasi multi-panggilan (2026-11-26): panggilan inti ringan
      // (streaming; cadangan non-streaming) lalu panggilan perbaikan
      // per batch ≤6 pemeriksaan — paralel maks 3 batch bersamaan
      // (2026-11-27) — sampai semua prioritas terliput —
      // menggantikan satu panggilan raksasa yang berulang timeout.
      // Run hanya berhasil bila inti + SEMUA batch lolos; kegagalan di
      // titik mana pun melempar ke catch di bawah dan token aman.
      const data = await runAiAnalysis(input, {
        onActivity: () => {
          if (!isStale()) setAiConnected(true)
        },
        onProgress: (progress) => {
          if (isStale()) return
          if (progress.phase === 'fixes') {
            setAiFixBatch({ current: progress.batchIndex, total: progress.batchTotal })
          }
        },
      })
      // Pengguna menekan reset selagi analisis berjalan → hasil dibuang.
      if (!isStale()) {
        // Token dipotong SEBELUM hasil dipasang ke UI (audit
        // 2026-11-29): versi lama memasang hasil dulu dan memotong di
        // finally, jadi dua tab bersaldo 1 yang selesai bersamaan
        // sama-sama menampilkan hasil tetapi hanya satu yang membayar
        // — analisis kedua gratis. Kini hasil hanya tampil bila
        // pemotongan di tab ini berhasil; jaminan "token tidak
        // terpotong bila analisis gagal" tidak berubah, karena
        // pemotongan tetap hanya terjadi setelah inti + semua batch
        // lolos validasi di dalam runAiAnalysis.
        if (consumeCredit()) {
          setAiCredits(getCredits())
          setAiResult(data)
          setAiRoleLabels(roleLabels)
          setAiRunDone(true)
        } else {
          setAiError(t.aiTokenUsedElsewhere)
        }
      }
    } catch (err) {
      if (!isStale()) {
        setAiError(
          err instanceof Error
            ? err.message
            : lang === 'en'
              ? 'AI analysis failed. Please try again later.'
              : 'Analisis AI gagal. Coba lagi nanti.',
        )
      }
    } finally {
      setAiFixBatch(null)
      setAiLoading(false)
    }
  }

  // Pola unduh berkas yang sama untuk semua tombol unduh: Blob +
  // object URL + klik jangkar sementara.
  function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Muat modul PDF (chunk jsPDF) sekali lalu simpan di pdfLibRef.
  // Memakai impor dinamis agar bundel awal tetap ringan.
  async function loadPdfLib(): Promise<typeof import('./lib/pdf')> {
    if (!pdfLibRef.current) {
      pdfLibRef.current = await import('./lib/pdf')
    }
    return pdfLibRef.current
  }

  // "Unduh Laporan (PDF)": berkas PDF sungguhan dibuat di browser oleh
  // lib/pdf.ts (jsPDF, dimuat dinamis agar bundel awal tetap ringan) lalu
  // langsung terunduh — tanpa dialog cetak. Isinya laporan gabungan:
  // skor standar + bagian Analisis AI bila hasil AI sudah dibuat.
  // Seluruh jalur dibungkus try/catch dengan pesan galat TERLIHAT:
  // versi tanpa pengaman (sampai 2026-11-26) gagal diam-diam total —
  // misalnya saat chunk PDF versi lama sudah 404 karena situs
  // diperbarui di tengah sesi pengguna — dan tombol terasa mati.
  async function handleDownloadPdf() {
    if (!result || downloadBusy) return
    setDownloadBusy(true)
    setDownloadError('')
    try {
      let pdfLib: typeof import('./lib/pdf')
      try {
        pdfLib = await loadPdfLib()
      } catch {
        // Satu kali percobaan ulang dari nol untuk kegagalan sesaat.
        pdfLibRef.current = null
        pdfLib = await loadPdfLib()
      }
      const { blob, fileName } = pdfLib.buildReportPdf(result, {
        ai: aiResult,
        // Posisi pada laporan = posisi saat analisis dijalankan (snapshot),
        // bukan isi kolom posisi yang mungkin sudah diedit sesudahnya.
        // Banyak posisi ditulis berurutan dipisah koma.
        targetRole: analyzedRoles.join(', '),
        date: analysisDate ?? new Date(),
        lang,
      })
      downloadBlob(blob, fileName)
    } catch {
      setDownloadError(
        lang === 'en'
          ? 'The PDF file could not be created. Try clicking once more; if it still fails, reload this page — the site may have just been updated (the AI results on this page will be lost after a reload).'
          : 'Berkas PDF gagal dibuat. Coba klik sekali lagi; bila tetap gagal, muat ulang halaman ini — situs mungkin baru saja diperbarui (hasil AI di halaman ini akan hilang setelah muat ulang).',
      )
    } finally {
      setDownloadBusy(false)
    }
  }

  // Bagian pembayaran QRIS manual + kode token: tampil saat token habis,
  // atau saat pengguna memilih "Beli token lagi". Nominal selalu harga +
  // kode unik yang sedang berlaku untuk pengguna ini. Token didapat dari
  // kode yang diberikan admin setelah pembayaran diperiksa — tidak ada
  // lagi tombol konfirmasi kepercayaan.
  // Tahapan loading panel AI (keputusan pengguna 2026-11-26): digerakkan
  // sinyal event pertama (aiConnected) + waktu berlalu (aiElapsed hanya
  // pemicu internal — TIDAK ditampilkan sebagai angka di panel). Tahap
  // terakhir tetap aktif sampai hasil tiba; tidak ada persen karangan.
  // Selama tahap perbaikan berjalan, tahap terakhir dipaksa aktif dan
  // labelnya menyebut bagian ke berapa dari berapa yang sedang
  // dikerjakan (bukan persen).
  const aiStages =
    lang === 'en'
      ? [
          'Contacting the AI model',
          'The AI is reading your CV',
          aiStageRole
            ? `Assessing your CV for the ${aiStageRole} position`
            : "Assessing your CV's strengths & shortcomings",
          'Rewriting your experience points',
          'Preparing complete fixes for all your priorities',
        ]
      : [
          'Menghubungi model AI',
          'AI membaca CV-mu',
          aiStageRole
            ? `Menilai CV-mu berdasarkan posisi ${aiStageRole}`
            : 'Menilai kekuatan & kekurangan CV-mu',
          'Menulis ulang poin pengalamanmu',
          'Menyusun perbaikan lengkap untuk semua prioritasmu',
        ]
  const aiStage = aiFixBatch
    ? 4
    : !aiConnected
      ? 0
      : aiElapsed < 8
        ? 1
        : aiElapsed < 28
          ? 2
          : aiElapsed < 58
            ? 3
            : 4

  const redeemLocked = redeemFails >= 5
  const paymentSection = (
    <div className="pay-box">
      {lang === 'en' ? (
        <p className="pay-intro">
          AI Analysis costs <strong>{formatRupiah(AI_PRICE)} per analysis</strong> — a
          single analysis, <strong>not a subscription</strong>. It is cheaper than
          printing and photocopying your CV once. The standard analysis (the score
          and fix suggestions above) stays free. Pay by scanning this QRIS code with
          any payment app (GoPay, OVO, DANA, mobile banking, and others). Make sure
          the merchant name shown is <strong>FAKHRI, DIGITAL &amp; KREATIF</strong>.
        </p>
      ) : (
        <p className="pay-intro">
          Analisis AI berbayar <strong>{formatRupiah(AI_PRICE)} per analisis</strong> —
          sekali analisis, <strong>bukan langganan</strong>. Harganya lebih murah dari
          sekali print + fotokopi CV. Analisis standar (skor dan saran perbaikan di
          atas) tetap gratis. Bayar dengan memindai QRIS berikut dari aplikasi
          pembayaran apa pun (GoPay, OVO, DANA, m-banking, dan lainnya). Pastikan
          nama merchant yang muncul adalah <strong>FAKHRI, DIGITAL &amp; KREATIF</strong>.
        </p>
      )}
      {qrisError ? (
        <p className="qris-fallback">{t.qrisFallback}</p>
      ) : (
        <img
          className="qris-img"
          src="/QRIS.jpeg"
          alt={t.qrisAlt}
          onError={() => setQrisError(true)}
        />
      )}
      {lang === 'en' ? (
        <p className="pay-amount">
          Pay exactly <strong>{formatRupiah(amountForCode(pendingCode))}</strong>
          <span>
            The amount already includes the unique code <strong>{pendingCode}</strong>{' '}
            in the last two digits. The code helps the admin match your payment in
            the merchant history — so please do not round it.
          </span>
        </p>
      ) : (
        <p className="pay-amount">
          Bayar tepat <strong>{formatRupiah(amountForCode(pendingCode))}</strong>
          <span>
            Nominal ini sudah termasuk kode unik <strong>{pendingCode}</strong> di
            dua digit terakhir. Kode unik itu membantu admin mencocokkan
            pembayaranmu di riwayat merchant — jadi jangan dibulatkan.
          </span>
        </p>
      )}
      {lang === 'en' ? (
        <ol className="pay-steps">
          <li>
            Scan the QRIS code above and pay the exact amount of{' '}
            {formatRupiah(amountForCode(pendingCode))}.
          </li>
          <li>
            Contact the admin and send your payment proof. Once it is verified,
            the admin will give you <strong>1 token code</strong>.
            {ADMIN_CONTACT_URL ? (
              <>
                {' '}
                <a
                  href={adminContactHref(pendingCode, lang)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Request a Token Code via WhatsApp
                </a>
                .
              </>
            ) : null}
          </li>
          <li>Enter the token code from the admin in the field below, then redeem it.</li>
        </ol>
      ) : (
        <ol className="pay-steps">
          <li>
            Pindai kode QRIS di atas dan bayar nominal tepat{' '}
            {formatRupiah(amountForCode(pendingCode))}.
          </li>
          <li>
            Hubungi admin dan kirim bukti pembayaranmu. Setelah terverifikasi,
            admin akan memberikan <strong>1 kode token</strong> untukmu.
            {ADMIN_CONTACT_URL ? (
              <>
                {' '}
                <a
                  href={adminContactHref(pendingCode)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Minta Kode Token via WhatsApp
                </a>
                .
              </>
            ) : null}
          </li>
          <li>Masukkan kode token dari admin pada kolom di bawah ini, lalu tukarkan.</li>
        </ol>
      )}
      <div className="redeem-row">
        <input
          className="redeem-input"
          type="text"
          placeholder="CVAI-XXXXXX"
          value={redeemInput}
          onChange={(e) => setRedeemInput(e.target.value)}
          onKeyDown={(e) => {
            // Enter = Tukarkan (sapuan bug 2026-11-29): input ini
            // tidak berada dalam <form>, jadi sebelumnya Enter tidak
            // melakukan apa pun.
            if (e.key === 'Enter' && !redeemLocked && !redeemBusy && redeemInput.trim()) {
              e.preventDefault()
              void handleRedeemCode()
            }
          }}
          disabled={redeemLocked || redeemBusy}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-label={t.redeemLabel}
        />
        <button
          className="btn btn-primary"
          type="button"
          onClick={handleRedeemCode}
          disabled={redeemLocked || redeemBusy || !redeemInput.trim()}
        >
          {redeemBusy ? t.redeemChecking : t.redeemBtn}
        </button>
      </div>
      {redeemMsg && (
        <p
          className={redeemMsg.ok ? 'pay-note redeem-ok' : 'pay-note redeem-err'}
          role={redeemMsg.ok ? 'status' : 'alert'}
        >
          {redeemMsg.text}
        </p>
      )}
      {redeemLocked && (
        <p className="pay-note">
          {lang === 'en'
            ? 'Too many failed code attempts. Reload this page to try again.'
            : 'Terlalu banyak percobaan kode yang gagal. Muat ulang halaman ini untuk mencoba lagi.'}
        </p>
      )}
      {lang === 'en' ? (
        <>
          <p className="pay-note">
            Your token code is issued by the admin once your payment is verified
            from the proof you send, because this site cannot check QRIS payments
            automatically. One code is worth 1 token (1 AI Analysis).
          </p>
          <p className="pay-note">
            About your data: your CV text is sent to OpenRouter to be analyzed
            and processed by the model provider behind it. That text is not
            stored by Screening CV. Please read the{' '}
            <a href="/privacy-en.html">Privacy Policy</a> before redeeming a token.
          </p>
        </>
      ) : (
        <>
          <p className="pay-note">
            Kode token diterbitkan oleh admin setelah pembayaranmu terverifikasi
            dari bukti pembayaran yang kamu kirim, karena situs tidak bisa
            memeriksa pembayaran QRIS secara otomatis. Satu kode berlaku untuk
            1 token (1 kali Analisis AI).
          </p>
          <p className="pay-note">
            Soal datamu: teks CV-mu dikirim ke OpenRouter untuk dianalisis dan
            diproses oleh penyedia model di baliknya. Teks itu tidak disimpan
            oleh Screening CV. Baca{' '}
            <a href="/privacy.html">Kebijakan Privasi</a> sebelum menukar token.
          </p>
        </>
      )}
    </div>
  )


  // Contoh personal untuk "Lihat contoh": dikutip dari snapshot teks
  // yang dianalisis (analyzedText), bukan dari kotak teks yang mungkin
  // sudah diedit sesudahnya.
  const personalExamples = useMemo(
    () =>
      result
        ? buildPersonalExamples(result, analyzedText, analyzedRole, lang, {
            // Teks contoh yang menyebut satu posisi memakai posisi
            // PENENTU skor pemeriksaan terkait (best-match), bukan
            // selalu posisi utama.
            ringkasan: result.relevanceWinners.ringkasan ?? undefined,
            relevansiRingkasan: result.relevanceWinners.ringkasan ?? undefined,
            relevansiPengalaman: result.relevanceWinners.pengalaman ?? undefined,
          })
        : {},
    [result, analyzedText, analyzedRole, lang],
  )

  // Panjang teks sumber AI dari SATU sumber yang sama untuk keadaan
  // tombol dan petunjuk di sebelahnya (sapuan bug 2026-11-29):
  // sebelumnya tombol memakai snapshot sedangkan petunjuk memakai
  // kotak teks live, jadi keduanya bisa bertentangan di layar.
  const aiSourceLength = (result ? analyzedText : cvText).trim().length

  return (
    <div className="page" id="atas">
      {/* ===== TOPBAR MELEKAT ===== */}
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#atas" aria-label={lang === 'en' ? 'Screening CV — back to top' : 'Screening CV — kembali ke atas'}>
            <span className="brand-mark"><Icon d={I.zap} size={16} /></span>
            Screening CV
          </a>
          <nav className="topbar-links" aria-label={lang === 'en' ? 'Main navigation' : 'Navigasi utama'}>
            <a className="btn btn-primary btn-sm" href="#analisis">{t.navAnalyze}</a>
          </nav>
          <div className="lang-switch" role="group" aria-label="Bahasa / Language">
            <button
              type="button"
              className={lang === 'id' ? 'active' : undefined}
              aria-pressed={lang === 'id'}
              onClick={() => setLang('id')}
            >
              ID
            </button>
            <button
              type="button"
              className={lang === 'en' ? 'active' : undefined}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
            >
              EN
            </button>
          </div>
        </div>
      </header>

      {/* ===== HERO ===== */}
      <header className="hero">
        <div className="hero-inner">
          <span className="badge"><Icon d={I.zap} size={14} />{' '}
            {lang === 'en'
              ? 'Screening CV · Honest Scores, Clear Improvement Advice'
              : 'Screening CV · Skor Jujur, Saran Perbaikan Jelas'}
          </span>
          <h1>{t.heroTitleA} <span className="hero-accent">{t.heroTitleAccent}</span></h1>
          <p className="hero-sub">{t.heroSub}</p>
          <div className="hero-actions">
            <a className="btn btn-primary" href="#analisis"><Icon d={I.chart} size={18} /> {t.heroStart}</a>
          </div>
          <p className="hero-note">
            <Icon d={I.check} size={15} />
            {lang === 'en' ? (
              <span>
                Your CV stays here: the standard analysis runs 100% in your browser,
                and your file is never uploaded to any server. Want help rewriting it?
                There is a paid AI Analysis for that.
              </span>
            ) : (
              <span>
                CV-mu tetap di sini: analisis standar berjalan 100% di browser,
                file-mu tidak diunggah ke server mana pun. Mau dibantu menulis
                ulang? Ada Analisis AI berbayar untuk itu.
              </span>
            )}
          </p>
          <div className="hero-stats">
            <div><strong>100</strong><span>{t.statPoints}</span></div>
            <div><strong>6+1</strong><span>{t.statAspects}</span></div>
            <div><strong>27</strong><span>{t.statChecks}</span></div>
          </div>
        </div>
      </header>

      {/* ===== LAYOUT UTAMA ===== */}
      <main className="layout" id="analisis">
        {/* ----- FORM ----- */}
        <section className="card form-card">
          <h2><Icon d={I.file} size={20} /> {t.formTitle}</h2>

          <div className="step">
            <div className="step-head">
              <span className="step-num" aria-hidden="true">1</span>
              <h3 className="step-title">{t.step1}</h3>
            </div>

          <div
            className={`dropzone${dragging ? ' dragging' : ''}`}
            onClick={() => { if (!loadingFile) fileInputRef.current?.click() }}
            onKeyDown={(e) => {
              // Dropzone bisa difokuskan (tabIndex 0) tetapi sebelumnya
              // tidak bereaksi terhadap papan ketik sama sekali (audit
              // 2026-11-29): Enter/Spasi kini membuka pemilih berkas.
              if (loadingFile) return
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              if (loadingFile) return
              const f = e.dataTransfer.files?.[0]
              if (f) void handleFile(f)
            }}
            role="button"
            tabIndex={0}
            aria-label={t.dropzoneStrong}
            aria-disabled={loadingFile}
          >
            <Icon d={I.upload} size={26} />
            <p><strong>{t.dropzoneStrong}</strong><br />{t.dropzoneRest}</p>
            {fileName && <span className="file-name">{fileName}</span>}
            {loadingFile && <span className="file-name">{t.readingFile}</span>}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt"
            hidden
            aria-label={t.dropzoneStrong}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void handleFile(f)
              e.target.value = ''
            }}
          />

          <label className="field">
            <span>{t.cvTextLabel}</span>
            <textarea
              value={cvText}
              onChange={(e) => setCvText(e.target.value)}
              placeholder={t.cvPlaceholder}
              rows={12}
            />
            <small className="counter" aria-live="polite">
              {lang === 'en'
                ? `${countWords(cvText)} words detected • ${cvText.length} characters`
                : `${countWords(cvText)} kata terdeteksi • ${cvText.length} karakter`}
            </small>
            {cvText.length > AI_MAX_CV_CHARS && (
              <small className="counter-warn">
                {lang === 'en'
                  ? `Over the AI Analysis limit of ${AI_MAX_CV_CHARS.toLocaleString('en-US')} characters — the standard analysis still works, but shorten the text to use AI Analysis.`
                  : `Melebihi batas Analisis AI ${AI_MAX_CV_CHARS.toLocaleString('id-ID')} karakter — analisis standar tetap bisa, tetapi persingkat teks untuk memakai Analisis AI.`}
              </small>
            )}
          </label>
          </div>

          <div className="step">
            <div className="step-head">
              <span className="step-num" aria-hidden="true">2</span>
              <h3 className="step-title">{t.step2}</h3>
              <span className="step-chip">{t.optional}</span>
            </div>

          <div className="field">
            <span>{t.roleLabel}</span>
            <RoleMultiCombobox
              values={targetRoles}
              draft={roleDraft}
              onValuesChange={setTargetRoles}
              onDraftChange={setRoleDraft}
              lang={lang}
            />
            <small className="role-hint">{t.roleMultiHint}</small>
          </div>

          <label className="field">
            <span>{t.jobDescLabel}</span>
            <textarea
              value={jobDesc}
              onChange={(e) => setJobDesc(e.target.value)}
              placeholder={t.jobDescPlaceholder}
              rows={5}
            />
            <small className="counter" aria-live="polite">
              {lang === 'en'
                ? `${jobDesc.length} characters • AI Analysis max ${AI_MAX_JOBDESC_CHARS.toLocaleString('en-US')}`
                : `${jobDesc.length} karakter • maks ${AI_MAX_JOBDESC_CHARS.toLocaleString('id-ID')} untuk Analisis AI`}
            </small>
            {jobDesc.length > AI_MAX_JOBDESC_CHARS && (
              <small className="counter-warn">
                {lang === 'en'
                  ? 'This job description is too long for AI Analysis — shorten it to the main requirements.'
                  : 'Deskripsi lowongan ini terlalu panjang untuk Analisis AI — persingkat ke syarat utamanya.'}
              </small>
            )}
          </label>
          </div>

          {error && <div className="alert alert-error" role="alert"><Icon d={I.alert} size={16} /> {error}</div>}

          <div className="step">
            <div className="step-head">
              <span className="step-num" aria-hidden="true">3</span>
              <h3 className="step-title">{t.step3}</h3>
            </div>

          <div className="form-actions">
            {/* Nonaktif selama berkas masih dibaca (sapuan bug
                2026-11-29): menganalisis di tengah pembacaan menilai
                teks lama/kosong, lalu hasil baca yang terlambat
                menimpa keadaan sesudahnya tanpa penjelasan. */}
            <button
              className="btn btn-primary btn-lg"
              type="button"
              onClick={handleAnalyze}
              disabled={loadingFile}
            >
              <Icon d={I.search} size={18} /> {t.analyzeBtn}
            </button>
            <button className="btn btn-plain" type="button" onClick={handleReset}>
              <Icon d={I.refresh} size={16} /> {t.resetBtn}
            </button>
          </div>
          </div>
        </section>

        {/* ----- HASIL ----- */}
        <section className="result-col" ref={resultRef}>
          {!result ? (
            <div className="card empty-card">
              <h3>{t.emptyTitle}</h3>
              <ul className="empty-list">
                {t.emptyItems.map((item) => (
                  <li key={item}><Icon d={I.check} size={15} /> {item}</li>
                ))}
              </ul>
            </div>
          ) : (
            <>
              <div className="card result-card">
                <div className="result-top">
                  <ScoreRing score={result.total} />
                  <div className="result-summary">
                    <span className="badge badge-soft">{t.resultBadge}</span>
                    <h2 className={`verdict-text ${result.total >= 85 ? 't-green' : result.total >= 70 ? 't-sky' : result.total >= 50 ? 't-amber' : 't-red'}`}>{result.label}</h2>
                    <p>
                      {lang === 'en'
                        ? `Your CV has ${result.wordCount} words. The score is calculated from evidence that is actually in the CV — empty sections score 0.`
                        : `CV berisi ${result.wordCount} kata. Skor dihitung dari bukti isi yang benar-benar ada — bagian yang kosong poinnya 0.`}
                    </p>
                  </div>
                </div>

                <div className="bars">
                  {result.aspects.map((a) => {
                    const ratio = a.max > 0 ? a.score / a.max : 0
                    const tier = ratio >= 0.85 ? 'fill-green' : ratio >= 0.7 ? 'fill-sky' : ratio >= 0.5 ? 'fill-amber' : 'fill-red'
                    return (
                      <div className="bar-row" key={a.name}>
                        <span className="bar-label">{a.name}</span>
                        <div className="bar-track">
                          <div
                            className={`bar-fill ${tier}`}
                            style={{ width: `${Math.round(ratio * 100)}%` }}
                          />
                        </div>
                        <span className="bar-score">{a.score}/{a.max}</span>
                      </div>
                    )
                  })}
                </div>

                {result.roleWarning && (
                  <div className="alert alert-warn"><Icon d={I.alert} size={16} /> {result.roleWarning}</div>
                )}

                {/* Atribusi relevansi mengikuti jumlah posisi saat
                    analisis berjalan: tepat 1 posisi memakai kalimat
                    penilaian sederhana; >1 posisi menyebut posisi
                    penentu skor relevansinya (per pemeriksaan bila
                    pemenangnya berbeda) — kejujuran best-match. */}
                {analyzedRoles.length >= 1 &&
                  (result.relevanceWinners.ringkasan || result.relevanceWinners.pengalaman) && (
                    <p className="winner-note">
                      {analyzedRoles.length === 1
                        ? t.winnerNoteSingle(
                            historyRoleLabel(
                              (result.relevanceWinners.ringkasan ??
                                result.relevanceWinners.pengalaman) as string,
                              lang,
                            ),
                          )
                        : result.relevanceWinners.ringkasan &&
                            result.relevanceWinners.pengalaman &&
                            result.relevanceWinners.ringkasan !== result.relevanceWinners.pengalaman
                          ? t.winnerNoteTwo(
                              historyRoleLabel(result.relevanceWinners.ringkasan, lang),
                              historyRoleLabel(result.relevanceWinners.pengalaman, lang),
                            )
                          : t.winnerNote(
                              historyRoleLabel(
                                (result.relevanceWinners.ringkasan ??
                                  result.relevanceWinners.pengalaman) as string,
                                lang,
                              ),
                            )}
                    </p>
                  )}

                {/* Perbandingan per posisi (hanya ≥2 posisi efektif):
                    nilai relevansi tiap posisi + total hipotetisnya.
                    Nilai yang dipakai skor utama ditebalkan — pemenang
                    ringkasan & pengalaman bisa berbeda posisi, dan
                    total utama bisa lebih tinggi dari semua total di
                    sini karena ia menggabungkan kedua pemenang itu. */}
                {result.roleComparisons && result.roleComparisons.length >= 2 && (
                  <div className="role-compare">
                    <h4 className="role-compare-title">{t.roleCompareTitle}</h4>
                    <ul className="role-compare-list">
                      {result.roleComparisons.map((rc) => (
                        <li className="role-compare-row" key={rc.role}>
                          <span className="role-compare-role">
                            {historyRoleLabel(rc.role, lang)}
                          </span>
                          <span className="role-compare-vals">
                            <span
                              className={
                                result.relevanceWinners.ringkasan === rc.role
                                  ? 'rc-val rc-win'
                                  : 'rc-val'
                              }
                            >
                              {t.roleCompareSummary}{' '}
                              {rc.ringkasan ? `${rc.ringkasan.score}/${rc.ringkasan.max}` : '—'}
                            </span>
                            {' · '}
                            <span
                              className={
                                result.relevanceWinners.pengalaman === rc.role
                                  ? 'rc-val rc-win'
                                  : 'rc-val'
                              }
                            >
                              {t.roleCompareExperience}{' '}
                              {rc.pengalaman
                                ? `${rc.pengalaman.score}/${rc.pengalaman.max}`
                                : '—'}
                            </span>
                            {' · '}
                            <span className={rc.total === result.total ? 'rc-val rc-win' : 'rc-val'}>
                              {t.roleCompareTotal} {rc.total}/100
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {result.priorities.length > 0 && (
                <div className="card top3-card">
                  <h3><Icon d={I.trendUp} size={18} /> {t.top3Title}</h3>
                  <p className="card-hint">{t.top3Hint}</p>
                  <ol className="top3-list">
                    {result.priorities.slice(0, 3).map((c) => (
                      <li key={c.id}>
                        <strong>{c.title}</strong> — {c.score}/{c.max} {t.points}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {history.length > 0 && (
                <CollapsibleCard id="history" className="history-card" iconD={I.clock} title={t.historyTitle}>

                  {prevEntry && (() => {
                    const d = scoreDelta(prevEntry.total, result.total, lang)
                    const currEntry = entryFromResult(result, analyzedRole, new Date(), analyzedRoles)
                    // Spanduk sadar-posisi: selisih skor & delta per aspek
                    // hanya bermakna bila HIMPUNAN posisi targetnya sama
                    // (sesudah resolusi label; urutan tidak penting). Bila
                    // berbeda, kedua himpunan posisi disebut eksplisit
                    // agar "turun" antar-posisi tidak terbaca sebagai CV
                    // yang memburuk.
                    const sameRole = historyRoleSetsMatch(
                      entryRoles(prevEntry),
                      analyzedRoles,
                      lang,
                    )
                    const prevRoleLabel = entryRoles(prevEntry)
                      .map((r) => (lang === 'id' ? historyRoleLabel(r) : historyRoleLabel(r, lang)))
                      .join(', ')
                    const currRoleLabel = analyzedRoles
                      .map((r) => (lang === 'id' ? historyRoleLabel(r) : historyRoleLabel(r, lang)))
                      .join(', ')
                    const changed = sameRole
                      ? aspectDeltas(prevEntry, currEntry)
                          .filter((a) => a.delta !== null && a.delta !== 0)
                      : []
                    const compositionChanged = sameRole && compositionDiffers(prevEntry, currEntry)
                    return (
                      <div className="compare-box">
                        <p className="compare-main">
                          {sameRole ? (
                            <>
                              <span className={`delta-badge delta-${d.direction}`}>
                                <Icon
                                  d={d.direction === 'naik' ? I.trendUp : d.direction === 'turun' ? I.trendDown : I.minus}
                                  size={15}
                                />
                                {d.word}
                              </span>
                              <span>
                                {t.lastCheck} ({formatHistoryDate(prevEntry.at, lang)}):{' '}
                                <strong>{prevEntry.total}</strong> → {t.now}:{' '}
                                <strong>{result.total}</strong> ({d.text})
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="delta-badge delta-tetap">
                                <Icon d={I.minus} size={15} />
                                {t.diffRole}
                              </span>
                              <span>
                                {t.lastCheck} ({formatHistoryDate(prevEntry.at, lang)})
                                {prevRoleLabel ? (
                                  <> {t.forRole} <strong>{prevRoleLabel}</strong></>
                                ) : (
                                  <> {t.noRole}</>
                                )}
                                : <strong>{prevEntry.total}</strong> → {t.now}
                                {currRoleLabel ? (
                                  <> {t.forRole} <strong>{currRoleLabel}</strong></>
                                ) : (
                                  <> {t.noRole}</>
                                )}
                                : <strong>{result.total}</strong>
                              </span>
                            </>
                          )}
                        </p>
                        {sameRole ? (
                          changed.length > 0 ? (
                            <ul className="aspect-deltas">
                              {changed.map((a) => (
                                <li key={a.name}>
                                  <span className="ad-name">{a.name}:</span> {a.previous} → {a.score}{' '}
                                  <span className={`ad-delta ad-${a.direction}`}>
                                    ({a.delta !== null && a.delta > 0 ? `+${a.delta}` : a.delta})
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="aspect-deltas-note">{t.aspectsSame}</p>
                          )
                        ) : (
                          <p className="aspect-deltas-note">
                            {lang === 'en'
                              ? 'The target position differs from your last check, so the score comparison and per-aspect differences are not shown. The two scores were calculated for different positions.'
                              : 'Posisi targetnya berbeda dari cek terakhir, jadi perbandingan skor dan selisih per aspek tidak ditampilkan. Kedua skor dihitung untuk posisi yang berbeda.'}
                          </p>
                        )}
                        {compositionChanged && (
                          <p className="aspect-deltas-note">
                            {lang === 'en'
                              ? 'Note: the aspect mix differs from your last check (for example, with or without the Job Match aspect or a target position). The per-aspect differences above are therefore only approximate, but the total score comparison still holds.'
                              : 'Catatan: komposisi aspeknya berbeda dari cek terakhir (misalnya dengan/tanpa aspek Kecocokan dengan Lowongan atau posisi target). Selisih per aspek di atas jadi hanya perkiraan, tetapi perbandingan total skor tetap berlaku.'}
                          </p>
                        )}
                      </div>
                    )
                  })()}

                  <ul className="history-list">
                    {history.slice(0, 5).map((e, i) => (
                      <li className="history-row" key={`${e.at}-${i}`}>
                        <span className="history-date">{formatHistoryDate(e.at, lang)}</span>
                        <span className="history-score">{e.total}/100</span>
                        <span className="history-label">{historyVerdictLabel(e.label, lang)}</span>
                        {e.role && (
                          <span className="history-role">
                            {lang === 'id' ? historyRoleLabel(e.role) : historyRoleLabel(e.role, lang)}
                            {entryRoles(e).length > 1 ? ` +${entryRoles(e).length - 1}` : ''}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>

                  <p className="history-note">{t.historyNote}</p>
                  <button className="btn btn-plain history-clear" type="button" onClick={handleClearHistory}>
                    <Icon d={I.trash} size={15} /> {t.clearHistory}
                  </button>
                </CollapsibleCard>
              )}

              {result.strengths.length > 0 && (
                <div className="card">
                  <h3><Icon d={I.check} size={18} /> {t.strengthsTitle}</h3>
                  <ul className="check-list">
                    {result.strengths.map((c) => <StrengthRow key={c.id} check={c} lang={lang} />)}
                  </ul>
                </div>
              )}

              <div className="card">
                <h3><Icon d={I.alert} size={18} /> {t.prioritiesTitle}</h3>
                {result.priorities.length === 0 ? (
                  <p>{t.prioritiesEmpty}</p>
                ) : (
                  <>
                    <p className="card-hint">{t.prioritiesHint}</p>
                    <ul className="check-list">
                      {result.priorities.map((c, i) => (
                        <PriorityRow
                          key={c.id}
                          check={c}
                          personal={personalExamples[c.id] ?? null}
                          index={i}
                          lang={lang}
                        />
                      ))}
                    </ul>
                  </>
                )}
              </div>

              {/* ----- DAFTAR SKILL (Fase 2; Template Ringkasan dihapus 2026-11-29) ----- */}
              <CollapsibleCard id="template" iconD={I.book} title={t.templateCardTitle}>

                {/* Daftar skill dirinci PER POSISI dari SNAPSHOT
                    analisis (analyzedRoles + analyzedText), sama
                    seperti semua permukaan hasil lain (sapuan bug
                    2026-11-29): sebelumnya blok ini membaca formulir
                    live, jadi mengedit teks/chip sesudah analisis
                    mengubah centang skill di sebelah skor yang tidak
                    ikut berubah. Tanpa posisi, satu blok fallback
                    persis seperti sebelumnya. */}
                {(analyzedRoles.length ? analyzedRoles : ['']).map((skillRole) => {
                  const roleSkills = getRoleSkills(skillRole, lang)
                  const skillStatus = checkSkills(analyzedText, roleSkills.skills)
                  const presentCount = skillStatus.filter((s) => s.present).length
                  return (
                    <div key={skillRole || '__umum'}>
                      <h4 className="subhead">
                        {lang === 'en' ? 'Skill Checklist' : 'Daftar Skill'} — {roleSkills.label}
                      </h4>
                      {lang === 'en' ? (
                        <p>
                          {presentCount} of the {skillStatus.length} skills commonly sought
                          for{' '}
                          {roleSkills.posisiKustom ? `the ${roleSkills.label} position` : 'this role'}{' '}
                          were found in your CV. This is general guidance
                          {roleSkills.posisiKustom
                            ? ' — there is no dedicated skill dictionary for this position yet, so the list uses relevant general skills'
                            : ''}
                          {'. Only tick skills you genuinely have. Never list a skill you do not actually have.'}
                        </p>
                      ) : (
                        <p>
                          {presentCount} dari {skillStatus.length} skill yang umum dicari untuk{' '}
                          {roleSkills.posisiKustom ? `posisi ${roleSkills.label}` : 'peran ini'} sudah
                          ada di CV-mu. Ini saran umum
                          {roleSkills.posisiKustom
                            ? ' — belum ada kamus skill khusus untuk posisi ini, jadi daftarnya memakai skill umum yang relevan'
                            : ''}
                          {'. Centang hanya skill yang benar-benar kamu kuasai. Jangan mencantumkan skill yang tidak kamu miliki.'}
                        </p>
                      )}
                      <ul className="skill-list">
                        {skillStatus.map((s) => (
                          <li key={s.skill} className={s.present ? 'skill-present' : 'skill-missing'}>
                            <span className="skill-icon">
                              {s.present ? <Icon d={I.check} size={13} /> : <Icon d={I.minus} size={13} />}
                            </span>
                            <span className="skill-name">{skillDisplayName(s.skill, lang)}</span>
                            <span className="skill-state">{s.present ? t.skillPresent : t.skillMissing}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
                <p className="ai-note">{t.skillNote}</p>
              </CollapsibleCard>

              {result.keywords && (
                <CollapsibleCard id="keywords" iconD={I.target} title={t.keywordsTitle}>
                  {result.jobMatchApplied ? (
                    lang === 'en' ? (
                      <p>
                        <strong>{result.keywords.percent}%</strong> of the job posting's top{' '}
                        {result.keywords.total} keywords were found in your CV. Because you
                        provided a job description, this match <strong>counts toward your
                        main score</strong> as the “Job Match” aspect (20 points). The other
                        aspects are scaled proportionally so the total stays 100. This score
                        is specific to this posting — it will change if the posting changes.
                      </p>
                    ) : (
                      <p>
                        <strong>{result.keywords.percent}%</strong> dari {result.keywords.total} kata kunci
                        teratas lowongan ditemukan di CV-mu. Karena kamu mengisi deskripsi lowongan,
                        kecocokan ini <strong>masuk skor utama</strong> sebagai aspek
                        “Kecocokan dengan Lowongan” (20 poin). Aspek lain diskalakan proporsional
                        agar total tetap 100. Skor ini khusus untuk lowongan ini — akan berubah
                        bila lowongannya berganti.
                      </p>
                    )
                  ) : lang === 'en' ? (
                    <p>
                      The job description you pasted produced no keywords that could be
                      checked, so the job match <strong>does not affect your score</strong>{' '}
                      this time. Paste a complete job description so the Job Match aspect can
                      be assessed.
                    </p>
                  ) : (
                    <p>
                      Deskripsi lowongan yang kamu tempel tidak menghasilkan kata kunci yang
                      bisa dicek, jadi kecocokan lowongan <strong>tidak memengaruhi skor</strong> kali ini.
                      Tempel deskripsi lowongan yang lengkap agar aspek Kecocokan dengan Lowongan bisa dinilai.
                    </p>
                  )}
                  <div className="chips-group">
                    <span className="chips-title">{t.foundTitle}</span>
                    <div className="chips">
                      {result.keywords.found.length
                        ? result.keywords.found.map((k) => <span key={k} className="chip chip-ok">{k}</span>)
                        : <span className="chip">—</span>}
                    </div>
                  </div>
                  <div className="chips-group">
                    <span className="chips-title">{t.missingTitle}</span>
                    <div className="chips">
                      {result.keywords.missing.length
                        ? result.keywords.missing.map((k) => <span key={k} className="chip chip-miss">{k}</span>)
                        : <span className="chip">—</span>}
                    </div>
                  </div>
                </CollapsibleCard>
              )}

              {/* ----- ANALISIS AI ----- */}
              <div className="card ai-card">
                <h3><Icon d={I.spark} size={18} /> {t.aiTitle} <span className="paid-chip">{t.paidChip}</span></h3>
                {lang === 'en' ? (
                  <>
                    <p>
                      Want deeper advice than the score above? The AI reads your CV,
                      rewrites your experience points, points out its shortcomings, and
                      drafts a sample profile summary. If you filled in a target
                      position, the discussion is tailored to that position.
                    </p>
                    <p>
                      For each of your fix priorities, the AI writes the fixed version
                      through to finished text — ready to copy into your CV, not a
                      generic example. This section does not change your main score.
                      Your token is only used when the analysis succeeds; if the AI
                      fails, your token is not lost. The results follow the language
                      of your CV.
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      Mau saran yang lebih dalam dari skor di atas? AI membaca CV-mu,
                      menulis ulang poin pengalamanmu, menunjukkan kekurangannya, dan
                      menyusun contoh ringkasan profil. Bila posisi target terisi,
                      bahasannya disesuaikan untuk posisi itu.
                    </p>
                    <p>
                      Untuk setiap prioritas perbaikanmu, AI menuliskan versi
                      perbaikannya sampai jadi — siap disalin ke CV-mu, bukan contoh
                      umum. Bagian ini tidak mengubah skor utama. Tokenmu hanya
                      terpotong bila analisis berhasil; kalau AI gagal,
                      token tidak hangus. Bahasa hasil mengikuti bahasa CV-mu.
                    </p>
                  </>
                )}

                {aiCredits > 0 ? (
                  <>
                    <div className="credit-row">
                      <span className="credit-badge">
                        {lang === 'en'
                          ? `AI tokens: ${aiCredits}`
                          : `Token AI: ${aiCredits} analisis`}
                      </span>
                      <button
                        className="btn btn-plain credit-buy"
                        type="button"
                        onClick={() => setPayOpen((o) => !o)}
                      >
                        {payOpen ? t.buyClose : t.buyMore}
                      </button>
                    </div>
                    {payOpen && paymentSection}

                    <label className="consent-row">
                      <input
                        type="checkbox"
                        checked={aiConsent}
                        onChange={(e) => setAiConsent(e.target.checked)}
                      />
                      <span>
                        {lang === 'en'
                          ? 'I agree that my CV text is sent to OpenRouter for analysis. The text is not stored by Screening CV.'
                          : 'Saya setuju teks CV dikirim ke OpenRouter untuk dianalisis. Teks tidak disimpan oleh Screening CV.'}
                      </span>
                    </label>

                    <div className="ai-actions">
                      <button
                        className="btn btn-primary btn-lg"
                        type="button"
                        onClick={handleAiAnalyze}
                        disabled={!aiConsent || aiLoading || aiSourceLength < 50}
                      >
                        <Icon d={I.spark} size={16} />
                        {aiLoading ? t.aiRunning : aiResult ? t.aiRerun : t.aiRun}
                      </button>
                      {aiSourceLength < 50 && (
                        <span className="ai-hint">{t.aiMinHint}</span>
                      )}
                    </div>
                  </>
                ) : (
                  paymentSection
                )}

                {/* Unduh laporan dari kartu AI — satu-satunya tombol
                    laporan (keputusan pengguna 2026-11-21): berkas PDF
                    sungguhan langsung terunduh, bukan dialog cetak.
                    Tombolnya hanya muncul SETELAH Analisis AI selesai
                    (keputusan pengguna 2026-11-21) karena laporan diunduh
                    untuk menyimpan kalimat hasil AI; sebelum itu tampil
                    petunjuk pengganti di tempat yang sama. */}
                {aiResult ? (
                  <div className="report-actions ai-report-actions">
                    <button
                      className="btn btn-secondary"
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={downloadBusy}
                    >
                      <Icon d={I.download} size={16} />{' '}
                      {downloadBusy
                        ? lang === 'en'
                          ? 'Preparing…'
                          : 'Menyiapkan…'
                        : lang === 'en'
                          ? 'Download Report (PDF)'
                          : 'Unduh Laporan (PDF)'}
                    </button>
                    <span className="ai-hint">{t.reportHint}</span>
                    {downloadError && (
                      <div className="alert alert-error" role="alert">
                        <Icon d={I.alert} size={16} /> {downloadError}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="report-actions ai-report-actions">
                    <span className="ai-hint">
                      {lang === 'en'
                        ? 'The report download button will appear once the AI Analysis is complete.'
                        : 'Tombol unduh laporan akan muncul setelah Analisis AI selesai.'}
                    </span>
                  </div>
                )}

                {aiLoading ? (
                  <div className="thinking-panel">
                    <div className="thinking-head">
                      <span className="thinking-title">
                        <Icon d={I.spark} size={15} />
                        <span>{t.thinkingTitle}</span>
                      </span>
                      <span className="thinking-status">
                        <span className="thinking-dot" aria-hidden="true" />
                        {t.thinkingStatus}
                      </span>
                    </div>
                    <ol className="thinking-stages">
                      {aiStages.map((label, i) => (
                        <li
                          key={label}
                          className={i < aiStage ? 'stage-done' : i === aiStage ? 'stage-active' : 'stage-todo'}
                        >
                          <span className="stage-mark" aria-hidden="true">
                            {i < aiStage ? <Icon d={I.check} size={13} /> : <span className="stage-dot" />}
                          </span>
                          <span>
                            {i === aiStages.length - 1 && aiFixBatch && aiFixBatch.total > 1
                              ? lang === 'en'
                                ? `${label} (part ${aiFixBatch.current} of ${aiFixBatch.total})`
                                : `${label} (bagian ${aiFixBatch.current} dari ${aiFixBatch.total})`
                              : label}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <p className="thinking-note">
                      {lang === 'en'
                        ? 'A thorough analysis usually takes 1–2 minutes. When the AI service is busy, it can take longer. Your token is only used if the analysis succeeds.'
                        : 'Analisis mendalam biasanya butuh 1–2 menit. Saat layanan AI sedang sibuk, prosesnya bisa lebih lama. Tokenmu hanya terpakai bila analisis berhasil.'}
                    </p>
                  </div>
                ) : aiRunDone ? (
                  <div className="thinking-panel thinking-done">
                    <span className="thinking-done-label">
                      <Icon d={I.check} size={15} /> {t.doneLabel}
                    </span>
                  </div>
                ) : null}

                {aiError && <div className="alert alert-error" role="alert"><Icon d={I.alert} size={16} /> {aiError}</div>}

                {aiResult && (
                  <div className="ai-result">
                    {aiRoleLabels.length > 0 && (
                      <p className="ai-role-label">
                        {lang === 'en'
                          ? aiRoleLabels.length > 1
                            ? 'Tailored to the positions:'
                            : 'Tailored to the position:'
                          : 'Disesuaikan untuk posisi:'}{' '}
                        <strong>{aiRoleLabels.join(', ')}</strong>
                      </p>
                    )}
                    {aiResult.ringkasan && (
                      <div className="ai-block">
                        <h4>{t.aiSummaryTitle}</h4>
                        <p>{aiResult.ringkasan}</p>
                      </div>
                    )}

                    {aiResult.penilaianPosisi && (
                      <div className="ai-block">
                        <h4>
                          {lang === 'en'
                            ? aiRoleLabels.length > 1
                              ? 'Assessment by Position'
                              : aiRoleLabels[0]
                                ? `Assessment for the ${aiRoleLabels[0]} Position`
                                : 'Position Assessment'
                            : aiRoleLabels.length > 1
                              ? 'Penilaian per Posisi'
                              : `Penilaian untuk Posisi${aiRoleLabels[0] ? ` ${aiRoleLabels[0]}` : ''}`}
                        </h4>
                        <p>{aiResult.penilaianPosisi}</p>
                      </div>
                    )}

                    {aiResult.perbaikanLengkap && aiResult.perbaikanLengkap.length > 0 && (
                      <div className="ai-block">
                        <h4>{t.aiFixesTitle}</h4>
                        <p className="ai-note">{t.aiFixesNote}</p>
                        <ul className="rewrite-list">
                          {aiResult.perbaikanLengkap.map((f, i) => (
                            <li className="rewrite-item" key={f.idPemeriksaan || i}>
                              <span className="rewrite-label">{f.judul}</span>
                              {f.sebelum && (
                                <>
                                  <span className="rewrite-label">{t.beforeLabel}</span>
                                  <p className="rewrite-asli">{f.sebelum}</p>
                                </>
                              )}
                              <span className="rewrite-label">{t.afterLabel}</span>
                              <p className="rewrite-saran">{f.sesudah}</p>
                              {f.catatan && <p className="rewrite-alasan">{f.catatan}</p>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {aiResult.saranPenulisanUlang.length > 0 && (
                      <div className="ai-block">
                        <h4>{t.rewriteTitle}</h4>
                        <ul className="rewrite-list">
                          {aiResult.saranPenulisanUlang.map((r, i) => (
                            <li className="rewrite-item" key={i}>
                              <span className="rewrite-label">{t.originalLabel}</span>
                              <p className="rewrite-asli">{r.asli}</p>
                              <span className="rewrite-label">{t.suggestionLabel}</span>
                              <p className="rewrite-saran">{r.saran}</p>
                              {r.alasan && <p className="rewrite-alasan">{r.alasan}</p>}
                            </li>
                          ))}
                        </ul>
                        <p className="ai-note">{t.rewriteNote}</p>
                      </div>
                    )}

                    {aiResult.kekurangan.length > 0 && (
                      <div className="ai-block">
                        <h4>{t.shortcomingsTitle}</h4>
                        <ul className="ai-list">
                          {aiResult.kekurangan.map((k, i) => <li key={i}>{k}</li>)}
                        </ul>
                      </div>
                    )}

                    {aiResult.saranRingkasan && (
                      <div className="ai-block">
                        <h4>{t.sampleSummaryTitle}</h4>
                        <p className="ai-summary">{aiResult.saranRingkasan}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

        </section>
      </main>

      <footer className="footer">
        <div className="footer-inner">
          {lang === 'en' ? (
            <p>
              The standard assessment runs entirely in your browser using fixed
              rules (rule-based). It is not a recruiter's decision, and no data is
              uploaded or stored. The only exception: the AI Analysis feature
              (optional, paid) sends your CV text to OpenRouter only when you tick
              the consent box, and that text is not stored by Screening CV.
            </p>
          ) : (
            <p>
              Penilaian standar berjalan sepenuhnya di browser kamu dengan aturan
              yang tetap (rule-based). Ini bukan keputusan rekruter, dan tidak ada
              data yang diunggah atau disimpan. Satu-satunya pengecualian: fitur
              Analisis AI (opsional, berbayar) mengirim teks CV ke OpenRouter hanya
              bila kamu mencentang persetujuan, dan teks itu tidak disimpan oleh
              Screening CV.
            </p>
          )}
          <p className="footer-links">
            <a href={lang === 'en' ? '/privacy-en.html' : '/privacy.html'}>{t.privacyLink}</a>
            <span aria-hidden="true"> • </span>
            <a href="/terms.html">{t.termsLink}</a>
          </p>
        </div>
      </footer>
    </div>
  )
}
