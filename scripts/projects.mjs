// Lists the projects in projects/<slug>/.
// A folder is a project when it has project.json (home page card) and package.json (build script).
// Contract for every project, whatever tool it uses:
// - `npm run build` in its folder writes static files to its own dist/
// - the files expect to be served at /<slug>/
// - `npm run dev -- --port <n> --host 127.0.0.1` in its folder starts a dev server whose URLs all start with /<slug>/
//   (used by the hub's npm run dev)
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const projectsDir = join(root, "projects");

export function listProjects() {
    if (!existsSync(projectsDir)) return [];
    return readdirSync(projectsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("_") && !d.name.startsWith("."))
        .filter((d) => existsSync(join(projectsDir, d.name, "project.json")) && existsSync(join(projectsDir, d.name, "package.json")))
        .map((d) => d.name)
        .sort()
        .map((slug) => ({
            slug,
            dir: join(projectsDir, slug),
            meta: JSON.parse(readFileSync(join(projectsDir, slug, "project.json"), "utf8")),
        }));
}
