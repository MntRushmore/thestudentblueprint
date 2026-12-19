import type { AssessmentData } from './assessment-types'
import { GPA_SCALE_OPTIONS } from './assessment-types'

/**
 * Resume model. Deliberately generic so the same structure drives the on-screen
 * preview, the inline editor and every export format.
 */
export interface ResumeEntry {
  title: string
  subtitle: string
  meta: string
  bullets: string[]
}

export interface ResumeSection {
  id: string
  heading: string
  /** "entries" renders title/subtitle/meta plus bullets. "labeled" renders "Title: subtitle" rows. */
  layout: 'entries' | 'labeled'
  entries: ResumeEntry[]
}

export interface ResumeData {
  name: string
  contact: string[]
  summary: string
  sections: ResumeSection[]
}

interface StudentRecord {
  full_name?: string | null
  email?: string | null
  current_grade?: string | null
  school_name?: string | null
  target_college_year?: number | string | null
}

const EMPTY_VALUES = new Set(['n/a', 'na', 'none', 'no', 'nil', 'nothing', '-', '--', 'not applicable', 'none yet'])

function clean(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = String(value).replace(/\s+/g, ' ').trim()
  if (EMPTY_VALUES.has(text.toLowerCase().replace(/\.$/, ''))) return ''
  return text
}

function cleanList(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const text = clean(value)
    const key = text.toLowerCase()
    if (text && !seen.has(key)) {
      seen.add(key)
      result.push(text)
    }
  }
  return result
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

/** Turns free text typed by a student into individual resume bullets. */
export function toBullets(value: unknown): string[] {
  if (value === null || value === undefined) return []
  return String(value)
    .split(/\r?\n|•|;/)
    .map((part) => clean(part.replace(/^\s*(?:[-*–—]|\d+[.)])\s+/, '')))
    .filter(Boolean)
    .map(capitalize)
}

function joinParts(parts: Array<string | undefined>, separator: string): string {
  return parts.map((part) => clean(part)).filter(Boolean).join(separator)
}

function entry(title: string, subtitle = '', meta = '', bullets: string[] = []): ResumeEntry {
  return { title, subtitle, meta, bullets }
}

function withUnit(value: string, singular: string, plural: string): string {
  if (!value) return ''
  if (!/^\d+(\.\d+)?$/.test(value)) return value
  return `${value} ${Number(value) === 1 ? singular : plural}`
}

function shortGrade(grade: string): string {
  return grade.replace(/\s*\(.*\)\s*$/, '')
}

function gpaScaleLabel(scale: string): string {
  const option = GPA_SCALE_OPTIONS.find((item) => item.value === scale)
  if (!option || option.value === 'other') return ''
  return option.label.replace(/\s*\((?:Unweighted|Weighted)\)\s*$/i, '').replace('Scale', 'scale')
}

function buildEducation(data: Partial<AssessmentData>, student?: StudentRecord | null): ResumeSection | null {
  const basic = data.basicInfo
  const academic = data.academicProfile
  const testing = data.testingInfo

  const school = clean(basic?.schoolName) || clean(student?.school_name)
  const grade = clean(basic?.currentGrade) || clean(student?.current_grade)
  const gradYear = clean(basic?.targetCollegeYear) || clean(student?.target_college_year)
  const curriculum = clean(academic?.curriculum) || clean(basic?.curriculum)

  const bullets: string[] = []

  const gpaParts: string[] = []
  const unweighted = clean(academic?.gpaUnweighted)
  const weighted = clean(academic?.gpaWeighted)
  if (unweighted) gpaParts.push(`${unweighted} unweighted`)
  if (weighted) gpaParts.push(`${weighted} weighted`)
  if (gpaParts.length) {
    const scale = gpaScaleLabel(clean(academic?.gpaScale))
    bullets.push(`GPA: ${gpaParts.join(', ')}${scale ? ` (${scale})` : ''}`)
  }

  const rank = clean(academic?.classRank)
  if (rank) bullets.push(`Class rank: ${rank}`)

  if (testing && !testing.notTakenYet) {
    const scores: string[] = []
    const sat = clean(testing.satScore)
    if (sat) {
      const detail = joinParts(
        [
          clean(testing.satMath) && `Math ${clean(testing.satMath)}`,
          clean(testing.satReading) && `Reading and Writing ${clean(testing.satReading)}`,
        ],
        ', '
      )
      scores.push(`SAT ${sat}${detail ? ` (${detail})` : ''}`)
    }
    const act = clean(testing.actScore)
    if (act) {
      const detail = joinParts(
        [
          clean(testing.actEnglish) && `English ${clean(testing.actEnglish)}`,
          clean(testing.actMath) && `Math ${clean(testing.actMath)}`,
          clean(testing.actReading) && `Reading ${clean(testing.actReading)}`,
          clean(testing.actScience) && `Science ${clean(testing.actScience)}`,
        ],
        ', '
      )
      scores.push(`ACT ${act}${detail ? ` (${detail})` : ''}`)
    }
    const psat = clean(testing.psatScore)
    if (psat) scores.push(`PSAT ${psat}`)
    if (scores.length) bullets.push(`Test scores: ${scores.join('; ')}`)

    const apScores = toBullets(testing.apScores)
    if (apScores.length) bullets.push(`Exam results: ${apScores.join(', ')}`)
  }

  const advanced = cleanList(academic?.coursesTaken)
  if (advanced.length) {
    const shown = advanced.slice(0, 12)
    const extra = advanced.length - shown.length
    bullets.push(`Advanced coursework: ${shown.join(', ')}${extra > 0 ? `, plus ${extra} more` : ''}`)
  }

  if (!school && !bullets.length) return null

  return {
    id: 'education',
    heading: 'Education',
    layout: 'entries',
    entries: [
      entry(
        school || 'High School',
        joinParts([shortGrade(grade), curriculum], ', '),
        gradYear ? `Expected graduation ${gradYear}` : '',
        bullets
      ),
    ],
  }
}

function buildExperience(data: Partial<AssessmentData>): ResumeSection | null {
  const research = data.researchExperience
  if (!research || research.noResearchExperience) return null

  const entries: ResumeEntry[] = []
  for (const item of research.entries || []) {
    const role = clean(item?.role)
    const organization = clean(item?.organization)
    const bullets = toBullets(item?.description)
    if (!role && !organization && !bullets.length) continue
    const type = clean(item?.type) || 'Experience'
    entries.push(entry(role || type, organization, clean(item?.duration), bullets))
  }

  // Older assessments stored these as three free text fields instead of entries.
  if (!entries.length) {
    const legacy: Array<[string, unknown]> = [
      ['Research', research.researchExperience],
      ['Job Shadowing', research.shadowingExperience],
      ['Internship', research.internships],
    ]
    for (const [label, value] of legacy) {
      const bullets = toBullets(value)
      if (bullets.length) entries.push(entry(label, '', '', bullets))
    }
  }

  if (!entries.length) return null
  return { id: 'experience', heading: 'Research and Work Experience', layout: 'entries', entries }
}

function buildLeadership(data: Partial<AssessmentData>): ResumeSection | null {
  const leadership = data.leadership
  if (!leadership || leadership.noLeadershipExperience) return null

  const entries: ResumeEntry[] = []
  for (const item of leadership.entries || []) {
    const position = clean(item?.position)
    const organization = clean(item?.organization)
    const bullets = toBullets(item?.awards)
    if (!position && !organization && !bullets.length) continue
    const scale = clean(item?.scale)
    entries.push(entry(position || organization, position ? organization : '', scale, bullets))
  }

  if (!entries.length) {
    const position = clean(leadership.positions)
    const organization = clean(leadership.organizations)
    const bullets = toBullets(leadership.awards)
    if (position || organization || bullets.length) {
      entries.push(entry(position || organization || 'Leadership', position ? organization : '', clean(leadership.scale), bullets))
    }
  }

  if (!entries.length) return null
  return { id: 'leadership', heading: 'Leadership', layout: 'entries', entries }
}

function buildActivities(data: Partial<AssessmentData>): ResumeSection | null {
  const extracurriculars = data.extracurriculars
  if (!extracurriculars || extracurriculars.noExtracurriculars) return null

  const entries: ResumeEntry[] = []
  for (const item of extracurriculars.activities || []) {
    const name = clean(item?.name)
    const role = clean(item?.role)
    const bullets = toBullets(item?.achievements)
    if (!name && !role && !bullets.length) continue
    const meta = joinParts(
      [
        withUnit(clean(item?.yearsInvolved), 'year', 'years'),
        withUnit(clean(item?.hoursPerWeek), 'hr/week', 'hrs/week'),
      ],
      ', '
    )
    entries.push(entry(name || role, name ? role : '', meta, bullets))
  }

  if (!entries.length) return null
  return { id: 'activities', heading: 'Extracurricular Activities', layout: 'entries', entries }
}

function buildHonors(data: Partial<AssessmentData>): ResumeSection | null {
  const entries: ResumeEntry[] = []

  for (const award of toBullets(data.academicProfile?.academicAwards)) {
    entries.push(entry(award))
  }

  const competitions = data.competitions
  if (competitions && !competitions.noCompetitions) {
    let added = false
    for (const item of competitions.entries || []) {
      const competition = clean(item?.competition)
      const recognition = clean(item?.recognition)
      if (!competition && !recognition) continue
      entries.push(entry(competition || recognition, competition ? recognition : ''))
      added = true
    }
    if (!added) {
      const names = toBullets(competitions.competitions)
      const recognitions = toBullets(competitions.recognitions)
      if (names.length && names.length === recognitions.length) {
        names.forEach((name, index) => entries.push(entry(name, recognitions[index])))
      } else {
        names.forEach((name) => entries.push(entry(name)))
        recognitions.forEach((recognition) => entries.push(entry(recognition)))
      }
    }
  }

  if (!entries.length) return null
  return { id: 'honors', heading: 'Honors and Awards', layout: 'entries', entries }
}

function buildSummerPrograms(data: Partial<AssessmentData>): ResumeSection | null {
  const summer = data.summerPrograms
  if (!summer || summer.noSummerPrograms) return null

  const entries: ResumeEntry[] = []
  for (const item of summer.entries || []) {
    const name = clean(item?.name)
    const organization = clean(item?.organization)
    const bullets = toBullets(item?.description)
    if (!name && !organization && !bullets.length) continue
    entries.push(entry(name || organization, name ? organization : '', clean(item?.year), bullets))
  }

  if (!entries.length) {
    for (const program of toBullets(summer.programs)) {
      entries.push(entry(program))
    }
  }

  if (!entries.length) return null
  return { id: 'summer', heading: 'Summer Programs', layout: 'entries', entries }
}

function buildSkills(data: Partial<AssessmentData>): ResumeSection | null {
  const talents = data.specialTalents
  const passions = data.passions

  const interests = cleanList([
    ...(Array.isArray(passions?.topicsYouLove) ? passions.topicsYouLove : []),
    passions?.topic1,
    passions?.topic2,
    passions?.topic3,
    passions?.topic4,
    passions?.topic5,
  ])

  const rows: Array<[string, string]> = [
    ['Skills and hobbies', toBullets(passions?.hobbiesSkills).join(', ')],
    ['Music', toBullets(talents?.musicInstruments).join(', ')],
    ['Visual arts', toBullets(talents?.visualArts).join(', ')],
    ['Performing arts', toBullets(talents?.performanceArts).join(', ')],
    ['Athletics', toBullets(talents?.athletics).join(', ')],
    ['Interests', interests.join(', ')],
  ]

  const entries = rows.filter(([, value]) => value).map(([label, value]) => entry(label, value))
  if (!entries.length) return null
  return { id: 'skills', heading: 'Skills and Interests', layout: 'labeled', entries }
}

function buildSummary(data: Partial<AssessmentData>, student?: StudentRecord | null): string {
  const basic = data.basicInfo
  const grade = shortGrade(clean(basic?.currentGrade) || clean(student?.current_grade))
  const school = clean(basic?.schoolName) || clean(student?.school_name)
  const interests = cleanList([
    ...(Array.isArray(data.passions?.topicsYouLove) ? data.passions.topicsYouLove : []),
    data.passions?.topic1,
    data.passions?.topic2,
    data.passions?.topic3,
  ]).slice(0, 3)
  const career = clean(data.careerAspirations?.dreamJobTitle) || clean(data.careerAspirations?.career1)

  if (!grade && !school && !interests.length && !career) return ''

  const who = grade ? `${grade} student` : 'Student'
  let sentence = school ? `${who} at ${school}` : who
  if (interests.length) {
    const list =
      interests.length > 1
        ? `${interests.slice(0, -1).join(', ')} and ${interests[interests.length - 1]}`
        : interests[0]
    sentence += ` with a strong interest in ${list}`
  }
  sentence += '.'
  if (career) sentence += ` Working toward a future as a ${career}.`
  return sentence
}

/**
 * Builds a resume from a student's assessment answers.
 *
 * Only information that belongs on a resume is used. Parent and family details,
 * date of birth, gender, ethnicity, home address, financial aid answers, personal
 * stories and self-reported weaknesses are never included.
 */
export function buildResume(
  responses: Partial<AssessmentData> | null | undefined,
  student?: StudentRecord | null
): ResumeData {
  const data = responses || {}
  const basic = data.basicInfo

  const name = clean(basic?.fullName) || clean(student?.full_name) || 'Student Name'
  const location = joinParts([basic?.city, basic?.state, basic?.country], ', ')
  const contact = [clean(basic?.email) || clean(student?.email), location].filter(Boolean)

  const sections = [
    buildEducation(data, student),
    buildExperience(data),
    buildLeadership(data),
    buildActivities(data),
    buildHonors(data),
    buildSummerPrograms(data),
    buildSkills(data),
  ].filter((section): section is ResumeSection => section !== null)

  return { name, contact, summary: buildSummary(data, student), sections }
}

/** True when there is not enough information to produce a meaningful resume. */
export function isResumeEmpty(resume: ResumeData): boolean {
  return resume.sections.length === 0
}

/** Plain text version, used for copy to clipboard, .txt export and the AI prompt. */
export function resumeToText(resume: ResumeData): string {
  const lines: string[] = [resume.name.toUpperCase()]
  if (resume.contact.length) lines.push(resume.contact.join(' | '))
  if (resume.summary) lines.push('', resume.summary)

  for (const section of resume.sections) {
    lines.push('', section.heading.toUpperCase(), '-'.repeat(section.heading.length))
    for (const item of section.entries) {
      if (section.layout === 'labeled') {
        lines.push(`${item.title}: ${item.subtitle}`)
        continue
      }
      const heading = [item.title, item.subtitle].filter(Boolean).join(', ')
      lines.push(item.meta ? `${heading} (${item.meta})` : heading)
      for (const bullet of item.bullets) lines.push(`  - ${bullet}`)
    }
  }

  return lines.join('\n')
}
