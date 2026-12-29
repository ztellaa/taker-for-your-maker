# Outlook calendar import

**Export:** `outlook-export.bas`, a macro Jon runs in Outlook. It writes `outlook_calendar.json` (UTF-8) with 7 days back to 14 days forward, recurrences expanded. No bodies. The folder and the days are constants at the top. The first macro's file (a plain list, no entry IDs, ANSI) is still accepted.

**Import:** the Outlook button in the toolbar, `js/outlook.js`. A window shows what would change. Nothing changes until Import is pressed, and Ctrl+Z undoes it.

- **Matching.** By any attendee's email against every person on Household cards. Failing that, by a first name and surname in the title, marked "please check". Addresses at the firm's own domains (Settings) are never matched.
- **Left out.** All-day and 12-hour events, `SCWM-Block`, and events with only colleagues. Events with outsiders who aren't on a card are listed, and can be put on a household by hand. What isn't ticked isn't stored.
- **The same meeting twice on the calendar** (same household, overlapping) is added once. When the times differ, Jon picks.
- **Name and type.** The meeting is named after the subject. The type comes from a category (`SCWM-Call`, `-Coffee`, `-Discovery`, `-Presentation`, `-Execution`, `-Review`, `-COI`, `-Community`), else it is guessed and can be changed.
- **No duplicates.** Each event is looked up in this order: its entry ID (with the start, when recurring) or its title and start; the same title whose old time has left the calendar; another Outlook meeting that day whose event has gone; the closest hand-made meeting for that household that day, which gets linked; otherwise a new card.
- **Changes in the CRM stay** unless the time changes in Outlook. A held meeting is never touched.
- **Gone or cancelled** in Outlook, within the days the file covers: offered as cancelled, and a prospect goes back on the call list.
- Importing the same file again changes nothing. An older file than the last one gets a warning.
- A past meeting asks "Was it held?" in the Tasks view. The Note counts the success, not the meeting.
