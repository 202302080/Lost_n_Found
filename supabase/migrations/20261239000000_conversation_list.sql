begin;
-- Conversation inbox for the Messages tab. SECURITY INVOKER keeps every
-- existing row policy in force: participants only, hidden messages excluded,
-- suspended accounts and missing MFA see nothing.
create function public.list_my_conversations(p_limit integer default 30, p_offset integer default 0)
returns table (
  claim_id uuid,
  claim_status text,
  post_id uuid,
  post_item text,
  post_type text,
  is_poster boolean,
  other_id uuid,
  other_first_name text,
  other_last_name text,
  other_avatar_path text,
  last_message_body text,
  last_message_sender_id uuid,
  last_message_at timestamptz,
  unread_count integer,
  activity_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.status, c.post_id, p.item, p.type,
    c.poster_id = (select auth.uid()),
    o.id, o.first_name, o.last_name, o.avatar_path,
    m.body, m.sender_id, m.created_at,
    coalesce(u.unread, 0)::integer,
    coalesce(m.created_at, c.updated_at)
  from public.post_claims c
  left join public.posts p on p.id = c.post_id
  left join public.profiles o on o.id = case when c.poster_id = (select auth.uid()) then c.requester_id else c.poster_id end
  left join lateral (
    select cm.body, cm.sender_id, cm.created_at
    from public.claim_messages cm
    where cm.claim_id = c.id
    order by cm.created_at desc, cm.id desc
    limit 1
  ) m on true
  left join lateral (
    select count(*) as unread
    from public.notifications n
    where n.recipient_id = (select auth.uid()) and n.claim_id = c.id
      and n.kind = 'message_received' and n.read_at is null
  ) u on true
  where (select auth.uid()) in (c.poster_id, c.requester_id)
    and (c.status = 'accepted' or m.created_at is not null)
  order by coalesce(m.created_at, c.updated_at) desc, c.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.list_my_conversations(integer, integer) from public, anon;
grant execute on function public.list_my_conversations(integer, integer) to authenticated;
create index notifications_unread_claim_idx on public.notifications(recipient_id, claim_id)
  where read_at is null and kind = 'message_received';
commit;
