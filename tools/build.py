#!/usr/bin/env python3
"""Compile gettext catalogs to Firefox locales and package the extension."""

import argparse
import ast
import json
from pathlib import Path
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parent.parent
EXTENSION = ROOT / "extension"


def read_po(path):
    messages = {}
    entry = {}
    field = None

    def finish():
        if not entry or entry.get("msgid") == "":
            entry.clear()
            return
        key = entry.get("msgctxt", "")
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*", key):
            raise ValueError(f"{path}: missing or invalid message context: {key!r}")
        if key in messages:
            raise ValueError(f"{path}: duplicate message: {key}")
        translation = entry.get("msgstr", "")
        if not translation.strip():
            raise ValueError(f"{path}: untranslated message: {key}")
        messages[key] = (entry["msgid"], translation)
        entry.clear()

    for line_number, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if not line:
            finish()
            field = None
        elif line.startswith("#"):
            if line.startswith("#,") and "fuzzy" in line:
                raise ValueError(f"{path}:{line_number}: fuzzy translation")
        elif line.startswith('"'):
            if field is None:
                raise ValueError(f"{path}:{line_number}: unexpected continuation")
            entry[field] += ast.literal_eval(line)
        else:
            match = re.fullmatch(r'(msgctxt|msgid|msgstr)\s+(".*")', line)
            if not match:
                raise ValueError(f"{path}:{line_number}: unsupported PO syntax")
            field, value = match.groups()
            if field in entry:
                raise ValueError(f"{path}:{line_number}: duplicate field {field}")
            entry[field] = ast.literal_eval(value)
    finish()
    return messages


def build(check=False):
    catalogs = {path.stem: read_po(path) for path in sorted((ROOT / "po").glob("*.po"))}
    if "en" not in catalogs:
        raise ValueError("Missing English catalog")
    english = catalogs["en"]
    if not english:
        raise ValueError("Empty English catalog")
    for locale, messages in catalogs.items():
        if messages.keys() != english.keys():
            raise ValueError(f"{locale}: message keys differ from English")
        for key, (source, _) in messages.items():
            if source != english[key][0]:
                raise ValueError(f"{locale}: stale source text for {key}")
        output = {
            key: {"message": translation.replace("$", "$$")}
            for key, (_, translation) in messages.items()
        }
        target = EXTENSION / "_locales" / locale / "messages.json"
        expected = json.dumps(output, ensure_ascii=False, indent=2) + "\n"
        if check:
            if not target.exists() or target.read_text(encoding="utf-8") != expected:
                raise ValueError(f"Outdated locales; run npm run build: {target}")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(expected, encoding="utf-8")

    manifest = json.loads((EXTENSION / "manifest.json").read_text())
    if manifest["default_locale"] not in catalogs:
        raise ValueError("Unknown default locale")
    references = set(re.findall(r"__MSG_(\w+)__", json.dumps(manifest)))
    for path in EXTENSION.glob("*.html"):
        references.update(re.findall(r'data-i18n(?:-label)?="(\w+)"', path.read_text()))
    for path in EXTENSION.glob("*.js"):
        references.update(re.findall(r'\b(?:t|setStatus|fail|button)\("(\w+)"', path.read_text()))
    if references - english.keys():
        raise ValueError(f"Missing messages: {sorted(references - english.keys())}")
    assets = [*manifest["background"]["scripts"], manifest["action"]["default_popup"]]
    assets.extend(manifest["icons"].values())
    for asset in assets:
        if not (EXTENSION / asset).is_file():
            raise ValueError(f"Missing manifest asset: {asset}")
    print(f"{'Checked' if check else 'Built'} {len(catalogs)} locales, {len(english)} messages each.")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate without writing files")
    parser.add_argument("--package", action="store_true", help="Create an unsigned ZIP in dist/")
    args = parser.parse_args()
    if args.check and args.package:
        parser.error("--check and --package cannot be combined")
    try:
        manifest = build(args.check)
        if args.package:
            output = ROOT / "dist" / f"live-captions-{manifest['version']}.zip"
            output.parent.mkdir(exist_ok=True)
            with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
                for path in sorted(EXTENSION.rglob("*")):
                    if path.is_file():
                        archive.write(path, path.relative_to(EXTENSION))
            print(output.relative_to(ROOT))
    except (ValueError, SyntaxError, OSError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
