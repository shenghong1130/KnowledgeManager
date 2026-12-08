import sqlite3
import time
from contextlib import contextmanager

SCHEMA = '''
CREATE TABLE IF NOT EXISTS documents(
 id INTEGER PRIMARY KEY, path TEXT UNIQUE COLLATE NOCASE, source TEXT, title TEXT,
 filename TEXT, content TEXT, hash TEXT, size INTEGER, mtime REAL, identity TEXT,
 status TEXT NOT NULL DEFAULT 'uncollected', favorite INTEGER NOT NULL DEFAULT 0,
 type_id INTEGER REFERENCES types(id) ON DELETE SET NULL, missing INTEGER DEFAULT 0,
 last_read REAL, progress REAL DEFAULT 0, read_seconds INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL,
 parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, position INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS tags(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS types(id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS document_categories(document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
 category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE, PRIMARY KEY(document_id,category_id));
CREATE TABLE IF NOT EXISTS document_tags(document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
 tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY(document_id,tag_id));
CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT);
CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(title,filename,content,path,source,tokenize='trigram');
'''


class Database:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            with self.connect() as db:
                if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
                    raise RuntimeError('数据库完整性检查失败，请从设置恢复备份；原数据库未被删除。')
                db.executescript(SCHEMA)
                if not db.execute('SELECT 1 FROM metadata WHERE key="initialized"').fetchone():
                    for i, name in enumerate(['FPGA 与数字电路','模拟电路','EDA 与集成电路','计算机体系结构','机器人与无人机','人工智能','计算机视觉','通信与网络','软件开发','Linux 与操作系统','其他']):
                        db.execute('INSERT INTO categories(name,position) VALUES(?,?)',(name,i))
                    db.executemany('INSERT INTO types(name) VALUES(?)', [(x,) for x in ['理论知识','学习笔记','技术文档','项目说明','实验记录','操作教程','其他']])
                    db.execute('INSERT INTO metadata VALUES("initialized","1")')
            self.migrate_collection()
        except sqlite3.DatabaseError as e:
            raise RuntimeError(f'数据库无法读取，请保留 {path} 并恢复备份：{e}') from e

    def migrate_collection(self):
        """Normalize legacy states in place; a SQLite snapshot precedes any migration."""
        with self.connect() as db:
            version = db.execute('SELECT value FROM metadata WHERE key="collection_version"').fetchone()
            legacy = db.execute("SELECT 1 FROM documents WHERE status IN ('pending','ignored') LIMIT 1").fetchone()
            if version and version[0] == '2' and not legacy:
                return
            if db.execute('SELECT 1 FROM documents LIMIT 1').fetchone():
                backups = self.path.parent / 'backups'
                backups.mkdir(parents=True, exist_ok=True)
                destination = sqlite3.connect(backups / f'before-collection-v2-{time.time_ns()}.db')
                try:
                    db.backup(destination)
                finally:
                    destination.close()
            db.execute("UPDATE documents SET status='uncollected' WHERE status IN ('pending','ignored')")
            db.execute('INSERT OR REPLACE INTO metadata VALUES("collection_version","2")')

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=30)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('PRAGMA journal_mode=WAL')
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def index(db, doc_id):
        db.execute('DELETE FROM search_index WHERE rowid=?',(doc_id,))
        db.execute('INSERT INTO search_index(rowid,title,filename,content,path,source) SELECT id,title,filename,content,path,source FROM documents WHERE id=?',(doc_id,))
