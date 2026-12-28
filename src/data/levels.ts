export type LevelId = 'fresher' | 'junior' | 'middle' | 'senior' | 'lead'

export interface Level {
  id: LevelId
  vi: string
  en: string
  years: string
  desc_vi: string
  desc_en: string
}

export const LEVELS: Level[] = [
  {
    id: 'fresher',
    vi: 'Fresher',
    en: 'Fresher',
    years: '0–1',
    desc_vi: 'Nắm chắc nền tảng, làm được task nhỏ khi có hướng dẫn.',
    desc_en: 'Solid fundamentals; completes small tasks with guidance.',
  },
  {
    id: 'junior',
    vi: 'Junior',
    en: 'Junior',
    years: '1–2',
    desc_vi: 'Tự làm được feature trọn vẹn, hiểu công cụ và quy trình của team.',
    desc_en: 'Ships complete features independently; knows the team’s tools and workflow.',
  },
  {
    id: 'middle',
    vi: 'Middle',
    en: 'Mid-level',
    years: '2–5',
    desc_vi: 'Hiểu sâu bên dưới framework, tối ưu hiệu năng, review code cho người khác.',
    desc_en: 'Understands what’s under the framework, optimizes performance, reviews others’ code.',
  },
  {
    id: 'senior',
    vi: 'Senior',
    en: 'Senior',
    years: '5+',
    desc_vi: 'Thiết kế hệ thống, ra quyết định kỹ thuật có đánh đổi, mentor team.',
    desc_en: 'Designs systems, makes technical trade-off decisions, mentors the team.',
  },
  {
    id: 'lead',
    vi: 'Lead / Architect',
    en: 'Lead / Architect',
    years: '7+',
    desc_vi: 'Định hướng kiến trúc và kỹ thuật cho nhiều team, gắn kỹ thuật với mục tiêu kinh doanh.',
    desc_en: 'Sets architecture and technical direction across teams; ties engineering to business goals.',
  },
]

export const levelById = (id: string) => LEVELS.find((l) => l.id === id)
