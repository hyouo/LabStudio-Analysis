import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = path.join(root, 'src-tauri', 'generated-notices')
const supplemental = path.join(root, 'src-tauri', 'notices')
const text = (filename) => readFileSync(filename, 'utf8').replace(/^\uFEFF/, '')
const json = (filename) => JSON.parse(text(filename))
const run = (command, args) =>
  execFileSync(command, args, {
    cwd: path.join(root, 'src-tauri'),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim()
const host = /^host: (.+)$/m.exec(run('rustc', ['-vV']))[1].trim()
const target = process.env.TAURI_ENV_TARGET_TRIPLE || host
const isWindows = target.includes('windows')
const sections = []
function add(name, info, files) {
  if (!files.length) throw Error('缺少许可文件：' + name)
  sections.push(
    [name, ...info, ...files.map((file) => '\n' + path.basename(file) + '\n' + text(file).trimEnd())].join(
      '\n',
    ),
  )
}
function legalFiles(directory) {
  function scan(dir, inLegalDirectory) {
    return readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name, 'en'))
      .flatMap((entry) => {
        if (
          !inLegalDirectory &&
          !/^(licen[sc]es?|copying|copyright|notices?|unlicense)(?:[._-]|$)/i.test(entry.name)
        )
          return []
        const filename = path.join(dir, entry.name)
        return entry.isDirectory() ? scan(filename, true) : [filename]
      })
  }
  return scan(directory, false)
}

const lock = json(path.join(root, 'package-lock.json'))
const npmPackages = Object.entries(lock.packages).filter(
  ([relative, pkg]) =>
    relative && !pkg.dev && !relative.includes('/@types/') && relative !== 'node_modules/csstype',
)
for (const [relative, locked] of npmPackages) {
  const directory = path.join(root, relative)
  const pkg = json(path.join(directory, 'package.json'))
  if (pkg.version !== locked.version) throw Error('请先运行 npm ci，版本不符：' + pkg.name)
  add('npm / ' + pkg.name + ' ' + pkg.version, [pkg.license, locked.resolved], legalFiles(directory))
}

const targets =
  target === 'universal-apple-darwin' ? ['aarch64-apple-darwin', 'x86_64-apple-darwin'] : [target]
const byVersion = new Map()
const used = new Set()
// Cargo runs procedural macros on the build host even for a cross target.
for (const triple of new Set([host, ...targets])) {
  const metadata = JSON.parse(
    run('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', triple]),
  )
  for (const pkg of metadata.packages) byVersion.set(pkg.name + '@' + pkg.version, pkg)
}
for (const triple of targets) {
  const tree = run('cargo', [
    'tree',
    '--locked',
    '-p',
    'labstudio-analysis',
    '--target',
    triple,
    '--edges',
    'normal',
    '--prefix',
    'none',
    '--format',
    '{p}',
  ])
  for (const line of tree.split(/\r?\n/)) {
    const match = /^(\S+) v(\S+)/.exec(line)
    if (!match) throw Error('无法识别 Cargo 依赖：' + line)
    used.add(match[1] + '@' + match[2])
  }
}
const sourceFor = (pkg) => 'https://crates.io/api/v1/crates/' + pkg.name + '/' + pkg.version + '/download'
let crateCount = 0
for (const id of [...used].sort()) {
  const pkg = byVersion.get(id)
  if (!pkg) throw Error('Cargo.lock 缺少：' + id)
  if (!pkg.source) continue
  const directory = path.dirname(pkg.manifest_path)
  let files = legalFiles(directory)
  // These pinned crate archives omit the upstream license text.
  if (id === 'alloc-stdlib@0.3.0')
    files = [path.join(path.dirname(byVersion.get('alloc-no-stdlib@3.0.0').manifest_path), 'LICENSE')]
  if (id === 'selectors@0.41.0')
    files = [path.join(path.dirname(byVersion.get('cssparser@0.38.0').manifest_path), 'LICENSE')]
  if (['webview2-com@0.39.1', 'webview2-com-macros@0.8.1', 'webview2-com-sys@0.39.1'].includes(id)) {
    files = [path.join(supplemental, 'webview2-rs-edc2caf-license.txt')]
  }
  if (!files.length && pkg.repository === 'https://github.com/madsmtm/objc2') {
    files = [path.join(supplemental, 'objc2-upstream-license.md')]
  }
  add('Rust / ' + id, [pkg.license, ...pkg.authors, sourceFor(pkg)].filter(Boolean), files)
  crateCount++
}

if (isWindows) {
  const assets = (names) => names.map((name) => path.join(supplemental, name))
  add(
    'WebView2Loader / Microsoft.Web.WebView2 1.0.3800.47',
    [
      'https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47',
      '应用随附 SDK 的 WebView2Loader.dll。运行需要 Microsoft Edge WebView2 Evergreen Runtime。',
    ],
    assets(['webview2-sdk-1.0.3800.47-license.txt', 'webview2-sdk-1.0.3800.47-notice.txt']),
  )
  add('NSIS 3.13', ['https://nsis.sourceforge.io/License'], assets(['nsis-3.13.txt']))
  add(
    'nsis-tauri-utils 0.6.1',
    ['https://github.com/tauri-apps/nsis-tauri-utils/releases/tag/nsis_tauri_utils-v0.6.1'],
    assets(['nsis-tauri-utils-0.6.1-mit.txt', 'nsis-tauri-utils-0.6.1-apache.txt']),
  )
  if (target.endsWith('gnu'))
    add(
      'MinGW-w64 runtime 14.0.0',
      [
        'https://github.com/mingw-w64/mingw-w64/tree/v14.0.0/COPYING.MinGW-w64-runtime',
        'GCC runtime license and exception: rust-standard/licenses/GPL-3.0-or-later.txt, GCC-exception-3.1.txt.',
      ],
      assets(['mingw-w64-14.0.0-runtime.txt']),
    )
}
const rustDoc = path.join(run('rustc', ['--print', 'sysroot']), 'share', 'doc', 'rust')
const rustOut = path.join(out, 'rust-standard')
mkdirSync(rustOut, { recursive: true })
copyFileSync(path.join(rustDoc, 'COPYRIGHT-library.html'), path.join(rustOut, 'COPYRIGHT-library.html'))
cpSync(path.join(rustDoc, 'licenses'), path.join(rustOut, 'licenses'), { recursive: true })
const intro = [
  'Lab Studio Analysis 第三方软件许可与署名',
  '平台 ' + target,
  'Rust 标准库 ' + run('rustc', ['--version']),
  'Rust 标准库的分项声明及完整许可见同目录 rust-standard/COPYRIGHT-library.html 和 rust-standard/licenses/。',
  '各依赖的锁定版本、源代码地址与许可正文如下。',
]
writeFileSync(
  path.join(out, 'THIRD-PARTY.txt'),
  '\uFEFF' + intro.join('\n') + '\n\n' + sections.join('\n\n' + '='.repeat(72) + '\n\n') + '\n',
)
console.log(npmPackages.length + ' 个 npm 运行依赖，' + crateCount + ' 个 Cargo 依赖；发行声明已写入 ' + out)
