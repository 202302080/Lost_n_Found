// Interpret entered dates and times in the device's local time zone.
export function postDateBound(dateText, timeText, end = false) {
  const dateValue = dateText.trim()
  const timeValue = timeText.trim()
  if (!dateValue && !timeValue) return null
  if (!dateValue) throw new Error('Enter a date for each time.')
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue)
  if (!dateParts) throw new Error('Use YYYY-MM-DD for dates.')
  const timeParts = timeValue && /^(\d{2}):(\d{2})$/.exec(timeValue)
  if (timeValue && !timeParts) throw new Error('Use 24-hour HH:MM for times.')
  const [, y, m, d] = dateParts.map(Number)
  const hours = timeParts ? Number(timeParts[1]) : 0
  const minutes = timeParts ? Number(timeParts[2]) : 0
  if (hours > 23 || minutes > 59) throw new Error('Enter a valid time in 24-hour format.')
  const result = new Date(y, m - 1, d, hours, minutes)
  if (result.getFullYear() !== y || result.getMonth() !== m - 1 || result.getDate() !== d || result.getHours() !== hours || result.getMinutes() !== minutes) throw new Error('Enter a valid date and time.')
  if (end) timeParts ? result.setMinutes(result.getMinutes() + 1) : result.setDate(result.getDate() + 1)
  return result.toISOString()
}
