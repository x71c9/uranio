import uranio from 'uranio';

export enum Status {
  DRAFT = 'draft',
  PUBLISHED = 'published',
}

export interface Product extends uranio.atom {
  title: string;
  description?: string;
  price: number;
  available: boolean;
  tags: string[];
  status: Status;
  kind: 'physical' | 'digital';
  created: Date;
}

export interface OrderLine extends uranio.atom {
  product_id: string;
  quantity: number;
  notes?: string;
}

export interface NotAnAtom {
  ignored: string;
}
