import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

it("keeps the production homepage dependency graph outside test routes", () => {
  const src = resolve(process.cwd(), "src");
  const pending = [resolve(src, "app/(site)/page.tsx"), resolve(src, "components/website-home/field-notes.tsx")];
  const visited = new Set<string>();
  while (pending.length) {
    const file = pending.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    expect(file.replaceAll("\\", "/")).not.toMatch(/\/app\/test_\d+(?:\/|\.)/);
    const source = readFileSync(file, "utf8");
    const imports = ts.preProcessFile(source, true, true).importedFiles.map((item) => item.fileName);
    for (const specifier of imports) {
      if (!specifier.startsWith(".") && !specifier.startsWith("@/")) continue;
      const base = specifier.startsWith("@/") ? resolve(src, specifier.slice(2)) : resolve(dirname(file), specifier);
      const target = [base, ...[".ts", ".tsx", ".json", ".css", "/index.ts", "/index.tsx"].map((suffix) => base + suffix)].find((path) => existsSync(path) && /\.(?:tsx?|json|css)$/.test(path));
      expect(target, `Cannot resolve ${specifier} from ${file}`).toBeDefined();
      if (target && /\.tsx?$/.test(target)) pending.push(target);
      else if (target) expect(target.replaceAll("\\", "/")).not.toMatch(/\/app\/test_\d+(?:\/|\.)/);
    }
  }
});
