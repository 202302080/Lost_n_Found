export function normalizeCvsuEmail(value) {
  const email = value.trim().toLowerCase()
  if (!/^[^@\s]+@cvsu\.edu\.ph$/.test(email)) {
    throw new Error('Enter a valid @cvsu.edu.ph email address.')
  }
  return email
}

export function validateSignup({ firstName, lastName, email, password, confirmPassword }) {
  const first = firstName.trim()
  const last = lastName.trim()
  if (!first || !last || !email.trim() || !password || !confirmPassword) {
    throw new Error('Please fill in all fields.')
  }
  if (first.length > 80 || last.length > 80) throw new Error('Names must be 80 characters or fewer.')
  const normalizedEmail = normalizeCvsuEmail(email)
  if (password.length < 8) throw new Error('Use a password of at least 8 characters.')
  if (password !== confirmPassword) throw new Error('Passwords do not match.')
  return { firstName: first, lastName: last, email: normalizedEmail }
}
