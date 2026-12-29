"""공유용 엑셀의 B~F열을 등록번호로 바로 조회할 수 있는 JSON으로 변환한다."""

import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import posixpath
import re
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
from zipfile import ZipFile


PUBLIC = Path(__file__).resolve().parents[1] / "public"
HEADERS = {"B": "등록번호", "C": "서명", "D": "저자", "E": "보존번호", "F": "소장상태"}
REGISTRATION = re.compile(r"[EWMN][0-9]{6}")
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"


def worksheet_path(archive):
    sheets = ET.fromstring(archive.read("xl/workbook.xml")).findall(f"{NS}sheets/{NS}sheet")
    if len(sheets) != 1:
        raise ValueError("목록 시트 한 개만 있는 파일이 필요합니다.")
    relation = sheets[0].attrib[REL + "id"]
    for link in ET.fromstring(archive.read("xl/_rels/workbook.xml.rels")):
        if link.get("Id") == relation and link.get("Type") == REL[1:-1] + "/worksheet":
            return posixpath.normpath(posixpath.join("xl", link.attrib["Target"])).lstrip("/")
    raise ValueError("목록 시트를 찾을 수 없습니다.")


def elements(archive, path, name):
    # 시트 전체를 DOM으로 만들지 않고 문자열 또는 행 단위로 처리한다.
    with archive.open(path) as stream:
        for _, node in ET.iterparse(stream):
            if node.tag == NS + name:
                yield node
                node.clear()


def cell_text(node):
    # 서식이 섞인 텍스트의 여러 <r> 조각을 결합하되 발음 정보는 제외한다.
    plain = node.find(NS + "t")
    if plain is not None:
        return plain.text or ""
    return "".join(t.text or "" for t in node.iterfind(f"{NS}r/{NS}t"))


def value(cell, strings):
    if cell.find(NS + "f") is not None or cell.get("t") == "e":
        raise ValueError(f"{cell.get('r')} 셀에 수식이나 오류가 있습니다. 값으로 변환하세요.")
    if cell.get("t") == "inlineStr":
        return cell_text(cell.find(NS + "is"))
    raw = cell.findtext(NS + "v", "")
    if cell.get("t") == "s":
        index = int(raw)
        if not 0 <= index < len(strings):
            raise ValueError(f"{cell.get('r')} 셀의 문자열 참조를 읽을 수 없습니다.")
        return strings[index]
    return raw


def read_books(source):
    books = {}
    with ZipFile(source, "r") as archive:
        path = worksheet_path(archive)
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            strings = [cell_text(s) for s in elements(archive, "xl/sharedStrings.xml", "si")]
        header_seen = False
        for row in elements(archive, path, "row"):
            number = int(row.attrib["r"])
            fields = {}
            for cell in row.iterfind(NS + "c"):
                col = cell.attrib["r"].rstrip("0123456789")
                if col in HEADERS:
                    fields[col] = value(cell, strings).strip()
            if number == 1 and not header_seen:
                if fields != HEADERS:
                    raise ValueError("첫 행 B~F열에 등록번호, 서명, 저자, 보존번호, 소장상태가 필요합니다.")
                header_seen = True
                continue
            if not header_seen:
                raise ValueError("첫 행의 열 이름이 누락되었습니다.")
            if not any(fields.values()):
                continue
            code = fields.get("B", "")
            if not REGISTRATION.fullmatch(code):
                raise ValueError(f"B{number} 등록번호 누락 또는 형식 오류: {code!r}")
            if code in books:
                raise ValueError(f"B{number} 등록번호 중복: {code} (B{books[code][-1]})")
            books[code] = [fields.get(col, "") for col in "CDEF"] + [number]
    if not books:
        raise ValueError("등록된 도서가 없습니다.")
    return books


def write_catalog(books):
    payload = json.dumps({"count": len(books), "books": books},
                         ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    PUBLIC.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=PUBLIC) as temp:
        raw = Path(temp) / "catalog.json"
        packed = Path(temp) / "catalog.json.gz"
        raw.write_bytes(payload)
        packed.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
        for file in (raw, packed):
            file.replace(PUBLIC / file.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xlsx", type=Path, help="원본 공유용 xlsx 파일 경로")
    parser.add_argument("--expected-count", type=int, help="권수가 다르면 변환 중단")
    parser.add_argument("--check", nargs="+", default=[], help="변환 후 조회할 등록번호")
    args = parser.parse_args()
    books = read_books(args.xlsx)
    if args.expected_count is not None and len(books) != args.expected_count:
        parser.error(f"예상 {args.expected_count:,}권, 실제 {len(books):,}권")
    write_catalog(books)
    print(f"{len(books):,}권 → {PUBLIC}")
    print("등록번호 형식별 권수", dict(Counter(code[0] + "######" for code in books)))
    counts = Counter((book[3], bool(book[2])) for book in books.values())
    print("소장상태 / 보존번호 있음 / 없음")
    for status in sorted({key[0] for key in counts}):
        print(status or "(빈칸)", counts[status, True], counts[status, False], sep=" / ")
    for code in args.check:
        print(code, books.get(code, "목록에 없음"))


if __name__ == "__main__":
    main()
