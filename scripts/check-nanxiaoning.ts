/**
 * Enterprise quality gate for the Nan Xiaoning P0 portal packages.
 *
 * Runs the checks that must pass before a portal package merges: workspace
 * constraints (scoped to `packages/experimental/nanxiaoning-*`), type checking,
 * Typert artifact presence, unit tests, lint, and an offline dependency scan.
 * Every check runs; the command exits non-zero when any check fails.
 *
 * Usage: `pnpm run check:nanxiaoning` (or `tsx scripts/check-nanxiaoning.ts`).
 */

import { spawnSync } from 'node:child_process'
import { existsSync, globSync, readFileSync, statSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { writeWorkspaceArtifacts } from '../packages/typert/generator/src/artifact-files.ts'
import { WorkspaceTypertGenerator } from '../packages/typert/generator/src/workspace.ts'

const root = resolve(import.meta.dirname, '..')

/** One enterprise package covered by the gate. */
interface EnterprisePackage {
  /** Repository-relative package directory. */
  readonly dir: string
  /** npm package name declared by its manifest. */
  readonly name: string
  /** Package-local Vitest configuration, when the package has tests. */
  readonly testConfig?: string
}

const CONTRACT: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-portal-contract',
  name: '@nanxiaoning/dsh-portal-contract',
  testConfig: 'packages/experimental/nanxiaoning-portal-contract/vitest.config.ts',
}

const HOST_SCAFFOLD: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-portal-scaffold',
  name: '@nanxiaoning/dsh-portal-scaffold',
  testConfig: 'packages/experimental/nanxiaoning-portal-scaffold/vitest.config.ts',
}

const ENTERPRISE_AUTH: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-enterprise-auth',
  name: '@nanxiaoning/dsh-enterprise-auth',
  testConfig: 'packages/experimental/nanxiaoning-enterprise-auth/vitest.config.ts',
}

const AGENT_REGISTRY: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-agent-registry',
  name: '@nanxiaoning/dsh-agent-registry',
  testConfig: 'packages/experimental/nanxiaoning-agent-registry/vitest.config.ts',
}

const TOOL_CATALOG: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-tool-catalog',
  name: '@nanxiaoning/dsh-tool-catalog',
  testConfig: 'packages/experimental/nanxiaoning-tool-catalog/vitest.config.ts',
}

const MCP_GOVERNANCE: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-mcp-governance',
  name: '@nanxiaoning/dsh-mcp-governance',
  testConfig: 'packages/experimental/nanxiaoning-mcp-governance/vitest.config.ts',
}

const PERSONAL_SKILLS: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-personal-skills',
  name: '@nanxiaoning/dsh-personal-skills',
  testConfig: 'packages/experimental/nanxiaoning-personal-skills/vitest.config.ts',
}

const CLIENT_SCAFFOLD: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-client-ui-portal-scaffold',
  name: '@nanxiaoning/dsh-client-ui-portal-scaffold',
}

const CLIENT_ENTERPRISE_AUTH: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-client-ui-enterprise-auth',
  name: '@nanxiaoning/dsh-client-ui-enterprise-auth',
  testConfig: 'packages/experimental/nanxiaoning-client-ui-enterprise-auth/vitest.config.ts',
}

const CLIENT_PORTAL_SHELL: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-client-ui-portal-shell',
  name: '@nanxiaoning/dsh-client-ui-portal-shell',
  testConfig: 'packages/experimental/nanxiaoning-client-ui-portal-shell/vitest.config.ts',
}

const CLIENT_PERSONAL_WORKSPACE: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-client-ui-personal-workspace',
  name: '@nanxiaoning/dsh-client-ui-personal-workspace',
  testConfig: 'packages/experimental/nanxiaoning-client-ui-personal-workspace/vitest.config.ts',
}

const PORTAL_TASK_CARDS: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-portal-task-cards',
  name: '@nanxiaoning/dsh-portal-task-cards',
  testConfig: 'packages/experimental/nanxiaoning-portal-task-cards/vitest.config.ts',
}

const CLIENT_ASSISTANT: EnterprisePackage = {
  dir: 'packages/experimental/nanxiaoning-client-ui-assistant',
  name: '@nanxiaoning/dsh-client-ui-assistant',
  testConfig: 'packages/experimental/nanxiaoning-client-ui-assistant/vitest.config.ts',
}

const PACKAGES: readonly EnterprisePackage[] = [
  CONTRACT,
  ENTERPRISE_AUTH,
  AGENT_REGISTRY,
  TOOL_CATALOG,
  MCP_GOVERNANCE,
  PERSONAL_SKILLS,
  HOST_SCAFFOLD,
  CLIENT_SCAFFOLD,
  CLIENT_ENTERPRISE_AUTH,
  CLIENT_PORTAL_SHELL,
  CLIENT_PERSONAL_WORKSPACE,
  PORTAL_TASK_CARDS,
  CLIENT_ASSISTANT,
]

/** Dependency sections read by the offline dependency scan. */
const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const

/** Artifacts every Typert Remote package must publish before consumers can import it. */
const TYPERT_ARTIFACTS = ['lib/typert.host.js', 'lib/typert.remote-client.js'] as const

/** One Typert contributor and an endpoint its generated projections must expose. */
interface TypertContributor {
  /** Enterprise package carrying the Remote service. */
  readonly pkg: EnterprisePackage
  /** `namespace/method` the generated projection must name. */
  readonly endpoint: string
}

/** Every enterprise package whose Remote service must publish projections. */
const TYPERT_CONTRIBUTORS: readonly TypertContributor[] = [
  { pkg: HOST_SCAFFOLD, endpoint: 'portalScaffold/ping' },
  { pkg: ENTERPRISE_AUTH, endpoint: 'enterpriseAuth/login' },
  { pkg: AGENT_REGISTRY, endpoint: 'agentRegistry/create' },
  { pkg: TOOL_CATALOG, endpoint: 'toolCatalog/create' },
  { pkg: MCP_GOVERNANCE, endpoint: 'mcpGovernance/create' },
  { pkg: PERSONAL_SKILLS, endpoint: 'personalSkills/save' },
]

/** Outcome of one gate check. */
interface CheckResult {
  readonly check: string
  readonly ok: boolean
  readonly detail: string
  /** Captured command output; empty when the check produced none. */
  readonly output: string
}

/** One child-process invocation outcome. */
interface CommandResult {
  readonly status: number | null
  readonly signal: NodeJS.Signals | null
  readonly stdout: string
  readonly stderr: string
  readonly error?: Error
}

/** One module import observed in package source. */
interface ImportUse {
  /** Repository-relative source file. */
  readonly file: string
  /** Import specifier as written. */
  readonly specifier: string
  /** True when the import survives type erasure and reaches runtime. */
  readonly runtime: boolean
}

/** The subset of package.json fields the dependency scan reads. */
interface PackageManifest {
  readonly name?: string
  readonly dependencies?: Record<string, string>
  readonly devDependencies?: Record<string, string>
  readonly peerDependencies?: Record<string, string>
  readonly optionalDependencies?: Record<string, string>
}

/** Run one command from the repository root and capture its output. */
function run(command: string, args: readonly string[]): CommandResult {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return {
    status: result.status,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
    ...(result.error === undefined ? {} : { error: result.error }),
  }
}

/** Join stdout and stderr into one printable block. */
function commandOutput(result: CommandResult): string {
  return [result.stdout, result.stderr].filter(part => part !== '').join('\n')
}

/** Run one command as a pass/fail check. */
function commandCheck(
  check: string,
  command: string,
  args: readonly string[],
  successDetail: string,
): CheckResult {
  const result = run(command, args)
  const output = commandOutput(result)
  if (result.error !== undefined) return { check, ok: false, detail: `could not start: ${result.error.message}`, output }
  if (result.signal !== null) return { check, ok: false, detail: `terminated by ${result.signal}`, output }
  if (result.status !== 0) return { check, ok: false, detail: `exit ${String(result.status)}`, output }
  return { check, ok: true, detail: successDetail, output }
}

/**
 * Whether a workspace-constraint diagnostic belongs to a Nan Xiaoning package.
 * The spike-only `nanxiaoning-h1` directory has no package.json (by design), so
 * its known hierarchy diagnostic is allowlisted rather than treated as a gate
 * failure.
 */
function isAllowlistedConstraintLine(line: string): boolean {
  return /packages\/experimental\/nanxiaoning-h1: expected a package here/u.test(line)
}

/** Whether a normalized workspace-constraint line names a Nan Xiaoning package. */
function isEnterpriseConstraintLine(line: string): boolean {
  return !isAllowlistedConstraintLine(line) && line.includes('nanxiaoning')
}

/**
 * Run the workspace constraints gate and judge only the enterprise packages.
 *
 * The repository currently carries pre-existing constraint failures in
 * unrelated packages. The gate therefore passes when no diagnostic names a
 * Nan Xiaoning package, and reports how many unrelated diagnostics it ignored.
 * A crash, or any diagnostic naming `nanxiaoning`, fails.
 */
function checkWorkspaceConstraints(): CheckResult {
  const check = 'workspace-constraints'
  const script = resolve(root, 'scripts/check-workspace-constraints.ts')
  const result = run(process.execPath, ['--import', import.meta.resolve('tsx/esm'), script])
  const output = commandOutput(result)
  if (result.error !== undefined) return { check, ok: false, detail: `could not start: ${result.error.message}`, output }

  const lines = output
    .split(/\r?\n/u)
    .map(line => line.replaceAll('\\', '/').trim())
    .filter(line => line !== '')
  const enterprise = lines.filter(isEnterpriseConstraintLine)
  const allowlisted = lines.filter(isAllowlistedConstraintLine)
  const unrelated = lines.filter(line => !line.includes('nanxiaoning'))

  if (enterprise.length === 0 && /(?:^|\n)Error:|\n\s+at\s+\S+\s+\(\S+:\d+:\d+\)/u.test(output)) {
    return { check, ok: false, detail: 'constraint gate crashed before producing diagnostics', output }
  }
  if (enterprise.length > 0) {
    return {
      check,
      ok: false,
      detail: `${String(enterprise.length)} diagnostic(s) name a Nan Xiaoning package`,
      output: enterprise.join('\n'),
    }
  }

  const detail = [
    'no diagnostic names a Nan Xiaoning package',
    `ignored ${String(unrelated.length)} pre-existing diagnostic(s) outside enterprise scope`,
    ...allowlisted.length === 0 ? [] : [`allowlisted ${String(allowlisted.length)} known nanxiaoning-h1 spike diagnostic`],
  ].join('; ')
  const verbose = process.env.DSH_NANXIAONING_VERBOSE === '1'
  return { check, ok: true, detail, output: verbose ? output : '' }
}

/** Type-check only the three enterprise project references (not the aggregate). */
function checkTypecheck(): CheckResult {
  const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'))
  return commandCheck(
    'typecheck',
    process.execPath,
    [tsc, '-b', ...PACKAGES.map(pkg => pkg.dir)],
    'tsc -b passed for all enterprise projects',
  )
}

/** Verify every contributor's generated Typert artifacts, generating them if absent. */
function checkTypertArtifacts(): CheckResult {
  const check = 'typert-artifacts'
  const missing = (): string[] => TYPERT_CONTRIBUTORS.flatMap(({ pkg }) => TYPERT_ARTIFACTS
    .map(file => resolve(root, pkg.dir, file))
    .filter(path => !existsSync(path) || statSync(path).size === 0))
    .map(path => path.slice(root.length + 1))

  let absent = missing()
  if (absent.length > 0) {
    try {
      const generator = new WorkspaceTypertGenerator(root, { checkDiagnostics: false, rejectBuildOutputs: true })
      const artifacts = generator.generate(
        TYPERT_CONTRIBUTORS.map(({ pkg }) => pkg.name),
        ['host'],
      )
      if (artifacts.length === 0) {
        return { check, ok: false, detail: `${absent.join(', ')} missing and Typert produced no artifact`, output: '' }
      }
      writeWorkspaceArtifacts(root, artifacts)
    } catch (error) {
      return { check, ok: false, detail: `Typert generation failed: ${messageOf(error)}`, output: '' }
    }
    absent = missing()
  }

  if (absent.length > 0) {
    return { check, ok: false, detail: `${absent.join(', ')} still missing after generation`, output: '' }
  }
  const empty: string[] = []
  for (const { pkg, endpoint } of TYPERT_CONTRIBUTORS) {
    for (const file of TYPERT_ARTIFACTS) {
      const source = readFileSync(resolve(root, pkg.dir, file), 'utf8')
      if (!source.includes(endpoint)) empty.push(`${pkg.dir}/${file} (${endpoint})`)
    }
  }
  if (empty.length > 0) {
    return {
      check,
      ok: false,
      detail: `${empty.join(', ')} do not expose their Remote endpoint; regenerate the Typert artifacts`,
      output: '',
    }
  }
  return {
    check,
    ok: true,
    detail: `${String(TYPERT_CONTRIBUTORS.length)} package(s) expose ${TYPERT_ARTIFACTS.join(' and ')}`,
    output: '',
  }
}

/** Run each package's own Vitest configuration. */
function checkUnitTests(): CheckResult {
  const check = 'unit-tests'
  const vitest = resolve(root, 'node_modules/vitest/vitest.mjs')
  const blocks: string[] = []
  const failed: string[] = []

  for (const pkg of PACKAGES) {
    if (pkg.testConfig === undefined) continue
    const result = run(process.execPath, [vitest, 'run', '--config', pkg.testConfig])
    blocks.push(`# ${pkg.name}\n${commandOutput(result)}`)
    if (result.error !== undefined || result.signal !== null || result.status !== 0) failed.push(pkg.name)
  }

  if (failed.length > 0) {
    return { check, ok: false, detail: `unit tests failed for ${failed.join(', ')}`, output: blocks.join('\n') }
  }
  const tested = PACKAGES.filter(pkg => pkg.testConfig !== undefined).length
  return { check, ok: true, detail: `unit tests passed for ${String(tested)} package(s)`, output: blocks.join('\n') }
}

/** Lint only the three enterprise package directories. */
function checkLint(): CheckResult {
  const wrapper = resolve(root, 'scripts/run-oxlint.ts')
  return commandCheck(
    'lint',
    process.execPath,
    ['--import', import.meta.resolve('tsx/esm'), wrapper, ...PACKAGES.map(pkg => pkg.dir)],
    'oxlint passed for the three enterprise directories',
  )
}

/** Read one package's manifest. */
function readManifest(pkg: EnterprisePackage): PackageManifest {
  return JSON.parse(readFileSync(resolve(root, pkg.dir, 'package.json'), 'utf8')) as PackageManifest
}

/** Read a string-literal argument from an expression node. */
function stringArgument(node: ts.Expression | undefined): string | undefined {
  return node !== undefined && ts.isStringLiteralLike(node) ? node.text : undefined
}

/** Whether every named import in a clause is marked `type`, so the import erases. */
function isTypeOnlyClause(clause: ts.ImportClause): boolean {
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true
  if (clause.name !== undefined) return false
  const bindings = clause.namedBindings
  if (bindings === undefined || ts.isNamespaceImport(bindings)) return false
  return bindings.elements.length > 0 && bindings.elements.every(element => element.isTypeOnly)
}

/**
 * Collect every module specifier in one package's `src` TypeScript files, with
 * whether that import reaches runtime.
 * @param pkg - enterprise package to scan.
 * @returns repository-relative import uses in file order.
 */
function collectImports(pkg: EnterprisePackage): ImportUse[] {
  const uses: ImportUse[] = []
  const packageDir = resolve(root, pkg.dir)
  const sources = globSync('src/**/*.ts', { cwd: packageDir })
  // Generated Typert modules are git-ignored build output, but they ship and
  // import at runtime (for example `zod`), so their dependencies must be
  // declared even though no `src` file names them.
  if (pkg === HOST_SCAFFOLD) sources.push(...globSync('lib/typert.*.js', { cwd: packageDir }))
  for (const relativeFile of sources) {
    const file = `${pkg.dir}/${relativeFile.replaceAll('\\', '/')}`
    const sourcePath = resolve(packageDir, relativeFile)
    const source = ts.createSourceFile(sourcePath, readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true)
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node)) {
        const specifier = stringArgument(node.moduleSpecifier)
        if (specifier !== undefined) {
          uses.push({ file, specifier, runtime: node.importClause === undefined || !isTypeOnlyClause(node.importClause) })
        }
      } else if (ts.isExportDeclaration(node)) {
        const specifier = stringArgument(node.moduleSpecifier === undefined ? undefined : node.moduleSpecifier)
        if (specifier !== undefined) uses.push({ file, specifier, runtime: !node.isTypeOnly })
      } else if (ts.isImportEqualsDeclaration(node)) {
        const reference = node.moduleReference
        if (ts.isExternalModuleReference(reference)) {
          const specifier = stringArgument(reference.expression)
          if (specifier !== undefined) uses.push({ file, specifier, runtime: !node.isTypeOnly })
        }
      } else if (ts.isCallExpression(node)) {
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword
        const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require'
        if (isDynamicImport || isRequire) {
          const specifier = stringArgument(node.arguments[0])
          if (specifier !== undefined) uses.push({ file, specifier, runtime: true })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return uses
}

/**
 * Resolve the npm package an import specifier names.
 * @param specifier - module specifier as written.
 * @returns the package name, or undefined for relative, absolute, internal,
 * builtin, and `node:` specifiers.
 */
function packageNameOf(specifier: string): string | undefined {
  if (specifier === '' || specifier.startsWith('.') || specifier.startsWith('/')
    || specifier.startsWith('#') || specifier.startsWith('node:') || isBuiltin(specifier)) return undefined
  const parts = specifier.split('/')
  const first = parts[0]
  if (first === undefined || first === '') return undefined
  if (!first.startsWith('@')) return first
  const second = parts[1]
  return second === undefined || second === '' ? undefined : `${first}/${second}`
}

/** Turn a thrown value into a printable message. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Offline dependency scan: every imported package is declared, every
 * `@deepseek-ai/*`/`@nanxiaoning/*` declaration uses a workspace range, and the
 * Client scaffold imports the shared contract type-only.
 */
function checkDependencies(): CheckResult {
  const check = 'dependencies'
  const findings: string[] = []
  const declaredByPackage = new Map<string, ReadonlySet<string>>()

  for (const pkg of PACKAGES) {
    const manifest = readManifest(pkg)
    const declared = new Set<string>()
    for (const section of DEPENDENCY_SECTIONS) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        declared.add(name)
        if ((name.startsWith('@deepseek-ai/') || name.startsWith('@nanxiaoning/')) && !range.startsWith('workspace:')) {
          findings.push(`${pkg.dir}/package.json: ${section}.${name} must use a workspace: range, got ${range}`)
        }
      }
    }
    declaredByPackage.set(pkg.dir, declared)
  }

  for (const pkg of PACKAGES) {
    const manifest = readManifest(pkg)
    const declared = declaredByPackage.get(pkg.dir) ?? new Set<string>()
    for (const use of collectImports(pkg)) {
      const name = packageNameOf(use.specifier)
      if (name === undefined || name === manifest.name) continue
      if (pkg === CLIENT_SCAFFOLD && name === CONTRACT.name && use.runtime) {
        findings.push(`${use.file}: the Client scaffold must import ${CONTRACT.name} type-only so the browser bundle erases it`)
      }
      if (!declared.has(name)) {
        const kind = name.startsWith('@deepseek-ai/dsh-') ? 'undeclared @deepseek-ai/dsh package' : 'undeclared dependency'
        findings.push(`${use.file}: imports ${JSON.stringify(use.specifier)} but ${kind} ${name} is not in ${pkg.dir}/package.json`)
      }
    }
  }

  if (findings.length > 0) {
    return { check, ok: false, detail: `${String(findings.length)} dependency finding(s)`, output: findings.join('\n') }
  }
  return { check, ok: true, detail: 'imports and workspace ranges match the manifests', output: '' }
}

/** Run every check, print results, and return the process exit code. */
function main(): number {
  console.log(`check-nanxiaoning: enterprise gate for ${String(PACKAGES.length)} package(s)`)
  const checks: ReadonlyArray<readonly [string, () => CheckResult]> = [
    ['workspace-constraints', checkWorkspaceConstraints],
    ['typecheck', checkTypecheck],
    ['typert-artifacts', checkTypertArtifacts],
    ['unit-tests', checkUnitTests],
    ['lint', checkLint],
    ['dependencies', checkDependencies],
  ]

  const results: CheckResult[] = []
  for (const [label, runCheck] of checks) {
    console.log(`\n== ${label} ==`)
    let result: CheckResult
    try {
      result = runCheck()
    } catch (error) {
      result = { check: label, ok: false, detail: `threw: ${messageOf(error)}`, output: '' }
    }
    results.push(result)
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.check}: ${result.detail}`)
    if (result.output !== '') console.log(result.output)
  }

  const failed = results.filter(result => !result.ok)
  console.log(`\ncheck-nanxiaoning: ${String(results.length - failed.length)} passed, ${String(failed.length)} failed.`)
  if (failed.length === 0) return 0
  console.error('check-nanxiaoning: failing checks:')
  for (const result of failed) console.error(`  - ${result.check}: ${result.detail}`)
  return 1
}

process.exitCode = main()
