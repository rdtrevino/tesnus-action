import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const action = read('action.yml');
const ci = read('.github/workflows/ci.yml');
const readme = read('README.md');

test('composite metadata, defaults, outputs and Marketplace branding', () => {
  assert.match(action, /^name: .+\ndescription: .+/);
  assert.match(action, /^branding:\n  icon: shield\n  color: orange$/m);
  const [, inputs, outputs, runs] = action.split(/^(?:inputs|outputs|runs):\n/m);
  const defaults = [...inputs.matchAll(/^  ([\w-]+):\n    description: .+\n    default: '(.+)'$/gm)];
  assert.deepEqual(Object.fromEntries(defaults.map(([, key, value]) => [key, value])), {
    path: '.', pack: 'all', 'fail-on': 'critical', version: '0.1.0',
    'sarif-file': 'tesnus.sarif', 'upload-sarif': 'false', 'node-version': '22',
  });
  for (const key of ['findings-count', 'critical-count', 'sarif-file', 'exit-code']) {
    assert.ok(outputs.includes('  ' + key + ':\n'));
    assert.ok(outputs.includes('    value: ${{ steps.scan.outputs.' + key + ' }}'));
  }
  assert.match(runs, /^  using: composite\n  steps:\n/);
  assert.match(runs, /if: inputs.upload-sarif == 'true'[\s\S]+sarif_file: \$\{\{ steps.scan.outputs.sarif-file \}\}/);
  assert.match(runs, /EXIT_CODE: \$\{\{ steps.scan.outputs.exit-code \}\}[\s\S]+exit "\$EXIT_CODE"/);
  assert.match(ci, /run: node --test test\/action.test.mjs/);
});

test('every dependency in the action and CI uses a full commit SHA', () => {
  const uses = [...(action + '\n' + ci).matchAll(/^\s*(?:- )?uses: (\S+)/gm)];
  assert.deepEqual(uses.map(([, ref]) => ref.split('@')[0]), [
    'actions/setup-node', 'github/codeql-action/upload-sarif', 'actions/checkout', 'actions/setup-node',
  ]);
  for (const [, ref] of uses) assert.match(ref, /@[a-f0-9]{40}$/);
});

test('free public CLI only, documented with the canonical site and release ref', () => {
  assert.match(readme, /https:\/\/tesnus\.lastsetstudio\.com\b/);
  assert.match(readme, /uses: rdtrevino\/tesnus-action@v0\.1\.0/);
  for (const file of [action, ci, readme, read('AGENTS.md')]) {
    assert.doesNotMatch(file, /\b(?:paid|polar|replay|migration|license[-_ ]?key)\b|\bdist\//i);
  }
});

// Exercise the actual scan block. The Bash function stands in for the network command.
const script = action.match(/      id: scan\n[\s\S]*?      run: \|\n((?:        .*\n|\n)+)/)[1]
  .replace(/^        /gm, '');
const bash = process.platform === 'win32' ? join(process.env.ProgramFiles, 'Git/bin/bash.exe') : 'bash';
const fixture = `
export GITHUB_WORKSPACE="$PWD" RUNNER_TEMP="$PWD/runner temp" GITHUB_OUTPUT="$PWD/out"
mkdir -p "$RUNNER_TEMP"
npx() {
  printf '%s\\n' "$@" >> "$GITHUB_WORKSPACE/calls"
  [[ "$PWD" != "$GITHUB_WORKSPACE" ]] || return 2
  if [[ "$*" == *'--format json '* ]]; then
    node -e 'process.stdout.write(" ".repeat(200000) + process.env.REPORT)'
    return "$JSON_STATUS"
  fi
  printf '%s' '{"version":"2.1.0","runs":[]}'
  return "$SARIF_STATUS"
}
`;
function run(overrides = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'tesnus test '));
  const env = {
    ...process.env, VERSION: '0.1.0', SCAN_PATH: '-a b;$(echo bad)', PACK: 'all',
    FAIL_ON: 'critical', SARIF_FILE: '-reports/a b.sarif', JSON_STATUS: '0', SARIF_STATUS: '0',
    REPORT: '{"summary":{"total":7,"critical":2}}', ...overrides,
  };
  try {
    if (env.SARIF_FILE.startsWith('link/')) symlinkSync(cwd, join(cwd, 'link'), 'junction');
    const result = spawnSync(bash, ['--noprofile', '--norc', '-e', '-c', fixture + script], {
      cwd, env, encoding: 'utf8', timeout: 15000,
    });
    if (result.error) throw result.error;
    function contents(file) {
      try { return readFileSync(join(cwd, file), 'utf8').replaceAll('\r\n', '\n'); }
      catch (err) { if (err.code === 'ENOENT') return ''; throw err; }
    }
    return { ...result, calls: contents('calls'), outputs: contents('out'), sarif: contents('-reports/a b.sarif') };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('inputs stay out of shell source and report data stays out of argv', () => {
  assert.doesNotMatch(script, /\$\{\{|process\.argv|\beval\b/);
  assert.match(script, /dirname -- "\$SARIF_FILE"/);
  assert.match(script, /mkdir -p --/);
  assert.ok(script.includes('^[0-9]+\\.[0-9]+\\.[0-9]+([.-][0-9A-Za-z.-]+)?$'));
  for (const key of ['VERSION', 'SCAN_PATH', 'PACK', 'FAIL_ON', 'SARIF_FILE']) {
    const input = key === 'SCAN_PATH' ? 'path' : key.toLowerCase().replaceAll('_', '-');
    assert.ok(action.includes(key + ': ${{ inputs.' + input + ' }}'));
  }
});

test('both formats preserve literal paths, large reports and threshold status', () => {
  for (const [version, code] of [['0.1.0', '0'], ['1.2.3-rc.1', '1']]) {
    const result = run({ VERSION: version, JSON_STATUS: code, SARIF_STATUS: code });
    assert.equal(result.status, 0, result.stderr);
    const args = result.calls.trimEnd().split('\n');
    for (const format of ['json', 'sarif']) {
      assert.deepEqual(args.splice(0, 10), ['--yes', 'tesnus@' + version, 'scan', '--pack', 'all',
        '--fail-on', 'critical', '--format', format, '--']);
      assert.ok(args.shift().endsWith('/-a b;$(echo bad)'));
    }
    assert.deepEqual(args, []);
    assert.equal(JSON.parse(result.sarif).version, '2.1.0');
    assert.deepEqual(result.outputs.trimEnd().split('\n').sort(), [
      'critical-count=2', 'exit-code=' + code, 'findings-count=7', 'sarif-file=-reports/a b.sarif',
    ]);
  }
});

test('invalid versions, options and unsafe output names fail before npx', () => {
  for (const values of [
    ...['latest', '1.2', 'v1.2.3', '1.2.3 --help', '1.2.3\n', '1.2.3;true'].map(VERSION => ({ VERSION })),
    ...['a\nb=x', 'a\rb', 'a\tb', 'a\x1bb', '../outside', '/absolute', 'link/sub/report.sarif']
      .map(SARIF_FILE => ({ SARIF_FILE })),
    { PACK: '--help' }, { FAIL_ON: '--version' },
  ]) {
    const result = run(values);
    assert.notEqual(result.status, 0, JSON.stringify(values));
    assert.equal(result.calls + result.outputs, '');
  }
});

test('scanner errors and invalid summary fields cannot produce successful outputs', () => {
  for (const values of [{ JSON_STATUS: '2' }, { SARIF_STATUS: '2' }, { REPORT: 'invalid' },
    { REPORT: '{"summary":{"total":"0\\\\nother=value","critical":0}}' }]) {
    const result = run(values);
    assert.notEqual(result.status, 0);
    assert.equal(result.outputs, values.REPORT ? '' : 'exit-code=2\n');
  }
});
