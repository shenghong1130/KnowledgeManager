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
  status: string;
  favorite: boolean;
  missing: boolean;
  type_id: number | null;
  type_name: string;
  categories: Item[];
  tags: Item[];
  last_read: number | null;
  progress: number;
  read_seconds: number;
  snippet?: string;
};
export type Taxonomy = { categories: Item[]; tags: Item[]; types: Item[] };
export const statuses: Record<string, string> = {
  pending: "待筛选",
  included: "已收录",
  ignored: "已忽略",
};
