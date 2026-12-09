/**
 *
 * Unit tests for the methods of the MongoDB atom client other than
 * countAtoms (src/atom/mongodb.ts).
 *
 * The collection is a mock: the tests check the arguments passed to the
 * driver, the conversion of string `_id` values to ObjectId and the values
 * returned to the caller.
 *
 * Tests marked `todo` describe the expected behavior where the client is
 * wrong today: they are reported but do not fail the run.
 *
 */

import {describe, it, beforeEach, mock} from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {MongoDBAtomClient} from '../../../src/atom/mongodb';

type Product = {
  _id: ObjectId;
  title: string;
  price: number;
  parent?: ObjectId;
};

const ID = '507f1f77bcf86cd799439011';
const OTHER_ID = '507f191e810c19729de860ea';

function collection_mock() {
  return {
    findOne: mock.fn(async (): Promise<any> => null),
    find: mock.fn((): any => ({toArray: async () => []})),
    insertOne: mock.fn(async (): Promise<any> => ({acknowledged: true})),
    insertMany: mock.fn(async (): Promise<any> => ({acknowledged: true})),
    updateOne: mock.fn(async (): Promise<any> => ({modifiedCount: 1})),
    updateMany: mock.fn(async (): Promise<any> => ({modifiedCount: 2})),
    deleteOne: mock.fn(async (): Promise<any> => ({deletedCount: 1})),
    deleteMany: mock.fn(async (): Promise<any> => ({deletedCount: 2})),
    aggregate: mock.fn((): any => ({toArray: async () => []})),
    countDocuments: mock.fn(async (): Promise<any> => 0),
  };
}

function args(fn: {mock: {calls: {arguments: unknown[]}[]}}, index = 0): any[] {
  const call = fn.mock.calls[index];
  assert.ok(call, `the driver method was not called ${index + 1} time(s)`);
  return call.arguments;
}

describe('MongoDBAtomClient methods', () => {
  let collection: ReturnType<typeof collection_mock>;
  let db: {collection: ReturnType<typeof mock.fn>};
  let products: MongoDBAtomClient<Product>;

  beforeEach(() => {
    collection = collection_mock();
    db = {collection: mock.fn(() => collection)};
    products = new MongoDBAtomClient<Product>(db as any, 'products');
  });

  it('opens the collection named after the atom', () => {
    assert.deepStrictEqual(args(db.collection), ['products']);
    assert.equal(products.name, 'products');
  });

  describe('getAtom', () => {
    it('finds one document with where and sort', async () => {
      const document = {_id: new ObjectId(ID), title: 'Mug', price: 5};
      collection.findOne.mock.mockImplementation(async () => document);
      const product = await products.getAtom({
        where: {title: 'Mug'},
        order: {price: 'asc'},
      });
      assert.equal(product, document);
      assert.deepStrictEqual(args(collection.findOne), [
        {title: 'Mug'},
        {sort: {price: 'asc'}},
      ]);
    });

    it('returns null when nothing matches', async () => {
      assert.equal(await products.getAtom({where: {title: 'None'}}), null);
    });

    it('converts a string _id to ObjectId', async () => {
      await products.getAtom({where: {_id: ID as any}});
      const [filter] = args(collection.findOne);
      assert.ok(filter._id instanceof ObjectId);
      assert.equal(filter._id.toHexString(), ID);
    });
  });

  describe('getAtoms', () => {
    it('finds the documents with where, sort and limit', async () => {
      const documents = [{_id: new ObjectId(ID), title: 'Mug', price: 5}];
      collection.find.mock.mockImplementation(() => ({
        toArray: async () => documents,
      }));
      const found = await products.getAtoms({
        where: {price: {$lt: 10}},
        order: {price: 'desc'},
        limit: 3,
      });
      assert.equal(found, documents);
      assert.deepStrictEqual(args(collection.find), [
        {price: {$lt: 10}},
        {sort: {price: 'desc'}, limit: 3},
      ]);
    });

    it('converts string _id values inside $or', async () => {
      await products.getAtoms({
        where: {$or: [{_id: ID as any}, {_id: OTHER_ID as any}]},
      });
      const [filter] = args(collection.find);
      assert.ok(
        filter.$or.every((clause: any) => clause._id instanceof ObjectId),
      );
    });

    it(
      'converts string _id values inside $in',
      async () => {
        await products.getAtoms({where: {_id: {$in: [ID, OTHER_ID]} as any}});
        const [filter] = args(collection.find);
        assert.ok(
          filter._id.$in.every((id: unknown) => id instanceof ObjectId),
        );
      },
    );

    it(
      'does not modify the where object of the caller',
      async () => {
        const where = {_id: ID as any};
        await products.getAtoms({where});
        assert.equal(where._id, ID);
      },
    );
  });

  describe('putAtom', () => {
    it('inserts the atom and returns the driver result', async () => {
      const result = await products.putAtom({title: 'Mug', price: 5});
      assert.deepStrictEqual(result, {acknowledged: true});
      assert.deepStrictEqual(args(collection.insertOne), [
        {title: 'Mug', price: 5},
      ]);
    });

    it('converts a string _id to ObjectId before inserting', async () => {
      await products.putAtom({_id: ID, title: 'Mug', price: 5} as any);
      const [document] = args(collection.insertOne);
      assert.ok(document._id instanceof ObjectId);
    });
  });

  describe('putAtoms', () => {
    it('inserts every atom with insertMany', async () => {
      await products.putAtoms([
        {title: 'Mug', price: 5},
        {_id: OTHER_ID, title: 'Cup', price: 4} as any,
      ]);
      const [documents] = args(collection.insertMany);
      assert.equal(documents.length, 2);
      assert.equal(documents[0].title, 'Mug');
      assert.ok(documents[1]._id instanceof ObjectId);
    });
  });

  describe('updateAtom and updateAtoms', () => {
    it('updateAtom sets the fields of the first matching document', async () => {
      const result = await products.updateAtom({
        where: {_id: ID as any},
        atom: {price: 6},
      });
      assert.deepStrictEqual(result, {modifiedCount: 1});
      const [filter, update] = args(collection.updateOne);
      assert.ok(filter._id instanceof ObjectId);
      assert.deepStrictEqual(update, {$set: {price: 6}});
    });

    it('updateAtoms sets the fields of every matching document', async () => {
      const result = await products.updateAtoms({
        where: {price: {$lt: 5}},
        atom: {price: 5},
      });
      assert.deepStrictEqual(result, {modifiedCount: 2});
      assert.deepStrictEqual(args(collection.updateMany), [
        {price: {$lt: 5}},
        {$set: {price: 5}},
      ]);
    });
  });

  describe('_id handling', () => {
    it('leaves _id out of $set, so an atom read with getAtom can be saved back', async () => {
      const atom = {_id: new ObjectId(ID), title: 'Mug', price: 6};
      await products.updateAtoms({where: {title: 'Mug'}, atom});
      const [, update] = args(collection.updateMany);
      assert.deepStrictEqual(update, {$set: {title: 'Mug', price: 6}});
      assert.ok(atom._id instanceof ObjectId, 'the atom of the caller keeps its _id');
    });

    it('keeps a string _id that is not an ObjectId', async () => {
      await products.getAtom({where: {_id: 'user-42' as any}});
      const [filter] = args(collection.findOne);
      assert.equal(filter._id, 'user-42');
    });

    it('converts string _id values inside $ne and $nin', async () => {
      await products.getAtoms({where: {_id: {$ne: ID, $nin: [OTHER_ID, 'slug']}} as any});
      const [filter] = args(collection.find);
      assert.ok(filter._id.$ne instanceof ObjectId);
      assert.ok(filter._id.$nin[0] instanceof ObjectId);
      assert.equal(filter._id.$nin[1], 'slug');
    });

    it('does not modify the atom passed to putAtom', async () => {
      const atom = {_id: ID, title: 'Mug', price: 5} as any;
      await products.putAtom(atom);
      assert.equal(atom._id, ID);
      const [document] = args(collection.insertOne);
      assert.ok(document._id instanceof ObjectId);
    });

    it('inserts a string _id that is not an ObjectId as is', async () => {
      await products.putAtom({_id: 'user-42', title: 'Mug', price: 5} as any);
      const [document] = args(collection.insertOne);
      assert.equal(document._id, 'user-42');
    });
  });

  describe('deleteAtom and deleteAtoms', () => {
    it('deleteAtom deletes the first matching document', async () => {
      const result = await products.deleteAtom({where: {_id: ID as any}});
      assert.deepStrictEqual(result, {deletedCount: 1});
      const [filter] = args(collection.deleteOne);
      assert.ok(filter._id instanceof ObjectId);
    });

    it('deleteAtoms deletes every matching document', async () => {
      const result = await products.deleteAtoms({where: {price: {$gt: 100}}});
      assert.deepStrictEqual(result, {deletedCount: 2});
      assert.deepStrictEqual(args(collection.deleteMany), [
        {price: {$gt: 100}},
      ]);
    });
  });

  describe('getRandomAtom', () => {
    it('samples one document from the whole collection without where', async () => {
      await products.getRandomAtom({});
      assert.deepStrictEqual(args(collection.aggregate), [
        [{$sample: {size: 1}}],
      ]);
    });

    it('matches the where clause before sampling', async () => {
      const document = {_id: new ObjectId(ID), title: 'Mug', price: 5};
      collection.aggregate.mock.mockImplementation(() => ({
        toArray: async () => [document],
      }));
      const product = await products.getRandomAtom({where: {price: {$lt: 10}}});
      assert.equal(product, document);
      assert.deepStrictEqual(args(collection.aggregate), [
        [{$match: {price: {$lt: 10}}}, {$sample: {size: 1}}],
      ]);
    });

    it('ignores an empty where object', async () => {
      await products.getRandomAtom({where: {}});
      assert.deepStrictEqual(args(collection.aggregate), [
        [{$sample: {size: 1}}],
      ]);
    });

    it('returns null when the collection is empty', async () => {
      assert.equal(await products.getRandomAtom({}), null);
    });
  });
});
