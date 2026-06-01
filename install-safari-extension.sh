#!/usr/bin/env bash
set -euo pipefail

REAL_PROJECT_ROOT="/Users/rainandrose/Projects/ds-session-downloader"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$REAL_PROJECT_ROOT"
if [[ -d "$SCRIPT_DIR/Extension" ]]; then
  PROJECT_ROOT="$SCRIPT_DIR"
fi

EXT_DIR="$PROJECT_ROOT/Extension"
XCODE_PROJECT_DIR="$PROJECT_ROOT/XcodeProject"
APP_NAME="DS Session Downloader"
BUNDLE_ID="com.rainandrose.dssessiondownloader"
XCODE_APP="/Applications/Xcode.app"
XCODE_DEV_DIR="$XCODE_APP/Contents/Developer"
NO_OPEN="${DS_NO_OPEN:-0}"

log() {
  printf '[INFO] %s\n' "$1" >&2
}

warn() {
  printf '[WARN] %s\n' "$1" >&2
}

fail() {
  printf '[ERROR] %s\n' "$1" >&2
  exit 1
}

open_if_allowed() {
  local target="$1"
  if [[ "$NO_OPEN" == "1" ]]; then
    log "DS_NO_OPEN=1，跳过打开：$target"
    return 0
  fi
  open "$target"
}

require_file() {
  local path="$1"
  if [[ ! -e "$path" ]]; then
    fail "缺少必要文件：$path"
  fi
}

ensure_placeholder_icons() {
  local images_dir="$EXT_DIR/images"
  local need_icons=0
  local size

  mkdir -p "$images_dir"

  for size in 16 48 128; do
    if [[ ! -f "$images_dir/icon-$size.png" ]]; then
      need_icons=1
    fi
  done

  if [[ "$need_icons" == "0" ]]; then
    log "图标文件已存在，跳过生成。"
    return 0
  fi

  log "生成占位图标到 $images_dir"
  python3 - "$images_dir" <<'PY'
import os
import struct
import sys
import zlib

out_dir = sys.argv[1]


def chunk(tag, data):
    return (
        struct.pack('!I', len(data))
        + tag
        + data
        + struct.pack('!I', zlib.crc32(tag + data) & 0xFFFFFFFF)
    )


def write_png(path, size):
    bg = (19, 70, 214, 255)
    fg = (255, 255, 255, 255)
    pixels = []
    center = (size - 1) / 2.0
    shaft_half = max(1.0, size * 0.06)
    tray_y = int(size * 0.76)
    tray_h = max(1, int(size * 0.08))
    tray_half = size * 0.22
    head_top = size * 0.40
    head_bottom = size * 0.62
    max_head_half = size * 0.18

    for y in range(size):
      row = bytearray()
      for x in range(size):
        color = bg
        dx = abs(x - center)
        shaft = dx <= shaft_half and y >= int(size * 0.18) and y <= int(size * 0.56)
        tray = abs(y - tray_y) <= tray_h and dx <= tray_half
        head = False
        if y >= head_top and y <= head_bottom:
          progress = (y - head_top) / max(1.0, head_bottom - head_top)
          head_half = progress * max_head_half
          head = dx <= head_half and y >= int(size * 0.40)
        if shaft or tray or head:
          color = fg
        row.extend(bytes(color))
      pixels.append(bytes([0]) + bytes(row))

    raw = b''.join(pixels)
    ihdr = struct.pack('!IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
      f.write(png)


for size in (16, 48, 128):
    write_png(os.path.join(out_dir, f'icon-{size}.png'), size)
PY
}

ensure_xcode() {
  if [[ -d "$XCODE_APP" ]]; then
    log "检测到 Xcode.app：$XCODE_APP"
    return 0
  fi

  warn "当前机器只有 Command Line Tools，尚未安装完整的 Xcode.app。"
  warn "已检测到 xcode-select 路径：$(xcode-select -p 2>/dev/null || echo '不可用')"
  log "现在为你打开 Xcode 的 App Store 页面。安装完成后，先手动启动一次 Xcode，再重新运行本脚本。"
  open_if_allowed "macappstore://itunes.apple.com/app/id497799835"
  exit 2
}

find_converter() {
  DEVELOPER_DIR="$XCODE_DEV_DIR" xcrun --find safari-web-extension-converter 2>/dev/null || true
}

ensure_converter() {
  local converter_bin
  converter_bin="$(find_converter)"
  if [[ -n "$converter_bin" ]]; then
    log "检测到转换工具：$converter_bin"
    return 0
  fi

  warn "Xcode 已安装，但 safari-web-extension-converter 仍不可用。"
  log "通常这是因为 Xcode 首次启动还没完成额外组件安装，或者许可协议未确认。"
  log "请先打开 Xcode 完成初始化，然后重新运行本脚本。"
  open_if_allowed "$XCODE_APP"
  exit 3
}

locate_xcodeproj() {
  find "$XCODE_PROJECT_DIR" -maxdepth 2 -name '*.xcodeproj' -print -quit 2>/dev/null || true
}

create_or_reuse_project() {
  local xcodeproj
  xcodeproj="$(locate_xcodeproj)"
  if [[ -n "$xcodeproj" ]]; then
    log "已存在 Xcode 工程，跳过转换：$xcodeproj"
    printf '%s\n' "$xcodeproj"
    return 0
  fi

  mkdir -p "$XCODE_PROJECT_DIR"
  log "开始转换 Safari Web Extension 工程..."
  DEVELOPER_DIR="$XCODE_DEV_DIR" xcrun safari-web-extension-converter "$EXT_DIR" \
    --project-location "$XCODE_PROJECT_DIR" \
    --app-name "$APP_NAME" \
    --bundle-identifier "$BUNDLE_ID" \
    --no-open \
    1>&2

  xcodeproj="$(locate_xcodeproj)"
  if [[ -z "$xcodeproj" ]]; then
    fail "转换完成后仍未找到 .xcodeproj，请检查 $XCODE_PROJECT_DIR"
  fi

  printf '%s\n' "$xcodeproj"
}

print_next_steps() {
  local xcodeproj="$1"

  cat <<EOF

安装脚本已完成自动阶段。

下一步请在 Xcode 中完成以下动作：
1. 打开工程：$xcodeproj
2. 在 App target 和 Extension target 的 Signing & Capabilities 中选择你的 Apple ID Team
3. 选择 macOS 运行目标后执行 Run
4. 首次运行后，打开 Safari
5. Safari -> 设置 -> 高级 -> 勾选“在菜单栏中显示开发菜单”
6. Safari -> 开发 -> 勾选“允许未签名扩展”
7. Safari -> 设置 -> 扩展 -> 启用 DS Session Downloader
8. 允许访问 chat.deepseek.com

本机实际路径：
- 项目根目录：$PROJECT_ROOT
- 扩展目录：$EXT_DIR
- Xcode 输出目录：$XCODE_PROJECT_DIR
EOF
}

main() {
  log "使用项目目录：$PROJECT_ROOT"
  require_file "$EXT_DIR/manifest.json"
  require_file "$EXT_DIR/content.js"
  require_file "$EXT_DIR/popup.html"
  require_file "$EXT_DIR/popup.js"
  require_file "$EXT_DIR/popup.css"
  require_file "$EXT_DIR/background.js"

  ensure_placeholder_icons
  ensure_xcode
  ensure_converter

  local xcodeproj
  xcodeproj="$(create_or_reuse_project)"

  log "打开 Xcode 工程：$xcodeproj"
  if [[ "$NO_OPEN" != "1" ]]; then
    open "$xcodeproj"
  fi

  print_next_steps "$xcodeproj"
}

main "$@"
