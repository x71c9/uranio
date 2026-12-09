/**
 * Unit tests for PostgreSQL Atom Client
 * Tests atom methods with mocked database connections
 */

import {describe, it, beforeEach, mock, Mock} from 'node:test';
import assert from 'node:assert/strict';
import {PostgreSQLAtomClient} from '../../../src/atom/postgresql';
import {PostgreSQLClient} from '../../../src/client/postgresql';

type TestAtom = {
  _id: string;
  name: string;
  age: number;
  email: string;
};

type ExeMock = Mock<(...args: any[]) => any>;

describe('PostgreSQLAtomClient', () => {
  let mockClient: PostgreSQLClient;
  let atomClient: PostgreSQLAtomClient<TestAtom>;

  beforeEach(() => {
    mockClient = {
      exe: mock.fn(),
    } as any;
    atomClient = new PostgreSQLAtomClient(mockClient, 'test_table');
  });

  describe('countAtoms', () => {
    it('should count all atoms without WHERE clause', async () => {
      const mockResult = [[{count: 42}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 42);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
      const callArgs = (mockClient.exe as ExeMock).mock.calls[0]!.arguments[0];
      const {sql} = callArgs.postgres();
      assert.ok(sql.includes('SELECT COUNT(*) as count'));
      assert.ok(sql.includes('FROM `test_table`'));
      assert.ok(!sql.includes('WHERE'));
    });

    it('should count atoms with simple WHERE clause', async () => {
      const mockResult = [[{count: 10}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({age: 25});

      assert.equal(count, 10);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
      const callArgs = (mockClient.exe as ExeMock).mock.calls[0]!.arguments[0];
      const {sql} = callArgs.postgres();
      assert.ok(sql.includes('SELECT COUNT(*) as count'));
      assert.ok(sql.includes('WHERE'));
    });

    it('should count atoms with comparison operators', async () => {
      const mockResult = [[{count: 5}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({age: {$gte: 18}});

      assert.equal(count, 5);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
    });

    it('should count atoms with multiple WHERE conditions', async () => {
      const mockResult = [[{count: 3}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({
        age: {$gte: 18},
        name: 'John',
      });

      assert.equal(count, 3);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
    });

    it('should return 0 when no rows match', async () => {
      const mockResult = [[{count: 0}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({name: 'NonExistent'});

      assert.equal(count, 0);
    });

    it('should return 0 when result is empty', async () => {
      const mockResult = [[], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 0);
    });

    it('should return 0 when count is null', async () => {
      const mockResult = [[{count: null}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 0);
    });

    it('should count atoms with $in operator', async () => {
      const mockResult = [[{count: 15}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({
        name: {$in: ['John', 'Jane', 'Bob']},
      });

      assert.equal(count, 15);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
    });

    it('should count atoms with $or operator', async () => {
      const mockResult = [[{count: 20}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms({
        $or: [{age: {$lt: 18}}, {age: {$gt: 65}}],
      });

      assert.equal(count, 20);
      assert.equal((mockClient.exe as ExeMock).mock.callCount(), 1);
    });

    it('should handle large counts', async () => {
      const mockResult = [[{count: 1000000}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 1000000);
    });

    it('should convert string count to number', async () => {
      const mockResult = [[{count: '42'}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 42);
      assert.equal(typeof count, 'number');
    });

    it('should handle string count with large numbers', async () => {
      const mockResult = [[{count: '1000000'}], []];
      (mockClient.exe as ExeMock).mock.mockImplementation(
        async () => mockResult,
      );

      const count = await atomClient.countAtoms();

      assert.equal(count, 1000000);
      assert.equal(typeof count, 'number');
    });
  });
});
