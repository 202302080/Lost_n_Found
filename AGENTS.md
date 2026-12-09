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

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, use the graph before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. For a precise structural lookup, run a terse `file:line` command — `graphify def NAME`, `graphify callers NAME` / `graphify callees NAME` (add `--depth 3` for callers of callers), `graphify chain FROM TO`, `graphify importers FILE`, `graphify tests NAME`, or `graphify outline FILE`; `callers` already cross-checks with rg, so do not grep again to confirm. Use `graphify query "<question>"` for a broad question about how a feature spans files. Read raw files only for the lines these commands point to. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
