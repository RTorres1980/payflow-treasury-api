# PayFlow Treasury API

A small API for the money-movement side of payroll: routing number checks, funding dates, ACH batch totals, return-rate levels, bank reconciliation and cash forecasting.

**[Try the live demo](https://huggingface.co/spaces/Torres1980/payflow-treasury)**: change a payroll and see whether the account covers it. It runs `payflow.mjs` in your browser.

**[Read the analysis](notebooks/payroll-cash-and-ach-returns.ipynb)**: how much cash a payroll company needs, using two years of simulated payroll, ACH return rates and a tested cash forecast.

It only does calculations. It does not connect to a bank, create ACH files, store data or move money. All sample data is fictional.

## Run it

You need Node 18 or newer. There is nothing else to install.

Mac or Linux:

    API_KEY=demo-key node server.mjs

Windows PowerShell:

    $env:API_KEY="demo-key"; node server.mjs

The API starts at http://127.0.0.1:8787 and is reachable only from your own computer.

## Test it

- `npm test` runs the code tests.
- In Postman, import both files in `postman/`, select the **PayFlow Local** environment and run the collection. The tests recalculate each answer, so you can change the request values and they still check the result.

## Rules to know

- Amounts are integer cents.
- A valid routing number is well formed. It does not prove that the bank or account exists.
- You supply bank holidays and lead times. Use the ones your bank requires.
- Return-rate levels are 0.5% unauthorized, 3% administrative and 15% overall. A rate exactly at the level is not a breach. Confirm current levels with your bank.
- Forecast flows must be in date order, one entry per date.
- Besides the 401 and 422 errors in `openapi.json`, the server returns 404, 405, 413 (over 1 MB) and 500.

Put a real login system, HTTPS and rate limits in front of this before using it with real payroll data.

## How I work

- **Planning:** tasks live in the Jira project PayFlow Treasury API (key `PAY`). Finished work is marked Done; the backlog (holiday calendar, ACH return codes, NACHA file preview, key rotation) is open.
- **Commits:** each commit message starts with its Jira key, for example `PAY-14 Add How I work section`. The GitHub for Jira app links the commit to that task.
- **Updates:** issues, pull requests, commits and releases from this repo post to the Slack channel `#payflow`.
