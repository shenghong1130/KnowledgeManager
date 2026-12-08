import fnmatch
import hashlib
import os
import re
import threading
import time
from pathlib import Path
from urllib.parse import unquote
from fastapi import HTTPException
from watchdog.events import FileSystemEventHandler
from watchdog.observers import Observer


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def decode(raw):
    for encoding in ('utf-8-sig','gb18030'):
        try:
            return raw.decode(encoding), encoding
        except UnicodeDecodeError:
            pass
    return raw.decode('utf-8', errors='replace'), None


class Library:
    def __init__(self, database, config, data):
        self.db, self.config, self.data = database, config, data
        self.root = Path(config['root_dir']).resolve()
        self.lock = threading.RLock()
        self.observer = None
        self.stop = threading.Event()
        self.dirty = threading.Event()
        self.errors = []
        self.watch_errors = []
        self.last_scan = None

    def roots(self, enabled_only=False):
        return {name: (self.root / folder).resolve() for name,folder in self.config['scan']['sources'].items()
                if not enabled_only or name in self.config['scan']['enabled']}

    def safe(self, value, base=None):
        value = unquote(value).replace('\\','/')
        if '\x00' in value or value.startswith('//'):
            raise HTTPException(403,'非法文件路径')
        p = Path(value)
        p = (p if p.is_absolute() else (base or self.root) / p).resolve()
        for root in self.roots().values():
            if p.is_relative_to(root) and p != root:
                relative = p.relative_to(root)
                if any(x.casefold() in {v.casefold() for v in self.config['scan']['exclude_dirs']} for x in relative.parts[:-1]):
                    break
                return p
        raise HTTPException(403,'文件不在获授权的三个来源目录内，或位于排除目录')

    def record(self, db, row):
        d = dict(row)
        d['position'] = d.pop('progress')
        d.pop('read_seconds', None)
        for kind, table, field in [('categories','document_categories','category_id'),('tags','document_tags','tag_id')]:
            d[kind] = [dict(r) for r in db.execute(f'SELECT t.id,t.name FROM {kind} t JOIN {table} j ON t.id=j.{field} WHERE j.document_id=?',(d['id'],))]
        d['type_name'] = (db.execute('SELECT name FROM types WHERE id=?',(d['type_id'],)).fetchone() or [''])[0]
        return d

    def get(self, doc_id, content=False):
        with self.db.connect() as db:
            row = db.execute('SELECT * FROM documents WHERE id=?',(doc_id,)).fetchone()
            if not row:
                raise HTTPException(404,'文档不存在')
            d = self.record(db,row)
        if not content:
            d.pop('content',None)
        d['absolute_path'] = str(self.safe(d['path']))
        return d

    def allowed_markdown(self, p):
        if p.suffix.lower() not in ('.md','.markdown'):
            return False
        rel = p.relative_to(self.root).as_posix()
        return not any(fnmatch.fnmatch(rel.casefold(),pattern.casefold()) or fnmatch.fnmatch(p.name.casefold(),pattern.casefold()) for pattern in self.config['scan']['exclude_patterns'])

    def scan(self):
        with self.lock:
            errors, files, counts, accessible = [], [], {}, []
            excluded = {s.casefold() for s in self.config['scan']['exclude_dirs']}
            for source, root in self.roots(True).items():
                counts[source] = 0
                if not root.is_dir():
                    errors.append(f'{source} 来源目录不存在：{root}')
                    continue
                accessible.append(source)
                def walk_error(e):
                    errors.append(str(e))
                for folder, dirs, names in os.walk(root, followlinks=False, onerror=walk_error):
                    dirs[:] = [d for d in dirs if d.casefold() not in excluded
                               and not any(fnmatch.fnmatch((Path(folder)/d).relative_to(self.root).as_posix()+'/',pattern) for pattern in self.config['scan']['exclude_patterns'])
                               and not (Path(folder)/d).is_symlink() and not (hasattr(Path(folder)/d,'is_junction') and (Path(folder)/d).is_junction())]
                    for name in names:
                        p = Path(folder)/name
                        if self.allowed_markdown(p):
                            try:
                                p = self.safe(str(p))
                                st = p.stat()
                                files.append((source,p,st))
                                counts[source] += 1
                            except (OSError,HTTPException) as e:
                                errors.append(f'{p}: {e}')
            seen = {p.relative_to(self.root).as_posix().casefold() for _,p,_ in files}
            with self.db.connect() as db:
                old = {r['path'].casefold():r for r in db.execute('SELECT * FROM documents')}
                absent = []
                for key,r in old.items():
                    if key not in seen and r['source'] in accessible:
                        try:
                            (self.root/r['path']).stat()
                        except FileNotFoundError:
                            absent.append(r)
                        except OSError as e:
                            errors.append(f"{r['path']}: {e}")
                for source,p,st in files:
                    rel = p.relative_to(self.root).as_posix()
                    prior = old.get(rel.casefold())
                    identity = f"{st.st_dev}:{st.st_ino}:{getattr(st,'st_birthtime_ns',0)}"
                    if prior and prior['mtime'] == st.st_mtime and prior['size'] == st.st_size and not prior['missing']:
                        continue
                    try:
                        raw = p.read_bytes()
                        content,_ = decode(raw)
                    except OSError as e:
                        errors.append(f'{p}: {e}')
                        continue
                    hash_ = digest(raw)
                    if not prior:
                        matches = [r for r in absent if r['identity']==identity]
                        if len(matches) != 1:
                            matches = [r for r in absent if r['hash']==hash_]
                        if len(matches)==1:
                            prior=matches[0]
                            absent.remove(prior)
                    title_match = re.search(r'^#\s+(.+)',content,re.M)
                    title = title_match.group(1).strip() if title_match else p.stem
                    values=(rel,source,title,p.name,content,hash_,st.st_size,st.st_mtime,identity)
                    if prior:
                        db.execute('UPDATE documents SET path=?,source=?,title=?,filename=?,content=?,hash=?,size=?,mtime=?,identity=?,missing=0 WHERE id=?',(*values,prior['id']))
                        doc_id=prior['id']
                    else:
                        doc_id=db.execute("INSERT INTO documents(path,source,title,filename,content,hash,size,mtime,identity,status) VALUES(?,?,?,?,?,?,?,?,?,'uncollected')",values).lastrowid
                    self.db.index(db,doc_id)
                for row in absent:
                    db.execute('UPDATE documents SET missing=1 WHERE id=?',(row['id'],))
                self.last_scan=time.time()
                db.execute('INSERT OR REPLACE INTO metadata VALUES("last_scan",?)',(str(self.last_scan),))
            self.errors=errors
            return {'counts':counts,'total':sum(counts.values()),'errors':errors,'last_scan':self.last_scan}

    def start_watcher(self):
        self.stop_watcher()
        self.stop=threading.Event()
        self.watch_errors=[]
        if not self.config['scan']['watch_enabled']:
            return
        owner=self
        class Handler(FileSystemEventHandler):
            def on_any_event(self,event):
                if event.event_type in ('opened','closed_no_write'):
                    return
                try:
                    src_path=owner.safe(event.src_path)
                    if not event.is_directory and not owner.allowed_markdown(src_path) and not (event.event_type=='moved' and Path(event.dest_path).suffix.lower() in ('.md','.markdown')):
                        return
                except HTTPException:
                    return
                if event.event_type=='moved' and not event.is_directory:
                    try:
                        src=owner.safe(event.src_path).relative_to(owner.root).as_posix()
                        dst=owner.safe(event.dest_path)
                        if owner.allowed_markdown(dst):
                            with owner.lock, owner.db.connect() as db:
                                if not db.execute('SELECT 1 FROM documents WHERE path=?',(dst.relative_to(owner.root).as_posix(),)).fetchone():
                                    db.execute('UPDATE documents SET path=?,mtime=0 WHERE path=?',(dst.relative_to(owner.root).as_posix(),src))
                    except Exception:
                        pass
                owner.dirty.set()
        self.observer=Observer()
        for root in self.roots(True).values():
            if root.exists():
                try:
                    self.observer.schedule(Handler(),str(root),recursive=True)
                except OSError as e:
                    self.watch_errors.append(str(e))
        try:
            self.observer.start()
        except OSError as e:
            self.watch_errors.append(str(e))
        stop_event=self.stop
        def worker():
            last=time.monotonic()
            while not stop_event.wait(1):
                if self.dirty.is_set() or time.monotonic()-last>120:
                    self.dirty.clear()
                    try:
                        self.scan()
                    except Exception as e:
                        self.watch_errors=[str(e)]
                    last=time.monotonic()
        self.thread=threading.Thread(target=worker,daemon=True)
        self.thread.start()

    def stop_watcher(self):
        self.stop.set()
        if self.observer:
            self.observer.stop()
            if self.observer.is_alive():
                self.observer.join(timeout=5)
        if hasattr(self,'thread') and self.thread.is_alive():
            self.thread.join(timeout=5)
