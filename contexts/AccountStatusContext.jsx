import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useUser } from '../hooks/useUser'
import { supabase } from '../lib/supabase'

const AccountStatusContext = createContext(null)

// Keep the last confirmed status per account for this app session. A temporary
// network failure must not unlock a suspended account or lock a regular one out;
// every database read and write still enforces the restriction server-side.
const lastKnown = new Map()

export function AccountStatusProvider({ children }) {
  const { user } = useUser()
  const userId = user?.id || null
  const [level, setLevel] = useState('none')
  const [endsAt, setEndsAt] = useState(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const revision = useRef(0)

  const refresh = useCallback(async () => {
    if (!userId) {
      revision.current += 1
      setLevel('none'); setEndsAt(null); setReady(true); setError('')
      return
    }
    const current = ++revision.current
    try {
      const { data, error: err } = await supabase.rpc('get_my_account_status')
      if (err) throw err
      if (current !== revision.current) return
      const row = Array.isArray(data) ? data[0] : data
      const next = row?.restriction_level && row.restriction_level !== 'none'
        ? { restriction_level: row.restriction_level, ends_at: row.ends_at || null }
        : { restriction_level: 'none', ends_at: null }
      setLevel(next.restriction_level); setEndsAt(next.ends_at)
      lastKnown.set(userId, next)
    } catch {
      if (current !== revision.current) return
      const known = lastKnown.get(userId)
      if (known) { setLevel(known.restriction_level); setEndsAt(known.ends_at) }
      setError('Could not check your account status.')
    } finally {
      if (current === revision.current) setReady(true)
    }
  }, [userId])

  useEffect(() => {
    const known = userId ? lastKnown.get(userId) : null
    setLevel(known?.restriction_level || 'none')
    setEndsAt(known?.ends_at || null)
    setReady(false)
    setError('')
    if (!userId) { setReady(true); return }
    refresh()
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh() }, 60000)
    const subscription = AppState.addEventListener('change', value => { if (value === 'active') refresh() })
    return () => {
      revision.current += 1
      clearInterval(timer)
      subscription.remove()
    }
  }, [userId, refresh])

  return <AccountStatusContext.Provider value={{
    level, endsAt, suspended: level === 'suspended', limited: level === 'limited',
    ready, error, refresh,
  }}>{children}</AccountStatusContext.Provider>
}

export function useAccountStatus() {
  const context = useContext(AccountStatusContext)
  if (!context) throw new Error('useAccountStatus must be used within an AccountStatusProvider')
  return context
}
