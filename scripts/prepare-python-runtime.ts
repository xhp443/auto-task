import type { TomlTable } from 'smol-toml'

import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { isPlainObject } from 'es-toolkit'
import { colors } from 'es-toolkit/server'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parse, stringify, type TomlTableWithoutBigInt } from 'smol-toml'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const target = path.join(projectRoot, 'src-tauri', 'py-runtime')
const runtimePython = path.join(target, 'python')
const venvConfig = path.join(projectRoot, '.venv', 'pyvenv.cfg')
const force = process.argv.includes('--force')

/** 记录上次装进运行时的依赖，清单变了就重装，避免用上旧的运行时 */
const dependencyMarker = path.join(runtimePython, '.autotask-dependencies')
/** 记录运行时复制自哪个基础解释器，uv 升级解释器后需要重新复制 */
const runtimeMarker = path.join(runtimePython, '.autotask-runtime')

/**
 * 读 `.venv/pyvenv.cfg` 的 `home`，它指向可搬迁的独立解释器目录
 */
function basePythonDir() {
  if (!fs.existsSync(venvConfig)) {
    fail(`找不到 ${venvConfig}，请先在项目根目录运行 uv sync`)
  }

  const entry = fs
    .readFileSync(venvConfig, 'utf8')
    .split(/\r?\n/)
    .find(line => line.startsWith('home ='))

  if (!entry) {
    fail(`${venvConfig} 里没有 home，无法定位基础解释器`)
  }

  return entry.slice('home ='.length).trim()
}

/**
 * 运行时需要安装的包：直接取自 `[project].dependencies`
 */
function declaredDependencies(pyproject: TomlTable) {
  const project = pyproject.project

  if (!isTable(project)) {
    fail('pyproject.toml 的 [project] 里没有 dependencies')
  }

  const dependencies = project.dependencies

  if (!Array.isArray(dependencies)) {
    fail('pyproject.toml 的 [project] 里没有 dependencies')
  }

  const packages = dependencies.filter((dependency): dependency is string => typeof dependency === 'string')

  if (packages.length !== dependencies.length) {
    fail('pyproject.toml 的 dependencies 必须全部是字符串')
  }

  if (packages.length === 0) {
    fail('pyproject.toml 的 dependencies 是空的')
  }

  return packages
}

function fail(message: string): never {
  console.log(`${colors.red('[python-runtime]')} ${message}`)
  process.exit(1)
}

function installDependencies(dependencies: string[]) {
  execFileSync('uv', ['pip', 'install', '--python', pythonBin(runtimePython), '--break-system-packages', '--reinstall', ...dependencies], {
    stdio: 'inherit'
  })

  fs.writeFileSync(dependencyMarker, dependencies.join('\n'))
}

/**
 * 运行时必须是真实目录里的一份副本
 */
function isRealDirectory(dir: string) {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false })

  return Boolean(stat?.isDirectory() && !stat.isSymbolicLink())
}

function isTable(value: unknown): value is TomlTableWithoutBigInt {
  return isPlainObject(value)
}

function print(message: string) {
  console.log(`${colors.green('[python-runtime]')} ${message}`)
}

function pythonBin(dir: string) {
  return process.platform === 'win32' ? path.join(dir, 'python.exe') : path.join(dir, 'bin', 'python3')
}

function readPyproject(): TomlTable {
  const file = path.join(projectRoot, 'pyproject.toml')

  try {
    return parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`无法解析 ${file}：${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * 删除文件或目录，符号链接只删链接本身，不碰它指向的外部目录
 */
function removeEntry(entry: string) {
  const stat = fs.lstatSync(entry, { throwIfNoEntry: false })

  if (!stat) return

  if (stat.isSymbolicLink()) {
    fs.unlinkSync(entry)
  } else {
    fs.rmSync(entry, { force: true, recursive: true })
  }
}

function ruffBin(dir: string) {
  return process.platform === 'win32' ? path.join(dir, 'Scripts', 'ruff.exe') : path.join(dir, 'bin', 'ruff')
}

/**
 * 脚本根目录用的 `pyproject.toml`：内容取自仓库根目录的同名文件，只去掉安装后不成立的部分：
 *
 *   - `[project]`：开发环境的依赖声明
 *   - `venvPath` / `venv`：安装后没有虚拟环境
 *
 * 目录结构保持一致（脚本根目录 + 上一级的 pyproject），`extraPaths` 等相对路径才继续有效。
 */
function scriptPyproject(pyproject: TomlTable) {
  const config: TomlTable = { ...pyproject }

  delete config.project

  const tool = config.tool

  if (isTable(tool)) {
    const basedpyright = tool.basedpyright

    if (isTable(basedpyright)) {
      const cleaned: TomlTable = { ...basedpyright }

      delete cleaned.venvPath
      delete cleaned.venv

      config.tool = { ...tool, basedpyright: cleaned }
    }
  }

  return `# 由 pnpm python:runtime 从仓库 pyproject.toml 生成\n${stringify(config).trim()}\n`
}

const pyproject = readPyproject()
const dependencies = declaredDependencies(pyproject)
const base = basePythonDir()
const sourcePython = fs.existsSync(base) ? fs.realpathSync(base) : base
const hasRuntime = fs.existsSync(pythonBin(runtimePython))
const installedDependencies = hasRuntime && fs.existsSync(dependencyMarker) ? fs.readFileSync(dependencyMarker, 'utf8').trim() : ''
const recordedRuntime = hasRuntime && fs.existsSync(runtimeMarker) ? fs.readFileSync(runtimeMarker, 'utf8').trim() : ''
const runtimeIsReal = isRealDirectory(runtimePython)

if (force || !hasRuntime || !runtimeIsReal || recordedRuntime !== sourcePython) {
  print('复制 Python 运行时')

  removeEntry(runtimePython)
  fs.mkdirSync(target, { recursive: true })
  fs.cpSync(sourcePython, runtimePython, { dereference: true, recursive: true })

  installDependencies(dependencies)
  fs.writeFileSync(runtimeMarker, sourcePython)
} else if (installedDependencies !== dependencies.join('\n')) {
  print('依赖清单有变化，重新安装')

  installDependencies(dependencies)
}

if (!fs.existsSync(ruffBin(runtimePython))) {
  fail(`运行时里没有 ruff：${ruffBin(runtimePython)}`)
}

// 清掉上一次生成留下、这次不再需要的旧文件（旧目录结构、字节码缓存等），只保留刚整理好的 Python 运行时
for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
  if (entry.name === path.basename(runtimePython)) continue

  removeEntry(path.join(target, entry.name))
}

fs.cpSync(path.join(projectRoot, 'python', 'autotask'), path.join(target, 'autotask'), {
  recursive: true,
  filter: source => !source.includes('__pycache__')
})
fs.cpSync(path.join(projectRoot, 'python', 'defaults'), path.join(target, 'defaults'), {
  recursive: true,
  filter: source => !source.includes('__pycache__')
})
fs.writeFileSync(path.join(target, 'pyproject.toml'), scriptPyproject(pyproject))

print(`已生成 ${path.relative(projectRoot, target)}`)
