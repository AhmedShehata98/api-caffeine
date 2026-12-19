# Metrics and continuous improvement

Select metrics to answer a question, not to rank people. Define measurement window, population, data source, units and exclusions. Report missing data as unknown. Avoid comparing velocity across teams or converting story points into individual productivity.

| Metric | Definition / use | Caution |
|---|---|---|
| Cycle time | Elapsed time from agreed start to finish | Define start/finish, show distribution |
| Lead time | Elapsed time from request to delivery (or defined endpoints) | Do not mix definitions |
| Throughput | Finished work items per period | Item size varies |
| WIP | Started but unfinished items | Include blocked items |
| Work item age | Elapsed time since start for unfinished work | Inspect aging before forecasting |
| Sprint Goal outcome | Whether goal was achieved, with explanation | Not story-point completion percentage |
| Escaped defects | Defects detected after release | Define severity and observation window |
| Delivery reliability | Deployment and recovery signals | Use only available data; avoid claiming a standard version without verifying |
| Team feedback | Voluntary qualitative observations | Protect confidentiality; not performance ratings |

Forecast using historical distributions only if enough comparable data exists; disclose sample size and uncertainty. Do not infer causation from correlation. Pair flow measures with quality and outcomes to avoid gaming.

## Experiment loop
1. Observe a concrete problem and baseline (or plan measurement if absent).
2. Form a testable hypothesis: if we change X, Y should improve because Z.
3. Choose a small reversible intervention, owner and review date.
4. Define success and guardrail metrics before running it.
5. Inspect evidence and decide adopt, adapt or abandon. Do not mark experiments complete without evidence.
