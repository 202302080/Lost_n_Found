export const PASSWORD_GUIDANCE = 'Use at least 8 characters, including an uppercase letter, a lowercase letter, a number, and a symbol.'
// Supabase Auth accepts these ASCII symbols for its built-in password policy.
const PASSWORD_SYMBOLS = `!@#$%^&*()_+-=[]{};'\\:"|<>?,./\`~`

export function passwordRequirements(password) {
  return [
    { id: 'length', label: 'At least 8 characters', met: Array.from(password).length >= 8 },
    { id: 'lowercase', label: 'A lowercase letter', met: /[a-z]/.test(password) },
    { id: 'uppercase', label: 'An uppercase letter', met: /[A-Z]/.test(password) },
    { id: 'number', label: 'A number', met: /[0-9]/.test(password) },
    { id: 'symbol', label: 'A symbol', met: Array.from(password).some(char => PASSWORD_SYMBOLS.includes(char)) },
  ]
}

export function passwordError(password) {
  return passwordRequirements(password).every(requirement => requirement.met) ? null : PASSWORD_GUIDANCE
}
