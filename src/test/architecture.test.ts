// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";

// The import rules of agents.md and docs/ARCHITECTURE.md. Production files only: tests may reach inside.

/** Modules whose files still sit at the module root. */
const notMovedYet = new Set([
  "audit",
  "auth",
  "collections",
  "environments",
  "import",
  "legacy_import",
  "mcp_lab",
  "organization",
  "pipelines",
  "project",
  "requests",
  "settings",
  "team",
  "updates",
]);

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = posix.join(dir, name);
    if (statSync(path).isDirectory()) return name === "bindings" ? [] : filesUnder(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

const all = filesUnder("src");
const known = new Set(all);
const production = all.filter((f) => !/\.test\.tsx?$/.test(f) && !f.startsWith("src/test/"));

const specifierPattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** The files a file imports. Packages, styles and assets are left out. */
function importsOf(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(specifierPattern)].flatMap((match) => {
    const specifier = match[1] ?? "";
    if (!specifier.startsWith(".")) return [];
    const base = posix.join(posix.dirname(file), specifier);
    return [base, `${base}.ts`, `${base}.tsx`].filter((candidate) => known.has(candidate)).slice(0, 1);
  });
}

const graph = new Map(production.map((file) => [file, importsOf(file)]));
const edges = [...graph].flatMap(([from, targets]) => targets.map((to) => ({ from, to })));
const show = (edge: { from: string; to: string }) => `${edge.from} -> ${edge.to}`;

const moduleOf = (file: string) => /^src\/modules\/([^/]+)\//.exec(file)?.[1];
const publicFile = (module: string) => `src/modules/${module}/${module}.ts`;

/** Higher may import lower. `components` and `store` share a rank but stay apart. */
function layerOf(file: string): { name: string; rank: number } {
  const name = /^src\/([^/]+)\//.exec(file)?.[1] ?? "main";
  const ranks: Record<string, number> = { lib: 0, components: 1, store: 1, modules: 2, "app-shell": 3, main: 4 };
  return { name, rank: ranks[name] ?? 0 };
}

const folderRanks: Record<string, number> = { screens: 4, components: 3, hooks: 2, store: 1, services: 1, constants: 0 };
const folderOf = (file: string) => /^src\/modules\/[^/]+\/([^/]+)\//.exec(file)?.[1];

/** Every group of nodes that import each other in a circle. */
function cycles(links: Map<string, string[]>): string[] {
  const found: string[] = [];
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const open = new Set<string>();
  const visit = (node: string) => {
    index.set(node, index.size);
    low.set(node, index.get(node)!);
    stack.push(node);
    open.add(node);
    for (const next of links.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (open.has(next)) low.set(node, Math.min(low.get(node)!, index.get(next)!));
    }
    if (low.get(node) !== index.get(node)) return;
    const group = stack.splice(stack.lastIndexOf(node));
    for (const member of group) open.delete(member);
    if (group.length > 1) found.push(group.toSorted().join(", "));
  };
  for (const node of links.keys()) if (!index.has(node)) visit(node);
  return found;
}

describe("architecture", () => {
  it("enters a module only through its public file", () => {
    const broken = edges.filter(({ from, to }) => {
      const target = moduleOf(to);
      return target !== undefined && target !== moduleOf(from) && to !== publicFile(target);
    });
    expect(broken.map(show)).toEqual([]);
  });

  it("imports in one direction: app-shell, modules, components and store, lib", () => {
    const broken = edges.filter(({ from, to }) => {
      const source = layerOf(from);
      const target = layerOf(to);
      return target.rank > source.rank || (target.rank === source.rank && target.name !== source.name);
    });
    expect(broken.map(show)).toEqual([]);
  });

  it("has no cycles between files or modules", () => {
    const modules = new Map<string, string[]>();
    for (const { from, to } of edges) {
      const source = moduleOf(from);
      const target = moduleOf(to);
      if (source && target && source !== target) modules.set(source, [...(modules.get(source) ?? []), target]);
    }
    expect(cycles(graph)).toEqual([]);
    expect(cycles(modules)).toEqual([]);
  });

  it("keeps only the public file at a module root", () => {
    const stray = all.filter((file) => {
      const module = /^src\/modules\/([^/]+)\/[^/]+$/.exec(file)?.[1];
      return module !== undefined && !notMovedYet.has(module) && file !== publicFile(module);
    });
    expect(stray).toEqual([]);
  });

  it("imports in one direction inside a module", () => {
    const broken = edges.filter(({ from, to }) => {
      const module = moduleOf(from);
      if (!module || module !== moduleOf(to) || notMovedYet.has(module) || from === publicFile(module)) return false;
      const source = folderRanks[folderOf(from) ?? ""];
      const target = folderRanks[folderOf(to) ?? ""];
      return source === undefined || target === undefined || target > source;
    });
    expect(broken.map(show)).toEqual([]);
  });

  it("calls invoke only in lib/ipc", () => {
    const coreImport = /import\s+([^;]*?)\s+from\s+["']@tauri-apps\/api\/core["']/g;
    const callers = production.filter(
      (file) =>
        !file.startsWith("src/lib/ipc/") &&
        [...readFileSync(file, "utf8").matchAll(coreImport)].some((match) => /\binvoke\b|\*/.test(match[1] ?? "")),
    );
    expect(callers).toEqual([]);
  });
});
