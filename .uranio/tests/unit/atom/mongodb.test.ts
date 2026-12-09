/**
 * Unit tests for MongoDB Atom Client
 * Tests atom methods with mocked database connections
 */

import {describe, it, beforeEach, mock} from 'node:test';
import assert from 'node:assert/strict';
import {MongoDBAtomClient} from '../../../src/atom/mongodb';
import {ObjectId} from 'mongodb';

type TestAtom = {
  _id: ObjectId;
  name: string;
  age: number;
  email: string;
};

describe('MongoDBAtomClient', () => {
  let mockDb: any;
  let mockCollection: any;
  let atomClient: MongoDBAtomClient<TestAtom>;

  beforeEach(() => {
    mockCollection = {
      countDocuments: mock.fn(),
      findOne: mock.fn(),
      find: mock.fn(),
      insertOne: mock.fn(),
      insertMany: mock.fn(),
      updateOne: mock.fn(),
      updateMany: mock.fn(),
      deleteOne: mock.fn(),
      deleteMany: mock.fn(),
      aggregate: mock.fn(),
    };

    mockDb = {
      collection: mock.fn(() => mockCollection),
    };

    atomClient = new MongoDBAtomClient(mockDb, 'test_collection');
  });

  describe('countAtoms', () => {
    it('should count all atoms without WHERE clause', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 42);

      const count = await atomClient.countAtoms({});

      assert.equal(count, 42);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
      assert.deepStrictEqual(
        mockCollection.countDocuments.mock.calls[0].arguments,
        [undefined],
      );
    });

    it('should count atoms with simple WHERE clause', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 10);

      const count = await atomClient.countAtoms({where: {age: 25}});

      assert.equal(count, 10);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
      assert.deepStrictEqual(
        mockCollection.countDocuments.mock.calls[0].arguments,
        [{age: 25}],
      );
    });

    it('should count atoms with comparison operators', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 5);

      const count = await atomClient.countAtoms({where: {age: {$gte: 18}}});

      assert.equal(count, 5);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
      assert.deepStrictEqual(
        mockCollection.countDocuments.mock.calls[0].arguments,
        [{age: {$gte: 18}}],
      );
    });

    it('should count atoms with multiple WHERE conditions', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 3);

      const count = await atomClient.countAtoms({
        where: {
          age: {$gte: 18},
          name: 'John',
        },
      });

      assert.equal(count, 3);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
    });

    it('should return 0 when no documents match', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 0);

      const count = await atomClient.countAtoms({where: {name: 'NonExistent'}});

      assert.equal(count, 0);
    });

    it('should count atoms with $in operator', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 15);

      const count = await atomClient.countAtoms({
        where: {
          name: {$in: ['John', 'Jane', 'Bob']},
        },
      });

      assert.equal(count, 15);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
    });

    it('should count atoms with $or operator', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 20);

      const count = await atomClient.countAtoms({
        where: {
          $or: [{age: {$lt: 18}}, {age: {$gt: 65}}],
        },
      });

      assert.equal(count, 20);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
    });

    it('should handle large counts', async () => {
      mockCollection.countDocuments.mock.mockImplementation(
        async () => 1000000,
      );

      const count = await atomClient.countAtoms({});

      assert.equal(count, 1000000);
    });

    it('should convert string _id to ObjectId', async () => {
      const testId = '507f1f77bcf86cd799439011';
      mockCollection.countDocuments.mock.mockImplementation(async () => 1);

      const count = await atomClient.countAtoms({
        where: {_id: testId as any},
      });

      assert.equal(count, 1);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
      const callArgs = mockCollection.countDocuments.mock.calls[0].arguments[0];
      assert.ok(callArgs._id instanceof ObjectId);
      assert.equal(callArgs._id.toString(), testId);
    });

    it('should handle ObjectId in nested where conditions', async () => {
      const testId = '507f1f77bcf86cd799439011';
      mockCollection.countDocuments.mock.mockImplementation(async () => 5);

      const count = await atomClient.countAtoms({
        where: {
          $or: [{_id: testId as any}, {name: 'John'}],
        },
      });

      assert.equal(count, 5);
      assert.equal(mockCollection.countDocuments.mock.callCount(), 1);
    });

    it('should count with empty where object', async () => {
      mockCollection.countDocuments.mock.mockImplementation(async () => 100);

      const count = await atomClient.countAtoms({where: {}});

      assert.equal(count, 100);
      assert.deepStrictEqual(
        mockCollection.countDocuments.mock.calls[0].arguments,
        [{}],
      );
    });
  });
});
