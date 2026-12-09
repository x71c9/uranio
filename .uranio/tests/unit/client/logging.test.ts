/**
 * Unit tests for query logging of the SQL clients.
 * Query values can hold passwords, tokens and personal data: with the
 * default log level nothing is printed, at DEBUG only the statement and the
 * number of values, and the values only at TRACE.
 */

import {describe, it, mock, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {PostgreSQLClient} from '../../../src/client/postgresql';
import {MySQLClient} from '../../../src/client/mysql';
import * as config from '../../../src/config/index';

const SECRET = 'tok_secret_value';

function fakePool() {
  const run = async () => ({rows: [], fields: []});
  const connection = {
    threadId: 1,
    release: () => {},
    query: run,
    execute: async () => [[], []],
  };
  return {
    connect: async () => connection,
    getConnection: async () => connection,
  };
}

function clients() {
  const pg = new PostgreSQLClient({uri: 'postgresql://t:t@localhost:5432/t'});
  pg.pool = fakePool() as any;
  const my = new MySQLClient({uri: 'mysql://t:t@localhost:3306/t'});
  my.pool = fakePool() as any;
  return [pg, my];
}

async function printed(run: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const spy = mock.method(console, 'log', (...args: unknown[]) => {
    lines.push(args.join(' '));
  });
  try {
    await run();
  } finally {
    spy.mock.restore();
  }
  return lines.join('\n');
}

describe('Query logging', () => {
  afterEach(() => config.set({logLevel: 'INFO'}));

  it('prints nothing with the default log level', async () => {
    for (const client of clients()) {
      const out = await printed(() =>
        client.exe('INSERT INTO `t` (`a`) VALUES (?)', [SECRET]).then(() => {}),
      );
      assert.equal(out, '');
    }
  });

  it('prints the statement but not the values at DEBUG', async () => {
    config.set({logLevel: 'DEBUG'});
    for (const client of clients()) {
      const out = await printed(() =>
        client.exe('INSERT INTO `t` (`a`) VALUES (?)', [SECRET]).then(() => {}),
      );
      assert.match(out, /with 1 values/);
      assert.doesNotMatch(out, new RegExp(SECRET));
    }
  });

  it('prints the values at TRACE', async () => {
    config.set({logLevel: 'TRACE'});
    for (const client of clients()) {
      const out = await printed(() =>
        client.exe('INSERT INTO `t` (`a`) VALUES (?)', [SECRET]).then(() => {}),
      );
      assert.match(out, new RegExp(SECRET));
    }
  });
});
