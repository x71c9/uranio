/**
 *
 * Unit tests for the uranio CLI: arguments, validation helpers, common
 * parameters and the `init` and `version` commands.
 *
 * Tests marked `todo` describe the expected behavior where the CLI is wrong
 * today: they are reported but do not fail the run.
 *
 */

import {describe, it, before, after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolve_args} from '../../src/cli/args/index';
import * as valid from '../../src/cli/utils/valid';
import * as object from '../../src/cli/utils/object';
import * as common from '../../src/cli/common/index';
import {init} from '../../src/cli/init/index';
import {version} from '../../src/cli/version/index';
import {UranioCLIException} from '../../src/cli/exception/index';
import * as t from '../../src/cli/types';

function cli_error(pattern: RegExp) {
  return (error: unknown) =>
    error instanceof UranioCLIException && pattern.test(error.message);
}

describe('resolve_args', () => {
  it('returns no command and no flags for no arguments', () => {
    assert.deepStrictEqual(resolve_args([]), {
      command: undefined,
      flags: undefined,
    });
  });

  it('reads the command', () => {
    for (const command of Object.values(t.COMMAND)) {
      assert.deepStrictEqual(resolve_args([command]), {command, flags: {}});
    }
  });

  it('rejects an unknown command', () => {
    assert.throws(() => resolve_args(['deploy']), cli_error(/Invalid command/));
  });

  it('reads long string flags with their value', () => {
    const args = resolve_args([
      'generate',
      '--database',
      'mysql',
      '--naming-convention',
      'snake_case',
      '--root',
      '/project',
      '--tsconfig-path',
      '/project/tsconfig.json',
    ]);
    assert.deepStrictEqual(args, {
      command: 'generate',
      flags: {
        'database': 'mysql',
        'naming-convention': 'snake_case',
        'root': '/project',
        'tsconfig-path': '/project/tsconfig.json',
      },
    });
  });

  it('expands the short flags', () => {
    const args = resolve_args([
      'generate',
      '-d',
      'postgresql',
      '-r',
      '/p',
      '-p',
      '/p/tsconfig.json',
      '-v',
    ]);
    assert.deepStrictEqual(args.flags, {
      'database': 'postgresql',
      'root': '/p',
      'tsconfig-path': '/p/tsconfig.json',
      'verbose': true,
    });
  });

  it('reads boolean flags without a value', () => {
    assert.deepStrictEqual(resolve_args(['--verbose', '--version']), {
      command: undefined,
      flags: {verbose: true, version: true},
    });
  });

  it('reads flags without a command', () => {
    assert.equal(resolve_args(['-d', 'mysql']).command, undefined);
  });

  it('rejects an unknown flag', () => {
    assert.throws(
      () => resolve_args(['generate', '--help']),
      cli_error(/Invaid flag/),
    );
  });

  it('rejects a string flag without a value', () => {
    assert.throws(
      () => resolve_args(['generate', '--root']),
      cli_error(/must be a string/),
    );
  });

  it(
    'rejects a flag used as the value of a string flag',
    {todo: 'today `--root -v` sets root to "-v"'},
    () => {
      assert.throws(() => resolve_args(['generate', '--root', '-v']));
    },
  );
});

describe('valid', () => {
  it('string: non-empty strings only', () => {
    assert.equal(valid.string('a'), true);
    assert.equal(valid.string(''), false);
    assert.equal(valid.string(1), false);
    assert.equal(valid.string(undefined), false);
  });

  it('object: non-null objects, arrays included', () => {
    assert.equal(valid.object({}), true);
    assert.equal(valid.object([]), true);
    assert.equal(valid.object(null), false);
    assert.equal(valid.object('x'), false);
  });

  it('number: numbers that are not NaN', () => {
    assert.equal(valid.number(0), true);
    assert.equal(valid.number(-1.5), true);
    assert.equal(valid.number(NaN), false);
    assert.equal(valid.number('1'), false);
  });

  it('boolean: booleans only', () => {
    assert.equal(valid.boolean(false), true);
    assert.equal(valid.boolean(0), false);
  });

  it('email', () => {
    assert.equal(valid.email('a.b+c@example.com'), true);
    assert.equal(valid.email('a@b'), false);
    assert.equal(valid.email('not an email'), false);
    assert.equal(valid.email(1), false);
  });

  it('alphanumeric: letters, digits and spaces', () => {
    assert.equal(valid.alphanumeric('Abc 123'), true);
    assert.equal(valid.alphanumeric('a-b'), false);
    assert.equal(valid.alphanumeric(''), false);
    assert.equal(valid.alphanumeric(null), false);
  });
});

describe('object', () => {
  it('no_undefined drops undefined properties', () => {
    assert.deepStrictEqual(object.no_undefined({a: 1, b: undefined}), {a: 1});
  });

  it('deep_clone copies nested objects', () => {
    const source = {a: {b: [1, 2]}, d: new Date('2026-01-01T00:00:00Z')};
    const clone = object.deep_clone(source);
    assert.deepStrictEqual(clone, source);
    assert.notEqual(clone.a, source.a);
    assert.notEqual(clone.a.b, source.a.b);
  });

  it('deep_clone returns primitives and null unchanged', () => {
    assert.equal(object.deep_clone(3), 3);
    assert.equal(object.deep_clone(null), null);
  });
});

describe('common', () => {
  let root: string;

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'uranio-cli-common-'));
  });

  after(() => {
    fs.rmSync(root, {recursive: true, force: true});
  });

  it('assert_database accepts the three databases', () => {
    for (const database of Object.values(t.DATABASE)) {
      assert.doesNotThrow(() => common.assert_database(database));
    }
    assert.throws(
      () => common.assert_database('sqlite'),
      cli_error(/Invalid database/),
    );
  });

  it('assert_naming_convention accepts the three conventions', () => {
    for (const convention of Object.values(t.NAMING_CONVENTION)) {
      assert.doesNotThrow(() => common.assert_naming_convention(convention));
    }
    assert.throws(
      () => common.assert_naming_convention('kebab-case'),
      UranioCLIException,
    );
  });

  it(
    'assert_naming_convention names the naming convention in its error',
    {todo: 'the message says "Invalid database flag value"'},
    () => {
      assert.throws(
        () => common.assert_naming_convention('kebab-case'),
        cli_error(/naming/i),
      );
    },
  );

  it('resolve_param_root uses the root flag', async () => {
    assert.equal(
      await common.resolve_param_root({flags: {root: '/x'} as t.Flags}),
      '/x',
    );
  });

  it('read_yaml_params reads uranio.yml', () => {
    fs.writeFileSync(
      path.join(root, 'uranio.yml'),
      'database: mysql\nnaming_convention: snake_case\n',
    );
    assert.deepStrictEqual(common.read_yaml_params(root), {
      database: 'mysql',
      naming_convention: 'snake_case',
    });
  });

  it('read_yaml_params fails without uranio.yml', () => {
    const empty = fs.mkdtempSync(path.join(root, 'empty-'));
    assert.throws(
      () => common.read_yaml_params(empty),
      cli_error(/Missing uranio.yml/),
    );
  });

  it('read_yaml_params rejects unknown keys and values', () => {
    fs.writeFileSync(
      path.join(root, 'uranio.yml'),
      'database: mysql\nport: 3306\n',
    );
    assert.throws(
      () => common.read_yaml_params(root),
      cli_error(/Invalid Yaml Params key/),
    );
    fs.writeFileSync(path.join(root, 'uranio.yml'), 'database: oracle\n');
    assert.throws(
      () => common.read_yaml_params(root),
      cli_error(/Invalid Yaml Param value/),
    );
    fs.writeFileSync(path.join(root, 'uranio.yml'), '');
    assert.throws(
      () => common.read_yaml_params(root),
      cli_error(/Cannot read uranio.yml/),
    );
  });
});

describe('commands', () => {
  let root: string;

  before(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'uranio-cli-commands-'));
  });

  after(() => {
    fs.rmSync(root, {recursive: true, force: true});
  });

  it('init writes uranio.yml from the flags', async () => {
    await init({
      command: 'init',
      flags: {
        root,
        'database': 'postgresql',
        'naming-convention': 'PascalCase',
      } as t.Flags,
    });
    assert.deepStrictEqual(common.read_yaml_params(root), {
      database: 'postgresql',
      naming_convention: 'PascalCase',
    });
  });

  it('init rejects an invalid database flag', async () => {
    await assert.rejects(
      init({command: 'init', flags: {root, database: 'oracle'} as t.Flags}),
      cli_error(/Invalid database/),
    );
  });

  it('version fails without node_modules/uranio/package.json', async () => {
    await assert.rejects(
      version({command: 'version', flags: {root} as t.Flags}),
      cli_error(/Missing uranio package.json/),
    );
  });

  it('version reads node_modules/uranio/package.json', async () => {
    const package_path = path.join(root, 'node_modules', 'uranio');
    fs.mkdirSync(package_path, {recursive: true});
    fs.writeFileSync(
      path.join(package_path, 'package.json'),
      JSON.stringify({version: '9.9.9'}),
    );
    await assert.doesNotReject(
      version({command: 'version', flags: {root} as t.Flags}),
    );
  });
});
