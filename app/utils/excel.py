from __future__ import annotations

from io import BytesIO

import pandas as pd
from fastapi import HTTPException, UploadFile
from openpyxl import Workbook

MAX_EXCEL_BYTES = 10 * 1024 * 1024


async def read_xlsx_dataframe(file: UploadFile, required_columns: set[str]) -> pd.DataFrame:
    """Validate an uploaded .xlsx file and ensure required columns are present."""
    if not file.filename or not file.filename.lower().endswith(".xlsx"):
        raise HTTPException(status_code=415, detail="Upload an .xlsx workbook")
    content = await file.read(MAX_EXCEL_BYTES + 1)
    if len(content) > MAX_EXCEL_BYTES:
        raise HTTPException(status_code=413, detail="Workbook exceeds the 10 MB limit")
    try:
        frame = pd.read_excel(BytesIO(content), engine="openpyxl")
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Could not read the Excel workbook") from exc
    if not required_columns.issubset(frame.columns):
        cols = ", ".join(sorted(required_columns))
        raise HTTPException(status_code=422, detail=f"Workbook must include columns: {cols}")
    return frame


def workbook_to_bytes(title: str, headers: list[str], rows: list[list[object]]) -> BytesIO:
    """Create an in-memory .xlsx workbook from headers and rows."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = title
    sheet.append(headers)
    for row in rows:
        sheet.append(row)
    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return output
