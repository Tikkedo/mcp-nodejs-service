// Copia los catálogos SUNAT de la documentación (MDX) a src/catalogs.generated.ts.
// Uso: node scripts/sync-catalogs.mjs <carpeta de catalogos/ de la documentación>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Indica la carpeta de catálogos de la documentación');

const catalogs = readdirSync(dir)
  .filter((f) => f.endsWith('.mdx'))
  .sort()
  .map((file) => {
    const raw = readFileSync(join(dir, file), 'utf8');
    const front = raw.match(/^---\n([\s\S]*?)\n---\n/);
    const field = (name) => front?.[1].match(new RegExp(`^${name}:\\s*(.*)$`, 'm'))?.[1].replace(/^["']|["']$/g, '') ?? '';
    const slug = basename(file, '.mdx');
    const body = raw
      .slice(front ? front[0].length : 0)
      .split('\n')
      .filter((line) => !/^import\s/.test(line))
      .join('\n')
      // Componentes MDX (<Aside>) no se entienden fuera del sitio: se quitan las etiquetas, queda el texto.
      .replace(/^\s*<\/?Aside[^>]*>\s*$/gm, '')
      // Enlaces relativos de la documentación → absolutos, para que funcionen fuera del sitio.
      .replace(/\]\((\/[^)]*)\)/g, '](https://docs.tikkedo.com$1)')
      .trim();
    return { slug, title: field('title'), description: field('description'), text: `# ${field('title')}\n\n${body}\n` };
  });

const out = `// Generado por scripts/sync-catalogs.mjs desde la documentación. No editar a mano.
/** Catálogo SUNAT tal como aparece en https://docs.tikkedo.com/catalogos/. */
export interface Catalog {
  slug: string;
  title: string;
  description: string;
  text: string;
}

export const catalogs: Catalog[] = ${JSON.stringify(catalogs, null, 2)};
`;
writeFileSync(new URL('../src/catalogs.generated.ts', import.meta.url), out);
console.log(`${catalogs.length} catálogos escritos en src/catalogs.generated.ts`);
