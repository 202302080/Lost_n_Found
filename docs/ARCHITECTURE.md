# System architecture

Found IT! is an Expo (React Native) client that talks directly to Supabase. There is no custom API server: database row-level security (RLS), `security definer` RPCs and Storage policies are the authorization layer, and the only server-side code is one Edge Function for phone push.

Diagrams use Mermaid and render on GitHub and in most Markdown previews.

## System overview

```mermaid
flowchart LR
    subgraph Client["Expo app (Android · iOS · Web)"]
        UI["Screens<br/>app/(auth) · app/(dashboard)"]
        CTX["Contexts<br/>User · AccountStatus · AdminStatus<br/>Notifications · PostActions"]
        LIB["lib/<br/>supabase · data · listCache<br/>pushNotifications · handoverCodeStorage"]
        UI --> CTX --> LIB
        UI --> LIB
    end

    subgraph Supabase["Supabase project"]
        AUTH["Auth<br/>email codes · TOTP MFA<br/>Before User Created hook<br/>(@cvsu.edu.ph only)"]
        subgraph DB["PostgreSQL"]
            PUB["public schema<br/>profiles · posts · post_claims<br/>claim_messages · notifications<br/>reports · blocks · push_devices"]
            RPC["RPCs (security definer)<br/>requests · handovers · messages<br/>reports · admin_*"]
            PRIV["private schema<br/>admin_users · moderation_*<br/>handover_codes · rate events<br/>contacts · audit log · bug reports"]
            RPC --> PUB
            RPC --> PRIV
        end
        RT["Realtime<br/>claim_messages · post_claims<br/>notifications"]
        ST["Storage (private buckets)<br/>avatars · post-images · handover-proofs"]
        HOOK["Database webhook<br/>INSERT on notifications"]
        FN["Edge Function<br/>send-notification"]
        PUB --> RT
        PUB --> HOOK --> FN
        FN --> PUB
    end

    EXPO["Expo Push service"]
    FCM["FCM / APNs"]
    OSM["OpenStreetMap tiles"]

    LIB -- "auth (session in AsyncStorage)" --> AUTH
    LIB -- "PostgREST reads + RPC writes" --> DB
    LIB -- "signed URLs / uploads" --> ST
    RT -- "postgres_changes subscriptions" --> LIB
    FN --> EXPO --> FCM --> Client
    UI -- "map WebView (Leaflet)" --> OSM
```

Key points:

- **Authorization lives in the database.** Every table has RLS; state changes (requests, handovers, moderation) go through RPCs that re-check identity, role, blocks, restrictions and rate limits. Clients have no grants on the `private` schema.
- **Only the publishable key ships in the app.** `lib/supabase.js` refuses `sb_secret_` keys. The service-role key exists only inside the Edge Function.
- **Admin role** is `private.admin_users`, checked by `private.is_admin()` in every `admin_*` RPC. The app's `get_my_admin_status()` only decides which UI to show.
- **MFA** is enforced at AAL2 by database and Storage policies for users who enrolled a factor.

## Client structure

```mermaid
flowchart TD
    ROOT["app/_layout.jsx<br/>fonts · KeyboardProvider · SafeArea<br/>Toast · UserProvider · MFA challenge · offline banner"]
    ROOT --> AUTHG["(auth)<br/>welcome · login · register<br/>verify · reset-password"]
    ROOT --> DASH["(dashboard)/_layout.jsx<br/>redirect to login if signed out<br/>onboarding / suspended redirects"]
    DASH --> PROV["AccountStatus → Notifications →<br/>PostActions → AdminStatus → Walkthrough"]
    PROV --> TABS["(tabs) · DashboardTabs<br/>role-aware five tabs<br/>+ member Create button"]
    TABS --> MEM["Member: Home · Requests · Messages<br/>Alerts · Profile · floating Create"]
    TABS --> ADM["Admin: Overview · Moderation · Actions<br/>Alerts · Admin"]
    PROV --> STACK["Stack screens<br/>post/[id] · request/[id] · conversation/[id]<br/>respond · edit · settings · my-* · admin/*"]
```

| Layer | Location | Role |
|---|---|---|
| Routes | `app/` | expo-router file routes; `(auth)` and `(dashboard)` groups |
| Shared UI | `components/`, `components/admin/` | Design tokens (`AppUI.jsx`), forms, sheets, maps, admin directories |
| State | `contexts/`, `hooks/` | Session/profile, role, restriction status, unread count, post actions |
| Messages | `(tabs)/messages.jsx`, `conversation/[id]` | Conversation inbox from `list_my_conversations` (accepted requests plus closed ones with messages); unread counts come from unread `message_received` notifications, which opening a conversation marks read |
| Data | `lib/` | Supabase client, post/image helpers, session list cache, push registration, platform-specific (`.native`/`.web`) modules |

## Request and handover flow

```mermaid
sequenceDiagram
    actor R as Requester
    participant App as Expo app
    participant DB as Supabase DB (RPCs)
    participant RT as Realtime
    actor P as Poster

    R->>App: Respond to post
    App->>DB: create_post_claim_with_contact
    DB-->>DB: insert notification for poster
    P->>App: Accept
    App->>DB: transition_post_claim_with_note(accept, optional message)
    Note over R,P: Private chat via send_claim_message<br/>(rate limited, word filter, block checks)<br/>Contact details via get_accepted_request_contact
    Note over R,P: Proof of meetup: the owner (who lost the item)<br/>takes 1–3 photos at the meetup
    App->>DB: upload meetup photos (handover-proofs bucket, owner only)
    App->>DB: generate_handover_code + photo paths (owner)
    DB-->>App: QR token + 6-digit code (stored hashed, 10 min)
    App->>DB: verify_handover_code (finder scans/enters)
    DB-->>DB: lock photos, post messages,<br/>request completed, post → returned
    DB-->>RT: post_claims UPDATE
    RT-->>App: both screens update
```

## Notifications and push

```mermaid
sequenceDiagram
    participant DB as notifications table
    participant WH as DB webhook
    participant FN as send-notification
    participant EX as Expo Push
    participant D as Device
    participant App as App (inbox/badge)

    DB->>App: Realtime INSERT/UPDATE (id, recipient_id, read_at)
    DB->>WH: INSERT
    WH->>FN: POST + x-push-secret
    FN->>DB: claim row (push_status pending → processing)
    FN->>DB: read push_devices for recipient
    FN->>EX: generic title, no sensitive content
    EX->>D: FCM / APNs
    FN->>DB: push_status sent / failed
    D->>App: tap opens in-app inbox
```

The inbox also polls the unread count every 30 seconds as a fallback. Push has no retries or receipt processing yet (see `docs/agent-notes/NOTIFICATIONS.md`).

## Caching

Home, request lists and the admin overview/queue use an in-memory cache scoped to the signed-in account (`lib/listCache.js`). Before reusing it, the app calls `get_list_cache_revision` / `get_admin_cache_revision`, whose counters increment on relevant writes. Signed image URLs are renewed after 45 minutes. Nothing is persisted across restarts. See `docs/agent-notes/LIST_CACHE.md`.

## Database lifecycle and testing

```mermaid
flowchart LR
    MIG["supabase/migrations/*.sql<br/>(ordered)"] -->|mirrored as BEGIN/END blocks| SCHEMA["supabase/schema.sql<br/>fresh install"]
    SCHEMA <-->|teardown / rebuild| DROP["supabase/drop_schema.sql"]
    SEED["seeds/demo.sql<br/>(dev only)"] -.-> SCHEMA
    SCHEMA --> VAL["scripts/*.cjs<br/>PGlite in-memory + Auth/Storage stubs"]
    MIG --> VAL
```

`npm run validate:schema` and the `npm run test:*` scripts run against isolated in-memory Postgres; they never connect to a Supabase project and do not cover hosted Auth, Storage, Realtime or push delivery.

## Related notes

- `supabase/README.md`: setup, migrations and per-feature behavior
- `docs/agent-notes/`: admin moderation, safety, notifications, cache, onboarding, EAS builds
