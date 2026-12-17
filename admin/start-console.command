#!/bin/sh
# macOS 双击启动：切到脚本目录后运行桌面启动器
cd "$(dirname "$0")" || exit 1
node launcher.js
