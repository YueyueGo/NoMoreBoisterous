#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从设计稿生成应用图标：居中裁切成正方形 + 圆角蒙版 + 多尺寸 ico。

用法：python scripts/make-icon.py <源图> [输出目录]
"""
import os
import sys
from PIL import Image, ImageDraw

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
    os.path.expanduser('~'), '.workbuddy', 'clipboard-images',
    'clipboard-2026-12-03T02-30-48-921Z-2f4c363d.png')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'build')

SIZE = 1024          # 输出边长
RADIUS_RATIO = 0.215  # 圆角半径 / 边长（≈ iOS squircle）
SS = 4               # 蒙版超采样倍数（抗锯齿）


def rounded_mask(size: int, radius: int, ss: int = SS) -> Image.Image:
    """生成抗锯齿的圆角方形 alpha 蒙版。"""
    big = Image.new('L', (size * ss, size * ss), 0)
    d = ImageDraw.Draw(big)
    d.rounded_rectangle(
        (0, 0, size * ss - 1, size * ss - 1),
        radius=radius * ss,
        fill=255,
    )
    return big.resize((size, size), Image.LANCZOS)


def main() -> None:
    im = Image.open(SRC).convert('RGB')
    w, h = im.size
    # 取画面中心的正方形（略向内收，让云与雨滴占满图标）
    side = int(min(w, h) * 0.93)
    left = (w - side) // 2
    top = int((h - side) // 2 - h * 0.005)
    top = max(0, min(top, h - side))
    im = im.crop((left, top, left + side, top + side))
    im = im.resize((SIZE, SIZE), Image.LANCZOS)

    out = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    out.paste(im, (0, 0))
    out.putalpha(rounded_mask(SIZE, int(SIZE * RADIUS_RATIO)))

    os.makedirs(OUT, exist_ok=True)
    png = os.path.join(OUT, 'icon.png')
    out.save(png, 'PNG')

    # 供 exe / 快捷方式使用的多尺寸 ico（必须含 256 才能被资源管理器放大小图显示）
    ico = os.path.join(OUT, 'icon.ico')
    out.save(ico, 'ICO', sizes=[(16, 16), (24, 24), (32, 32), (48, 48),
                                (64, 64), (128, 128), (256, 256)])
    print(f'{png} {os.path.getsize(png)} bytes')
    print(f'{ico} {os.path.getsize(ico)} bytes')


if __name__ == '__main__':
    main()
