// Ekstraksi teks dari file CV (PDF/DOCX/TXT) — semua berjalan lokal di browser.
// pdf.js dan mammoth TIDAK diimpor statis: modul ini sendiri dimuat
// dinamis oleh App.tsx hanya saat pengguna mengunggah berkas, dan tiap
// parser dimuat dinamis di dalam fungsinya — bundle awal tidak lagi
// memikul ±0,9 MB parser yang hanya dibutuhkan pengunggah (ulasan
// eksternal 2026-11-28).

import type { Lang } from './lang'

// Batas ukuran berkas (audit 2026-11-24: sebelumnya TANPA batas — PDF
// raksasa/rusak bisa membuat tab membeku kehabisan memori saat diurai
// pdf.js/mammoth, tanpa pesan apa pun). 10 MB jauh di atas CV wajar
// mana pun (CV PDF umumnya < 1 MB).
export const MAX_FILE_BYTES = 10 * 1024 * 1024

// Batas halaman PDF & panjang teks hasil ekstrak (audit 2026-11-29):
// berkas 10 MB bisa berisi ribuan halaman atau mengembang jauh di
// memori (DOCX adalah ZIP) — tanpa batas ini tab tetap bisa membeku,
// persis kegagalan yang hendak dicegah batas ukuran di atas.
export const MAX_PDF_PAGES = 50
export const MAX_EXTRACTED_CHARS = 200_000

// Pesan galat dwibahasa (audit 2026-11-29: sebelumnya semua pesan
// selalu Bahasa Indonesia dan tampil mentah di mode Inggris).
function msg(lang: Lang, id: string, en: string): string {
  return lang === 'en' ? en : id
}

// Galat yang pesannya SUDAH ramah pengguna dan tidak boleh dibungkus
// ulang oleh penangkap generik parser (mis. batas halaman PDF).
class FriendlyFileError extends Error {}

async function extractPdf(buffer: ArrayBuffer, lang: Lang): Promise<string> {
  const pdfjsLib = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new FriendlyFileError(
      msg(
        lang,
        `File PDF berisi ${pdf.numPages} halaman — terlalu banyak untuk CV (maksimal ${MAX_PDF_PAGES} halaman). Pisahkan halaman CV-nya saja, atau tempel teks CV secara manual.`,
        `The PDF has ${pdf.numPages} pages — too many for a CV (maximum ${MAX_PDF_PAGES} pages). Keep only the CV pages, or paste your CV text manually.`,
      ),
    )
  }
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    const lines: string[] = []
    let current = ''
    for (const item of content.items) {
      const str = (item as { str?: string }).str ?? ''
      const hasEol = (item as { hasEOL?: boolean }).hasEOL ?? false
      current += str
      if (hasEol) {
        lines.push(current)
        current = ''
      } else {
        current += ' '
      }
    }
    if (current.trim()) lines.push(current)
    pages.push(lines.join('\n'))
  }
  return pages.join('\n')
}

// XML bagian Word → teks polos: paragraf menjadi baris baru, semua
// tag dibuang, entitas XML dasar diuraikan (&amp; terakhir agar tidak
// menguraikan dua kali).
function docxPartXmlToText(xml: string): string {
  return xml
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
    .trim()
}

// Validasi DOCX + ekstraksi bagian yang TIDAK dibaca mammoth
// (header/footer), dipisah agar bisa diuji sendiri: build Node dari
// mammoth tidak menerima masukan arrayBuffer (hanya build browser),
// jadi jalur mammoth penuh hanya berjalan di peramban.
export async function readDocxExtras(
  buffer: ArrayBuffer,
  lang: Lang,
): Promise<{ headers: string[]; footers: string[] }> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(buffer)
  // ZIP yang bukan DOCX (XLSX/PPTX/ODT/arsip biasa) tidak punya
  // word/document.xml — sebut keadaannya apa adanya (sapuan bug
  // 2026-11-29), bukan "file mungkin rusak" seperti sebelumnya.
  if (!zip.file('word/document.xml')) {
    throw new FriendlyFileError(
      msg(
        lang,
        'File ini berkas ZIP, tetapi bukan dokumen Word (DOCX) — mungkin berkas Office lain (Excel/PowerPoint) atau arsip biasa. Unggah CV dalam format PDF, DOCX, atau TXT.',
        'This file is a ZIP archive but not a Word document (DOCX) — it may be another Office file (Excel/PowerPoint) or a plain archive. Upload your CV as a PDF, DOCX, or TXT file.',
      ),
    )
  }
  // Header/footer Word TIDAK dibaca mammoth (sapuan bug 2026-11-29):
  // banyak templat CV menaruh nama, email, dan nomor HP di header,
  // dan sebelumnya teks itu hilang diam-diam sehingga analisis
  // menghukum kontak yang sebenarnya ada. Kini bagian header/footer
  // diekstrak juga dari XML-nya: header sebelum isi, footer sesudah.
  const partNames = Object.keys(zip.files)
    .filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n))
    .sort()
  const headers: string[] = []
  const footers: string[] = []
  for (const name of partNames) {
    const file = zip.file(name)
    if (!file) continue
    const text = docxPartXmlToText(await file.async('string'))
    if (!text) continue
    if (name.startsWith('word/header')) headers.push(text)
    else footers.push(text)
  }
  return { headers, footers }
}

async function extractDocx(buffer: ArrayBuffer, lang: Lang): Promise<string> {
  const { headers, footers } = await readDocxExtras(buffer, lang)
  const mammoth = (await import('mammoth')).default
  const result = await mammoth.extractRawText({ arrayBuffer: buffer })
  return [...headers, result.value, ...footers].filter((p) => p.trim()).join('\n')
}

// Dekode TXT sadar encoding (audit 2026-11-29): file.text() selalu
// menafsirkan UTF-8, jadi TXT UTF-16 (simpan Notepad lama) terbaca
// sebagai sampah yang LOLOS pemeriksaan teks-kosong dan menghasilkan
// analisis ngawur tanpa peringatan. BOM menentukan decoder; hasil
// dengan rasio karakter rusak (\0 / �) tinggi ditolak dengan pesan
// yang jelas, bukan diteruskan diam-diam.
function decodeTextBytes(buffer: ArrayBuffer, lang: Lang): string {
  const bytes = new Uint8Array(buffer)
  let encoding = 'utf-8'
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  const text = new TextDecoder(encoding).decode(buffer)
  if (text.length > 50) {
    const bad = (text.match(/�|\0/g) ?? []).length
    if (bad / text.length > 0.02) {
      throw new Error(
        msg(
          lang,
          'File teks tidak terbaca dengan benar — format penyandiannya (encoding) tidak dikenal. Simpan ulang sebagai UTF-8, atau tempel teks CV secara manual.',
          'The text file could not be read correctly — its encoding is not recognised. Save it again as UTF-8, or paste your CV text manually.',
        ),
      )
    }
  }
  return text
}

export async function extractTextFromFile(file: File, lang: Lang = 'id'): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(
      msg(
        lang,
        `File terlalu besar (${(file.size / (1024 * 1024)).toFixed(1)} MB). Batas maksimal 10 MB — kompres dulu atau tempel teks CV secara manual.`,
        `The file is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). The maximum is 10 MB — compress it first or paste your CV text manually.`,
      ),
    )
  }
  if (file.size === 0) {
    throw new Error(
      msg(
        lang,
        'File kosong (0 byte). Pilih file CV yang berisi teks.',
        'The file is empty (0 bytes). Choose a CV file that contains text.',
      ),
    )
  }
  const name = file.name.toLowerCase()
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer.slice(0, 8))
  // Dispatch dari ISI berkas (magic bytes), bukan hanya ekstensi nama
  // (audit 2026-11-29): DOCX yang diganti nama .pdf sebelumnya gagal
  // dengan pesan "file mungkin rusak" yang menyesatkan.
  const isPdf = bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 // %PDF
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04 // PK\x03\x04
  const isOle = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 // dokumen Office lama (.doc)

  if (isOle || name.endsWith('.doc')) {
    throw new Error(
      msg(
        lang,
        'Format Word lama (.doc) tidak didukung. Buka file-nya di Word/Google Docs lalu simpan ulang sebagai .docx atau PDF.',
        'The old Word format (.doc) is not supported. Open the file in Word/Google Docs and save it again as .docx or PDF.',
      ),
    )
  }

  let text: string
  // Error mentah dari pdf.js/mammoth (bahasa Inggris, istilah teknis)
  // tidak ditampilkan ke pengguna — dibungkus pesan yang bisa ditindak.
  if (isPdf || (!isZip && name.endsWith('.pdf'))) {
    try {
      text = await extractPdf(buffer, lang)
    } catch (e) {
      if (e instanceof FriendlyFileError) throw e
      throw new Error(
        msg(
          lang,
          'File PDF tidak bisa dibaca — file mungkin rusak atau terproteksi kata sandi. Coba file lain, atau tempel teks CV secara manual.',
          'The PDF could not be read — the file may be damaged or password-protected. Try another file, or paste your CV text manually.',
        ),
      )
    }
  } else if (isZip || name.endsWith('.docx')) {
    try {
      text = await extractDocx(buffer, lang)
    } catch (e) {
      if (e instanceof FriendlyFileError) throw e
      throw new Error(
        msg(
          lang,
          'File DOCX tidak bisa dibaca — file mungkin rusak atau bukan dokumen Word yang sah. Coba file lain, atau tempel teks CV secara manual.',
          'The DOCX could not be read — the file may be damaged or not a valid Word document. Try another file, or paste your CV text manually.',
        ),
      )
    }
  } else if (name.endsWith('.txt') || file.type.startsWith('text/')) {
    text = decodeTextBytes(buffer, lang)
  } else {
    throw new Error(
      msg(
        lang,
        'Format file tidak didukung. Gunakan PDF, DOCX, atau TXT.',
        'Unsupported file format. Use PDF, DOCX, or TXT.',
      ),
    )
  }

  if (text.length > MAX_EXTRACTED_CHARS) {
    throw new Error(
      msg(
        lang,
        `Teks hasil baca file terlalu panjang (${text.length.toLocaleString(lang === 'en' ? 'en-US' : 'id-ID')} karakter). CV umumnya jauh lebih ringkas — ambil bagian CV-nya saja, atau tempel teks CV secara manual.`,
        `The extracted text is too long (${text.length.toLocaleString('en-US')} characters). A CV is usually far shorter — keep only the CV part, or paste your CV text manually.`,
      ),
    )
  }
  return text
}
