"""Minimal pure-Python PDF 1.4 generator for academic reports."""
from __future__ import annotations

from io import BytesIO


def _escape_pdf_text(value: str) -> str:
    safe = value.encode("latin-1", errors="replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build_report_pdf(title: str, subtitle: str, lines: list[str]) -> BytesIO:
    """Render a multi-page Helvetica PDF report and return an in-memory BytesIO buffer."""
    lines_per_page = 44
    chunks = [lines[i : i + lines_per_page] for i in range(0, max(1, len(lines)), lines_per_page)]
    if not lines:
        chunks = [["No records matched the selected filters."]]

    objects: list[bytes] = []

    def add_obj(body: str | bytes) -> int:
        raw = body.encode("latin-1") if isinstance(body, str) else body
        objects.append(raw)
        return len(objects)

    font_regular_id = add_obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    font_bold_id = add_obj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

    pages_placeholder_id = add_obj("")  # patched later
    page_ids: list[int] = []

    for page_idx, page_lines in enumerate(chunks, start=1):
        cmds: list[str] = ["BT"]
        y = 755
        if page_idx == 1:
            cmds.append(f"/F2 16 Tf 45 {y} Td ({_escape_pdf_text(title)}) Tj")
            y -= 20
            cmds.append(f"/F1 10 Tf 45 {y} Td ({_escape_pdf_text(subtitle)}) Tj")
            y -= 22
        else:
            cmds.append(f"/F2 12 Tf 45 {y} Td ({_escape_pdf_text(title)} - Page {page_idx}) Tj")
            y -= 24

        cmds.append("/F1 9 Tf")
        for line in page_lines:
            cmds.append(f"1 0 0 1 45 {y} Tm ({_escape_pdf_text(line[:110])}) Tj")
            y -= 15

        cmds.append(f"1 0 0 1 45 30 Tm (EduTrack AI Report  |  Page {page_idx} of {len(chunks)}) Tj")
        cmds.append("ET")
        stream_str = "\n".join(cmds)
        content_id = add_obj(
            f"<< /Length {len(stream_str.encode('latin-1'))} >>\nstream\n{stream_str}\nendstream"
        )
        page_id = add_obj(
            f"<< /Type /Page /Parent {pages_placeholder_id} 0 R "
            f"/MediaBox [0 0 612 792] "
            f"/Resources << /Font << /F1 {font_regular_id} 0 R /F2 {font_bold_id} 0 R >> >> "
            f"/Contents {content_id} 0 R >>"
        )
        page_ids.append(page_id)

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[pages_placeholder_id - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("latin-1")
    catalog_id = add_obj(f"<< /Type /Catalog /Pages {pages_placeholder_id} 0 R >>")

    out = BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for idx, obj in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{idx} 0 obj\n".encode("latin-1"))
        out.write(obj)
        out.write(b"\nendobj\n")

    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "latin-1"
        )
    )
    out.seek(0)
    return out
