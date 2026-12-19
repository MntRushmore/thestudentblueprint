import type { ResumeData } from './resume-builder'
import { resumeToText } from './resume-builder'

export type ResumePageSize = 'letter' | 'a4'

export function resumeFileName(resume: ResumeData, extension: string): string {
  // ASCII only: some browsers discard a download name that contains other characters.
  const base = resume.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base ? `${base}-Resume.${extension}` : `Resume.${extension}`
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.URL.revokeObjectURL(url)
}

/**
 * jsPDF's built-in fonts only cover Latin-1, so typographic characters are
 * mapped to plain equivalents and anything else unsupported is dropped.
 */
function pdfSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25E6]/g, '-')
    .replace(/\u00A0/g, ' ')
    .normalize('NFC')
    .replace(/[^\x09\x0A\x20-\x7E\u00A1-\u00FF]/g, '')
}

/** Text based (selectable, ATS readable) PDF. */
export async function exportResumePdf(resume: ResumeData, pageSize: ResumePageSize = 'letter') {
  const { default: jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'pt', format: pageSize })

  const pageWidth = pdf.internal.pageSize.getWidth()
  const pageHeight = pdf.internal.pageSize.getHeight()
  const margin = 50
  const contentWidth = pageWidth - margin * 2
  const bottom = pageHeight - margin
  let y = margin

  const ensureSpace = (height: number) => {
    if (y + height > bottom) {
      pdf.addPage()
      y = margin
    }
  }

  const setFont = (style: 'normal' | 'bold' | 'italic', size: number, gray = 20) => {
    pdf.setFont('helvetica', style)
    pdf.setFontSize(size)
    pdf.setTextColor(gray, gray, gray)
  }

  const writeWrapped = (text: string, x: number, width: number, lineHeight: number) => {
    const lines = pdf.splitTextToSize(pdfSafe(text), width) as string[]
    for (const line of lines) {
      ensureSpace(lineHeight)
      pdf.text(line, x, y)
      y += lineHeight
    }
  }

  // Header
  setFont('bold', 22, 15)
  y += 14
  pdf.text(pdfSafe(resume.name), pageWidth / 2, y, { align: 'center' })
  y += 18
  if (resume.contact.length) {
    setFont('normal', 10, 70)
    const contactLines = pdf.splitTextToSize(pdfSafe(resume.contact.join('  |  ')), contentWidth) as string[]
    for (const line of contactLines) {
      pdf.text(line, pageWidth / 2, y, { align: 'center' })
      y += 13
    }
  }
  y += 4

  if (resume.summary) {
    setFont('normal', 10.5, 40)
    writeWrapped(resume.summary, margin, contentWidth, 14)
    y += 2
  }

  for (const section of resume.sections) {
    ensureSpace(52)
    y += 12
    setFont('bold', 11, 15)
    pdf.text(pdfSafe(section.heading.toUpperCase()), margin, y, { charSpace: 0.8 })
    y += 5
    pdf.setDrawColor(60, 60, 60)
    pdf.setLineWidth(0.75)
    pdf.line(margin, y, pageWidth - margin, y)
    y += 15

    for (const item of section.entries) {
      if (section.layout === 'labeled') {
        setFont('bold', 10.5)
        const label = pdfSafe(`${item.title}: `)
        const labelWidth = pdf.getTextWidth(label)
        ensureSpace(14)
        pdf.text(label, margin, y)
        setFont('normal', 10.5, 40)
        const lines = pdf.splitTextToSize(pdfSafe(item.subtitle), contentWidth - labelWidth) as string[]
        lines.forEach((line, index) => {
          if (index > 0) ensureSpace(14)
          pdf.text(line, margin + labelWidth, y)
          y += 14
        })
        y += 1
        continue
      }

      ensureSpace(item.bullets.length ? 30 : 15)

      setFont('italic', 10, 70)
      const meta = pdfSafe(item.meta)
      const metaWidth = meta ? pdf.getTextWidth(meta) + 12 : 0
      if (meta) pdf.text(meta, pageWidth - margin, y, { align: 'right' })

      setFont('bold', 10.5)
      const title = pdfSafe(item.title)
      const subtitle = pdfSafe(item.subtitle)
      const titleWidth = pdf.getTextWidth(title)
      const available = contentWidth - metaWidth

      if (subtitle && titleWidth + pdf.getTextWidth(`, ${subtitle}`) <= available) {
        pdf.text(title, margin, y)
        setFont('normal', 10.5, 40)
        pdf.text(`, ${subtitle}`, margin + titleWidth, y)
        y += 14
      } else {
        const titleLines = pdf.splitTextToSize(title, available) as string[]
        titleLines.forEach((line, index) => {
          if (index > 0) ensureSpace(14)
          pdf.text(line, margin, y)
          y += 14
        })
        if (subtitle) {
          setFont('normal', 10.5, 40)
          writeWrapped(subtitle, margin, contentWidth, 14)
        }
      }

      setFont('normal', 10.5, 40)
      for (const bullet of item.bullets) {
        const lines = pdf.splitTextToSize(pdfSafe(bullet), contentWidth - 16) as string[]
        lines.forEach((line, index) => {
          ensureSpace(14)
          if (index === 0) pdf.circle(margin + 5, y - 3.5, 1.4, 'F')
          pdf.text(line, margin + 16, y)
          y += 14
        })
      }
      y += 5
    }
  }

  pdf.save(resumeFileName(resume, 'pdf'))
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Word export. Produces a Word-compatible HTML document saved as .doc, which
 * Word, Google Docs and Pages all open as a normal editable document.
 */
export function exportResumeWord(resume: ResumeData, pageSize: ResumePageSize = 'letter') {
  const size = pageSize === 'a4' ? '21cm 29.7cm' : '8.5in 11in'
  const parts: string[] = []

  parts.push(`<h1>${escapeHtml(resume.name)}</h1>`)
  if (resume.contact.length) {
    parts.push(`<p class="contact">${resume.contact.map(escapeHtml).join(' &nbsp;|&nbsp; ')}</p>`)
  }
  if (resume.summary) parts.push(`<p class="summary">${escapeHtml(resume.summary)}</p>`)

  for (const section of resume.sections) {
    parts.push(`<h2>${escapeHtml(section.heading)}</h2>`)
    for (const item of section.entries) {
      if (section.layout === 'labeled') {
        parts.push(`<p class="row"><b>${escapeHtml(item.title)}:</b> ${escapeHtml(item.subtitle)}</p>`)
        continue
      }
      const subtitle = item.subtitle ? `, ${escapeHtml(item.subtitle)}` : ''
      const meta = item.meta ? `<td class="meta"><i>${escapeHtml(item.meta)}</i></td>` : ''
      parts.push(
        `<table class="entry"><tr><td><b>${escapeHtml(item.title)}</b>${subtitle}</td>${meta}</tr></table>`
      )
      if (item.bullets.length) {
        parts.push(`<ul>${item.bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join('')}</ul>`)
      }
    }
  }

  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${escapeHtml(resume.name)} Resume</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
@page { size: ${size}; margin: 0.7in; }
body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; color: #222222; }
h1 { font-size: 22pt; text-align: center; margin: 0 0 2pt 0; }
p.contact { text-align: center; color: #555555; margin: 0 0 8pt 0; }
p.summary { margin: 0 0 6pt 0; }
h2 { font-size: 11pt; text-transform: uppercase; letter-spacing: 1pt; border-bottom: 1pt solid #444444; margin: 12pt 0 5pt 0; padding-bottom: 1pt; }
table.entry { width: 100%; border-collapse: collapse; margin: 4pt 0 0 0; }
table.entry td { padding: 0; font-size: 10.5pt; vertical-align: top; }
td.meta { text-align: right; color: #555555; white-space: nowrap; }
ul { margin: 2pt 0 4pt 0; }
li { margin: 0 0 1pt 0; }
p.row { margin: 0 0 3pt 0; }
</style>
</head>
<body>${parts.join('\n')}</body>
</html>`

  downloadBlob(new Blob(['\ufeff', html], { type: 'application/msword' }), resumeFileName(resume, 'doc'))
}

export function exportResumeText(resume: ResumeData) {
  downloadBlob(
    new Blob([resumeToText(resume)], { type: 'text/plain;charset=utf-8' }),
    resumeFileName(resume, 'txt')
  )
}
