import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/errors'
import { useUser } from './useUser'

// The database is the only source of administrator access. This hook only
// decides whether to show the entry point; every admin RPC checks again.
export function useIsAdmin() {
  const { user } = useUser()
  const [isAdmin, setIsAdmin] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const revision = useRef(0)

  const refresh = useCallback(async () => {
    if (!user?.id) {
      revision.current += 1
      setIsAdmin(false); setLoading(false); setError('')
      return
    }
    const current = ++revision.current
    setLoading(true); setError('')
    try {
      const { data, error: err } = await supabase.rpc('get_my_admin_status')
      if (err) throw err
      if (current === revision.current) setIsAdmin(data === true)
    } catch (e) {
      if (current === revision.current) {
        setIsAdmin(false)
        setError(errorMessage(e, 'Could not check administrator access.'))
      }
    } finally {
      if (current === revision.current) setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    refresh()
    return () => { revision.current += 1 }
  }, [refresh])

  return { isAdmin, loading, error, refresh }
}
