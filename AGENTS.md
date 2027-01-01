# Tesnus Action

Keep this repository a thin MIT composite action around the free, published
`tesnus` npm CLI. Keep scanning logic in the CLI. Pin every workflow and
composite dependency to a full commit SHA. Pass inputs through environment
variables, validate them before use and keep report contents out of shell
commands and workflow outputs.

Run `node --test test/action.test.mjs` before each pull request. The gate
uses Node.js 22 or later and Bash (Git Bash on Windows). It requires no npm
install or network access. The fixture replaces npx for local tests.
Keep the README input defaults, examples and output descriptions in sync
with action.yml.
