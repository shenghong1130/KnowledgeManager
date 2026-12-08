import json
import os
import re
import shutil
import sqlite3
import subprocess
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit, unquote

import yaml
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from .database import Database
from .services import Library, decode, digest

PROJECT=Path(__file__).resolve().parents[2]

class Patch(BaseModel):
    status: str | None=None
    favorite: bool | None=None
    type_id: int | None=None
    clear_type: bool=False
    category_ids: list[int] | None=None
    tag_ids: list[int] | None=None

class Taxon(BaseModel):
    name: str=Field(min_length=1,max_length=120)
    parent_id: int | None=None
    position: int=0

class Edit(BaseModel):
    content: str=Field(max_length=20_000_000)
    expected_hash: str

class Reading(BaseModel):
    position: float=Field(ge=0,le=1)
    opened: bool=False

def create_app(config_path=None, data_dir=None, watch=True):
    config_path=Path(config_path or os.environ.get('KM_CONFIG',PROJECT/'config/settings.yaml'))
    data=Path(data_dir or os.environ.get('KM_DATA',PROJECT/'data'))
    if not config_path.exists():
        config_path.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(PROJECT/'config/settings.example.yaml',config_path)
    config=yaml.safe_load(config_path.read_text(encoding='utf-8'))
    if not Path(config['root_dir']).is_absolute():
        config['root_dir']=str((PROJECT/config['root_dir']).resolve())
    if set(config['scan']['sources']) != {'Intern','FYP','program'}:
        raise RuntimeError('配置必须且只能包含 Intern、FYP、program 三个来源')
    for name, folder in config['scan']['sources'].items():
        if Path(folder).is_absolute() or len(Path(folder).parts)!=1 or folder in ('.','..','KnowledgeManager','LiteratureManager'):
            raise RuntimeError(f'无效来源配置：{name}')
    database=Database(data/'knowledge.db')
    lib=Library(database,config,data)
    backups=data/'backups'
    backups.mkdir(parents=True,exist_ok=True)

    @asynccontextmanager
    async def lifespan(app):
        lib.scan()
        if watch:
            lib.start_watcher()
        yield
        lib.stop_watcher()

    app=FastAPI(title='KnowledgeManager',lifespan=lifespan,docs_url=None,redoc_url=None)
    app.state.library=lib

    @app.middleware('http')
    async def boundary(request: Request, call_next):
        if request.url.hostname not in ('127.0.0.1','localhost','testserver'):
            return JSONResponse({'detail':'仅允许本机访问'},status_code=403)
        origin=request.headers.get('origin')
        if request.method not in ('GET','HEAD','OPTIONS'):
            if request.headers.get('sec-fetch-site')=='cross-site' or (origin and origin != str(request.base_url).rstrip('/')):
                return JSONResponse({'detail':'拒绝跨站写入'},status_code=403)
        response=await call_next(request)
        if response.headers.get('content-type')=='application/json':
            response.headers['Content-Type']='application/json; charset=utf-8'
        response.headers['X-Content-Type-Options']='nosniff'
        response.headers['Referrer-Policy']='no-referrer'
        response.headers.setdefault('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: http: https:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
        return response

    @app.exception_handler(sqlite3.IntegrityError)
    async def integrity(request,exc):
        return JSONResponse({'detail':'名称重复或关联项不存在，请刷新后重试。'},status_code=409)

    @app.get('/api/health')
    def health():
        return {'ok':True,'project':str(PROJECT),'instance':str(data.resolve())}

    @app.get('/api/stats')
    def stats():
        with database.connect() as db:
            counts={'included':db.execute("SELECT count(*) FROM documents WHERE status='included'").fetchone()[0], 'missing':db.execute('SELECT count(*) FROM documents WHERE missing=1').fetchone()[0]}
            sources={r['source']:r['n'] for r in db.execute('SELECT source,count(*) n FROM documents WHERE missing=0 GROUP BY source')}
            last=db.execute('SELECT value FROM metadata WHERE key="last_scan"').fetchone()
            return {'total':db.execute('SELECT count(*) FROM documents').fetchone()[0],**counts,'sources':sources,'last_scan':float(last[0]) if last else None,'errors':lib.errors,'watch_errors':lib.watch_errors,'watch_running':bool(lib.observer and lib.observer.is_alive())}

    @app.post('/api/scan')
    def scan():
        return lib.scan()

    @app.get('/api/documents')
    def documents(q: str='',status: str='',source: str='',category: int=0,tag: int=0,type_id: int=0,view: str='',folder: str='',sort: str='mtime',offset: int=0,limit: int=300):
        clauses,params=[],[]
        for value,col in [(status,'status'),(source,'source'),(type_id,'type_id')]:
            if value:
                clauses.append(f'd.{col}=?');params.append(value)
        if category:
            clauses.append('d.id IN (WITH RECURSIVE descendants(id) AS (SELECT id FROM categories WHERE id=? UNION SELECT c.id FROM categories c JOIN descendants x ON c.parent_id=x.id) SELECT document_id FROM document_categories WHERE category_id IN descendants)');params.append(category)
        if tag:
            clauses.append('d.id IN (SELECT document_id FROM document_tags WHERE tag_id=?)');params.append(tag)
        if folder:
            clauses.append('(d.path=? OR substr(d.path,1,?)=?)');params.extend([folder,len(folder)+1,folder.rstrip('/')+'/'])
        if view=='favorites': clauses.append('d.favorite=1')
        if view=='recent': clauses.append('d.last_read IS NOT NULL')
        if view=='missing': clauses.append('d.missing=1')
        terms=re.findall(r'\S+',q.casefold())[:20]
        with database.connect() as db:
            # trigram handles CJK substrings >=3 characters; one/two character terms use instr.
            for term in terms:
                metadata="EXISTS(SELECT 1 FROM document_tags dt JOIN tags t ON t.id=dt.tag_id WHERE dt.document_id=d.id AND instr(lower(t.name),?)>0) OR EXISTS(SELECT 1 FROM document_categories dc JOIN categories c ON c.id=dc.category_id WHERE dc.document_id=d.id AND instr(lower(c.name),?)>0) OR EXISTS(SELECT 1 FROM types t WHERE t.id=d.type_id AND instr(lower(t.name),?)>0)"
                if len(term)>=3:
                    clauses.append('(d.id IN (SELECT rowid FROM search_index WHERE search_index MATCH ?) OR '+metadata+')')
                    params.extend(['"'+term.replace('"','""')+'"',term,term,term])
                else:
                    clauses.append('(instr(lower(d.title||char(10)||d.filename||char(10)||d.content||char(10)||d.path||char(10)||d.source),?)>0 OR '+metadata+')')
                    params.extend([term,term,term,term])
            where=' WHERE '+' AND '.join(clauses) if clauses else ''
            total=db.execute('SELECT count(*) FROM documents d'+where,params).fetchone()[0]
            order={'name':'d.title COLLATE NOCASE ASC','mtime':'d.mtime DESC','read':'d.last_read DESC'}.get(sort,'d.mtime DESC')
            rows=db.execute('SELECT d.* FROM documents d'+where+' ORDER BY '+order+' LIMIT ? OFFSET ?',(*params,min(max(limit,1),1000),max(offset,0))).fetchall()
            result=[]
            for row in rows:
                d=lib.record(db,row)
                d.pop('content', None)
                result.append(d)
            return {'items':result,'total':total}

    @app.get('/api/documents/{doc_id}')
    def detail(doc_id:int):
        return lib.get(doc_id,True)

    @app.patch('/api/documents/{doc_id}')
    def patch(doc_id:int,body:Patch):
        if body.status is not None and body.status not in ('uncollected','included'):
            raise HTTPException(422,'无效收录状态')
        with lib.lock,database.connect() as db:
            if not db.execute('SELECT 1 FROM documents WHERE id=?',(doc_id,)).fetchone():
                raise HTTPException(404,'文档不存在')
            for col,value in [('status',body.status),('favorite',body.favorite),('type_id',body.type_id)]:
                if value is not None:
                    db.execute(f'UPDATE documents SET {col}=? WHERE id=?',(value,doc_id))
            if body.clear_type: db.execute('UPDATE documents SET type_id=NULL WHERE id=?',(doc_id,))
            for values,table,col in [(body.category_ids,'document_categories','category_id'),(body.tag_ids,'document_tags','tag_id')]:
                if values is not None:
                    db.execute(f'DELETE FROM {table} WHERE document_id=?',(doc_id,))
                    db.executemany(f'INSERT INTO {table}(document_id,{col}) VALUES(?,?)',[(doc_id,v) for v in set(values)])
        return {'ok':True}

    @app.get('/api/taxonomy')
    def taxonomy():
        with database.connect() as db:
            result={k:[dict(r) for r in db.execute(f'SELECT * FROM {k}'+(' ORDER BY position,id' if k=='categories' else ' ORDER BY name'))] for k in ('categories','tags','types')}
            for row in result['categories']:
                row['count']=db.execute('WITH RECURSIVE children(id) AS (SELECT ? UNION SELECT c.id FROM categories c JOIN children x ON c.parent_id=x.id) SELECT count(DISTINCT document_id) FROM document_categories WHERE category_id IN children',(row['id'],)).fetchone()[0]
            return result

    def validate_kind(kind):
        if kind not in ('categories','tags','types'):
            raise HTTPException(404,'管理项不存在')

    @app.post('/api/taxonomy/{kind}')
    def add_taxon(kind:str,body:Taxon):
        validate_kind(kind)
        if not body.name.strip(): raise HTTPException(422,'名称不能为空')
        with database.connect() as db:
            if kind=='categories':
                id_=db.execute('INSERT INTO categories(name,parent_id,position) VALUES(?,?,?)',(body.name.strip(),body.parent_id,body.position)).lastrowid
            else:
                id_=db.execute(f'INSERT INTO {kind}(name) VALUES(?)',(body.name.strip(),)).lastrowid
        return {'id':id_}

    @app.put('/api/taxonomy/{kind}/{item_id}')
    def update_taxon(kind:str,item_id:int,body:Taxon):
        validate_kind(kind)
        if not body.name.strip(): raise HTTPException(422,'名称不能为空')
        with database.connect() as db:
            if kind=='categories':
                ids=[r[0] for r in db.execute('WITH RECURSIVE c(id) AS (SELECT ? UNION SELECT x.id FROM categories x JOIN c ON x.parent_id=c.id) SELECT id FROM c',(item_id,))]
                if body.parent_id in ids: raise HTTPException(422,'分类不能移动到自身或子分类')
                db.execute('UPDATE categories SET name=?,parent_id=?,position=? WHERE id=?',(body.name.strip(),body.parent_id,body.position,item_id))
            else: db.execute(f'UPDATE {kind} SET name=? WHERE id=?',(body.name.strip(),item_id))
        return {'ok':True}

    @app.delete('/api/taxonomy/{kind}/{item_id}')
    def delete_taxon(kind:str,item_id:int):
        validate_kind(kind)
        with database.connect() as db:
            db.execute(f'DELETE FROM {kind} WHERE id=?',(item_id,))
        return {'ok':True}

    @app.post('/api/tags/merge')
    def merge(body:dict):
        with database.connect() as db:
            src,dst=int(body['source_id']),int(body['target_id'])
            if src==dst: raise HTTPException(422,'请选择不同标签')
            if not db.execute('SELECT 1 FROM tags WHERE id=?',(dst,)).fetchone(): raise HTTPException(404,'目标标签不存在')
            db.execute('INSERT OR IGNORE INTO document_tags SELECT document_id,? FROM document_tags WHERE tag_id=?',(dst,src))
            db.execute('DELETE FROM tags WHERE id=?',(src,))
        return {'ok':True}

    @app.get('/api/tree')
    def tree():
        # Real folders, restricted to those containing indexed Markdown.
        with database.connect() as db:
            return [{'path':r['path'],'source':r['source'],'id':r['id'],'missing':r['missing']} for r in db.execute('SELECT id,path,source,missing FROM documents ORDER BY path')]

    @app.get('/api/files/resolve')
    def resolve(doc_id:int,target:str):
        doc=lib.get(doc_id)
        target=unquote(target)
        parts=urlsplit(target) if not re.match(r'^[A-Za-z]:[/\\]',target) else None
        if parts and parts.scheme:
            raise HTTPException(403,'不支持此链接协议')
        p=lib.safe(parts.path if parts else target,Path(doc['absolute_path']).parent)
        rel=p.relative_to(lib.root).as_posix()
        if p.suffix.lower() in ('.md','.markdown'):
            with database.connect() as db:
                row=db.execute('SELECT id FROM documents WHERE path=?',(rel,)).fetchone()
                if row: return {'document_id':row[0],'fragment':parts.fragment if parts else ''}
        return {'url':'/api/files/asset?path='+__import__('urllib.parse',fromlist=['quote']).quote(rel)}

    @app.get('/api/files/asset')
    def asset(path:str):
        p=lib.safe(path)
        if not p.is_file(): raise HTTPException(404,'附件不存在')
        if p.suffix.lower() in ('.png','.jpg','.jpeg','.gif','.webp','.bmp','.avif'):
            return FileResponse(p)
        if p.suffix.lower()=='.svg':
            # SVG is consumed as an image. Direct navigation is additionally sandboxed,
            # with a unique opaque origin and no scripts, external resources or forms.
            return FileResponse(p,media_type='image/svg+xml',headers={
                'Content-Security-Policy':"sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
                'Cache-Control':'no-cache',
            })
        # HTML and executables remain downloads.
        return FileResponse(p,media_type='application/octet-stream',filename=p.name)

    @app.post('/api/documents/{doc_id}/open')
    def open_local(doc_id:int,body:dict):
        p=lib.safe(lib.get(doc_id)['path'])
        if not p.is_file(): raise HTTPException(404,'原文件不存在')
        if body.get('action')=='explorer':
            subprocess.Popen(['explorer.exe',f'/select,{p}'])
        elif body.get('action')=='vscode':
            code=shutil.which('code.cmd') or shutil.which('code')
            if not code: raise HTTPException(409,'未找到 VS Code 命令，请将 code 加入 PATH')
            # cmd files require a shell on Windows; use the actual Code.exe instead.
            executable=Path(code).resolve().parent.parent/'Code.exe'
            if not executable.exists(): raise HTTPException(409,'无法定位 Code.exe，请通过资源管理器打开')
            subprocess.Popen([str(executable),str(p)],shell=False)
        else: raise HTTPException(422,'未知打开方式')
        return {'ok':True}

    def save_document(doc_id,body):
        with lib.lock:
            doc=lib.get(doc_id)
            p=lib.safe(doc['path'])
            if not p.is_file(): raise HTTPException(409,'原文件丢失，请先重新关联')
            raw=p.read_bytes()
            if digest(raw)!=body.expected_hash:
                raise HTTPException(409,'文件已被外部修改，请先复制你的编辑内容，再重新加载原文件。')
            _,encoding=decode(raw)
            if not encoding: raise HTTPException(422,'无法安全识别文件编码，拒绝覆盖')
            newline='\r\n' if b'\r\n' in raw else '\n'
            content=body.content.replace('\r\n','\n').replace('\r','\n').replace('\n',newline)
            try: new=content.encode(encoding)
            except UnicodeEncodeError: raise HTTPException(422,'新增字符无法使用原文件编码保存')
            # Preserve BOM only when it was present.
            if encoding=='utf-8-sig' and not raw.startswith(b'\xef\xbb\xbf'): new=content.encode('utf-8')
            backup=backups/f'edit-{doc_id}-{time.time_ns()}.bak'
            backup.write_bytes(raw)
            # Re-check after backup; write only on explicit save/restore.
            if digest(p.read_bytes())!=body.expected_hash: raise HTTPException(409,'备份期间原文件发生变化，保存已取消')
            with p.open('wb') as file:
                file.write(new)
            lib.scan()
            return lib.get(doc_id,True)

    @app.put('/api/documents/{doc_id}/content')
    def edit(doc_id:int,body:Edit):
        return save_document(doc_id,body)

    @app.get('/api/documents/{doc_id}/backups')
    def edit_backups(doc_id:int):
        return [p.name for p in sorted(backups.glob(f'edit-{doc_id}-*.bak'),reverse=True)]

    @app.post('/api/documents/{doc_id}/restore')
    def restore_edit(doc_id:int,body:dict):
        if body.get('confirm') is not True: raise HTTPException(422,'恢复备份需要明确确认')
        name=body.get('name','')
        if name not in edit_backups(doc_id): raise HTTPException(404,'备份不存在')
        content,_=decode((backups/name).read_bytes())
        return save_document(doc_id,Edit(content=content,expected_hash=body['expected_hash']))

    @app.post('/api/documents/{doc_id}/relink')
    def relink(doc_id:int,body:dict):
        p=lib.safe(body.get('path',''))
        if not p.is_file() or not lib.allowed_markdown(p): raise HTTPException(422,'请选择获授权目录中的 Markdown 文件')
        rel=p.relative_to(lib.root).as_posix()
        with lib.lock,database.connect() as db:
            other=db.execute('SELECT id FROM documents WHERE path=? AND id<>?',(rel,doc_id)).fetchone()
            if other:
                if body.get('confirm') is not True:
                    raise HTTPException(409,'该路径已有索引。确认合并后，将保留当前文档的管理信息并移除重复索引。')
                db.execute('INSERT OR IGNORE INTO document_categories SELECT ?,category_id FROM document_categories WHERE document_id=?',(doc_id,other[0]))
                db.execute('INSERT OR IGNORE INTO document_tags SELECT ?,tag_id FROM document_tags WHERE document_id=?',(doc_id,other[0]))
                db.execute('DELETE FROM search_index WHERE rowid=?',(other[0],))
                db.execute('DELETE FROM documents WHERE id=?',(other[0],))
            db.execute('UPDATE documents SET path=?,mtime=0 WHERE id=?',(rel,doc_id))
        lib.scan()
        return lib.get(doc_id,True)

    @app.put('/api/reading/{doc_id}')
    def reading(doc_id:int,body:Reading):
        with database.connect() as db:
            if not db.execute('SELECT 1 FROM documents WHERE id=?',(doc_id,)).fetchone():
                raise HTTPException(404,'文档不存在')
            db.execute('UPDATE documents SET progress=? WHERE id=?',(body.position,doc_id))
            if body.opened:
                db.execute('UPDATE documents SET last_read=? WHERE id=?',(time.time(),doc_id))
        return {'ok':True}

    @app.delete('/api/reading')
    def clear_reading():
        with database.connect() as db:
            db.execute('UPDATE documents SET last_read=NULL,progress=0,read_seconds=0')
        return {'ok':True}

    @app.get('/api/settings')
    def settings():
        return config

    @app.put('/api/settings')
    def save_settings(body:dict):
        scan=body.get('scan',{})
        enabled=scan.get('enabled',config['scan']['enabled'])
        if not isinstance(enabled,list) or any(x not in config['scan']['sources'] for x in enabled): raise HTTPException(422,'来源配置无效')
        for key in ('exclude_dirs','exclude_patterns'):
            val=scan.get(key,config['scan'][key])
            if not isinstance(val,list) or len(val)>200 or any(not isinstance(x,str) or len(x)>250 for x in val): raise HTTPException(422,'排除规则必须是字符串数组')
        if 'watch_enabled' in scan and not isinstance(scan['watch_enabled'],bool): raise HTTPException(422,'监听配置必须是布尔值')
        lib.stop_watcher()
        with lib.lock:
            for key in ('enabled','exclude_dirs','exclude_patterns','watch_enabled'):
                if key in scan: config['scan'][key]=scan[key]
            config_path.write_text(yaml.safe_dump(config,allow_unicode=True,sort_keys=False),encoding='utf-8')
        if watch: lib.start_watcher()
        lib.scan()
        return config

    @app.post('/api/search/rebuild')
    def rebuild():
        with lib.lock,database.connect() as db:
            db.execute('DELETE FROM search_index')
            db.execute('INSERT INTO search_index(rowid,title,filename,content,path,source) SELECT id,title,filename,content,path,source FROM documents')
        return {'ok':True}

    def db_backup(prefix='database'):
        name=f'{prefix}-{time.time_ns()}.db'
        with database.connect() as src:
            dst=sqlite3.connect(backups/name)
            try: src.backup(dst)
            finally: dst.close()
        return name

    @app.get('/api/backups')
    def list_backups():
        return [p.name for p in sorted(backups.glob('*.db'),reverse=True)]

    @app.post('/api/backups')
    def backup():
        with lib.lock: return {'name':db_backup()}

    @app.post('/api/backups/restore')
    def restore(body:dict):
        if body.get('confirm') is not True: raise HTTPException(422,'数据库恢复需要明确确认')
        if body.get('name') not in list_backups(): raise HTTPException(404,'备份不存在')
        with lib.lock:
            src=sqlite3.connect(backups/body['name'])
            try:
                if src.execute('PRAGMA integrity_check').fetchone()[0]!='ok': raise HTTPException(422,'备份完整性检查失败')
                src.execute('SELECT path,status FROM documents LIMIT 1')
                db_backup('before-restore')
                dst=sqlite3.connect(database.path)
                try: src.backup(dst)
                finally: dst.close()
            finally: src.close()
            database.migrate_collection()
        lib.scan()
        return {'ok':True}

    @app.get('/api/management/export')
    def export():
        with database.connect() as db:
            docs=[]
            for r in db.execute('SELECT * FROM documents'):
                d=lib.record(db,r)
                docs.append({k:d[k] for k in ('path','status','favorite','type_name','categories','tags','last_read','position')})
            return {'version':1,**taxonomy(),'documents':docs}

    @app.post('/api/management/import')
    def import_management(body:dict):
        if body.get('confirm') is not True: raise HTTPException(422,'导入会覆盖匹配路径的管理信息，需要明确确认')
        payload=body.get('data',{})
        if payload.get('version')!=1 or not isinstance(payload.get('documents'),list): raise HTTPException(422,'导入格式无效')
        with lib.lock:
            db_backup('before-import')
            with database.connect() as db:
                maps={}
                for kind in ('types','tags','categories'):
                    maps[kind]={}
                    items=payload.get(kind,[])
                    if kind=='categories':
                        pending={item['id']:item for item in items}
                        while pending:
                            available=[item for item in pending.values() if item.get('parent_id') is None or item.get('parent_id') in maps[kind]]
                            if not available: raise HTTPException(422,'导入分类存在循环或缺失父分类')
                            for item in available:
                                name=str(item['name']).strip()[:120]
                                if not name: raise HTTPException(422,'分类名称为空')
                                parent_id=maps[kind].get(item.get('parent_id'))
                                row=db.execute('SELECT id FROM categories WHERE name=? AND parent_id IS ?',(name,parent_id)).fetchone()
                                id_=row[0] if row else db.execute('INSERT INTO categories(name,parent_id,position) VALUES(?,?,?)',(name,parent_id,item.get('position',0))).lastrowid
                                maps[kind][item['id']]=id_
                                pending.pop(item['id'])
                        continue
                    for item in items:
                        name=str(item['name']).strip()[:120]
                        if not name: raise HTTPException(422,'管理项名称为空')
                        row=db.execute(f'SELECT id FROM {kind} WHERE name=?',(name,)).fetchone()
                        id_=row[0] if row else db.execute(f'INSERT INTO {kind}(name) VALUES(?)',(name,)).lastrowid
                        maps[kind][item['id']]=id_
                n=0
                for item in payload['documents']:
                    row=db.execute('SELECT id FROM documents WHERE path=?',(item.get('path'),)).fetchone()
                    if not row: continue
                    status=item.get('status')
                    if status in ('pending','ignored'): status='uncollected'
                    if status not in ('uncollected','included'): raise HTTPException(422,'导入状态无效')
                    type_row=db.execute('SELECT id FROM types WHERE name=?',(item.get('type_name'),)).fetchone()
                    db.execute('UPDATE documents SET status=?,favorite=?,type_id=? WHERE id=?',(status,bool(item.get('favorite')),type_row[0] if type_row else None,row[0]))
                    for kind,table,col in [('categories','document_categories','category_id'),('tags','document_tags','tag_id')]:
                        db.execute(f'DELETE FROM {table} WHERE document_id=?',(row[0],))
                        for entry in item.get(kind,[]):
                            id_=maps[kind].get(entry['id'])
                            if id_: db.execute(f'INSERT OR IGNORE INTO {table} VALUES(?,?)',(row[0],id_))
                    n+=1
        return {'updated':n}

    frontend=PROJECT/'app/frontend/dist'
    if frontend.exists():
        app.mount('/',StaticFiles(directory=frontend,html=True),name='frontend')
    return app


if __name__=='__main__':
    import uvicorn
    uvicorn.run(create_app(),host='127.0.0.1',port=8502)
