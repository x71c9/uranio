/**
 *
 * MongoDB Atom client module
 *
 */

import mongodb, {ObjectId} from 'mongodb';

import * as atom_types from '../types/atom';
import * as sql_types from '../types/sql';
import * as where_types from '../types/where';

export class MongoDBAtomClient<S extends atom_types.mongodb_atom> {
  public collection: mongodb.Collection<S>;

  constructor(
    private db: mongodb.Db,
    public name: string
  ) {
    this.collection = this.db.collection<S>(name);
  }

  public async getAtom({
    where,
    order,
  }: {
    where?: where_types.Where<S>;
    order?: sql_types.OrderBy;
  }): Promise<S | null> {
    where = _instance_object_id(where);
    let item = await this.collection.findOne<S>(where as mongodb.Filter<S>, {
      sort: order,
    });
    if (!item) {
      return null;
    }
    // item = _string_id(item) as S;
    return item;
  }

  public async getAtoms({
    where,
    order,
    limit,
  }: {
    where?: where_types.Where<S>;
    order?: sql_types.OrderBy;
    limit?: number;
  }): Promise<S[]> {
    where = _instance_object_id(where);
    let items = await this.collection
      .find<S>(where as mongodb.Filter<S>, {sort: order, limit})
      .toArray();
    // for (let item of items) {
    //   item = _string_id(item) as S;
    // }
    return items;
  }

  public async putAtom(atom: Omit<S, '_id'>): Promise<mongodb.InsertOneResult> {
    // shape = _remove_id(shape as Partial<S>);
    atom = _replace_string_id_to_object_id(atom) as Omit<S, '_id'>;
    const respone_insert = await this.collection.insertOne(
      atom as mongodb.OptionalUnlessRequiredId<S>
    );
    return respone_insert;
  }

  public async putAtoms(
    atoms: Omit<S, '_id'>[]
  ): Promise<mongodb.InsertManyResult> {
    const atoms_no_ids: mongodb.OptionalUnlessRequiredId<S>[] = [];
    for (const atom of atoms) {
      // const atom_no_id = _remove_id(
      //   atom as Partial<S>
      // ) as mongodb.OptionalUnlessRequiredId<S>;
      const atom_no_id = _replace_string_id_to_object_id(
        atom
      ) as mongodb.OptionalUnlessRequiredId<S>;
      atoms_no_ids.push(atom_no_id);
    }
    let items = await this.collection.insertMany(atoms_no_ids);
    return items;
  }

  public async updateAtom({
    where,
    atom,
  }: {
    where?: where_types.Where<S>;
    atom: Partial<S>;
  }): Promise<mongodb.UpdateResult> {
    where = _instance_object_id(where);
    atom = _without_id(atom);
    const response_update = await this.collection.updateOne(
      where as mongodb.Filter<S>,
      {$set: atom}
    );
    return response_update;
  }

  public async updateAtoms({
    where,
    atom,
  }: {
    where?: where_types.Where<S>;
    atom: Partial<S>;
  }): Promise<mongodb.UpdateResult> {
    where = _instance_object_id(where);
    atom = _without_id(atom);
    const response_update = await this.collection.updateMany(
      where as mongodb.Filter<S>,
      {$set: atom}
    );
    return response_update;
  }

  public async deleteAtom({
    where,
  }: {
    where?: where_types.Where<S>;
  }): Promise<mongodb.DeleteResult> {
    where = _instance_object_id(where);
    const response_delete = await this.collection.deleteOne(
      where as mongodb.Filter<S>
    );
    return response_delete;
  }

  public async deleteAtoms({
    where,
  }: {
    where?: where_types.Where<S>;
  }): Promise<mongodb.DeleteResult> {
    where = _instance_object_id(where);
    const response_delete = await this.collection.deleteMany(
      where as mongodb.Filter<S>
    );
    return response_delete;
  }

  public async getRandomAtom({where}: {where?: where_types.Where<S>}): Promise<S | null>{
    // https://www.mongodb.com/docs/manual/reference/operator/aggregation/sample/
    const sample_stage = {$sample: {size: 1}};
    const stages: mongodb.BSON.Document[] = [];
    where = _instance_object_id(where);
    if (where && Object.keys(where).length > 0) {
      stages.push({$match: where});
    }
    stages.push(sample_stage);
    const cursor = this.collection.aggregate(stages);
    const [response] = await cursor.toArray();
    if(!response){
      return null;
    }
    return (response as S);
  }

  public async countAtoms({where}: {where?: where_types.Where<S>}): Promise<number> {
    where = _instance_object_id(where);
    const count = await this.collection.countDocuments(
      where as mongodb.Filter<S>
    );
    return count;
  }
}

// type StringId<T extends unknown> = T extends {_id: any}
//   ? Omit<T, '_id'> & {_id: string}
//   : T;

// function _string_id<T extends unknown>(item: T): StringId<T> {
//   if (item && typeof item === 'object' && '_id' in item) {
//     if (item._id?.toString) {
//       item._id = item._id.toString();
//     }
//     item._id = String(item._id);
//   }
//   return item as StringId<T>;
// }

// function _remove_id<A extends atom_types.mongodb_atom>(
//   atom: Partial<A>
// ): atom_types.Shape<A> {
//   delete (atom as any)._id;
//   return atom as atom_types.Shape<A>;
// }

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i;
const ID_OPERATORS = ['$eq', '$ne', '$in', '$nin'];

/**
 * A 24-character hex string becomes an ObjectId; any other value, including
 * a string _id that is not an ObjectId (a UUID, a slug), is kept as is.
 */
function _to_object_id(value: unknown): unknown {
  return typeof value === 'string' && OBJECT_ID_HEX.test(value)
    ? new ObjectId(value)
    : value;
}

function _is_plain_object(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Convert the value of an `_id` filter: a string, or an operator object
 * such as {$in: [...]} or {$ne: '...'}.
 */
function _convert_id_filter(value: unknown): unknown {
  if (!_is_plain_object(value)) {
    return _to_object_id(value);
  }
  const out: Record<string, unknown> = {};
  for (const [op, operand] of Object.entries(value)) {
    out[op] = !ID_OPERATORS.includes(op)
      ? operand
      : Array.isArray(operand)
        ? operand.map(_to_object_id)
        : _to_object_id(operand);
  }
  return out;
}

/**
 * Copy of an atom with a string `_id` converted to ObjectId. The atom of the
 * caller is not modified.
 */
function _replace_string_id_to_object_id<A extends atom_types.mongodb_atom>(
  atom: any
): Partial<A> {
  if (!atom || typeof atom !== 'object' || !('_id' in atom)) {
    return atom;
  }
  return {...atom, _id: _to_object_id(atom._id)};
}

/**
 * Copy of an atom for $set: `_id` is immutable in MongoDB, and $set on it
 * fails for every document whose _id differs, so it is left out.
 */
function _without_id<A extends atom_types.mongodb_atom>(atom: Partial<A>): Partial<A> {
  const {_id, ...rest} = atom as any;
  return rest;
}

/**
 * Copy of a where object with string `_id` values converted to ObjectId,
 * also inside $eq, $ne, $in, $nin, root operators and nested objects. The
 * where object of the caller is not modified.
 */
function _instance_object_id<A extends atom_types.mongodb_atom>(
  where?: where_types.Where<A>
): where_types.Where<A> | undefined {
  if (!where) {
    return where;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(where)) {
    if (key === '_id') {
      out[key] = _convert_id_filter(value);
    } else if (Array.isArray(value)) {
      out[key] = value.map(el => (_is_plain_object(el) ? _instance_object_id(el as any) : el));
    } else if (_is_plain_object(value)) {
      out[key] = _instance_object_id(value as any);
    } else {
      out[key] = value;
    }
  }
  return out as where_types.Where<A>;
}
