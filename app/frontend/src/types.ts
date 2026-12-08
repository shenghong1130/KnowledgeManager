export type Item = {
  id: number;
  name: string;
  parent_id?: number | null;
  position?: number;
  count?: number;
};
export type Doc = {
  id: number;
  path: string;
  absolute_path?: string;
  source: string;
  title: string;
  filename: string;
  content?: string;
  hash: string;
  size: number;
  mtime: number;
  status: "uncollected" | "included";
  favorite: boolean;
  missing: boolean;
  type_id: number | null;
  type_name: string;
  categories: Item[];
  tags: Item[];
  last_read: number | null;
  position: number;
};
export type Taxonomy = { categories: Item[]; tags: Item[]; types: Item[] };
