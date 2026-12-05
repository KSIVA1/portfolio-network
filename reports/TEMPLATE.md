# Monthly report

Export aggregate counts and align them to the month, source, destination, placement and creative. Keep original analytics exports private. Use a normalized CSV with this exact header.

```csv
source,destination,placement,creative,opportunities,clicks,arrivals,completions
```

Use one row per source, destination, placement and creative. Use `NA` for unavailable measurements. Enter `0` when the export confirms a zero count. Use counts from matching scopes for the click and completion rates. Breakdowns that are unavailable remain missing in the rollup.

Run `npm run report -- 2026-12 /path/to/normalized.csv /path/to/private/reports`. For synthetic data, run `npm run report -- --fixture`.

Complete the Health, Source guardrails, Cost, Fairness and Recommendations sections with evidence from the same period. Use the weekly health report for manifest status. Keep the report with the private rollout evidence.
