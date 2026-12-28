/** Pick the vi/en variant of a bilingual field. */
export const pick = (obj: object, base: string, lang: 'vi' | 'en'): string => {
  const o = obj as Record<string, unknown>
  return String(o[`${base}_${lang}`] ?? o[`${base}_vi`] ?? '')
}

export const UI = {
  vi: {
    tagline: 'Toàn bộ kiến thức IT, chia theo ngành và cấp độ',
    intro: 'Chọn ngành, chọn cấp độ, học từng chủ đề. Mỗi bài có lý thuyết song ngữ Việt – Anh, ví dụ code và câu hỏi phỏng vấn.',
    search: 'Tìm chủ đề…',
    topics: 'chủ đề',
    written: 'đã có bài',
    done: 'đã học',
    soon: 'Sắp có',
    markDone: 'Đánh dấu đã học',
    marked: 'Đã học ✓',
    notWritten: 'Bài này chưa được viết. Thêm file Markdown vào đường dẫn sau để bài xuất hiện:',
    back: '← Quay lại',
    results: 'kết quả',
    noResults: 'Không tìm thấy chủ đề nào.',
    years: 'năm kinh nghiệm',
    notFound: 'Không tìm thấy trang.',
    prev: 'Bài trước',
    next: 'Bài tiếp theo',
  },
  en: {
    tagline: 'All of IT, organized by role and level',
    intro: 'Pick a role, pick a level, study topic by topic. Every article has bilingual Vietnamese–English theory, code examples and interview questions.',
    search: 'Search topics…',
    topics: 'topics',
    written: 'written',
    done: 'done',
    soon: 'Coming soon',
    markDone: 'Mark as done',
    marked: 'Done ✓',
    notWritten: 'This article hasn’t been written yet. Add a Markdown file at this path to publish it:',
    back: '← Back',
    results: 'results',
    noResults: 'No topics found.',
    years: 'years of experience',
    notFound: 'Page not found.',
    prev: 'Previous',
    next: 'Next',
  },
}
