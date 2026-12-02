# Legacy single-file implementation reference

## Source availability

The original single-file application was inspected before the Phase 1 React shell was created. Its source was not copied before `index.html` was replaced, and the original file is no longer present in this workspace. This note preserves observations from that inspection; it is not a replacement for the original source code. The documented schema can be used for compatibility work, while undocumented behavior remains explicitly unverified.

## IndexedDB schema observed

- Database: `todo-db`, version 1.
- Object store `tasks`: key path `id`.
- Object store `lists`: key path `id`.
- Object store `kv`: no key path; values are written with explicit keys.
- Task fields used by the app: `id`, `title`, `list`, `done`, `pri`, `created`, `due`, `remind`, `rep`, and `doneAt`.
- Recurrence values observed in the original UI use `rep: { n, u, days }`; `n` is the interval, `u` is `minute`, `hour`, `day`, `week`, or `month`, and optional `days` contains JavaScript weekday numbers (`0` Sunday through `6` Saturday). Unknown values must still be treated as opaque.
- Settings are stored in `kv` under `settings`; observed fields are `theme`, `sound`, `vol`, `snooze`, and `customName`.
- Current list is stored under `cur`.
- Custom alarm audio is stored under `customSound` as a `Blob`.

These details came from the inspected application code and should be checked against actual browser databases before any migration or destructive schema operation.

## Existing behavior observed

- Multiple task lists, including a default inbox list.
- Task creation, editing, deletion, completion, priority, movement, due dates, reminders, recurrence, and clearing completed tasks.
- A two-column task action sheet and collapsible completed task section.
- Automatic and manual light/dark themes.
- Web Audio alarm tones, custom audio upload, volume control, snooze, and browser notifications when permitted.
- Responsive card layout, long press and context menu actions, and local IndexedDB persistence.

Notes, task-note relationships, and natural-language date recognition were not present in the inspected implementation.

The original recurrence scheduler advances the same task record rather than creating a second task. Minute/hour rules advance by fixed millisecond intervals; weekly rules with weekdays scan forward by calendar day; month rules use JavaScript `Date.setMonth`; day and week rules advance by calendar days. Month-end rollover therefore follows `Date.setMonth` behavior (for example, a date near the end of a long month can roll into the following month). This behavior was observed in the original source inspection; no interpretation should be applied to unrecognized `rep` values.
