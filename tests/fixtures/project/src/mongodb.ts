import uranio from 'uranio';

export interface Review extends uranio.atom {
  product: uranio.mongodb_id;
  rating: number;
}
