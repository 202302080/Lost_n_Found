export const REPORT_CATEGORIES = [
  { value: 'fraud', label: 'Fraud or scam' },
  { value: 'harassment', label: 'Harassment or threats' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'spam', label: 'Spam' },
  { value: 'other', label: 'Other' },
]
export const reportCategoryLabel = value => REPORT_CATEGORIES.find(category => category.value === value)?.label || 'Not specified'
