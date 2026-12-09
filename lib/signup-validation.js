import { passwordError } from './password-validation'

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
  const passwordProblem = passwordError(password)
  if (passwordProblem) throw new Error(passwordProblem)
  if (password !== confirmPassword) throw new Error('Passwords do not match.')
  return { firstName: first, lastName: last, email: normalizedEmail }
}
