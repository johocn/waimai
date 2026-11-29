#!/usr/bin/env python3
"""
生成「江湖」死信箱场景的【占位图集】。

目的：让精灵链路真正跑通一遍（probeArt -> loadArt -> 按帧名取精灵）。
      美术同学后续按 FRAMES 帧名整体替换 dd-atlas.png / dd-atlas.json 即可，
      逻辑 / 坐标一行不用动。

用法：
    python scripts/gen-placeholder-atlas.py
产出：
    src/static/jianghu/dd-atlas.png
    src/static/jianghu/dd-atlas.json   （Phaser atlas JSON Array 格式）

帧名必须和 src/pkg-jianghu/scene/assets.ts 的 FRAMES 一致。
"""
import json
import os
from PIL import Image, ImageDraw

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "src", "static", "jianghu")
ATLAS_W, ATLAS_H = 512, 512

# 每帧：相对图集的矩形 + 一个绘制函数（在独立透明层上画，再贴回图集）
# (name, x, y, w, h, draw_fn)
FRAMES = []


def frame(name, x, y, w, h, draw_fn):
    FRAMES.append((name, x, y, w, h, draw_fn))


# ---------- 绘制工具 ----------
def new_layer(w, h):
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def rrect(d, box, r, fill, outline=None, ow=2):
    d.rounded_rectangle(box, radius=r, fill=fill, outline=outline, width=ow)


def ellipse(d, box, fill, outline=None, ow=2):
    d.ellipse(box, fill=fill, outline=outline, width=ow)


# ---------- 树 ----------
def draw_tree_healthy(w, h):
    img, d = new_layer(w, h)
    trunk = (110, 75, 45, 255)
    canopy = (60, 150, 70, 255)
    dark = (40, 110, 50, 255)
    # 树干
    d.rectangle([w // 2 - 12, int(h * 0.45), w // 2 + 12, h], fill=trunk)
    # 树冠（三层椭圆）
    ellipse(d, [10, 10, w - 10, int(h * 0.6)], canopy, dark, 3)
    ellipse(d, [25, 35, w - 25, int(h * 0.7)], canopy)
    return img


def draw_tree_peeled(w, h):
    img, d = new_layer(w, h)
    trunk = (110, 75, 45, 255)
    peel = (200, 170, 120, 255)  # 剥皮露白
    canopy = (60, 150, 70, 255)
    dark = (40, 110, 50, 255)
    d.rectangle([w // 2 - 12, int(h * 0.45), w // 2 + 12, h], fill=trunk)
    # 剥皮竖条
    d.rectangle([w // 2 - 4, int(h * 0.45), w // 2 + 4, h], fill=peel)
    ellipse(d, [10, 10, w - 10, int(h * 0.6)], canopy, dark, 3)
    ellipse(d, [25, 35, w - 25, int(h * 0.7)], canopy)
    return img


def draw_tree_felled(w, h):
    img, d = new_layer(w, h)
    trunk = (110, 75, 45, 255)
    stump = (90, 60, 35, 255)
    # 倒下的树干（横躺）
    rrect(d, [10, int(h * 0.62), w - 10, int(h * 0.78)], 16, trunk, (70, 45, 25), 3)
    # 树桩
    rrect(d, [w // 2 - 18, int(h * 0.55), w // 2 + 18, h - 6], 12, stump, (60, 38, 20), 3)
    ellipse(d, [w // 2 - 14, int(h * 0.55), w // 2 + 14, int(h * 0.62)], (150, 110, 70, 255))
    return img


# ---------- 凉亭 ----------
def draw_pavilion_ok(w, h):
    img, d = new_layer(w, h)
    roof = (90, 120, 130, 255)
    roof_d = (60, 85, 95, 255)
    post = (120, 85, 50, 255)
    # 顶
    d.polygon([(w // 2, 6), (6, int(h * 0.45)), (w - 6, int(h * 0.45))], fill=roof, outline=roof_d)
    # 檐
    rrect(d, [2, int(h * 0.42), w - 2, int(h * 0.52)], 6, roof, roof_d, 3)
    # 柱
    d.rectangle([14, int(h * 0.5), 26, h - 6], fill=post)
    d.rectangle([w - 26, int(h * 0.5), w - 14, h - 6], fill=post)
    # 台基
    rrect(d, [6, h - 14, w - 6, h - 4], 4, (140, 120, 100, 255))
    return img


def draw_pavilion_ruined(w, h):
    img, d = new_layer(w, h)
    roof = (90, 120, 130, 255)
    roof_d = (60, 85, 95, 255)
    post = (120, 85, 50, 255)
    # 破顶（锯齿）
    d.polygon([(w // 2 - 8, 8), (w // 2, 30), (w // 2 + 10, 10), (w - 6, int(h * 0.42)),
               (w - 30, int(h * 0.5)), (10, int(h * 0.46))], fill=roof, outline=roof_d)
    rrect(d, [2, int(h * 0.42), w - 2, int(h * 0.52)], 6, (70, 70, 70, 255), (40, 40, 40), 3)
    d.rectangle([14, int(h * 0.5), 26, h - 6], fill=post)
    d.rectangle([w - 26, int(h * 0.5), w - 14, h - 6], fill=(80, 60, 40, 255))
    rrect(d, [6, h - 14, w - 6, h - 4], 4, (110, 95, 80, 255))
    return img


# ---------- 石墩 ----------
def draw_stone(w, h):
    img, d = new_layer(w, h)
    stone = (135, 135, 145, 255)
    stone_d = (95, 95, 105, 255)
    rrect(d, [6, 10, w - 6, h - 6], 12, stone, stone_d, 3)
    ellipse(d, [14, 14, w - 14, int(h * 0.5)], (160, 160, 170, 255))
    return img


# ---------- 标记石 ----------
def draw_marker(w, h):
    img, d = new_layer(w, h)
    post = (110, 75, 45, 255)
    tag = (210, 180, 120, 255)
    d.rectangle([w // 2 - 5, int(h * 0.4), w // 2 + 5, h], fill=post)
    rrect(d, [6, 6, w - 6, int(h * 0.5)], 8, tag, (150, 120, 70), 3)
    d.line([w // 2, int(h * 0.5), w // 2, int(h * 0.42)], fill=post, width=4)
    return img


# ---------- 角色（与程序化水墨小人配色一致） ----------
def draw_player(w, h):
    img, d = new_layer(w, h)
    robe = (74, 111, 165, 255)   # #4a6fa5
    sash = (200, 162, 74, 255)   # 腰带
    skin = (232, 201, 160, 255)
    hat = (138, 107, 58, 255)
    # 影
    ellipse(d, [w // 2 - 13, h - 12, w // 2 + 13, h - 2], (0, 0, 0, 80))
    # 躯干
    rrect(d, [w // 2 - 9, int(h * 0.4), w // 2 + 9, h - 6], 6, robe)
    d.rectangle([w // 2 - 9, int(h * 0.62), w // 2 + 9, int(h * 0.7)], fill=sash)
    # 头
    ellipse(d, [w // 2 - 7, int(h * 0.25), w // 2 + 7, int(h * 0.42)], skin)
    # 斗笠
    d.polygon([(w // 2 - 12, int(h * 0.32)), (w // 2 + 12, int(h * 0.32)), (w // 2, int(h * 0.12))], fill=hat)
    return img


# ---------- 草丛 ----------
def draw_grass(w, h):
    img, d = new_layer(w, h)
    g1 = (70, 120, 70, 255)
    g2 = (50, 95, 55, 255)
    d.polygon([(6, h), (16, int(h * 0.3)), (26, h)], fill=g1)
    d.polygon([(20, h), (32, int(h * 0.15)), (44, h)], fill=g2)
    d.polygon([(38, h), (50, int(h * 0.35)), (62, h)], fill=g1)
    d.polygon([(54, h), (66, int(h * 0.2)), (78, h)], fill=g2)
    return img


# ---------- 图书馆·密页传递 占位 ----------
WOOD = (120, 80, 45, 255)
WOOD_D = (85, 55, 30, 255)
BOOKS = [(178, 58, 46, 255), (31, 111, 92, 255), (200, 162, 74, 255), (70, 110, 150, 255)]


def draw_library_bookshelf(w, h):
    img, d = new_layer(w, h)
    rrect(d, [6, 6, w - 6, h - 6], 8, WOOD, WOOD_D, 4)
    rows = 3
    rh = (h - 24) / rows
    for r in range(rows):
        yy = 12 + r * rh
        d.line([10, yy + rh - 4, w - 10, yy + rh - 4], fill=WOOD_D, width=3)
        bx = 14
        while bx < w - 16:
            bw = 8 + (bx % 11)
            col = BOOKS[(bx + r) % len(BOOKS)]
            d.rectangle([bx, yy + 4, bx + bw, yy + rh - 6], fill=col)
            bx += bw + 3
    return img


def draw_library_painting(w, h):
    img, d = new_layer(w, h)
    rrect(d, [6, 6, w - 6, h - 6], 6, (60, 50, 40, 255), (30, 24, 18, 255), 5)
    rrect(d, [16, 16, w - 16, h - 16], 4, (225, 232, 220, 255))
    d.polygon([(w // 2, 22), (w - 22, h - 26), (22, h - 26)], fill=(31, 111, 92, 255))  # 远山
    d.ellipse([w // 2 - 8, 24, w // 2 + 8, 40], fill=(200, 162, 74, 255))             # 落日
    return img


def draw_library_student(w, h):
    img, d = new_layer(w, h)
    robe = (31, 111, 92, 255)
    skin = (232, 201, 160, 255)
    ellipse(d, [w // 2 - 12, h - 12, w // 2 + 12, h - 2], (0, 0, 0, 80))
    rrect(d, [w // 2 - 9, int(h * 0.4), w // 2 + 9, h - 6], 6, robe)
    ellipse(d, [w // 2 - 7, int(h * 0.25), w // 2 + 7, int(h * 0.42)], skin)
    d.polygon([(w // 2 - 10, int(h * 0.32)), (w // 2 + 10, int(h * 0.32)), (w // 2, int(h * 0.14))], fill=(138, 107, 58, 255))
    return img


def draw_library_librarian(w, h):
    img, d = new_layer(w, h)
    robe = (178, 58, 46, 255)   # 朱砂（巡查员）
    skin = (232, 201, 160, 255)
    badge = (200, 162, 74, 255)
    ellipse(d, [w // 2 - 12, h - 12, w // 2 + 12, h - 2], (0, 0, 0, 80))
    rrect(d, [w // 2 - 9, int(h * 0.4), w // 2 + 9, h - 6], 6, robe)
    ellipse(d, [w // 2 - 7, int(h * 0.25), w // 2 + 7, int(h * 0.42)], skin)
    d.rectangle([w // 2 + 4, int(h * 0.45), w // 2 + 10, int(h * 0.6)], fill=badge)  # 巡查臂章
    return img


def draw_library_table(w, h):
    img, d = new_layer(w, h)
    rrect(d, [8, int(h * 0.3), w - 8, int(h * 0.6)], 6, WOOD, WOOD_D, 4)
    d.rectangle([14, int(h * 0.6), 20, h - 6], fill=WOOD_D)
    d.rectangle([w - 20, int(h * 0.6), w - 14, h - 6], fill=WOOD_D)
    rrect(d, [16, int(h * 0.12), w - 16, int(h * 0.28)], 4, (210, 200, 180, 255))  # 桌面书堆
    return img


def draw_library_story(w, h):
    img, d = new_layer(w, h)
    rrect(d, [10, int(h * 0.5), w - 10, h - 10], 10, WOOD, WOOD_D, 4)   # 矮榻
    ellipse(d, [w // 2 - 14, int(h * 0.2), w // 2 + 14, int(h * 0.42)], (200, 162, 74, 255))  # 蒲团/茶
    d.rectangle([w // 2 - 3, int(h * 0.42), w // 2 + 3, int(h * 0.5)], fill=WOOD_D)
    return img


def draw_library_reading(w, h):
    img, d = new_layer(w, h)
    rrect(d, [8, int(h * 0.45), w - 8, int(h * 0.62)], 5, WOOD, WOOD_D, 3)   # 课桌
    d.rectangle([16, int(h * 0.62), 22, h - 6], fill=WOOD_D)
    d.rectangle([w - 22, int(h * 0.62), w - 16, h - 6], fill=WOOD_D)
    rrect(d, [w // 2 - 12, int(h * 0.12), w // 2 + 12, int(h * 0.4)], 6, (210, 200, 180, 255))  # 书
    return img


# ---------- 布局 ----------
frame("tree/healthy", 0, 0, 150, 320, draw_tree_healthy)
frame("tree/peeled", 160, 0, 150, 320, draw_tree_peeled)
frame("tree/felled", 320, 0, 150, 320, draw_tree_felled)
frame("pavilion/ok", 0, 330, 150, 150, draw_pavilion_ok)
frame("pavilion/ruined", 160, 330, 150, 150, draw_pavilion_ruined)
frame("prop/stone", 320, 330, 90, 80, draw_stone)
frame("prop/marker", 420, 330, 60, 90, draw_marker)
frame("player/idle", 320, 420, 50, 90, draw_player)
frame("prop/grass", 410, 430, 80, 50, draw_grass)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    atlas = Image.new("RGBA", (ATLAS_W, ATLAS_H), (0, 0, 0, 0))
    out_frames = []
    for name, x, y, w, h, fn in FRAMES:
        layer = fn(w, h)
        atlas.paste(layer, (x, y), layer)
        out_frames.append({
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
    meta = {
        "app": "Phaser",
        "version": "1.0",
        "image": "dd-atlas.png",
        "format": "RGBA8888",
        "size": {"w": ATLAS_W, "h": ATLAS_H},
        "scale": "1",
    }
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump({"frames": out_frames, "meta": meta}, f, ensure_ascii=False, indent=2)
    print("wrote", png_path, json_path)
    print("frames:", [fr["filename"] for fr in out_frames])


if __name__ == "__main__":
    main()
