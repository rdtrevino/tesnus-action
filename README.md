# Tesnus GitHub Action

Scan a checkout for API calls and configuration affected by 2027 Shopify,
Microsoft Exchange Online and Zendesk cutoffs. This MIT composite action
runs the free [Tesnus](https://tesnus.lastsetstudio.com) CLI from npm.
It prints finding counts, writes SARIF and fails on critical findings by default.

## 60-second quickstart

Save this workflow as `.github/workflows/tesnus.yml` and open a pull request.
The example targets the v0.1.0 release and requires that tag to exist.

```yaml
name: API cutoff scan
on: pull_request
permissions:
  contents: read
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
      - uses: rdtrevino/tesnus-action@v0.1.0
        id: tesnus
```

Check the scan step for the total and critical counts. Set `fail-on: none`
to collect a baseline without failing on findings. The runner needs Bash
and network access to install Node.js and fetch the selected npm package.

## 2027 cutoff dates

The first four rows cover Shopify's Q1 security changes. Dates and rule IDs
correspond to Tesnus 0.1.0.

| Platform and change | Enforcement | Rules |
| --- | --- | --- |
| Shopify expiring offline access tokens | 2027-01-01 delisting, 2027-01-15 merchant warnings, 2027-04-01 HTTP 403 responses | SHP-001 through SHP-005 |
| Shopify network access declarations | 2027-01-01 delisting | SHP-007 |
| Shopify IP allowlist | 2027-01-15 API access revoked and apps forcibly uninstalled | SHP-008 |
| Shopify Script Tags | 2027-03-01 shutdown for all apps | SHP-006 |
| Microsoft Exchange Online EWS to Microsoft Graph | 2027-03-31 EWSAllowedAppIDs bridge ends, 2027-04-01 permanent EWS shutdown | EWS-001 through EWS-006 |
| Zendesk API tokens to OAuth 2.0 | 2027-04-30 permanent token deactivation | ZDK-001 through ZDK-003 |

## Upload SARIF to GitHub Code Scanning

For a repository with Code Scanning enabled, grant the job
`security-events: write` and enable the upload. The action uploads the report
before applying the severity threshold. A failed upload fails the step.

```yaml
name: Publish API findings
on:
  push:
    branches: [main]
permissions:
  contents: read
  actions: read
  security-events: write
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
      - uses: rdtrevino/tesnus-action@v0.1.0
        with:
          upload-sarif: 'true'
          sarif-file: reports/tesnus.sarif
```

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `path` | `.` | File or directory relative to the checkout |
| `pack` | `all` | Choose `all`, `shopify`, `ews` or `zendesk` |
| `fail-on` | `critical` | Minimum severity of `critical`, `high` or `info`, or `none` |
| `version` | `0.1.0` | Exact Tesnus npm version, independent of the action tag |
| `sarif-file` | `tesnus.sarif` | New workspace-relative file with forward slashes. Existing files, symlinks, parent traversal, colons and control characters are rejected |
| `upload-sarif` | `false` | Set to `true` to upload to GitHub Code Scanning |
| `node-version` | `22` | Node.js version installed by setup-node |

## Outputs and failure handling

| Output | Meaning |
| --- | --- |
| `findings-count` | Total findings across the selected rules |
| `critical-count` | Critical findings |
| `sarif-file` | Workspace-relative path to the generated SARIF |
| `exit-code` | CLI status. 0 passes, 1 reaches the threshold, 2 indicates a usage or runtime error |

The action runs separate JSON and SARIF scans. Status 1 preserves both
counts and the report. CLI errors stop processing before upload. Use
`if: always()` on a subsequent step to inspect available outputs such as
`${{ steps.tesnus.outputs.findings-count }}` after a threshold failure.
Without upload, the report stays on the runner for the rest of the job.

[MIT license](LICENSE)
