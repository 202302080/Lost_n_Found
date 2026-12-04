begin;

alter table public.chat_reports add column category text not null default 'unspecified'
  check (category in ('unspecified', 'fraud', 'harassment', 'inappropriate', 'spam', 'other'));
alter table public.chat_reports add column review_status text not null default 'submitted'
  check (review_status in ('submitted', 'in_review', 'resolved'));

-- Reserved for a future trusted moderation service. No app client can write replies.
create table private.chat_report_replies (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.chat_reports(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  message text not null check (char_length(trim(message)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index chat_report_replies_report_time on private.chat_report_replies(report_id, created_at desc, id desc);
revoke all on private.chat_report_replies from public, anon, authenticated;

-- Reuse the existing participant and self-report checks, then classify atomically.
create function public.report_claim_content_categorized(p_claim_id uuid, p_message_id uuid, p_reason text, p_category text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare report_id uuid;
begin
  if p_category is null or p_category not in ('fraud', 'harassment', 'inappropriate', 'spam', 'other') then raise exception 'Choose a report category.'; end if;
  report_id := public.report_claim_content(p_claim_id, p_message_id, p_reason);
  update public.chat_reports set category = p_category where id = report_id;
  return report_id;
end; $$;

-- Reporters may view only their own reports and any eventual trusted reply.
create function public.list_my_chat_reports(p_offset integer default 0)
returns table(id uuid, content_kind text, category text, reason text, review_status text, created_at timestamptz, reply text, replied_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query select r.id, r.content_kind, r.category, r.reason, r.review_status, r.created_at, response.message, response.created_at
    from public.chat_reports r
    left join lateral (select x.message, x.created_at from private.chat_report_replies x where x.report_id = r.id order by x.created_at desc, x.id desc limit 1) response on true
    where r.reporter_id = auth.uid()
    order by r.created_at desc, r.id desc limit 30 offset p_offset;
end; $$;

revoke all on function public.report_claim_content_categorized(uuid,uuid,text,text), public.list_my_chat_reports(integer) from public, anon, authenticated;
grant execute on function public.report_claim_content_categorized(uuid,uuid,text,text), public.list_my_chat_reports(integer) to authenticated;
commit;
