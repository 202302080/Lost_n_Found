# UI conventions

- Use the Ionicons `chevron-back` icon for screen header back navigation. Keep an accessible back label and a comfortable touch target.

- Keep screen content clear of system status bars while scrolling, and place primary screen actions in a safe-area-aware fixed footer.
- On authentication screens, keep the primary button inside the form card above the secondary links, rather than in a separate fixed footer.
- Bundle built-in app artwork from `assets/img`; use remote storage URLs only for user-uploaded content.
- Bottom sheets with a visible drag handle must support dragging down to dismiss, without interfering with content scrolling.
- Keep focused text fields and primary form actions visible above the keyboard on Android and iOS. Use keyboard-aware scrolling for long forms and test text-entry dialogs and bottom sheets.

# Database changes

- When adding or changing a Supabase migration, update `supabase/schema.sql` for fresh installations and `supabase/drop_schema.sql` for all newly created app-owned objects. Preserve existing data and shared Supabase objects in the teardown's documented scope.
- Keep the schema validation checks current when relevant, but do not run the full schema validation after every database change. Run it when explicitly requested or when the change warrants it, and do not run destructive validation against a user's database. State any material validation limitations.

# Project notes

- Check `docs/agent-notes/` for relevant task notes, verification guidance, and handoffs before working on those areas. Keep future task notes and handoffs there; leave README files and applicable AGENTS.md instructions in their existing locations.
