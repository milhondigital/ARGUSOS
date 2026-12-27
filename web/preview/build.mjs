// Monta a prévia estática em preview/dist: o frontend real com um backend simulado no navegador.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const web = fileURLToPath(new URL("..", import.meta.url));
const dist = `${web}preview/dist`;
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

execFileSync("npx", ["tailwindcss", "-i", "app/globals.css", "-o", "preview/dist/tailwind.css"], { cwd: web, stdio: "inherit" });
await build({
  absWorkingDir: web,
  entryPoints: { app: "preview/main.tsx" },
  outdir: dist, bundle: true, splitting: true, format: "esm", minify: true, jsx: "automatic",
  target: "es2022", alias: { "@": `${web}src` },
  define: {
    "process.env.NODE_ENV": '"production"',
    "process.env.NEXT_PUBLIC_SUPABASE_URL": "undefined",
    "process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "undefined",
  },
  external: ["@supabase/supabase-js"],
});
// Os caminhos das fontes são relativos aos pacotes; aqui viram arquivos ao lado da página.
const css = readFileSync(`${dist}/tailwind.css`, "utf8")
  .replace(/(?:\/\*[^*]*\*\/\s*)?@font-face\s*{[^}]*}/g, (face) => (/-latin(-ext)?-\d/.test(face) ? face : ""))
  .replace(/,\s*url\([^)]*\.woff\)\s*format\([^)]*\)/g, "")
  .replace(/\.\/files\/((ibm-plex-(?:mono|sans-condensed))-[\w-]+\.woff2)/g, (_, file, family) => {
    cpSync(`${web}node_modules/@fontsource/${family}/files/${file}`, `${dist}/${file}`);
    return file;
  });
writeFileSync(`${dist}/app.css`, css);
rmSync(`${dist}/tailwind.css`);
cpSync(`${web}preview/index.html`, `${dist}/index.html`);
