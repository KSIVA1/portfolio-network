import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import standalone from 'ajv/dist/standalone/index.js';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const ajv = new Ajv2020({ strict: true, code: { source: true } });
formats(ajv, ['date-time']);
const schema = JSON.parse(await readFile(new URL('../schema/manifest.v1.schema.json', import.meta.url), 'utf8'));
const code = standalone(ajv, ajv.compile(schema));

await build({
  absWorkingDir: root,
  stdin: { contents: 'import validator from "standalone-schema"; export default validator;', resolveDir: root },
  outfile: 'dist/manifest-validator.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  banner: { js: '// Generated from schema/manifest.v1.schema.json. Run npm run build:package.' },
  plugins: [{
    name: 'inline-standalone-schema',
    setup(builder) {
      builder.onResolve({ filter: /^standalone-schema$/ }, () => ({
        path: 'validator.cjs', namespace: 'standalone-schema',
      }));
      builder.onLoad({ filter: /.*/, namespace: 'standalone-schema' }, () => ({
        contents: code, loader: 'js', resolveDir: root,
      }));
      builder.onResolve({ filter: /^ajv-formats\//, namespace: 'standalone-schema' },
        args => ({ path: require.resolve(args.path) }));
    },
  }],
});

const licenses = await Promise.all(['ajv', 'ajv-formats'].map(async dependency => {
  const url = new URL('../node_modules/' + dependency + '/LICENSE', import.meta.url);
  return dependency + '\n\n' + (await readFile(url, 'utf8')).trim();
}));
await writeFile(new URL('../dist/THIRD-PARTY-LICENSES.txt', import.meta.url), licenses.join('\n\n') + '\n');
