#!/usr/bin/env python3
"""
将 docs/GAME_DESIGN_AND_DEV_DOC.md 导出为原生 Microsoft Word (.docx) 排版文档（零外部依赖）：
- 100% 标准 OOXML 结构，完整兼容 Microsoft Word / WPS / Apple Pages；
- 内置原生 Heading1/2/3 大纲样式（侧边导航窗格自动生效）、精美封面与四猫原画、
  暖色表格（重复表头 + 防跨页断行 + 斑马纹）、引用块、代码块、页眉与自动页码页脚。
"""
import os
import re
import zipfile
from xml.sax.saxutils import escape

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC_MD = os.path.join(ROOT, "docs", "GAME_DESIGN_AND_DEV_DOC.md")
OUT_DIR = os.path.join(ROOT, "docs", "exports")
OUT_DOCX = os.path.join(OUT_DIR, "快把猫收进箱子-游戏设计方案与开发文档.docx")

os.makedirs(OUT_DIR, exist_ok=True)

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
PIC_NS = "http://schemas.openxmlformats.org/drawingml/2006/picture"


def xml_text(s: str) -> str:
    return escape(s).replace("\t", "    ")


def clean_md_links(s: str) -> str:
    # Keep readable text for local file:// and internal anchors
    s = re.sub(r"\[([^\]]+)\]\(file://[^)]+\)", r"`\1`", s)
    s = re.sub(r"\[([^\]]+)\]\(#[^)]+\)", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", s)
    return s


def build_runs(text: str, base_color: str = "4A3326", base_size: int = 20, bold_default: bool = False) -> str:
    """Parse **bold**, `code`, and <br> into OOXML w:r elements."""
    text = clean_md_links(text)
    parts = re.split(r"(<br\s*/?>)", text, flags=re.IGNORECASE)
    out = []
    for part in parts:
        if re.fullmatch(r"<br\s*/?>", part, flags=re.IGNORECASE):
            out.append("<w:r><w:br/></w:r>")
            continue
        # Tokenize `code` and **bold**
        tokens = re.split(r"(`[^`]+`|\*\*[^*]+\*\*)", part)
        for tok in tokens:
            if not tok:
                continue
            if tok.startswith("`") and tok.endswith("`") and len(tok) >= 2:
                inner = tok[1:-1]
                out.append(
                    f'<w:r><w:rPr>'
                    f'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="PingFang SC"/>'
                    f'<w:color w:val="9E4F16"/>'
                    f'<w:sz w:val="{max(16, base_size - 2)}"/><w:szCs w:val="{max(16, base_size - 2)}"/>'
                    f'<w:shd w:val="clear" w:color="auto" w:fill="FBF2E4"/>'
                    f'</w:rPr><w:t xml:space="preserve">{xml_text(inner)}</w:t></w:r>'
                )
            elif tok.startswith("**") and tok.endswith("**") and len(tok) >= 4:
                inner = tok[2:-2]
                out.append(
                    f'<w:r><w:rPr>'
                    f'<w:rFonts w:ascii="PingFang SC" w:hAnsi="PingFang SC" w:eastAsia="PingFang SC"/>'
                    f'<w:b/><w:color w:val="3F2416"/>'
                    f'<w:sz w:val="{base_size}"/><w:szCs w:val="{base_size}"/>'
                    f'</w:rPr><w:t xml:space="preserve">{xml_text(inner)}</w:t></w:r>'
                )
            else:
                b_tag = "<w:b/>" if bold_default else ""
                out.append(
                    f'<w:r><w:rPr>'
                    f'<w:rFonts w:ascii="PingFang SC" w:hAnsi="PingFang SC" w:eastAsia="PingFang SC"/>'
                    f'{b_tag}<w:color w:val="{base_color}"/>'
                    f'<w:sz w:val="{base_size}"/><w:szCs w:val="{base_size}"/>'
                    f'</w:rPr><w:t xml:space="preserve">{xml_text(tok)}</w:t></w:r>'
                )
    return "".join(out)


def make_paragraph(runs_xml: str, style: str = None, space_before: int = 60, space_after: int = 110,
                   line: int = 340, align: str = None, indent_left: int = 0,
                   shd_fill: str = None, left_border: str = None, bottom_border: str = None,
                   keep_next: bool = False, page_break_before: bool = False) -> str:
    ppr = []
    if style:
        ppr.append(f'<w:pStyle w:val="{style}"/>')
    if keep_next:
        ppr.append("<w:keepNext/>")
    if page_break_before:
        ppr.append("<w:pageBreakBefore/>")
    if left_border or bottom_border:
        b = []
        if left_border:
            b.append(f'<w:left w:val="single" w:sz="24" w:space="10" w:color="{left_border}"/>')
        if bottom_border:
            b.append(f'<w:bottom w:val="single" w:sz="8" w:space="4" w:color="{bottom_border}"/>')
        ppr.append(f'<w:pBdr>{"".join(b)}</w:pBdr>')
    if shd_fill:
        ppr.append(f'<w:shd w:val="clear" w:color="auto" w:fill="{shd_fill}"/>')
    ppr.append(f'<w:spacing w:before="{space_before}" w:after="{space_after}" w:line="{line}" w:lineRule="auto"/>')
    if indent_left:
        ppr.append(f'<w:ind w:left="{indent_left}"/>')
    if align:
        ppr.append(f'<w:jc w:val="{align}"/>')
    return f'<w:p><w:pPr>{"".join(ppr)}</w:pPr>{runs_xml}</w:p>'


def make_inline_image_run(rid: str, docpr_id: int, width_emu: int, height_emu: int, name: str) -> str:
    return (
        f'<w:r><w:drawing>'
        f'<wp:inline distT="0" distB="0" distL="0" distR="0">'
        f'<wp:extent cx="{width_emu}" cy="{height_emu}"/>'
        f'<wp:docPr id="{docpr_id}" name="{xml_text(name)}"/>'
        f'<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>'
        f'<a:graphic><a:graphicData uri="{PIC_NS}">'
        f'<pic:pic>'
        f'<pic:nvPicPr><pic:cNvPr id="{docpr_id}" name="{xml_text(name)}"/><pic:cNvPicPr/></pic:nvPicPr>'
        f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{width_emu}" cy="{height_emu}"/></a:xfrm>'
        f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
        f'</pic:pic>'
        f'</a:graphicData></a:graphic>'
        f'</wp:inline></w:drawing></w:r>'
    )


def make_table(headers, aligns, rows) -> str:
    # Usable A4 content width with 2.0cm margins ≈ 17.0cm = 9638 dxa
    total_w = 9600
    ncols = len(headers)
    # Estimate column weights by average content length
    weights = []
    for c in range(ncols):
        max_len = len(re.sub(r"[`*<>]", "", headers[c]))
        for r in rows:
            val = r[c] if c < len(r) else ""
            plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", val)
            plain = re.sub(r"[`*]|<br\s*/?>", "", plain)
            max_len = max(max_len, min(42, len(plain)))
        weights.append(max(4, min(32, max_len)))
    sum_w = sum(weights)
    col_widths = [max(520, int(total_w * w / sum_w)) for w in weights]
    # Normalize exact sum
    diff = total_w - sum(col_widths)
    col_widths[-1] += diff

    font_sz = 16 if ncols >= 7 else 18
    tbl_grid = "".join(f'<w:gridCol w:w="{w}"/>' for w in col_widths)

    def make_cell(text: str, width: int, is_header: bool, align: str, row_idx: int) -> str:
        fill = "FAE8CD" if is_header else ("FFFAF3" if row_idx % 2 == 1 else "FFFFFF")
        jc = {"center": "center", "right": "right"}.get(align, "left")
        runs = build_runs(text, base_color="4F2F1E" if is_header else "4A3326", base_size=font_sz, bold_default=is_header)
        return (
            f'<w:tc><w:tcPr>'
            f'<w:tcW w:w="{width}" w:type="dxa"/>'
            f'<w:shd w:val="clear" w:color="auto" w:fill="{fill}"/>'
            f'<w:tcMar><w:top w:w="75" w:type="dxa"/><w:bottom w:w="75" w:type="dxa"/>'
            f'<w:left w:w="95" w:type="dxa"/><w:right w:w="95" w:type="dxa"/></w:tcMar>'
            f'<w:vAlign w:val="center"/>'
            f'</w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="260" w:lineRule="auto"/><w:jc w:val="{jc}"/></w:pPr>{runs}</w:p>'
            f'</w:tc>'
        )

    tr_xml = []
    # Header row (repeats across pages)
    hcells = "".join(make_cell(headers[c], col_widths[c], True, aligns[c] if c < len(aligns) else "left", 0) for c in range(ncols))
    tr_xml.append(f'<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>{hcells}</w:tr>')

    for r_idx, r in enumerate(rows):
        cells = "".join(
            make_cell(r[c] if c < len(r) else "", col_widths[c], False, aligns[c] if c < len(aligns) else "left", r_idx)
            for c in range(ncols)
        )
        tr_xml.append(f'<w:tr><w:trPr><w:cantSplit/></w:trPr>{cells}</w:tr>')

    return (
        f'<w:tbl><w:tblPr>'
        f'<w:tblW w:w="{total_w}" w:type="dxa"/>'
        f'<w:tblLayout w:type="fixed"/>'
        f'<w:tblBorders>'
        f'<w:top w:val="single" w:sz="8" w:space="0" w:color="E2C8A4"/>'
        f'<w:left w:val="single" w:sz="6" w:space="0" w:color="E2C8A4"/>'
        f'<w:bottom w:val="single" w:sz="8" w:space="0" w:color="E2C8A4"/>'
        f'<w:right w:val="single" w:sz="6" w:space="0" w:color="E2C8A4"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="ECDAC0"/>'
        f'<w:insideV w:val="single" w:sz="4" w:space="0" w:color="ECDAC0"/>'
        f'</w:tblBorders></w:tblPr>'
        f'<w:tblGrid>{tbl_grid}</w:tblGrid>'
        f'{"".join(tr_xml)}</w:tbl>'
        f'<w:p><w:pPr><w:spacing w:before="0" w:after="100"/></w:pPr></w:p>'
    )


def build_cover_xml() -> str:
    blocks = []
    # Top brand header line
    blocks.append(make_paragraph(
        build_runs("深圳泰裤辣网络科技有限公司  ·  产品设计与技术研发总文档（v1.0.1）", base_color="9A6C4C", base_size=19, bold_default=True),
        space_before=120, space_after=480, bottom_border="E2C8A4", align="center"
    ))
    blocks.append(make_paragraph(
        build_runs("微信小游戏 · 日系水彩治愈收纳解谜", base_color="B46A24", base_size=22, bold_default=True),
        space_before=360, space_after=140, align="center"
    ))
    blocks.append(make_paragraph(
        build_runs("《快把猫收进箱子》", base_color="4F2F1E", base_size=56, bold_default=True),
        space_before=120, space_after=120, line=420, align="center"
    ))
    blocks.append(make_paragraph(
        build_runs("完整游戏设计方案与全模块开发文档", base_color="8C5C3E", base_size=28, bold_default=True),
        space_before=40, space_after=360, align="center"
    ))

    # 4-cat mascot row inside borderless centered table
    emu = 960000  # ~2.66 cm square
    cats = [
        ("rIdImg1", 101, "奥利奥", "奶牛猫 · 客厅老大"),
        ("rIdImg2", 102, "煤球", "燕尾服 · 纸箱刺客"),
        ("rIdImg3", 103, "团子", "灰白短毛 · 毛线专家"),
        ("rIdImg4", 104, "汤圆", "银渐层 · 傲娇团宠"),
    ]
    cat_cells = []
    for rid, dpid, nm, role in cats:
        img_p = make_paragraph(make_inline_image_run(rid, dpid, emu, emu, nm), space_before=60, space_after=40, align="center")
        nm_p = make_paragraph(build_runs(nm, base_color="5B3A29", base_size=20, bold_default=True), space_before=20, space_after=20, line=240, align="center")
        rl_p = make_paragraph(build_runs(role, base_color="9C7254", base_size=15), space_before=0, space_after=60, line=220, align="center")
        cat_cells.append(
            f'<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/>'
            f'<w:shd w:val="clear" w:color="auto" w:fill="FFF8ED"/>'
            f'<w:tcMar><w:top w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/>'
            f'<w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tcMar></w:tcPr>'
            f'{img_p}{nm_p}{rl_p}</w:tc>'
        )
    blocks.append(
        f'<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblLayout w:type="fixed"/>'
        f'<w:tblBorders>'
        f'<w:top w:val="single" w:sz="6" w:space="0" w:color="ECD9BC"/>'
        f'<w:left w:val="single" w:sz="6" w:space="0" w:color="ECD9BC"/>'
        f'<w:bottom w:val="single" w:sz="6" w:space="0" w:color="ECD9BC"/>'
        f'<w:right w:val="single" w:sz="6" w:space="0" w:color="ECD9BC"/>'
        f'<w:insideV w:val="single" w:sz="12" w:space="0" w:color="FFFFFF"/>'
        f'</w:tblBorders></w:tblPr>'
        f'<w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>'
        f'<w:tr><w:trPr><w:cantSplit/></w:trPr>{"".join(cat_cells)}</w:tr></w:tbl>'
    )

    blocks.append(make_paragraph("", space_before=240, space_after=240))

    # Metadata summary table
    meta_rows = [
        ["游戏引擎", "Cocos Creator 3.8.8 + TypeScript", "商业模式", "纯单机 IAA（仅激励视频、零内购）"],
        ["核心体量", "13 主线关 × 5 玩法模式 × 6 大机关", "养成体系", "4 猫双面技能 · 12 成就 · 4 客厅小物"],
        ["质量防线", "157 项自动测试 · 求解器永不死局", "适龄合规", "8+ · 零个人信息收集 · 隐私双兜底"],
        ["在线试玩", "https://youmimier.github.io/lianmao-yiqishou/", "文档版本", "v1.0.1（同步自 main 主干）"],
    ]
    blocks.append(make_table(["项目属性", "当前配置", "项目属性", "当前配置"], ["center", "left", "center", "left"], meta_rows))

    # Page break after cover
    blocks.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
    return "".join(blocks)


def parse_markdown_to_ooxml(md: str) -> str:
    lines = md.replace("\r\n", "\n").split("\n")
    out = []
    i = 0
    skipped_h1 = False
    skipped_meta = False
    h2_count = 0

    while i < len(lines):
        line = lines[i]

        if not skipped_h1 and line.startswith("# "):
            skipped_h1 = True
            i += 1
            continue
        if skipped_h1 and not skipped_meta and line.strip() == "":
            i += 1
            continue
        if skipped_h1 and not skipped_meta and line.startswith("> "):
            while i < len(lines) and lines[i].startswith(">"):
                i += 1
            skipped_meta = True
            continue
        if line.strip() in ("", "---"):
            i += 1
            continue

        # Code block (supports both top-level and indented fences inside lists)
        if line.strip().startswith("```"):
            i += 1
            buf = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                buf.append(re.sub(r"^ {1,3}", "", lines[i]))
                i += 1
            i += 1
            code_runs = []
            for idx, cl in enumerate(buf):
                if idx > 0:
                    code_runs.append("<w:r><w:br/></w:r>")
                code_runs.append(
                    f'<w:r><w:rPr>'
                    f'<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="PingFang SC"/>'
                    f'<w:color w:val="4F3524"/><w:sz w:val="16"/><w:szCs w:val="16"/>'
                    f'</w:rPr><w:t xml:space="preserve">{xml_text(cl)}</w:t></w:r>'
                )
            out.append(make_paragraph(
                "".join(code_runs), space_before=100, space_after=140, line=240,
                indent_left=160, shd_fill="FCF7EF", left_border="D49654"
            ))
            continue

        # Headings
        hm = re.match(r"^(#{2,4})\s+(.*)$", line)
        if hm:
            lvl = len(hm.group(1))
            title = hm.group(2).strip()
            if lvl == 2:
                h2_count += 1
                out.append(make_paragraph(
                    build_runs(title, base_color="4F2F1E", base_size=28, bold_default=True),
                    style="Heading1",
                    space_before=280 if h2_count > 1 else 60,
                    space_after=140,
                    line=340,
                    shd_fill="FFF6E8",
                    left_border="EE9A48",
                    bottom_border="F0DEC4",
                    keep_next=True,
                    page_break_before=(h2_count == 2),  # Start Chapter 1 cleanly after TOC page
                ))
            elif lvl == 3:
                out.append(make_paragraph(
                    build_runs(title, base_color="B4601C", base_size=23, bold_default=True),
                    style="Heading2", space_before=200, space_after=100, line=320,
                    bottom_border="EDD8BA", keep_next=True
                ))
            else:
                out.append(make_paragraph(
                    build_runs(title, base_color="5B3A29", base_size=21, bold_default=True),
                    style="Heading3", space_before=140, space_after=80, line=300, keep_next=True
                ))
            i += 1
            continue

        # Blockquote callout
        if line.startswith("> "):
            q = []
            while i < len(lines) and lines[i].startswith(">"):
                q.append(re.sub(r"^>\s?", "", lines[i]))
                i += 1
            out.append(make_paragraph(
                build_runs("<br>".join(q), base_color="6B4832", base_size=19),
                space_before=100, space_after=140, line=320, indent_left=180,
                shd_fill="FFF8ED", left_border="EE9A48"
            ))
            continue

        # Markdown Table
        if line.strip().startswith("|") and i + 1 < len(lines) and re.match(r"^\|[\s:-]+\|", lines[i + 1].strip()):
            def split_row(r: str):
                return [c.strip() for c in r.strip().strip("|").split("|")]
            headers = split_row(line)
            aligns = []
            for a in split_row(lines[i + 1]):
                if a.startswith(":") and a.endswith(":"):
                    aligns.append("center")
                elif a.endswith(":"):
                    aligns.append("right")
                else:
                    aligns.append("left")
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            out.append(make_table(headers, aligns, rows))
            continue

        # Bullet / Numbered list
        lm = re.match(r"^(\s*)([-*]|\d+\.)\s+(.*)$", line)
        if lm:
            indent = len(lm.group(1))
            marker = lm.group(2)
            content = lm.group(3)
            prefix = f"{marker} " if re.match(r"^\d+\.$", marker) else ("▪ " if indent >= 2 else "• ")
            ind_dxa = 560 if indent >= 2 else 280
            out.append(make_paragraph(
                build_runs(prefix + content, base_color="4A3326", base_size=20),
                space_before=40, space_after=60, line=320, indent_left=ind_dxa
            ))
            i += 1
            continue

        # Paragraph
        p_lines = []
        while (
            i < len(lines)
            and lines[i].strip() not in ("", "---")
            and not lines[i].startswith("#")
            and not lines[i].strip().startswith("```")
            and not lines[i].startswith("> ")
            and not lines[i].strip().startswith("|")
            and not re.match(r"^\s*([-*]|\d+\.)\s+", lines[i])
        ):
            p_lines.append(lines[i])
            i += 1
        out.append(make_paragraph(build_runs(" ".join(p_lines), base_color="4A3326", base_size=20), space_before=60, space_after=110, line=340))

    return "".join(out)


CONTENT_TYPES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>"""

ROOT_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""

DOC_RELS_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/cow_idle.png"/>
  <Relationship Id="rIdImg2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/tux_idle.png"/>
  <Relationship Id="rIdImg3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/grey_idle.png"/>
  <Relationship Id="rIdImg4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/silver_idle.png"/>
</Relationships>"""

STYLES_XML = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="{W_NS}">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="PingFang SC" w:hAnsi="PingFang SC" w:eastAsia="PingFang SC"/>
      <w:color w:val="4A3326"/><w:sz w:val="20"/><w:szCs w:val="20"/>
    </w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="0"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:color w:val="4F2F1E"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="1"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:color w:val="B4601C"/><w:sz w:val="23"/><w:szCs w:val="23"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="2"/><w:keepNext/></w:pPr>
    <w:rPr><w:b/><w:color w:val="5B3A29"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>
  </w:style>
</w:styles>"""

HEADER_XML = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="{W_NS}">
  <w:p>
    <w:pPr>
      <w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="EAD8BE"/></w:pBdr>
      <w:jc w:val="right"/>
    </w:pPr>
    <w:r><w:rPr><w:rFonts w:eastAsia="PingFang SC"/><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr>
      <w:t>《快把猫收进箱子》完整游戏设计方案与开发文档  ·  v1.0.1</w:t>
    </w:r>
  </w:p>
</w:hdr>"""

FOOTER_XML = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="{W_NS}">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr><w:rFonts w:eastAsia="PingFang SC"/><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">深圳泰裤辣网络科技有限公司  ·  第 </w:t></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>
    <w:r><w:rPr><w:rFonts w:eastAsia="PingFang SC"/><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve"> 页 / 共 </w:t></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> NUMPAGES </w:instrText></w:r>
    <w:r><w:rPr><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>
    <w:r><w:rPr><w:rFonts w:eastAsia="PingFang SC"/><w:color w:val="A07C60"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve"> 页</w:t></w:r>
  </w:p>
</w:ftr>"""


def main():
    with open(SRC_MD, "r", encoding="utf-8") as f:
        md = f.read()

    body_xml = build_cover_xml() + parse_markdown_to_ooxml(md)

    document_xml = (
        f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{W_NS}" xmlns:r="{R_NS}" xmlns:wp="{WP_NS}" xmlns:a="{A_NS}" xmlns:pic="{PIC_NS}">'
        f'<w:body>'
        f'{body_xml}'
        f'<w:sectPr>'
        f'<w:headerReference w:type="default" r:id="rIdHeader"/>'
        f'<w:footerReference w:type="default" r:id="rIdFooter"/>'
        f'<w:titlePg/>'
        f'<w:pgSz w:w="11906" w:h="16838"/>'
        f'<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="680" w:footer="680" w:gutter="0"/>'
        f'</w:sectPr>'
        f'</w:body></w:document>'
    )

    # Validate XML well-formedness strictly before writing!
    import xml.etree.ElementTree as ET
    for nm, xml_str in [
        ("Content_Types", CONTENT_TYPES_XML),
        ("root_rels", ROOT_RELS_XML),
        ("doc_rels", DOC_RELS_XML),
        ("styles", STYLES_XML),
        ("header1", HEADER_XML),
        ("footer1", FOOTER_XML),
        ("document", document_xml),
    ]:
        ET.fromstring(xml_str.encode("utf-8"))

    cat_dir = os.path.join(ROOT, "assets", "resources", "images", "cat")
    with zipfile.ZipFile(OUT_DOCX, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", CONTENT_TYPES_XML)
        zf.writestr("_rels/.rels", ROOT_RELS_XML)
        zf.writestr("word/_rels/document.xml.rels", DOC_RELS_XML)
        zf.writestr("word/styles.xml", STYLES_XML)
        zf.writestr("word/header1.xml", HEADER_XML)
        zf.writestr("word/footer1.xml", FOOTER_XML)
        zf.writestr("word/document.xml", document_xml)
        for img_name in ["cow_idle.png", "tux_idle.png", "grey_idle.png", "silver_idle.png"]:
            zf.write(os.path.join(cat_dir, img_name), f"word/media/{img_name}")

    kb = os.path.getsize(OUT_DOCX) / 1024
    print(f"已导出 Word (.docx): {OUT_DOCX} ({kb:.1f} KB)")


if __name__ == "__main__":
    main()
