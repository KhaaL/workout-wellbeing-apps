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
- History lists one row per day. Tapping a row opens that day to edit: change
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

## Symptom start time

Long-press a symptom's score (or right-click it) to record that score and set
when the symptom started that day. The row then shows "from 14:30"; tap it to
change or remove the time. Rows without a time look as before. Marking the
symptom gone or removing it clears the time. The copied day and the symptom
history include it.

## Symptom history

Tap a symptom's name to list every day it was recorded, latest first, with
its score in color. Tap **Symptoms ›** for every symptom, archived ones
included. Tapping a day opens it on Today to edit.

## Lasting symptoms

A symptom recorded at 1 or worse in the 7 days before a day keeps its row on
that day: Gone, 1 to 5, with nothing chosen. The row shows no earlier score
or date. Tap the day's score. Gone ends it. A symptom added through + Other
leaves Today once it is gone.

## Data version

Version 3 data. Several check-ins on one day, saved before one check-in per
day, merge on load: later values win and notes join. Data saved by versions 1
and 2 is refused; on load it moves to the recovery copy
(`checkin.v1.unreadable`) and Today starts empty.
