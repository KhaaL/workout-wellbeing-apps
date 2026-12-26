# Check-in: intended use

Today holds everything. Every tap saves.

## What Today records

| Item | Values | Good end |
|---|---|---|
| Sleep hours | <4, 4-5, 5-6, 6-7, >7 | more |
| Sleep quality | 1 to 5 | 5 |
| Mood | 1 to 5 | 5 |
| Soreness | 1 to 5 | 1 |
| Fatigue | 1 to 5 | 1 |
| Each symptom | 1 to 5, or Gone once ongoing | 1 |

Scores are colored from the best end to the worst: blue, teal, amber, orange,
rose. Soreness 5 is rose and Sleep quality 5 is blue. The number stays on
every button.

## Once

1. Settings › Tracked items: rename, hide or archive any item.
2. Add symptom: one per thing you want to follow. Symptoms added here stay on
   Today across days.
3. Settings › Check-in timing: the day change time.

## Each check-in

| Task | Taps |
|---|---|
| One scale (sleep, mood, soreness, fatigue) | 1 each |
| A symptom at 1 | 1 |
| A symptom at 2 to 5 | 2 |
| Update an ongoing symptom | 1 |
| A symptom not on Today (+ Other, name, Enter) | 2 plus typing |
| Add a note | 2 plus typing |

- A symptom chip records 1 and opens the symptom's row of scores. Try any
  score; only × removes the symptom.
- Tapping the chosen scale score again clears it.
- Undo: in the toast after each tap.

## One check-in per day

Each day holds one check-in. Every tap edits the check-in of the day on
screen, so taps in the morning and the evening land in the same place.

- ‹ and › step between days. › stops at today.
- **Back to today** appears on an earlier day.
- A day in an item's calendar on History opens that day to edit: change
  scores, add symptoms or edit the note.
- Clearing a day's last value removes its check-in.

## Copy a day's state

**Copy today's state** (or **Copy this day's state** on an earlier day)
copies plain text: the date, every item recorded that day, the day's symptoms
by score and the note. Items not recorded that day are left out.

```
2026-01-20
Sleep hours: 6-7 h
Sleep quality: 4/5 Good
Mood: 3/5 Okay
Soreness: 2/5 Mild
Fatigue: 5/5 Severe
Symptoms: Headache 3/5
Note: Slept 5 hours
```

## Scores through the day

A symptom can change during a day, so each day keeps its scores in time order.
Sleep, mood, soreness and fatigue stay one score per day.

- Today: a tap records a score at the current time. A second tap within 10
  minutes corrects it; the same score again adds nothing.
- Earlier days: a tap changes the latest score.
- The chosen button is the latest score. It decides Gone and whether the
  symptom carries into the next day.
- A row with a score has a time button: "08:10 · Edit time" for one score,
  "Set time" when that score has no time, and "08:10 · 3 scores" for more than
  one. Tap it to change the day's times and scores.
- Long-press a score (or right-click it) to pick its time. If the latest score
  already has that value, its time moves; otherwise a score is added at that
  time. Nothing is saved until **Save time**.
- Long-press a symptom's name for the day's scores in time order. Change a
  time or a score in place, × deletes one, **Add score** takes a time and a
  score. Tapping the name still opens the history across days.
- History, symptom history, colors and the copied text use the day's worst
  score. The copied text lists the sequence:
  `Headache peak 4/5: 08:10 2, 14:30 4, 20:00 gone`.

## Symptom history

Tap a symptom's name to list every day it was recorded, latest first, with
its score in color. Tap **Symptoms ›** for every symptom, archived ones
included. Tapping a day opens it on Today to edit.

## Trends

History shows **Last 4 weeks** and no list of days in text: one row per
item with any record, one cell per day, today on the right. An item recorded
only before the 4 weeks keeps a blank row, so its calendar stays one tap
away. Archived items stay out of the grid until **Show archived items** is
checked; the box shows only when an archived item has records, starts
unchecked on every visit, and archived names show in italics. Cells use the score colors,
the worst score of the day for a symptom. A ring marks a day marked gone and
a plain cell a day with no record. A gray **Workouts** row on top marks days
with a Liftlog workout or a Bike Cardio ride saved on this device. Numbers
under the grid are the dates of Mondays.

Tap an item's row for its calendar: one month per block, latest first,
Monday first. Each day prints its score. Each month says how many days were
recorded and, for a symptom, the days with it and its worst score; for a
scale, its average; for Sleep hours, the option recorded most often. **Show
earlier months** adds 3 more while older records exist. Tapping a day opens
it on Today to edit.

The grid compares items across a few weeks. The calendar follows one item
over months and lines weekdays up in columns.

## Workouts nearby

The symptom history and the day's score list show Liftlog workouts and Bike
Cardio rides saved on this device, on that day and the day before, as plain
times: "Zone 2 ride 07:30", "Lift workout 18:10 yesterday" ("the day before" on
earlier days). Check-in only reads them and claims no link to a symptom.

Liftlog reads Check-in the same way: on a day with no check-in, the sheet of
a workout finished that day shows "No check-in today. Open Check-in", linking
here.

## Lasting symptoms

A symptom recorded at 1 or worse in the 7 days before a day keeps its row on
that day: Gone, 1 to 5, with nothing chosen. The row shows no earlier score
or date. Tap the day's score. Gone ends it. A symptom added through + Other
leaves Today once it is gone.

## Data version

Version 4 data: symptoms keep `readings` per day,
`[{time:'HH:MM' or null, value}]`, and `values` mirrors the latest reading.
Version 3 data loads: each symptom value becomes one reading, timed by its
start time if it had one. Several check-ins on one day merge on load: later
values win and notes join. Data saved by versions 1 and 2 is refused; on load
it moves to the recovery copy (`checkin.v1.unreadable`) and Today starts
empty.
