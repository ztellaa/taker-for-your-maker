# Outlook calendar import (specified, not built)

**Export (VBA macro):**
- Range: 7 days back to 14 days forward, recurrences included.
- Columns: `entry_id, recurring, last_modified, start, end, subject, location, categories, attendee_emails`. No bodies.
- Resolve Exchange attendees to SMTP addresses (PR_SMTP_ADDRESS, `0x39FE001E`).
- Write to `imports\outlook\calendar_export.csv` inside the CRM folder, creating the subfolder if it's missing. The CRM folder's path is one setting at the top of the macro.
- Run from a ribbon button, and optionally on Outlook startup.
- Flag any RBC IT restrictions on macros you can see. Jon will confirm them with RBC.

**Categories (private, unlike subjects):** `SCWM-Call`, `SCWM-Coffee`, `SCWM-Discovery`, `SCWM-Presentation`, `SCWM-Execution`, `SCWM-Review`, `SCWM-COI`, `SCWM-Community`, `SCWM-Block` (focus blocks; ignored).

**Import:**
- **The household index is email.** Attendee emails are matched against every person's email on Household cards. Unmatched meetings go to a review list.
- Each matched event creates or updates a **Meeting card**. The type comes from the category. Uncategorized meetings with a match go to a review list.
- **A future meeting** takes the household off the ladder until it happens.
- **A past meeting** asks "was it held?" as in 1.5. The Note counts the success, not the meeting.
- Only matched meetings are added to the CRM. The rest of the calendar isn't stored.
- An event that disappears from a later export before its date is marked cancelled, and the household goes back on the ladder.
- **No duplicates.** For each event, in this order:
  1. A single meeting matches on `entry_id`. If its time changed, the existing card moves.
  2. A recurring meeting matches on `entry_id + start`.
  3. Otherwise, a hand-made meeting for the same household on the same day is linked to the event and takes its time. If there are two or more, Jon picks.
  4. Otherwise, a new Meeting card is made.
- Re-importing the same file changes nothing.
