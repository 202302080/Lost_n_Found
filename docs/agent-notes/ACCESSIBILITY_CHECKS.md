# Accessibility device checks

The source review cannot replace tests with Android TalkBack and iOS VoiceOver. Run these checks on a development or production build, including a small phone, before treating the app as verified.

1. On Android, enable TalkBack and increase display font size. On iOS, enable VoiceOver and use a large accessibility text size. Navigate using only the screen reader and gestures.
2. Check authentication: field names, password visibility, terms checkbox and link, validation messages, keyboard focus, and access to the primary button while scrolling.
3. Check the five navigation tabs, the members' floating Create button above the tab bar (it must not cover the last list row), selected state, the Messages and Alerts unread badges, truncated labels at large text sizes, touch targets, and Android gesture or three-button navigation. Verify labels and controls remain readable at large text sizes.
4. Create and edit a post: check all required fields, photo source selection, location picker, validation feedback, photo preview and removal, and the fixed footer above system navigation and the keyboard.
5. Browse a post, open photos and the reported location, send a request, and check that bottom sheets can be dismissed with both the back control and the drag handle.
6. Open requests and conversations with two accounts. Verify message order, sender, timestamp, report and block controls, live updates, retry feedback, and access to the message composer.
7. Check that dialogs remain readable and scrollable with large text and an open keyboard, focus stays in the dialog, and dismissing returns focus sensibly.
8. Check contrast, status-bar icon visibility, screen rotation and tablet layouts. Record device, OS version, text size, assistive technology, steps, and result for each issue.
