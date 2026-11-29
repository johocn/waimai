# 学校图书馆·密页传递 —— AI 出图提示词清单

> 沿用「死信箱」已验证的工作流：在豆包/即梦出图（白底+水印无所谓）→ 按帧名丢进 `scripts/ai-art/` → `python scripts/pack-ai-atlas.py` → 刷新页面即生效，**代码零改动**。
> 统一风格前缀（每段提示词前都拼这段）：
> `Chinese ink-wash painting style, jianghu wuxia night atmosphere, flat 2D game asset sprite, single isolated object, clean fully transparent background, no floor, no cast shadow, front view, centered, subtle brush texture, soft rim light, muted earthy palette, high detail --style raw`
> 通用负面：`background, scenery, landscape, multiple objects, people, crowd, text, watermark, signature, logo, blur, lowres, 3d render, cgi, photo, realistic, heavy black outline, drop shadow, perspective tilt`

---

## 帧名 ↔ 文件名 ↔ 帧盒（务必一致）

| 逻辑键 | 图集帧名 | 丢入文件名 | 帧盒(w×h) | 锚点 |
|---|---|---|---|---|
| lib_bookshelf | `library/bookshelf` | `library-bookshelf.png` | 260×260 | 底部中心 |
| lib_painting | `library/painting` | `library-painting.png` | 240×260 | 底部中心 |
| lib_student | `library/student` | `library-student.png` | 120×220 | 底部中心 |
| lib_librarian | `library/librarian` | `library-librarian.png` | 140×220 | 底部中心 |
| lib_table | `library/table` | `library-table.png` | 220×160 | 底部中心 |
| lib_story | `library/story` | `library-story.png` | 200×180 | 底部中心 |
| lib_reading | `library/reading` | `library-reading.png` | 220×160 | 底部中心 |

> 帧盒已写入 `scripts/pack-ai-atlas.py` 的 `FRAMES` 表，超出尺寸的图会被等比缩放并底部居中（匹配代码 `origin(0.5,1)`）。

---

## 逐帧提示词

**library/bookshelf（书架）**
```
a tall wooden bookshelf full of books, multiple colored book spines (vermilion, pine-green, gold, slate-blue), Chinese ink-wash, isolated, transparent background, base at image bottom
```
- 比例 `--ar 1:1`（260×260）；锚点底部中心 → 图底留一点边别贴死。

**library/painting（背景画 / 墙画）**
```
a framed wall painting, ink-wash distant mountains and a small falling sun, Chinese ink-wash, isolated, transparent background, frame base at image bottom
```
- 比例 `--ar 1:1`（240×260）；这是**藏密页 + 含环境暗号**的关键物件，构图要“可藏”。

**library/student（学生 / 传信者）**
```
a solitary student standing front-facing, wearing a pine-green robe (hex #1F6F5C) with a thin sash, a conical straw hat, Chinese ink-wash, full body, isolated, transparent background, feet at image bottom
```
- 比例 `--ar 3:7`（120×220）；配色含松绿 `#1F6F5C`，与程序化小人色系衔接。

**library/librarian（巡逻员 / 巡查员）**
```
a librarian patrol figure standing front-facing, wearing a vermilion robe (hex #B23A2E) with a gold armband badge, serious expression, Chinese ink-wash, full body, isolated, transparent background, feet at image bottom
```
- 比例 `--ar 3:7`（140×220）；配色含朱砂 `#B23A2E` + 描金 `#C8A24A` 臂章，区别于学生。

**library/table（阅览桌 / 管理台）**
```
a wooden reading table with a small stack of books on top, Chinese ink-wash, isolated, transparent background, table base at image bottom
```
- 比例 `--ar 11:8`（220×160）。

**library/story（故事角 / 读书会角落）**
```
a low wooden tea bench with a round cushion and a small teacup, cozy reading corner, Chinese ink-wash, isolated, transparent background, base at image bottom
```
- 比例 `--ar 10:9`（200×180）。

**library/reading（阅览区 / 课桌）**
```
a simple wooden school desk with an open book on it, Chinese ink-wash, isolated, transparent background, desk base at image bottom
```
- 比例 `--ar 11:8`（220×160）。

---

## 出图后流程
1. 在豆包/即梦按上面比例出图（建议放大 2× 出图再被脚本缩进帧盒，边缘更干净），**关闭水印**。
2. 按“丢入文件名”改名，放进 `scripts/ai-art/`。
3. 跑 `python scripts/pack-ai-atlas.py`（已能自动去背/裁水印/清纸底/底对齐）。
4. 刷新死信箱（现名 学校图书馆·密页传递）页面即可看到真图替换占位。

## 与「死信箱」九帧的关系
旧九帧（树/亭/人/石/草）属于死信箱主题，**翻新后不再使用**，但 `assets.ts` 的 `FRAMES` 保留了兼容键以防旧引用；新场景只引用 `lib_*` 七帧。若想彻底清理，删掉旧九帧的 AI 源图与 `FRAMES` 旧键即可。
