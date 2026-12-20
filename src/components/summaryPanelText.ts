export type SummaryLang = 'zh_TW' | 'zh_CN' | 'en'

export interface SummaryTextBundle {
  title: string
  chatTab: string
  aiTab: string
  summarySectionTitle: string
  subtitle: string
  noContent: string
  summarize: string
  loading: string
  retry: string
  copy: string
  copied: string
  copyFail: string
  markdown: string
  clear: string
  clearConfirm: string
  history: string
  settings: string
  close: string
  dismissError: string
  noText: string
  pageFail: string
  needApiKey: string
  suggestedTitle: string
  suggestionsLoading: string
  chatPlaceholder: string
  send: string
  thinking: string
  imageReadFailed: string
  imagePreviewTitle: string
}

export const SUMMARY_TEXT: Record<SummaryLang, SummaryTextBundle> = {
  zh_TW: {
    title: 'WebTalk AI',
    chatTab: '聊天',
    aiTab: 'AI',
    summarySectionTitle: '網頁摘要',
    subtitle: '整理本頁重點並支援追問對話',
    noContent: '點擊下方按鈕以濃縮並分析此網頁重點。',
    summarize: '產生摘要',
    loading: '產生中…',
    retry: '重新產生',
    copy: '複製摘要',
    copied: '已複製摘要',
    copyFail: '複製失敗，請重試',
    markdown: '匯出 Markdown',
    clear: '清除紀錄',
    clearConfirm: '確定要清除目前的摘要與追問紀錄嗎？',
    history: '歷史紀錄',
    settings: 'AI 設定',
    close: '關閉 AI 面板',
    dismissError: '關閉錯誤提示',
    noText: '找不到可供摘要的網頁文字內容。',
    pageFail: '無法讀取目前網頁內容，請重新整理後再試。',
    needApiKey: '請先設定此供應商的 API Key（僅 Groq 支援免費體驗額度）。',
    suggestedTitle: '推薦問題',
    suggestionsLoading: '正在依本頁內容產生推薦問題…',
    chatPlaceholder: '針對這個網頁或摘要繼續提問…',
    send: '送出',
    thinking: '思考中…',
    imageReadFailed: '圖片處理失敗，請換一張圖片再試。',
    imagePreviewTitle: '待傳送圖片'
  },
  zh_CN: {
    title: 'WebTalk AI',
    chatTab: '聊天',
    aiTab: 'AI',
    summarySectionTitle: '网页摘要',
    subtitle: '整理本页重点并支持追问对话',
    noContent: '点击下方按钮以浓缩并分析此网页重点。',
    summarize: '生成摘要',
    loading: '生成中…',
    retry: '重新生成',
    copy: '复制摘要',
    copied: '已复制摘要',
    copyFail: '复制失败，请重试',
    markdown: '导出 Markdown',
    clear: '清除记录',
    clearConfirm: '确定要清除当前的摘要与追问记录吗？',
    history: '历史记录',
    settings: 'AI 设置',
    close: '关闭 AI 面板',
    dismissError: '关闭错误提示',
    noText: '找不到可供摘要的网页文字内容。',
    pageFail: '无法读取当前网页内容，请刷新后再试。',
    needApiKey: '请先设置此供应商的 API Key（仅 Groq 支持免费体验额度）。',
    suggestedTitle: '推荐问题',
    suggestionsLoading: '正在根据本页内容生成推荐问题…',
    chatPlaceholder: '针对这个网页或摘要继续提问…',
    send: '发送',
    thinking: '思考中…',
    imageReadFailed: '图片处理失败，请换一张图片再试。',
    imagePreviewTitle: '待发送图片'
  },
  en: {
    title: 'WebTalk AI',
    chatTab: 'Chat',
    aiTab: 'AI',
    summarySectionTitle: 'Page summary',
    subtitle: 'Key points and follow-up Q&A',
    noContent: 'Click below to summarize and analyze this page.',
    summarize: 'Summarize',
    loading: 'Summarizing…',
    retry: 'Regenerate',
    copy: 'Copy summary',
    copied: 'Summary copied',
    copyFail: 'Copy failed',
    markdown: 'Export Markdown',
    clear: 'Clear',
    clearConfirm: 'Clear the current summary and follow-up conversation?',
    history: 'History',
    settings: 'AI settings',
    close: 'Close AI panel',
    dismissError: 'Dismiss error',
    noText: 'No readable text found on this page.',
    pageFail: 'Unable to read this page. Try reloading.',
    needApiKey: 'Please configure an API key for this provider (only Groq offers the free starter quota).',
    suggestedTitle: 'Suggested prompts',
    suggestionsLoading: 'Generating suggestions for this page…',
    chatPlaceholder: 'Ask a follow-up question about this page…',
    send: 'Send',
    thinking: 'Thinking…',
    imageReadFailed: 'Failed to process the image.',
    imagePreviewTitle: 'Attached images'
  }
}
