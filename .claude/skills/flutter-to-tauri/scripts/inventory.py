#!/usr/bin/env python3
"""Inventory a Flutter project before migrating it to Tauri. Standard library only.

Usage: inventory.py PROJECT [--out DIR] [--seed-parity]

Reads the project as text and writes INVENTORY.md and inventory.json to DIR (default
PROJECT/migration). Nothing else is touched. It finds candidates, not proof: read the
flagged code before relying on a finding.
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

GENERATED = re.compile(r"\.(g|freezed|gr|mocks|config|pb|pbenum|pbjson|pbgrpc)\.dart$")
MODULE_PARENTS = ("modules", "features", "src/modules", "src/features")
LAYERS = ("models", "entities", "repositories", "data", "domain", "services", "usecases",
          "providers", "blocs", "bloc", "cubits", "controllers", "screens", "pages",
          "presentation", "views", "widgets")
MAPPING_FILE = Path(__file__).resolve().parent.parent / "references" / "stack-mapping.md"

# Code that has no direct equivalent or needs a design decision.
NATIVE = {
    "Platform channel": r"\b(?:Method|Event|BasicMessage)Channel\(",
    "FFI": r"dart:ffi",
    "Child process": r"\bProcess\.(?:start|run|runSync)\(",
    "Isolate": r"\bIsolate\.(?:run|spawn)\b|\bcompute\(",
    "Custom painting": r"\bextends CustomPainter\b|\bFragmentProgram\b",
    "Platform view": r"\b(?:AndroidView|UiKitView|AppKitView|HtmlElementView)\(",
    "Keyboard shortcuts": r"\b(?:SingleActivator|LogicalKeySet|CallbackShortcuts|CharacterActivator)\(",
    "Local server or socket": r"\b(?:HttpServer|ServerSocket|RawSocket|Socket|WebSocket)\.(?:bind|connect)\(",
    "File access": r"\b(?:File|Directory)\([^)]",
    "Build-time define": r"\.fromEnvironment\(",
    "OS branch": r"\bPlatform\.is[A-Z]|\bdefaultTargetPlatform\b",
}
# Code that ports cleanly and can still give different answers.
SEMANTIC = {
    "Remainder (%)": r"[\w)\]]\s%\s[\w(]",
    "UTF-16 string indexing": r"\.(?:substring|codeUnitAt|codeUnits)\b",
    "Regex lookaround or backreference": r"RegExp\([^;]*?(?:\(\?[=!]|\(\?<[=!]|\\[1-9])",
    "JSON encoding": r"\bjsonEncode\(|\bJsonEncoder\b|\bjson\.encode\(",
    "Number formatting": r"\.toStringAs(?:Fixed|Precision|Exponential)\(",
    "Date text": r"\.toIso8601String\(|\bDateFormat\b|\bDateTime\.(?:parse|tryParse)\(",
    "URI encoding": r"\bUri\.(?:encode|decode)\w*\(",
    "Hash or signature": r"\b(?:sha1|sha256|sha512|md5|Hmac)\b",
}
PREF_CALL = re.compile(
    r"\.(?:get|set)(?:String|Int|Double|Bool|StringList)\(\s*"
    r"(?:r?(['\"])(.+?)\1|([A-Za-z_][\w.]*(?:\([^)]*\))?))")
CONSTANT = re.compile(r"\bconst\s+(?:String\s+)?(\w+)\s*=\s*['\"]([^'\"$]+)['\"]")
SCREEN = re.compile(r"^class (\w+(?:Screen|Page|View|Dialog|Sheet)) extends", re.M)
WIDGET = re.compile(r"^(?:final |abstract )?class \w+ extends \w*Widget\b", re.M)
DIRECTIVE = re.compile(r"^\s*(?:import|export)\s+['\"]([^'\"]+)['\"]", re.M)


def read(path):
    """Return the file's text, or '' when it doesn't exist."""
    return path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""


def first(pattern, text):
    match = re.search(pattern, text, re.M)
    return match.group(1).strip() if match else None


def parse_pubspec(text):
    """Read the few pubspec fields we need without a YAML library."""
    sections, current = defaultdict(list), None
    for line in text.splitlines():
        if re.match(r"^[^\s#]", line):
            current = line.split(":")[0]
        else:
            match = re.match(r"^  ([a-z0-9_]+):", line)
            if match and current:
                sections[current].append(match.group(1))
    return {
        "name": first(r"^name:\s*([^\s#]+)", text),
        "version": first(r"^version:\s*([^\s#]+)", text),
        "dependencies": [d for d in sections["dependencies"] if d != "flutter"],
        "dev_dependencies": sections["dev_dependencies"],
    }


def load_mapping():
    """Read package replacements from the table in references/stack-mapping.md."""
    mapping = {}
    for line in read(MAPPING_FILE).splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 3 and re.fullmatch(r"`[a-z0-9_]+`(?:, `[a-z0-9_]+`)*", cells[0]):
            for name in re.findall(r"`([a-z0-9_]+)`", cells[0]):
                mapping[name] = {"where": cells[1], "target": cells[2],
                                 "watch": cells[3] if len(cells) > 3 else ""}
    return mapping


def module_parent(lib):
    return next((p for p in MODULE_PARENTS if any(c.is_dir() for c in (lib / p).glob("*"))), None)


def module_of(relative, parent):
    """Map a path inside lib/ to a module name."""
    parts = relative.split("/")
    if parent:
        prefix = parent.split("/")
        if parts[:len(prefix)] == prefix and len(parts) > len(prefix) + 1:
            return parts[len(prefix)]
    return parts[0] if len(parts) > 1 else "(root)"


def port_order(graph):
    """Tarjan: groups with dependencies first; a group larger than one is a cycle."""
    index, low, stack, on_stack, groups = {}, {}, [], set(), []

    def visit(node):
        index[node] = low[node] = len(index)
        stack.append(node)
        on_stack.add(node)
        for target in sorted(graph[node]):
            if target not in index:
                visit(target)
                low[node] = min(low[node], low[target])
            elif target in on_stack:
                low[node] = min(low[node], index[target])
        if low[node] == index[node]:
            group = []
            while not group or group[-1] != node:
                group.append(stack.pop())
                on_stack.discard(group[-1])
            groups.append(sorted(group))

    for node in sorted(graph):
        if node not in index:
            visit(node)
    return groups


def resolve_import(uri, package, relative):
    """Return the imported file as a path inside lib/, or None if it's external."""
    if uri.startswith(f"package:{package}/"):
        return uri.split("/", 1)[1]
    if ":" in uri:
        return None
    parts = relative.split("/")[:-1]
    for piece in uri.split("/"):
        if piece == "..":
            if not parts:
                return None
            parts.pop()
        elif piece != ".":
            parts.append(piece)
    return "/".join(parts)


def scan_sources(root, package):
    lib = root / "lib"
    parent = module_parent(lib)
    modules = defaultdict(lambda: {"files": 0, "lines": 0, "widgets": 0, "tests": 0,
                                   "layers": Counter(), "packages": set(), "uses": set()})
    signals = {"native": defaultdict(list), "semantic": defaultdict(list)}
    screens, pref_keys = [], defaultdict(list)

    for path in sorted(lib.rglob("*.dart")):
        if GENERATED.search(path.name):
            continue
        relative = path.relative_to(lib).as_posix()
        name = module_of(relative, parent)
        module = modules[name]
        # Blank whole-line comments but keep line numbers.
        code = re.sub(r"^[ \t]*//.*$", "", read(path), flags=re.M)
        module["files"] += 1
        module["lines"] += sum(1 for line in code.splitlines() if line.strip())
        module["widgets"] += len(WIDGET.findall(code))
        module["layers"].update(p for p in relative.split("/")[:-1] if p in LAYERS)

        for uri in DIRECTIVE.findall(code):
            local = resolve_import(uri, package, relative)
            if local is None:
                if uri.startswith("package:"):
                    module["packages"].add(uri[8:].split("/")[0])
            elif module_of(local, parent) != name and (lib / local).is_file():
                module["uses"].add(module_of(local, parent))

        def locate(match):
            line = code.count("\n", 0, match.start()) + 1
            return f"lib/{relative}:{line}"

        for group, patterns in (("native", NATIVE), ("semantic", SEMANTIC)):
            for label, pattern in patterns.items():
                # dict.fromkeys drops repeated hits on one line and keeps the order.
                signals[group][label] += dict.fromkeys(locate(m) for m in re.finditer(pattern, code))
        screens += [{"name": m.group(1), "module": name, "source": locate(m)} for m in SCREEN.finditer(code)]
        if re.search(r"shared_preferences|\bprefs?\b|preferences", code, re.I):
            constants = dict(CONSTANT.findall(code))
            for match in PREF_CALL.finditer(code):
                name_or_call = match.group(3)
                key = match.group(2) or constants.get(name_or_call) or f"<{name_or_call}>"
                pref_keys[key].append(locate(match))

    for path in (root / "test").rglob("*_test.dart"):
        name = module_of(path.relative_to(root / "test").as_posix(), parent)
        count = len(re.findall(r"^\s*(?:test|testWidgets|blocTest\S*)\(", read(path), re.M))
        modules[name if name in modules else "(root)"]["tests"] += count

    return modules, signals, screens, pref_keys


def scan_identity(root):
    rc = read(root / "windows/runner/Runner.rc")
    xcconfig = read(root / "macos/Runner/Configs/AppInfo.xcconfig")
    company = first(r'"CompanyName",\s*"([^"\\]*)', rc)
    product = first(r'"ProductName",\s*"([^"\\]*)', rc)
    bundle = first(r"^PRODUCT_BUNDLE_IDENTIFIER\s*=\s*(.+)$", xcconfig)
    linux = first(r'set\(APPLICATION_ID\s+"([^"]+)"', read(root / "linux/CMakeLists.txt"))
    sandbox = {
        path.name: bool(re.search(r"com\.apple\.security\.app-sandbox</key>\s*<true/>", read(path)))
        for path in sorted((root / "macos/Runner").glob("*.entitlements"))
    }
    schemes = sorted({
        scheme
        for plist in ("macos/Runner/Info.plist", "ios/Runner/Info.plist")
        for block in re.findall(r"<key>CFBundleURLSchemes</key>\s*<array>(.*?)</array>", read(root / plist), re.S)
        for scheme in re.findall(r"<string>([^<]+)</string>", block)
    })
    folders = {}
    if company and product:
        folders["windows"] = f"%APPDATA%\\{company}\\{product}"
    if bundle:
        folders["macos"] = f"~/Library/Application Support/{bundle}"
        if any(sandbox.values()):
            folders["macos, sandboxed builds"] = f"~/Library/Containers/{bundle}/Data/Library"
    if linux:
        folders["linux"] = f"~/.local/share/{linux}"
    return {
        "windows_company": company, "windows_product": product, "macos_bundle_id": bundle,
        "linux_application_id": linux, "macos_sandbox": sandbox, "url_schemes": schemes,
        "data_folders": folders,
        "platforms": [p for p in ("windows", "macos", "linux", "android", "ios", "web") if (root / p).is_dir()],
    }


def build(root):
    pubspec = parse_pubspec(read(root / "pubspec.yaml"))
    mapping = load_mapping()
    unmapped = {"where": "?", "target": "UNMAPPED", "watch": "Research before planning"}
    modules, signals, screens, pref_keys = scan_sources(root, pubspec["name"])
    packages = [
        {"name": name, "dev": dev,
         "used_in": sorted(m for m, data in modules.items() if name in data["packages"]),
         **mapping.get(name, unmapped)}
        for dev, names in ((False, pubspec["dependencies"]), (True, pubspec["dev_dependencies"]))
        for name in names
    ]
    return {
        "app": {"name": pubspec["name"], "version": pubspec["version"]},
        "identity": scan_identity(root),
        "modules": {name: {**data, "packages": sorted(data["packages"]), "uses": sorted(data["uses"])}
                    for name, data in sorted(modules.items())},
        "port_order": port_order({name: data["uses"] for name, data in modules.items()}),
        "packages": packages,
        "signals": signals,
        "preference_keys": dict(sorted(pref_keys.items())),
        "screens": screens,
    }


def table(headers, rows):
    clean = [[str(c).replace("|", r"\|").replace("\n", " ") for c in row] for row in rows]
    return "\n".join(["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
                     + ["| " + " | ".join(row) + " |" for row in clean])


def render(data):
    modules, identity = data["modules"], data["identity"]

    def total(field):
        return sum(m[field] for m in modules.values())

    out = [
        f"# Inventory: {data['app']['name']} {data['app']['version'] or ''}".rstrip(), "",
        "Generated by flutter-to-tauri/scripts/inventory.py. Text search, not proof: confirm by reading.", "",
        f"{len(modules)} modules, {total('files')} Dart files, {total('lines')} non-blank lines, "
        f"{total('widgets')} widget classes, {len(data['screens'])} screens or dialogs, {total('tests')} tests. "
        "Generated code is excluded.",
        "", "## Modules", "",
        table(["Module", "Files", "Lines", "Widgets", "Tests", "Layers", "Uses"],
              [[n, m["files"], m["lines"], m["widgets"], m["tests"], ", ".join(m["layers"]), ", ".join(m["uses"])]
               for n, m in modules.items()]),
        "", "## Suggested port order", "",
        "Dependencies first. A line with several names is a cycle: split the shared part out, or port them together.",
        "",
    ]
    out += [f"{i}. {', '.join(group)}" + (" **(cycle)**" if len(group) > 1 else "")
            for i, group in enumerate(data["port_order"], 1)]
    out += ["", "## Packages", "",
            table(["Package", "Used in", "Where", "Replacement", "Watch for"],
                  [[p["name"] + (" (dev)" if p["dev"] else ""), ", ".join(p["used_in"]) or "-",
                    p["where"], p["target"], p["watch"]] for p in data["packages"]])]
    for group, title in (("native", "Native and platform code"),
                         ("semantic", "Code that may behave differently in Rust")):
        rows = [[label, len(hits), ", ".join(hits[:4]) + (" ..." if len(hits) > 4 else "")]
                for label, hits in data["signals"][group].items() if hits]
        out += ["", f"## {title}", "", table(["Kind", "Count", "Where"], rows) if rows else "None found."]
    out += ["", "Full locations are in `inventory.json`.", "", "## Identity and stored data", "",
            table(["Item", "Value"], [
                ["Platforms", ", ".join(identity["platforms"])],
                ["Windows CompanyName / ProductName", f"{identity['windows_company']} / {identity['windows_product']}"],
                ["macOS bundle id", identity["macos_bundle_id"]],
                ["macOS sandbox", ", ".join(f"{k}: {v}" for k, v in identity["macos_sandbox"].items()) or "-"],
                ["Linux application id", identity["linux_application_id"]],
                ["URL schemes", ", ".join(identity["url_schemes"]) or "none in Info.plist"],
                *[[f"Data folder, {system}", path] for system, path in identity["data_folders"].items()],
            ]),
            "", "## Preference keys", ""]
    if data["preference_keys"]:
        out += [table(["Key", "Where"], [[k, ", ".join(v[:3])] for k, v in data["preference_keys"].items()]),
                "", "Keys in `<angle brackets>` are expressions; follow them to the real string."]
    else:
        out.append("None found.")
    return "\n".join(out) + "\n"


def render_parity(data):
    rows, counters = [], Counter()

    def add(module, behaviour, source):
        prefix = (re.sub(r"[^A-Za-z]", "", module) or "APP")[:4].upper()
        counters[prefix] += 1
        rows.append([f"{prefix}-{counters[prefix]:02}", module, behaviour, source, "?", "todo", ""])

    for screen in data["screens"]:
        add(screen["module"], f"{screen['name']}: split into behaviours", screen["source"])
    for label in ("Keyboard shortcuts", "Child process", "Platform channel", "Local server or socket"):
        for source in data["signals"]["native"].get(label, []):
            add("platform", f"{label}: describe", source)
    for scheme in data["identity"]["url_schemes"]:
        add("platform", f"{scheme}:// links open the app, closed or running", "Info.plist")
    add("platform", "Closing the window with unsaved work: describe", "check in the app")
    if data["preference_keys"]:
        add("data", "Saved preferences are imported on first run", "INVENTORY.md")
    if any(p["name"] == "flutter_secure_storage" for p in data["packages"]):
        add("data", "Saved secrets are imported on first run", "INVENTORY.md")
    return ("# Parity\n\nDraft from the scanner. Replace placeholders with behaviours a user could notice, "
            "then set each fate.\n\n"
            + table(["ID", "Module", "Behaviour", "Source", "Fate", "Status", "Evidence"], rows) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("project", type=Path)
    parser.add_argument("--out", type=Path, help="output folder, default PROJECT/migration")
    parser.add_argument("--seed-parity", action="store_true", help="draft PARITY.md if it does not exist")
    args = parser.parse_args()
    root = args.project.resolve()
    if not (root / "pubspec.yaml").is_file() or not (root / "lib").is_dir():
        print(f"{root} is not a Flutter project (needs pubspec.yaml and lib/)", file=sys.stderr)
        return 2

    data = build(root)
    out = args.out or root / "migration"
    out.mkdir(parents=True, exist_ok=True)
    (out / "inventory.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    (out / "INVENTORY.md").write_text(render(data), encoding="utf-8")
    print(f"wrote {out / 'INVENTORY.md'} and inventory.json")
    if args.seed_parity:
        parity = out / "PARITY.md"
        if parity.exists():
            print(f"kept existing {parity}")
        else:
            parity.write_text(render_parity(data), encoding="utf-8")
            print(f"wrote {parity}")
    unmapped = [p["name"] for p in data["packages"] if p["target"] == "UNMAPPED"]
    if unmapped:
        print("UNMAPPED packages to research: " + ", ".join(unmapped))
    return 0


if __name__ == "__main__":
    sys.exit(main())
