# Trackers

Keep related measurements in one Pi Roam thing. Create separate trackers for different audiences. No external service, outbound requests or automatic reminders.

## Start

Use Node 26.15.1 or later in the 26 series. Run `npm install --ignore-scripts`, `npm run check`, `npm test` and `CHROMIUM_BIN=/path/to/chrome npm run test:page` here. Run `pi-roam plugin install .` and review the change in Pi Roam. In a private session ask “Make a tracker called Scores here” and open the new thing. Log an entry in the form or ask “Log Wordle #123 hard for Alex today, 4 guesses.” Select a person and metric to see the last 30 observations in sequence and page through older entries. Select a row to review removal.

**Sharing:** Everyone with Read (Viewer) can see and export every series, including future imports. Editor adds entries. Human editors can import and remove. Agents with access can read and log, and chat may retain their inputs and answers. Names are labels, not verified identities. Use separate private places for separate people unless sharing is intended. Pi stores the entries with the thing. Treat exports as private files.

## Data

Up to 5,000 rows per tracker. Use the same spelling and unit each time. CSV is UTF-8 with this exact header and unquoted fields. No commas, double quotes, control characters or spreadsheet formula prefixes in labels. Import merges all rows or none. Exact repeats are ignored; distinguish separate measurements using detail.

```csv
date,person,metric,value,detail
2026-03-01,Alex,Weight (kg),72.4,morning
2026-03-01,Alex,Wordle,4,#123 hard
2026-03-01,Alex,Sleep (hours),7.5,
```

Wordle accepts 1–6 or X. Failures plot at 7 and are excluded from the mean. Weight must be positive. Other metrics accept decimals. The weekly view uses seven calendar dates ending today in the browser's timezone. A mean counts each recorded value, including multiple measurements on one day.

## Optional routines

With Scheduler installed, ask in a private session to schedule a Sunday review for a named person and metric in your time zone, or a daily check that only reminds you when today's entry is missing. The `review` tool reports `loggedOnEnd`, days covered, mean, failures and up to 30 recent records. Use the exact person and metric and an explicit end date. Scheduler wakes the agent even when no reminder is needed; model usage may incur costs. Nothing is scheduled on import.

## OpenClaw conversion

Run `python3 convert.py /path/to/old/workspace /private/new-folder` outside any public checkout. Reads `weight-tracker/weights.csv` and `wordle-tracker/scores.csv`. Writes separate import files with UTC dates, retaining repeated readings and puzzle number/mode, omitting chat text, grids and source metadata. Keep originals. Review before importing through **CSV → Import rows**. Do not commit personal data.

![Tracker on a narrow screen, using synthetic scores](preview.png)
