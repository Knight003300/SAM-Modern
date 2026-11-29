#!/usr/bin/env node
// 构建 SAM Modern 的单文件安装程序 Setup.exe。
//
//   node tools/build.mjs ui          # 先把主程序编到 build/
//   powershell tools/sync-dist.ps1   # 再同步出 dist/ 发布目录
//   node setup/build-setup.mjs       # 最后把 dist/ 嵌进 Setup.exe
//
// 做法：把 dist/ 里要发布的文件逐个用 csc 的 /resource:<file>,<LogicalName> 嵌进
// 程序集，运行时由 SetupMain 按 "Payload/..." 前缀解出来。所以发布只要一个 exe。
//
// 排除清单和 tools/sync-dist.ps1 保持一致：运行时产生的 WebView2Data / 日志 /
// 截图 / 单个游戏的缓存都不进安装包；games.xml 保留（1.8MB，加速首次启动）。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXT = path.join(ROOT, 'tools', 'ext');
const REF = path.join(EXT, 'refasm', 'build', '.NETFramework', 'v4.8');
const CSC = path.join(EXT, 'roslyn', 'tasks', 'net472', 'csc.exe');
const DIST = path.join(ROOT, 'dist');
const ICON = path.join(ROOT, 'build', 'sam.ico');
const OUT = path.join(ROOT, 'build', 'SAM-Modern-Setup.exe');
const SETUP_SRC = path.join(ROOT, 'setup');

const EXCLUDE_DIRS = new Set(['WebView2Data', 'relay']);
const EXCLUDE_FILES = new Set(['debug.log', 'sam-modern.log', 'shot.png']);
// 运行时缓存：单个游戏的数据不该预置；games.xml 保留
const isRuntimeCache = (rel) => rel.startsWith('cache' + path.sep) && /^game-\d+\.json$/i.test(path.basename(rel));

function walk(dir, base = '', out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? path.join(base, e.name) : e.name;
    if (e.isDirectory()) {
      if (EXCLUDE_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name), rel, out);
    } else {
      if (EXCLUDE_FILES.has(e.name)) continue;
      if (e.name.endsWith('.png') && base === '') continue; // 根目录下临时截图
      if (isRuntimeCache(rel)) continue;
      out.push({ abs: path.join(dir, e.name), rel });
    }
  }
  return out;
}

const files = walk(DIST);
if (!fs.existsSync(path.join(DIST, 'SAM.Modern.exe'))) {
  console.error('FAIL: dist/SAM.Modern.exe 不存在，请先跑 build.mjs ui + sync-dist.ps1');
  process.exit(2);
}

// 版本号资源：Setup 显示用，和 src/AppInfo.cs 的 Version 保持一致（从源码里读，避免两处手写）
const appInfo = fs.readFileSync(path.join(ROOT, 'src', 'AppInfo.cs'), 'utf8');
const vm = appInfo.match(/public const string Version\s*=\s*"([^"]+)"/);
const version = vm ? vm[1] : '2.0.0';
const versionFile = path.join(ROOT, 'build', '_setup-version.txt');
fs.writeFileSync(versionFile, version, 'utf8');

const refs = ['mscorlib.dll', 'System.dll', 'System.Core.dll', 'System.Drawing.dll',
  'System.Windows.Forms.dll']
  .map(n => path.join(REF, n));

const args = ['/nologo', '/target:winexe', '/platform:x86', '/langversion:9.0',
  '/nostdlib+', '/optimize+', '/deterministic+', '/nowarn:1591,0618,0169,0414,0649,1701,1702,0436',
  '/out:' + OUT];
if (fs.existsSync(ICON)) args.push('/win32icon:' + ICON);
for (const r of refs) args.push('/reference:' + r);

// 资源逻辑名用 / 分隔，SetupMain 里再还原成磁盘路径
args.push('/resource:' + versionFile + ',Payload/version.txt');
for (const f of files) {
  const logical = 'Payload/' + f.rel.split(path.sep).join('/');
  args.push('/resource:' + f.abs + ',' + logical);
}
args.push(path.join(SETUP_SRC, 'SetupMain.cs'), path.join(SETUP_SRC, 'SetupForm.cs'));

const res = spawnSync(CSC, args, { stdio: 'inherit' });
if (res.status !== 0) { console.error('csc failed for Setup.exe'); process.exit(res.status || 1); }
fs.unlinkSync(versionFile);

// 签名（和主程序同一张自签证书）
const signScript = path.join(ROOT, 'tools', 'sign-one.ps1');
if (fs.existsSync(signScript)) {
  const s = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', signScript, OUT], { stdio: 'inherit' });
  if (s.status !== 0) console.log('warning: signing failed for Setup.exe');
}

const mb = (fs.statSync(OUT).size / 1024 / 1024).toFixed(2);
console.log('built ' + OUT + '  (' + files.length + ' payload files, ' + mb + ' MB, v' + version + ')');
