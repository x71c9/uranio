/**
 * Unit tests for connect / disconnect of the SQL clients.
 * After disconnect() the client must close everything it opened (an open
 * pool keeps the Node process alive) and a later exe() must connect again.
 */

import {describe, it, mock, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {Pool} from 'pg';
import {MySQLClient} from '../../../src/client/mysql';
import {PostgreSQLClient} from '../../../src/client/postgresql';

afterEach(() => mock.restoreAll());

function fakeMySQLConnection() {
  return {
    threadId: 1,
    execute: mock.fn(async () => [[{ok: 1}], []]),
    end: mock.fn(async () => {}),
    release: mock.fn(),
  };
}

describe('MySQLClient lifecycle', () => {
  it('ends the connection on disconnect and reconnects on the next exe', async () => {
    const connections = [fakeMySQLConnection(), fakeMySQLConnection()];
    let created = 0;
    mock.method(mysql, 'createConnection', async () => connections[created++]);
    const client = new MySQLClient({uri: 'mysql://t:t@localhost:3306/t'});

    await client.exe('SELECT 1');
    await client.disconnect();
    assert.equal(connections[0]!.end.mock.callCount(), 1);
    assert.equal(client.mainConnection, undefined);

    await client.exe('SELECT 1');
    assert.equal(created, 2);
    assert.equal(connections[1]!.execute.mock.callCount(), 1);
  });

  it('returns TINYINT(1) columns as booleans and leaves the others alone', async () => {
    const create = mock.method(mysql, 'createConnection', async () => fakeMySQLConnection());
    const client = new MySQLClient({uri: 'mysql://t:t@localhost:3306/t'});
    await client.exe('SELECT 1');
    const {typeCast} = (create.mock.calls[0]!.arguments as any[])[0];
    assert.equal(typeCast({type: 'TINY', length: 1}, () => 1), true);
    assert.equal(typeCast({type: 'TINY', length: 1}, () => 0), false);
    assert.equal(typeCast({type: 'TINY', length: 1}, () => null), null);
    assert.equal(typeCast({type: 'TINY', length: 4}, () => 7), 7);
    assert.equal(typeCast({type: 'LONG', length: 11}, () => 1), 1);
  });

  it('ends the pool on disconnect and opens a new one on the next exe', async () => {
    const pools: any[] = [];
    mock.method(mysql, 'createPool', () => {
      const connection = fakeMySQLConnection();
      const pool = {
        getConnection: mock.fn(async () => connection),
        end: mock.fn(async () => {}),
      };
      pools.push(pool);
      return pool;
    });
    const client = new MySQLClient({uri: 'mysql://t:t@localhost:3306/t', usePool: true});

    await client.exe('SELECT 1');
    await client.disconnect();
    assert.equal(pools[0].end.mock.callCount(), 1);
    assert.equal(client.pool, undefined);

    await client.exe('SELECT 1');
    assert.equal(pools.length, 2);
    assert.equal(pools[1].getConnection.mock.callCount(), 1);
  });
});

function fakePgConnection() {
  return {
    query: mock.fn(async () => ({rows: [{ok: 1}], fields: []})),
    release: mock.fn(),
  };
}

describe('PostgreSQLClient lifecycle', () => {
  it('without usePool runs every query on one connection and leaves pool unset', async () => {
    const connection = fakePgConnection();
    const connect = mock.method(Pool.prototype, 'connect', async () => connection);
    mock.method(Pool.prototype, 'end', async () => {});
    const client = new PostgreSQLClient({uri: 'postgresql://t:t@localhost:5432/t'});

    await client.exe('SELECT 1');
    await client.exe('SELECT 2');
    assert.equal(client.pool, undefined);
    assert.equal(connect.mock.callCount(), 1);
    assert.equal(connection.query.mock.callCount(), 2);
    assert.equal(connection.release.mock.callCount(), 0);
  });

  it('releases the connection and ends the pool on disconnect, then reconnects', async () => {
    const connections = [fakePgConnection(), fakePgConnection()];
    let taken = 0;
    mock.method(Pool.prototype, 'connect', async () => connections[taken++]);
    const end = mock.method(Pool.prototype, 'end', async () => {});
    const client = new PostgreSQLClient({uri: 'postgresql://t:t@localhost:5432/t'});

    await client.exe('SELECT 1');
    await client.disconnect();
    assert.equal(connections[0]!.release.mock.callCount(), 1);
    assert.equal(end.mock.callCount(), 1);

    await client.exe('SELECT 1');
    assert.equal(taken, 2);
    assert.equal(connections[1]!.query.mock.callCount(), 1);
  });

  it('with usePool ends the pool on disconnect and opens a new one on the next exe', async () => {
    mock.method(Pool.prototype, 'connect', async () => fakePgConnection());
    const end = mock.method(Pool.prototype, 'end', async () => {});
    const client = new PostgreSQLClient({uri: 'postgresql://t:t@localhost:5432/t', usePool: true});
    const first = client.pool;

    await client.exe('SELECT 1');
    await client.disconnect();
    assert.equal(end.mock.callCount(), 1);
    assert.equal(client.pool, undefined);

    await client.exe('SELECT 1');
    assert.ok((client.pool as unknown) instanceof Pool);
    assert.notEqual(client.pool, first);
  });
});
