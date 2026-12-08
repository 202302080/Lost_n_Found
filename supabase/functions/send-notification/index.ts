import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Database webhook only. Never deploy without PUSH_WEBHOOK_SECRET configured.
Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const secret = Deno.env.get('PUSH_WEBHOOK_SECRET')
  if (!secret || request.headers.get('x-push-secret') !== secret) return new Response('Unauthorized', { status: 401 })
  let payload
  try { payload = await request.json() } catch { return new Response('Invalid body', { status: 400 }) }
  const id = payload?.record?.id
  if (payload?.type !== 'INSERT' || payload?.schema !== 'public' || payload?.table !== 'notifications' || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return new Response('Invalid event', { status: 400 })
  const url = Deno.env.get('SUPABASE_URL'); const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return new Response('Server configuration missing', { status: 500 })
  const db = createClient(url, key, { auth: { persistSession: false } })
  // Atomically claim an event so duplicate webhook deliveries cannot send twice.
  const { data: notification, error: claimError } = await db.from('notifications').update({ push_status: 'processing' }).eq('id', id).eq('push_status', 'pending').select('id,recipient_id,claim_id,kind,read_at').maybeSingle()
  if (claimError) return new Response('Could not claim event', { status: 500 })
  if (!notification) return new Response('Already handled', { status: 200 })
  const finish = async (status: 'sent' | 'failed') => { await db.from('notifications').update({ push_status: status }).eq('id', id).eq('push_status', 'processing') }
  try {
    if (notification.read_at) { await finish('sent'); return new Response('Already read') }
    const { data: devices, error: deviceError } = await db.from('push_devices').select('token').eq('user_id', notification.recipient_id)
    if (deviceError) throw deviceError
    const titles: Record<string, string> = {
      message_received: 'New private message',
      account_warned: 'Account warning',
      account_restricted: 'Account access changed',
      account_restriction_lifted: 'Account access restored',
      content_hidden: 'Content update',
      content_restored: 'Content update',
      report_reply: 'Report update',
      report_status_changed: 'Report update',
      moderation_case_created: 'Moderation update',
    }
    const title = titles[notification.kind] || 'Request update'
    // No names, message text, item descriptions, or other sensitive content on lock screens.
    const messages = (devices || []).map(device => ({ to: device.token, title, body: 'Open Found IT! to see the update.', sound: 'default', channelId: 'updates', data: { notificationId: notification.id } }))
    for (let start = 0; start < messages.length; start += 100) {
      const response = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(messages.slice(start, start + 100)) })
      if (!response.ok) throw new Error('Expo push request failed')
      const result = await response.json()
      if (!Array.isArray(result.data)) throw new Error('Invalid Expo response')
      const chunk = messages.slice(start, start + 100)
      for (let i = 0; i < result.data.length; i++) {
        const ticket = result.data[i]
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') await db.from('push_devices').delete().eq('token', chunk[i].to).eq('user_id', notification.recipient_id)
      }
      if (result.data.some((ticket: { status?: string }) => ticket.status !== 'ok')) throw new Error('Expo rejected a notification')
    }
    await finish('sent'); return new Response('Accepted')
  } catch {
    await finish('failed'); return new Response('Push delivery failed', { status: 502 })
  }
})
