/**
 * Unit tests for pool connection handling of the SQL clients.
 * A connection taken from the pool must be released whether its query
 * succeeds or throws: a leak per failed query drains the pool, after which
 * every later query waits forever for a free connection.
 */

import {describe, it, mock} from 'node:test';
import assert from 'node:assert/strict';
import {PostgreSQLClient} from '../../../src/client/postgresql';
import {MySQLClient} from '../../../src/client/mysql';

function fakePool(run: () => Promise<any>) {
  const connection = {
    threadId: 1,
    release: mock.fn(),
    query: mock.fn(run),
    execute: mock.fn(run),
  };
  const pool = {
    connect: mock.fn(async () => connection),
    getConnection: mock.fn(async () => connection),
  };
  return {pool, connection};
}

describe('Pool connection release', () => {
  describe('PostgreSQLClient', () => {
    function clientWith(pool: any) {
      const client = new PostgreSQLClient({
        uri: 'postgresql://test:test@localhost:5432/test',
      });
      client.pool = pool;
      return client;
    }

    it('releases the connection after a successful query', async () => {
      const {pool, connection} = fakePool(async () => ({
        rows: [{a: 1}],
        fields: [],
      }));
      const [rows] = await clientWith(pool).exe('SELECT 1', []);
      assert.deepStrictEqual(rows, [{a: 1}]);
      assert.equal(connection.release.mock.callCount(), 1);
    });

    it('releases the connection when the query throws, and rethrows', async () => {
      const {pool, connection} = fakePool(async () => {
        throw new Error('relation "missing" does not exist');
      });
      await assert.rejects(
        clientWith(pool).exe('INSERT INTO missing VALUES ($1)', [1]),
        (error: Error) =>
          error.message.includes('relation "missing" does not exist'),
      );
      assert.equal(connection.release.mock.callCount(), 1);
    });

    it('releases one connection per failed query', async () => {
      const {pool, connection} = fakePool(async () => {
        throw new Error('boom');
      });
      const client = clientWith(pool);
      for (let i = 0; i < 12; i++) {
        await assert.rejects(client.exe('SELECT 1', []), (error: Error) =>
          error.message.includes('boom'),
        );
      }
      assert.equal(connection.release.mock.callCount(), 12);
    });
  });

  describe('MySQLClient', () => {
    function clientWith(pool: any) {
      const client = new MySQLClient({
        uri: 'mysql://test:test@localhost:3306/test',
      });
      client.pool = pool;
      return client;
    }

    it('releases the connection after a successful query', async () => {
      const {pool, connection} = fakePool(async () => [[{a: 1}], []]);
      const [rows] = await clientWith(pool).exe('SELECT 1');
      assert.deepStrictEqual(rows, [{a: 1}]);
      assert.equal(connection.release.mock.callCount(), 1);
    });

    it('releases the connection when the query throws, and rethrows', async () => {
      const {pool, connection} = fakePool(async () => {
        throw new Error("Table 'test.missing' doesn't exist");
      });
      await assert.rejects(
        clientWith(pool).exe('INSERT INTO missing VALUES (1)'),
        (error: Error) =>
          error.message.includes("Table 'test.missing' doesn't exist"),
      );
      assert.equal(connection.release.mock.callCount(), 1);
    });
  });
});
