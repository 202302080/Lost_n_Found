import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { useUser } from '../hooks/useUser'

const AdminStatusContext = createContext(null)

// Keep the last confirmed answer per account for this app session. A remount
// or a temporary network failure should not silently demote an administrator
// back to the member views; every administrative RPC still checks the role.
const lastKnown = new Map()

export function AdminStatusProvider({ children }) {
  const { user } = useUser()
  const userId = user?.id || null
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const revision = useRef(0)

  const refresh = useCallback(async () => {
    if (!userId) {
      revision.current += 1
      setIsAdmin(false); setLoading(false); setReady(true); setError('')
      return
    }
    const current = ++revision.current
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('get_my_admin_status')
      if (err) throw err
      if (current !== revision.current) return
      const value = data === true
      setIsAdmin(value)
      lastKnown.set(userId, value)
    } catch (e) {
      if (current !== revision.current) return
      const known = lastKnown.get(userId)
      if (known !== undefined) setIsAdmin(known)
      setError(errorMessage(e, 'Could not check administrator access.'))
    } finally {
      if (current === revision.current) { setLoading(false); setReady(true) }
    }
  }, [userId])

  useEffect(() => {
    const known = userId ? lastKnown.get(userId) : undefined
    setIsAdmin(known ?? false)
    setLoading(known === undefined)
    setReady(known !== undefined)
    setError('')
    refresh()
    return () => { revision.current += 1 }
  }, [userId, refresh])

  return <AdminStatusContext.Provider value={{ isAdmin, loading, ready, error, refresh }}>{children}</AdminStatusContext.Provider>
}

export function useIsAdmin() {
  const context = useContext(AdminStatusContext)
  if (!context) throw new Error('useIsAdmin must be used within an AdminStatusProvider')
  return context
}
