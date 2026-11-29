// Daftar pilihan pekerjaan untuk combobox "Posisi yang dilamar"
// (permintaan pengguna 2026-11-25: dropdown yang bisa dicari dengan
// diketik). Modul ini DATA TURUNAN MURNI — isinya dibangun dari dua
// sumber yang sudah ada, tanpa mengubah keduanya:
//
//   (a) label peran pada kamus Daftar Skill (ROLE_SKILLS di
//       examples.ts) — label majemuk seperti "Administrasi / Admin
//       Kantor" dipecah menjadi pilihan tersendiri ("Administrasi",
//       "Admin Kantor") karena tiap bagiannya adalah judul posisi yang
//       berdiri sendiri dan tetap tercocokkan kamus saat dianalisis;
//   (b) nama pekerjaan lengkap dari glosarium singkatan
//       (JOB_GLOSSARY di jobGlossary.ts), beserta singkatannya —
//       singkatan ikut dicocokkan saat pengguna mengetik ("qc" menemukan
//       "Quality Control"), tetapi nilai yang masuk ke kolom selalu
//       NAMA LENGKAPNYA.
//
// Kata kunci kamus peran (ROLE_SKILLS.keywords) ikut disimpan sebagai
// ALIAS pencarian tersembunyi pada pilihan yang berasal dari label
// peran itu: ketikan yang persis sama dengan kata kunci ("android"
// adalah kata kunci peran Mobile Developer) menemukan labelnya,
// tanpa alias pernah ditampilkan atau masuk ke kolom.
//
// Pilihan digabung, dideduplikasi per nama (huruf besar/kecil diabaikan;
// singkatan dari entri yang namanya sama digabung, mis. "Research and
// Development" membawa R&D dan RND), lalu diurutkan alfabetis.
//
// Daftar ini HANYA saran: teks bebas di luar daftar tetap sah dan dipakai
// apa adanya oleh analisis (jalur posisi kustom di getRoleSkills).

import { ROLE_SKILLS, ROLE_LABEL_EN } from './examples'
import { JOB_GLOSSARY } from './jobGlossary'
import { normalizeTargetRoles } from './analyze'
import type { Lang } from './lang'

export interface RoleOption {
  /** Nama pekerjaan lengkap — persis string yang masuk ke kolom posisi. */
  value: string
  /** Label tampilan bahasa Inggris (audit 2026-11-29) — HANYA untuk
   *  ditampilkan & dicari di mode EN; nilai yang masuk ke kolom dan
   *  dianalisis tetap `value` kanonis. */
  labelEn?: string
  /** Singkatan glosarium untuk nama ini (boleh kosong). */
  abbrs: string[]
  /** Kata kunci kamus peran sumber label ini — alias pencarian
   *  tersembunyi saja, tidak ditampilkan (boleh kosong). */
  aliases: string[]
}

// Kunci deduplikasi & pencocokan nama: huruf kecil, spasi dirapikan.
function normalizeName(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim()
}

// Kunci pencocokan longgar: huruf kecil dengan spasi, tanda hubung,
// dan titik dibuang — supaya ketikan tanpa spasi ("fullstack",
// "dataanalyst", "qualitycontrol") tetap menemukan nama multi-kata
// ("Full Stack Developer", "Data Analyst", "Quality Control"), dan
// "full stack" = "full-stack" = "fullstack" dianggap sama.
function squashName(text: string): string {
  return text.toLowerCase().replace(/[\s.\-]+/g, '')
}

// Kunci pencocokan singkatan: huruf besar, titik dibuang — sejajar
// normalizeAbbrKey di jobGlossary.ts, jadi "qc", "QC", dan "Q.C."
// menunjuk singkatan yang sama.
function normalizeAbbr(text: string): string {
  return text.toUpperCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()
}

const byKey = new Map<string, RoleOption>()

function addOption(value: string, abbr?: string, aliases?: string[], labelEn?: string) {
  const v = value.replace(/\s+/g, ' ').trim()
  if (!v) return
  const en = labelEn?.replace(/\s+/g, ' ').trim()
  const key = normalizeName(v)
  const existing = byKey.get(key)
  if (existing) {
    if (abbr && !existing.abbrs.includes(abbr)) existing.abbrs.push(abbr)
    if (en && !existing.labelEn) existing.labelEn = en
    for (const a of aliases ?? []) {
      if (!existing.aliases.some((x) => normalizeName(x) === normalizeName(a)))
        existing.aliases.push(a)
    }
  } else {
    byKey.set(key, {
      value: v,
      ...(en ? { labelEn: en } : {}),
      abbrs: abbr ? [abbr] : [],
      aliases: aliases ? [...aliases] : [],
    })
  }
}

for (const role of ROLE_SKILLS) {
  // Label Inggris dipecah dengan cara yang sama; bagian ke-i label
  // Inggris adalah padanan bagian ke-i label Indonesia (mis.
  // "Administrasi / Admin Kantor" ↔ "Administration / Office Admin").
  const enParts = (ROLE_LABEL_EN[role.id] ?? '').split('/')
  role.label.split('/').forEach((part, i) => {
    addOption(part, undefined, role.keywords, enParts[i])
  })
}
for (const entry of JOB_GLOSSARY) {
  addOption(entry.fullName, entry.abbr, undefined, entry.fullNameEn)
}

/** Label pilihan menurut bahasa tampilan. */
export function roleOptionLabel(opt: RoleOption, lang: Lang): string {
  return lang === 'en' ? (opt.labelEn ?? opt.value) : opt.value
}

/** Semua pilihan pekerjaan, terurut alfabetis per nama lengkap. */
export const ROLE_OPTIONS: RoleOption[] = [...byKey.values()].sort((a, b) =>
  a.value.localeCompare(b.value, 'id'),
)

/**
 * Saring pilihan mengikuti ketikan pengguna. Ketikan kosong mengembalikan
 * semua pilihan (daftar penuh saat kolom difokuskan). Kecocokan diberi
 * peringkat, dari yang paling spesifik:
 *   0 — singkatan persis sama ("qc" → Quality Control, "spv" → Supervisor)
 *   1 — nama diawali ketikan ("data" → Data Analyst); juga dalam bentuk
 *       longgar tanpa spasi/hubung ("fullstack" → Full Stack Developer)
 *   2 — singkatan diawali ketikan (minimal 2 huruf)
 *   3 — nama memuat ketikan sebagai potongan (termasuk bentuk longgar)
 *   4 — setiap kata ketikan muncul di nama (urutan bebas)
 *   5 — ketikan persis sama dengan kata kunci kamus peran label ini
 *       (alias tersembunyi; termasuk bentuk longgar — "android"
 *       menemukan "Mobile Developer")
 * Di dalam satu peringkat, urutan tetap alfabetis mengikuti ROLE_OPTIONS.
 * Tidak ada hasil bukan kesalahan: teks bebas tetap boleh dipakai.
 */
export function filterRoleOptions(query: string): RoleOption[] {
  const q = normalizeName(query)
  if (!q) return ROLE_OPTIONS
  const qAbbr = normalizeAbbr(query)
  // Jalur longgar hanya untuk ketikan ≥3 huruf agar ketikan sangat
  // pendek tidak memanen kecocokan lintas kata yang tidak dimaksud.
  const qSquash = squashName(query)
  const useSquash = qSquash.length >= 3
  const tiers: RoleOption[][] = [[], [], [], [], [], []]
  for (const opt of ROLE_OPTIONS) {
    const name = normalizeName(opt.value)
    const nameSquash = squashName(opt.value)
    // Nama Inggris ikut dicari (audit 2026-11-29): pengguna mode EN
    // yang mengetik "cashier"/"accounting" menemukan pilihannya.
    const nameEn = opt.labelEn ? normalizeName(opt.labelEn) : ''
    const nameEnSquash = opt.labelEn ? squashName(opt.labelEn) : ''
    let tier = -1
    if (opt.abbrs.some((a) => normalizeAbbr(a) === qAbbr)) tier = 0
    else if (
      name.startsWith(q) ||
      nameEn.startsWith(q) ||
      (useSquash && (nameSquash.startsWith(qSquash) || nameEnSquash.startsWith(qSquash)))
    )
      tier = 1
    else if (
      qAbbr.length >= 2 &&
      opt.abbrs.some((a) => normalizeAbbr(a).startsWith(qAbbr))
    )
      tier = 2
    else if (
      name.includes(q) ||
      nameEn.includes(q) ||
      (useSquash && (nameSquash.includes(qSquash) || nameEnSquash.includes(qSquash)))
    )
      tier = 3
    else if (
      q.split(' ').every((w) => name.includes(w)) ||
      (nameEn !== '' && q.split(' ').every((w) => nameEn.includes(w)))
    )
      tier = 4
    else if (
      opt.aliases.some(
        (a) => normalizeName(a) === q || (useSquash && squashName(a) === qSquash),
      )
    )
      tier = 5
    if (tier >= 0) tiers[tier].push(opt)
  }
  return tiers.flat()
}

// ---------- Penambahan banyak posisi (chip) dari segmen teks ----------

export interface RoleBatchAddResult {
  /** Daftar chip sesudah penambahan (daftar lama + yang berhasil). */
  values: string[]
  /** Posisi yang benar-benar bertambah, sesuai urutan segmen. */
  added: string[]
  /** Teks sisa untuk draf: segmen yang gagal (duplikat/penuh),
   *  dipangkas lalu digabung ", " — tidak ada segmen yang hilang
   *  tanpa jejak. */
  leftover: string
  /** Alasan kegagalan untuk pesan di bawah kolom: 'limit' bila ada
   *  segmen yang tertahan batas 3, selain itu 'dup' bila ada yang
   *  duplikat; null bila semua segmen berisi berhasil masuk. */
  notice: 'limit' | 'dup' | null
}

// Memasukkan banyak posisi sekaligus (hasil pecahan teks ber-koma)
// ke daftar chip. MURNI dan berurutan: tiap segmen dinilai terhadap
// daftar BERJALAN (hasil segmen-segmen sebelumnya pada panggilan yang
// sama), bukan terhadap potret awal — di sinilah bug tempel
// 2026-11-29 bersembunyi: handler lama memanggil tryAdd berulang
// dalam satu event, tetapi tryAdd membaca `values` dari render yang
// sama, sehingga tiap segmen dihitung dari daftar lama dan
// onValuesChange terakhir menimpa semuanya (menempel "Data Analyst,
// Administrasi" hanya menyisakan chip "Administrasi"). Karena fungsi
// ini murni, perilakunya dibuktikan langsung oleh uji perilaku di
// scripts/run-tests.ts — bukan lagi oleh asersi string struktural.
//
// Aturan per segmen (sama dengan jalur ketik tunggal lewat tryAdd,
// yang kini juga memanggil fungsi ini):
//   - segmen kosong (pemisah saja, mis. koma di akhir) dilewati;
//   - segmen sah menjadi chip berikutnya (anti-duplikat & batas
//     MAX_TARGET_ROLES ditegakkan normalizeTargetRoles);
//   - segmen duplikat/berlebih TIDAK hilang: ia masuk leftover
//     sebagai draf dan alasan kegagalannya dilaporkan lewat notice,
//     sementara segmen sah sesudahnya tetap diproses menjadi chip.
export function addRolesFromSegments(
  values: readonly string[],
  segments: readonly string[],
): RoleBatchAddResult {
  let running: string[] = [...values]
  const added: string[] = []
  const failed: string[] = []
  let sawLimit = false
  let sawDup = false
  for (const seg of segments) {
    const role = (seg ?? '').trim()
    if (!role) continue
    const next = normalizeTargetRoles([...running, role])
    if (next.length === running.length) {
      // Ditolak normalizeTargetRoles: duplikat dari chip yang sudah
      // ada (termasuk yang baru masuk pada panggilan ini) atau batas.
      const key = role.replace(/\s+/g, ' ').toLowerCase()
      const isDup = running.some(
        (v) => v.replace(/\s+/g, ' ').toLowerCase() === key,
      )
      if (isDup) sawDup = true
      else sawLimit = true
      failed.push(role)
      continue
    }
    running = next
    added.push(next[next.length - 1])
  }
  return {
    values: running,
    added,
    leftover: failed.join(', '),
    notice: sawLimit ? 'limit' : sawDup ? 'dup' : null,
  }
}
