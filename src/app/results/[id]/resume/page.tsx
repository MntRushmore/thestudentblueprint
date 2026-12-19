"use client"

import { use, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  Copy,
  Download,
  FileText,
  FileType,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { AssessmentData } from "@/lib/assessment-types"
import {
  buildResume,
  isResumeEmpty,
  resumeToText,
  type ResumeData,
  type ResumeEntry,
} from "@/lib/resume-builder"
import {
  exportResumePdf,
  exportResumeText,
  exportResumeWord,
  type ResumePageSize,
} from "@/lib/resume-export"

interface AssessmentRecord {
  id: string
  responses?: Partial<AssessmentData> | null
  students?: {
    full_name?: string | null
    email?: string | null
    current_grade?: string | null
    school_name?: string | null
    target_college_year?: number | string | null
  } | null
}

interface Tenant {
  name?: string
  primary_color?: string
  secondary_color?: string
}

const STORAGE_VERSION = 1

function storageKey(id: string) {
  return `student-blueprint:resume:${id}`
}

function Editable({
  value,
  onChange,
  className = "",
  placeholder,
  label,
  block = false,
}: {
  value: string
  onChange: (value: string) => void
  className?: string
  placeholder?: string
  label: string
  block?: boolean
}) {
  const Tag = block ? "div" : "span"
  return (
    <Tag
      // Remount when the value changes so the DOM never drifts from state after an edit.
      key={value}
      role="textbox"
      aria-label={label}
      tabIndex={0}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-placeholder={placeholder}
      className={`rounded-sm outline-none transition-colors hover:bg-amber-50 focus:bg-amber-50 focus:ring-2 focus:ring-amber-300/70 empty:before:text-gray-400 empty:before:content-[attr(data-placeholder)] ${className}`}
      onBlur={(event) => {
        const next = (event.currentTarget.textContent || "").replace(/\s+/g, " ").trim()
        if (next !== value) onChange(next)
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onPaste={(event) => {
        event.preventDefault()
        const pasted = event.clipboardData.getData("text/plain").replace(/\s+/g, " ")
        document.execCommand("insertText", false, pasted)
      }}
    >
      {value}
    </Tag>
  )
}

export default function ResumePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const [assessment, setAssessment] = useState<AssessmentRecord | null>(null)
  const [tenant, setTenant] = useState<Tenant | null>(null)
  const [loading, setLoading] = useState(true)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [resume, setResume] = useState<ResumeData | null>(null)
  const [edited, setEdited] = useState(false)
  const [polishing, setPolishing] = useState(false)
  const [exporting, setExporting] = useState(false)

  const primaryColor = tenant?.primary_color || "#1e3a5f"
  const secondaryColor = tenant?.secondary_color || "#c9a227"

  const generated = useMemo(
    () => (assessment ? buildResume(assessment.responses, assessment.students) : null),
    [assessment]
  )

  const pageSize: ResumePageSize = useMemo(() => {
    const country = (assessment?.responses?.basicInfo?.country || "").trim().toLowerCase()
    return !country || /^(us|usa|u\.s\.a?\.?|united states.*|canada)$/.test(country) ? "letter" : "a4"
  }, [assessment])

  useEffect(() => {
    const load = async () => {
      try {
        const [assessmentRes, tenantRes] = await Promise.all([
          fetch(`/api/assessment/${id}`),
          fetch("/api/platform/organizations/me").catch(() => null),
        ])

        if (assessmentRes.status === 401) setNeedsLogin(true)
        const assessmentData = await assessmentRes.json().catch(() => null)
        if (assessmentData?.assessment) setAssessment(assessmentData.assessment)

        const tenantData = tenantRes?.ok ? await tenantRes.json().catch(() => null) : null
        if (tenantData) setTenant(tenantData)
      } catch (error) {
        console.error("Error loading resume data:", error)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [id])

  // Start from saved edits when there are any, otherwise from the generated resume.
  useEffect(() => {
    if (!generated) return
    try {
      const saved = window.localStorage.getItem(storageKey(id))
      if (saved) {
        const parsed = JSON.parse(saved)
        if (parsed?.version === STORAGE_VERSION && parsed.resume?.sections) {
          setResume(parsed.resume)
          setEdited(true)
          return
        }
      }
    } catch {
      // Ignore unreadable saved edits and fall back to the generated resume.
    }
    setResume(generated)
    setEdited(false)
  }, [generated, id])

  const update = useCallback(
    (updater: (current: ResumeData) => ResumeData) => {
      setResume((current) => {
        if (!current) return current
        const next = updater(current)
        try {
          window.localStorage.setItem(storageKey(id), JSON.stringify({ version: STORAGE_VERSION, resume: next }))
        } catch {
          // Storage can be unavailable (private mode). Edits still apply for this visit.
        }
        return next
      })
      setEdited(true)
    },
    [id]
  )

  const updateEntry = (sectionIndex: number, entryIndex: number, change: (item: ResumeEntry) => ResumeEntry | null) => {
    update((current) => ({
      ...current,
      sections: current.sections
        .map((section, sIndex) => {
          if (sIndex !== sectionIndex) return section
          const entries = section.entries
            .map((item, eIndex) => (eIndex === entryIndex ? change(item) : item))
            .filter((item): item is ResumeEntry => item !== null)
          return { ...section, entries }
        })
        .filter((section) => section.entries.length > 0),
    }))
  }

  const handleReset = () => {
    if (!generated) return
    try {
      window.localStorage.removeItem(storageKey(id))
    } catch {
      // Nothing to clear.
    }
    setResume(generated)
    setEdited(false)
    toast.success("Resume reset to your assessment answers")
  }

  const handlePolish = async () => {
    if (!resume) return
    setPolishing(true)
    try {
      const response = await fetch(`/api/resume/${id}/polish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resume }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.resume) {
        throw new Error(data?.error || "Failed to polish resume")
      }
      update(() => data.resume)
      toast.success("Wording polished. Review it before you export.")
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to polish resume")
    } finally {
      setPolishing(false)
    }
  }

  const handleExport = async (format: "pdf" | "word" | "text" | "copy") => {
    if (!resume) return
    setExporting(true)
    try {
      if (format === "pdf") await exportResumePdf(resume, pageSize)
      if (format === "word") exportResumeWord(resume, pageSize)
      if (format === "text") exportResumeText(resume)
      if (format === "copy") await navigator.clipboard.writeText(resumeToText(resume))
      toast.success(format === "copy" ? "Resume copied to clipboard" : "Resume downloaded")
    } catch (error) {
      console.error("Error exporting resume:", error)
      toast.error("Failed to export resume")
    } finally {
      setExporting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#faf8f3] flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-[#c9a227] mx-auto mb-4" />
          <p className="text-[#5a7a9a]">Building your resume...</p>
        </div>
      </div>
    )
  }

  if (!assessment || !resume) {
    return (
      <div className="min-h-screen bg-[#faf8f3] flex items-center justify-center px-4">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-center">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto mb-4" />
            <h2 className="text-xl font-semibold text-[#1e3a5f] mb-2">
              {needsLogin ? "Sign In Required" : "Assessment Not Found"}
            </h2>
            <p className="text-[#5a7a9a] mb-4">
              {needsLogin
                ? "Sign in with the email you used for your assessment to build your resume."
                : "We couldn't find the assessment this resume belongs to."}
            </p>
            <Link href={needsLogin ? "/login" : "/"}>
              <Button className="bg-[#1e3a5f] hover:bg-[#152a45]">{needsLogin ? "Sign In" : "Return Home"}</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }

  const empty = isResumeEmpty(resume)

  return (
    <div className="min-h-screen bg-[#faf8f3]">
      <nav className="text-white border-b border-white/10 sticky top-0 z-50 shadow-xl w-full" style={{ backgroundColor: primaryColor }}>
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-2">
          <Link
            href={`/results/${id}`}
            className="flex items-center gap-2 text-white/80 hover:text-white text-sm font-medium min-w-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="truncate">Back to results</span>
          </Link>
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {edited && (
              <Button
                variant="ghost"
                className="text-white/80 hover:text-white hover:bg-white/10 rounded-full px-2.5 sm:px-4 h-9"
                onClick={handleReset}
                title="Discard edits and rebuild from your assessment answers"
              >
                <RotateCcw className="w-4 h-4 sm:mr-2" />
                <span className="hidden sm:inline">Reset</span>
              </Button>
            )}
            <Button
              variant="ghost"
              className="text-white hover:text-white hover:bg-white/10 border border-white/20 rounded-full px-2.5 sm:px-4 h-9"
              onClick={handlePolish}
              disabled={polishing || empty}
            >
              {polishing ? <Loader2 className="w-4 h-4 sm:mr-2 animate-spin" /> : <Sparkles className="w-4 h-4 sm:mr-2" />}
              <span className="hidden sm:inline">{polishing ? "Polishing..." : "Polish with AI"}</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  className="font-bold rounded-full px-3 sm:px-5 h-9 shadow-lg"
                  style={{ backgroundColor: secondaryColor, color: primaryColor }}
                  disabled={exporting || empty}
                >
                  {exporting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Download className="w-4 h-4 mr-2" />}
                  Export
                  <ChevronDown className="w-4 h-4 ml-1" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => handleExport("pdf")}>
                  <FileText className="w-4 h-4 mr-2" /> PDF (.pdf)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => handleExport("word")}>
                  <FileType className="w-4 h-4 mr-2" /> Word (.doc)
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => handleExport("text")}>
                  <FileText className="w-4 h-4 mr-2" /> Plain text (.txt)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => handleExport("copy")}>
                  <Copy className="w-4 h-4 mr-2" /> Copy to clipboard
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </nav>

      <main className="py-6 sm:py-10 px-3 sm:px-6">
        <div className="max-w-[850px] mx-auto">
          <div className="mb-5">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1e3a5f]" style={{ fontFamily: "'Playfair Display', serif" }}>
              Your Resume
            </h1>
            <p className="text-sm text-[#5a7a9a] mt-1">
              Built from your assessment answers. Click any text to edit it, and clear a line to remove it.
              Edits are saved on this device.
            </p>
          </div>

          {empty ? (
            <Card>
              <CardContent className="pt-6 text-center">
                <FileText className="w-10 h-10 text-[#c9a227] mx-auto mb-3" />
                <h2 className="text-lg font-semibold text-[#1e3a5f] mb-1">Not enough information yet</h2>
                <p className="text-[#5a7a9a] text-sm">
                  Your assessment doesn&apos;t include school, activity or experience details to build a resume from.
                </p>
              </CardContent>
            </Card>
          ) : (
            <article className="bg-white shadow-xl border border-[#e5e0d5] rounded-sm px-6 py-8 sm:px-14 sm:py-12 text-[#222] text-[13.5px] leading-relaxed">
              <header className="text-center">
                <Editable
                  block
                  label="Name"
                  value={resume.name}
                  onChange={(value) => update((current) => ({ ...current, name: value || current.name }))}
                  className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111]"
                />
                <div className="mt-1 flex flex-wrap justify-center gap-x-2 text-[#555]">
                  {resume.contact.map((item, index) => (
                    <span key={`${index}-${item}`} className="flex gap-x-2">
                      {index > 0 && <span aria-hidden="true">|</span>}
                      <Editable
                        label="Contact detail"
                        value={item}
                        onChange={(value) =>
                          update((current) => ({
                            ...current,
                            contact: current.contact
                              .map((existing, i) => (i === index ? value : existing))
                              .filter(Boolean),
                          }))
                        }
                      />
                    </span>
                  ))}
                </div>
              </header>

              <Editable
                block
                label="Summary"
                value={resume.summary}
                placeholder="Add a one or two sentence summary (optional)"
                onChange={(value) => update((current) => ({ ...current, summary: value }))}
                className="mt-4 text-[#333]"
              />

              {resume.sections.map((section, sectionIndex) => (
                <section key={section.id} className="mt-6">
                  <h2 className="text-[13px] font-bold uppercase tracking-[0.12em] text-[#111] border-b border-[#444] pb-0.5 mb-2.5">
                    <Editable
                      label="Section heading"
                      value={section.heading}
                      onChange={(value) =>
                        update((current) => ({
                          ...current,
                          sections: current.sections.map((existing, i) =>
                            i === sectionIndex ? { ...existing, heading: value || existing.heading } : existing
                          ),
                        }))
                      }
                    />
                  </h2>

                  {section.entries.map((item, entryIndex) =>
                    section.layout === "labeled" ? (
                      <p key={`${entryIndex}-${item.title}`} className="mb-1">
                        <span className="font-semibold">{item.title}: </span>
                        <Editable
                          label={item.title}
                          value={item.subtitle}
                          onChange={(value) =>
                            updateEntry(sectionIndex, entryIndex, (existing) =>
                              value ? { ...existing, subtitle: value } : null
                            )
                          }
                        />
                      </p>
                    ) : (
                      <div key={`${entryIndex}-${item.title}`} className="group mb-3">
                        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                          <div className="min-w-0">
                            <Editable
                              label="Title"
                              value={item.title}
                              onChange={(value) =>
                                updateEntry(sectionIndex, entryIndex, (existing) =>
                                  value ? { ...existing, title: value } : null
                                )
                              }
                              className="font-semibold text-[#111]"
                            />
                            {item.subtitle && (
                              <>
                                <span>, </span>
                                <Editable
                                  label="Organization or role"
                                  value={item.subtitle}
                                  onChange={(value) =>
                                    updateEntry(sectionIndex, entryIndex, (existing) => ({ ...existing, subtitle: value }))
                                  }
                                />
                              </>
                            )}
                            <button
                              type="button"
                              aria-label="Add bullet"
                              title="Add a bullet point"
                              className="ml-2 inline-flex items-center gap-0.5 align-baseline text-xs text-[#5a7a9a] hover:text-[#1e3a5f] opacity-60 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                              onClick={() =>
                                updateEntry(sectionIndex, entryIndex, (existing) => ({
                                  ...existing,
                                  bullets: [...existing.bullets, "Describe what you did and the result"],
                                }))
                              }
                            >
                              <Plus className="w-3 h-3" /> bullet
                            </button>
                          </div>
                          {item.meta && (
                            <Editable
                              label="Dates or details"
                              value={item.meta}
                              onChange={(value) =>
                                updateEntry(sectionIndex, entryIndex, (existing) => ({ ...existing, meta: value }))
                              }
                              className="italic text-[#555] sm:shrink-0 sm:text-right"
                            />
                          )}
                        </div>
                        {item.bullets.length > 0 && (
                          <ul className="list-disc pl-5 mt-1 space-y-0.5 text-[#333]">
                            {item.bullets.map((bullet, bulletIndex) => (
                              <li key={`${bulletIndex}-${bullet}`}>
                                <Editable
                                  block
                                  label="Bullet point"
                                  value={bullet}
                                  onChange={(value) =>
                                    updateEntry(sectionIndex, entryIndex, (existing) => ({
                                      ...existing,
                                      bullets: existing.bullets
                                        .map((current, i) => (i === bulletIndex ? value : current))
                                        .filter(Boolean),
                                    }))
                                  }
                                />
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )
                  )}
                </section>
              ))}
            </article>
          )}

          <p className="text-xs text-[#5a7a9a]/80 mt-4 text-center">
            Personal details such as family information, date of birth and home address are never added to your resume.
          </p>
        </div>
      </main>
    </div>
  )
}
