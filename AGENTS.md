# UI conventions

- Use the Ionicons `chevron-back` icon for screen header back navigation. Keep an accessible back label and a comfortable touch target.

- Keep screen content clear of system status bars while scrolling, and place primary screen actions in a safe-area-aware fixed footer.
- On authentication screens, keep the primary button inside the form card above the secondary links, rather than in a separate fixed footer.
- Bundle built-in app artwork from `assets/img`; use remote storage URLs only for user-uploaded content.
- Bottom sheets with a visible drag handle must support dragging down to dismiss, without interfering with content scrolling.
- Keep focused text fields and primary form actions visible above the keyboard on Android and iOS. Use keyboard-aware scrolling for long forms and test text-entry dialogs and bottom sheets.
