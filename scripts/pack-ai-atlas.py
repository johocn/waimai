#!/usr/bin/env python3
"""
把 AI 生成图（scripts/ai-art/）打包进死信箱图集。

- 有 AI 源图的帧：白底去背（泛洪，保留画内留白）→ 裁掉右下水印 →
  内容 bbox 裁剪 → 等比缩放进帧盒（底部中心对齐，配合代码里 origin(0.5,1)）。
- 没有源图的帧：沿用 gen-placeholder-atlas.py 的程序化占位绘制。

用法：
  1. 把 AI 出图按帧名放进 scripts/ai-art/：
     tree-healthy.png / tree-peeled.png / tree-felled.png / pavilion-ok.png /
     pavilion-ruined.png / prop-stone.png / prop-marker.png / player-idle.png / prop-grass.png
  2. python scripts/pack-ai-atlas.py
产出：
  src/static/jianghu/dd-atlas.png + dd-atlas.json（Phaser atlas JSON Array）
  scripts/ai-art/_preview.png（暗底预览，人工检查用）
"""
import importlib.util
import json
import os
from collections import deque

from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(HERE, "..", "src", "static", "jianghu"))
AI_DIR = os.path.join(HERE, "ai-art")
ATLAS_W, ATLAS_H = 1024, 1024
BG_THRESH = 233  # >= 视为白底

# 复用占位脚本的绘制函数（没有 AI 源图的帧继续用占位）
spec = importlib.util.spec_from_file_location("genph", os.path.join(HERE, "gen-placeholder-atlas.py"))
genph = importlib.util.module_from_spec(spec)
spec.loader.exec_module(genph)

# ── 帧布局（帧名, x, y, w, h, AI源文件名, 占位绘制fn）──────────────────
FRAMES = [
    ("tree/healthy",     0,   0, 260, 260, "tree-healthy.png",   genph.draw_tree_healthy),
    ("tree/peeled",    270,   0, 260, 260, "tree-peeled.png",    genph.draw_tree_peeled),
    ("tree/felled",    540,   0, 340, 190, "tree-felled.png",    genph.draw_tree_felled),
    ("pavilion/ok",      0, 300, 150, 150, "pavilion-ok.png",    genph.draw_pavilion_ok),
    ("pavilion/ruined",160, 300, 150, 150, "pavilion-ruined.png", genph.draw_pavilion_ruined),
    ("prop/stone",     320, 300,  90,  80, "prop-stone.png",     genph.draw_stone),
    ("prop/marker",    420, 300,  60,  90, "prop-marker.png",    genph.draw_marker),
    ("player/idle",    320, 390,  50,  90, "player-idle.png",    genph.draw_player),
    ("prop/grass",     410, 400,  80,  50, "prop-grass.png",     genph.draw_grass),
    # ── 图书馆·密页传递（无 AI 源图时走占位绘制）──
    ("library/bookshelf",   0, 520, 260, 260, "library-bookshelf.png", genph.draw_library_bookshelf),
    ("library/painting",  270, 520, 240, 260, "library-painting.png",  genph.draw_library_painting),
    ("library/student",   520, 520, 120, 220, "library-student.png",   genph.draw_library_student),
    ("library/librarian", 650, 520, 140, 220, "library-librarian.png", genph.draw_library_librarian),
    ("library/table",      0, 800, 220, 160, "library-table.png",     genph.draw_library_table),
    ("library/story",    230, 800, 200, 180, "library-story.png",     genph.draw_library_story),
    ("library/reading",  440, 800, 220, 160, "library-reading.png",   genph.draw_library_reading),
]


def erase_watermark(img: Image.Image) -> None:
    """右下角水印区填白（内容边界之外，不伤主体）。"""
    w, h = img.size
    d = ImageDraw.Draw(img)
    d.rectangle([int(w * 0.84), int(h * 0.86), w - 1, h - 1], fill=(255, 255, 255, 255))


def remove_white_bg(img: Image.Image) -> Image.Image:
    """从四边泛洪吃掉连通白底；画内部的留白不受影响。"""
    img = img.convert("RGBA")
    w, h = img.size
    px = img.load()

    def is_bg(p) -> bool:
        return p[0] >= BG_THRESH and p[1] >= BG_THRESH and p[2] >= BG_THRESH

    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not seen[y * w + x] and is_bg(px[x, y]):
                seen[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not seen[y * w + x] and is_bg(px[x, y]):
                seen[y * w + x] = 1
                q.append((x, y))
    while q:
        x, y = q.popleft()
        px[x, y] = (255, 255, 255, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h:
                i = ny * w + nx
                if not seen[i] and is_bg(px[nx, ny]):
                    seen[i] = 1
                    q.append((nx, ny))
    return img


def remove_paper_pockets(img: Image.Image) -> None:
    """全局清掉封闭在叶缝里的纸底口袋（中性白才判纸底，暖色高光/奶油色保留）。"""
    w, h = img.size
    px = img.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if min(r, g, b) >= 225 and (max(r, g, b) - min(r, g, b)) <= 18:
                px[x, y] = (r, g, b, 0)


def cleanup_edge(img: Image.Image) -> None:
    """清掉去背后残留的孤立白噪点 / 白色残边。"""
    w, h = img.size
    px = img.load()
    drops = []
    for y in range(h):
        for x in range(w):
            p = px[x, y]
            if p[3] == 0:
                continue
            trans = light = 0
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1),
                           (x + 1, y + 1), (x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1)):
                if not (0 <= nx < w and 0 <= ny < h):
                    trans += 1
                    continue
                n = px[nx, ny]
                if n[3] == 0:
                    trans += 1
                elif n[0] >= BG_THRESH and n[1] >= BG_THRESH and n[2] >= BG_THRESH:
                    light += 1
            if trans >= 7 or (light >= 5 and trans >= 2):
                drops.append((x, y))
    for x, y in drops:
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, 0)


def fit_bottom_center(img: Image.Image, box_w: int, box_h: int) -> Image.Image:
    """内容 bbox 裁剪后等比缩放，底部中心对齐（匹配 origin 0.5,1 锚点）。"""
    alpha = img.split()[3]
    bbox = alpha.getbbox()
    if bbox:
        img = img.crop(bbox)
    w, h = img.size
    s = min(box_w / w, box_h / h)
    nw, nh = max(1, int(w * s)), max(1, int(h * s))
    img = img.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
    canvas.paste(img, ((box_w - nw) // 2, box_h - nh), img)
    return canvas


def process_ai(path: str, box_w: int, box_h: int, dbg: str = "") -> Image.Image:
    img = Image.open(path)
    erase_watermark(img)
    img = remove_white_bg(img)
    remove_paper_pockets(img)
    for _ in range(3):  # 多轮迭代，侵蚀叶缝里的白色残点
        cleanup_edge(img)
    alpha = img.split()[3]
    bbox = alpha.getbbox()
    if bbox:
        img = img.crop(bbox)
    if dbg:  # 调试图：原始分辨率内容铺在暗底上，检查去背是否误伤
        bg = Image.new("RGBA", img.size, (10, 20, 34, 255))
        bg.alpha_composite(img)
        bg.convert("RGB").save(os.path.join(AI_DIR, f"_dbg-{dbg}.png"))
    return fit_bottom_center(img, box_w, box_h)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    atlas = Image.new("RGBA", (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
    frames_json = []
    used_ai = []
    for name, x, y, w, h, src, draw_fn in FRAMES:
        src_path = os.path.join(AI_DIR, src)
        if os.path.isfile(src_path):
            layer = process_ai(src_path, w, h, dbg=name.replace("/", "-"))
            used_ai.append(name)
        else:
            layer = draw_fn(w, h)
        atlas.paste(layer, (x, y), layer)
        frames_json.append({
            "filename": name,
            "frame": {"x": x, "y": y, "w": w, "h": h},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": w, "h": h},
            "sourceSize": {"w": w, "h": h},
        })

    png_path = os.path.join(OUT_DIR, "dd-atlas.png")
    json_path = os.path.join(OUT_DIR, "dd-atlas.json")
    atlas.save(png_path, "PNG")
    meta = {"app": "pack-ai-atlas", "version": "1.0", "image": "dd-atlas.png",
            "format": "RGBA8888", "size": {"w": ATLAS_W, "h": ATLAS_H}, "scale": "1"}
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump({"frames": frames_json, "meta": meta}, f, ensure_ascii=False, indent=2)

    # 暗底预览（模拟场景背景色 #0a1422），供人工检查去背效果
    preview = Image.new("RGBA", (ATLAS_W, ATLAS_H), (10, 20, 34, 255))
    preview.alpha_composite(atlas)
    preview.convert("RGB").save(os.path.join(AI_DIR, "_preview.png"))

    print("wrote", png_path, json_path)
    print("AI frames:", used_ai)
    print("placeholder frames:", [f[0] for f in FRAMES if f[0] not in used_ai])


if __name__ == "__main__":
    main()
