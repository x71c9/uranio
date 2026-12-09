/**
 *
 * Golden tests for `uranio generate`
 *
 * For every database and naming convention the fixture project in
 * `tests/fixtures/project` is copied into a temporary directory, with a
 * `node_modules/uranio` made of this repository's `package.json`, `dist` and
 * `.uranio` (without its `node_modules` and `dist`). The driver packages are
 * linked from `.uranio/node_modules`, so the generated client can be compiled.
 *
 * The built CLI (`dist/bin.js`) runs `generate` in that directory. The list of
 * files in `node_modules/.uranio/src` and the content of the files written by
 * `generate` are compared with `tests/golden/<case>/`, and the compiled client
 * must exist in `node_modules/.uranio/dist`.
 *
 * `src/mongodb.ts` of the fixture is copied only for MongoDB, since it uses
 * `uranio.mongodb_id`.
 *
 * Run `npm run build` first. Run with `UPDATE_GOLDEN=1` to rewrite the golden
 * files from the current output; review the diff before committing.
 *
 */

import {describe, it, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const exec_file = promisify(execFile);

const repo_path = path.join(__dirname, '..');
const fixture_path = path.join(__dirname, 'fixtures', 'project');
const golden_path = path.join(__dirname, 'golden');
const bin_path = path.join(repo_path, 'dist', 'bin.js');
const dot_uranio_path = path.join(repo_path, '.uranio');
const update_golden = process.env.UPDATE_GOLDEN === '1';

const databases = ['mongodb', 'mysql', 'postgresql'] as const;
const naming_conventions = ['camelCase', 'snake_case', 'PascalCase'] as const;

type Database = (typeof databases)[number];
type NamingConvention = (typeof naming_conventions)[number];

const GOLDEN_SUFFIX = '.golden';
const FILE_LIST = 'files.txt';

// Files written by `generate`; every other file is copied from `.uranio`.
const GENERATED_FILES = [
  'client.ts',
  'index.ts',
  'types/atom.ts',
  'types/index.ts',
];

let temporary_root: string;

function list_files(root: string, relative = ''): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(path.join(root, relative), {
    withFileTypes: true,
  })) {
    const entry_relative = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...list_files(root, entry_relative));
    } else {
      files.push(entry_relative);
    }
  }
  return files.sort();
}

function copy_dot_uranio(destination: string) {
  fs.cpSync(dot_uranio_path, destination, {
    recursive: true,
    filter: (source) => {
      const relative = path.relative(dot_uranio_path, source);
      const first = relative.split(path.sep)[0];
      return first !== 'node_modules' && first !== 'dist';
    },
  });
}

function link_driver_packages(node_modules: string) {
  const source = path.join(dot_uranio_path, 'node_modules');
  for (const name of fs.readdirSync(source)) {
    if (name.startsWith('.') || name === 'uranio') {
      continue;
    }
    fs.symlinkSync(path.join(source, name), path.join(node_modules, name));
  }
}

function prepare_project(
  database: Database,
  naming_convention: NamingConvention,
): string {
  const project = path.join(temporary_root, `${database}-${naming_convention}`);
  fs.mkdirSync(path.join(project, 'src'), {recursive: true});
  fs.copyFileSync(
    path.join(fixture_path, 'tsconfig.json'),
    path.join(project, 'tsconfig.json'),
  );
  for (const file of fs.readdirSync(path.join(fixture_path, 'src'))) {
    if (file === 'mongodb.ts' && database !== 'mongodb') {
      continue;
    }
    fs.copyFileSync(
      path.join(fixture_path, 'src', file),
      path.join(project, 'src', file),
    );
  }
  fs.writeFileSync(
    path.join(project, 'package.json'),
    JSON.stringify({name: 'fixture', version: '0.0.0', private: true}),
  );
  fs.writeFileSync(
    path.join(project, 'uranio.yml'),
    `database: ${database}\nnaming_convention: ${naming_convention}\n`,
  );
  const node_modules = path.join(project, 'node_modules');
  const uranio_package = path.join(node_modules, 'uranio');
  fs.mkdirSync(uranio_package, {recursive: true});
  fs.copyFileSync(
    path.join(repo_path, 'package.json'),
    path.join(uranio_package, 'package.json'),
  );
  fs.cpSync(path.join(repo_path, 'dist'), path.join(uranio_package, 'dist'), {
    recursive: true,
  });
  copy_dot_uranio(path.join(uranio_package, '.uranio'));
  link_driver_packages(node_modules);
  return project;
}

function compare_with_golden(case_name: string, generated_src: string) {
  const case_golden = path.join(golden_path, case_name);
  const actual_files = list_files(generated_src);
  const file_list = actual_files.join('\n') + '\n';
  if (update_golden) {
    fs.rmSync(case_golden, {recursive: true, force: true});
    fs.mkdirSync(case_golden, {recursive: true});
    fs.writeFileSync(path.join(case_golden, FILE_LIST), file_list);
    for (const file of GENERATED_FILES) {
      const destination = path.join(case_golden, file + GOLDEN_SUFFIX);
      fs.mkdirSync(path.dirname(destination), {recursive: true});
      fs.copyFileSync(path.join(generated_src, file), destination);
    }
    return;
  }
  assert.ok(
    fs.existsSync(case_golden),
    `missing golden directory for [${case_name}]: run with UPDATE_GOLDEN=1`,
  );
  assert.equal(
    file_list,
    fs.readFileSync(path.join(case_golden, FILE_LIST), 'utf-8'),
    'list of files in node_modules/.uranio/src differs from golden',
  );
  for (const file of GENERATED_FILES) {
    assert.equal(
      fs.readFileSync(path.join(generated_src, file), 'utf-8'),
      fs.readFileSync(path.join(case_golden, file + GOLDEN_SUFFIX), 'utf-8'),
      `generated file [${file}] differs from golden`,
    );
  }
}

describe('generate golden', () => {
  before(() => {
    assert.ok(
      fs.existsSync(bin_path),
      `missing ${bin_path}: run npm run build`,
    );
    assert.ok(
      fs.existsSync(path.join(dot_uranio_path, 'node_modules')),
      'missing .uranio/node_modules: run npm install in .uranio',
    );
    temporary_root = fs.mkdtempSync(path.join(os.tmpdir(), 'uranio-generate-'));
  });

  after(() => {
    if (temporary_root && process.env.KEEP_TEMPORARY !== '1') {
      fs.rmSync(temporary_root, {recursive: true, force: true});
    }
  });

  for (const database of databases) {
    for (const naming_convention of naming_conventions) {
      const case_name = `${database}-${naming_convention}`;
      it(case_name, async () => {
        const project = prepare_project(database, naming_convention);
        await exec_file(
          process.execPath,
          [bin_path, 'generate', '--root', project],
          {
            cwd: repo_path,
          },
        );
        const generated = path.join(project, 'node_modules', '.uranio');
        assert.ok(
          fs.existsSync(path.join(generated, 'dist', 'index.js')),
          'generated client was not compiled',
        );
        assert.ok(
          fs.existsSync(path.join(generated, 'dist', 'index.d.ts')),
          'generated client has no type declarations',
        );
        compare_with_golden(case_name, path.join(generated, 'src'));
      });
    }
  }
});
