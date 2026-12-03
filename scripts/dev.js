'use strict';
/*
 * 开发启动器。
 * 某些环境（比如从 WorkBuddy / 其他 Electron 宿主拉起的 shell）会注入
 * ELECTRON_RUN_AS_NODE=1，electron.exe 会退化成一个纯 node 进程：没有窗口、
 * 静默退出（有时 exit 0，带参数时 exit 9 并打印 "bad option"）。
 * 这里统一清掉该变量再 spawn，避免误判成程序坏了。
 */
const { spawn } = require('child_process');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const args = process.argv.slice(2);
const child = spawn(electron, ['.', ...args], { stdio: 'inherit', env });
child.on('close', (code) => process.exit(code ?? 0));
