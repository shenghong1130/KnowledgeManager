import base64
import os
import sqlite3
import time
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient
from app.backend.main import create_app


@pytest.fixture
def system(tmp_path):
    root=tmp_path/'大学 测试'
    for name in ('Intern','FYP','program','LiteratureManager'):
        (root/name).mkdir(parents=True)
    (root/'Intern'/'中文目录').mkdir()
    (root/'Intern'/'中文目录'/'学习 笔记.md').write_text('# FPGA 理论\n\n中文知识与 AXI DMA 混合检索\n\n![图](../图片 空格.png)\n\n[跨项目](../../FYP/实验.markdown)',encoding='utf-8')
    (root/'Intern'/'图片 空格.png').write_bytes(base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='))
    (root/'FYP'/'实验.markdown').write_text('# Experiment\nHello world',encoding='utf-8')
    (root/'program'/'README.md').write_text('# 软件开发\nEnglish search',encoding='utf-8')
    (root/'Intern'/'node_modules').mkdir()
    (root/'Intern'/'node_modules'/'不要.md').write_text('excluded',encoding='utf-8')
    (root/'LiteratureManager'/'私人.md').write_text('never index',encoding='utf-8')
    config=tmp_path/'settings.yaml'
    config.write_text(yaml.safe_dump({'root_dir':str(root),'scan':{'sources':{x:x for x in ('Intern','FYP','program')},'enabled':['Intern','FYP','program'],'exclude_dirs':['.git','node_modules'],'exclude_patterns':[],'watch_enabled':True},'server':{'host':'127.0.0.1','port':8502}}),encoding='utf-8')
    app=create_app(config,tmp_path/'data',watch=False)
    with TestClient(app) as client:
        yield client,root,app,config,tmp_path/'data'


def get_id(client,q='中文知识'):
    return client.get('/api/documents',params={'q':q}).json()['items'][0]['id']


def test_scope_and_chinese_search(system):
    c,root,app,*_=system
    assert c.get('/api/stats').json()['sources']=={'Intern':1,'FYP':1,'program':1}
    for q in ['中文','知识','中文知识','AXI','dma','FPGA','学习 笔记','Intern']:
        assert c.get('/api/documents',params={'q':q}).json()['total']>=1,q
    assert c.get('/api/documents',params={'q':'never index'}).json()['total']==0
    assert len(c.get('/api/tree').json())==3


def test_individual_collection_taxonomy_restart(system):
    c,root,app,config,data=system
    ids=[d['id'] for d in c.get('/api/documents').json()['items']]
    parent=c.post('/api/taxonomy/categories',json={'name':'父分类'}).json()['id']
    child=c.post('/api/taxonomy/categories',json={'name':'子分类','parent_id':parent}).json()['id']
    tag=c.post('/api/taxonomy/tags',json={'name':'测试标签'}).json()['id']
    other=c.post('/api/taxonomy/tags',json={'name':'目标标签'}).json()['id']
    for doc_id in ids:
        assert c.patch(f'/api/documents/{doc_id}',json={'status':'included','favorite':True,'category_ids':[child],'tag_ids':[tag]}).status_code==200
    assert c.get('/api/documents',params={'category':parent}).json()['total']==3
    assert c.get('/api/documents',params={'q':'测试标签'}).json()['total']==3
    assert c.post('/api/tags/merge',json={'source_id':tag,'target_id':other}).status_code==200
    assert c.get('/api/documents',params={'tag':other}).json()['total']==3
    assert c.put(f'/api/taxonomy/categories/{parent}',json={'name':'父分类','parent_id':child}).status_code==422
    for doc_id in ids:
        assert c.patch(f'/api/documents/{doc_id}',json={'status':'uncollected'}).status_code==200
    assert c.patch('/api/documents',json={'ids':ids,'status':'included'}).status_code==405
    assert c.patch(f'/api/documents/{ids[0]}',json={'status':'ignored'}).status_code==422
    c.post('/api/scan')
    assert c.get('/api/documents/'+str(ids[0])).json()['favorite']==1
    second=create_app(config,data,watch=False)
    with TestClient(second) as again:
        assert again.get('/api/documents/'+str(ids[0])).json()['tags'][0]['id']==other
    c.delete(f'/api/taxonomy/categories/{parent}')
    assert (root/'FYP'/'实验.markdown').exists()


def test_moves_deletion_recovery_and_no_duplicate(system):
    c,root,app,*_=system
    id_=get_id(c)
    c.patch(f'/api/documents/{id_}',json={'status':'included','favorite':True})
    src=root/'Intern'/'中文目录'/'学习 笔记.md'
    dest=root/'program'/'移动.md'
    src.rename(dest)
    c.post('/api/scan')
    row=c.get(f'/api/documents/{id_}').json()
    assert row['path']=='program/移动.md' and row['favorite']==1 and row['status']=='included'
    raw=dest.read_bytes();dest.unlink();c.post('/api/scan')
    assert c.get(f'/api/documents/{id_}').json()['missing']==1
    dest.write_bytes(raw);c.post('/api/scan')
    assert c.get(f'/api/documents/{id_}').json()['missing']==0
    assert c.get('/api/stats').json()['total']==3
    new=root/'FYP'/'新增.md';new.write_text('# 新文档\n内容',encoding='utf-8');c.post('/api/scan')
    assert c.get('/api/stats').json()['total']==4
    assert c.get('/api/documents?q=新文档').json()['items'][0]['status']=='uncollected'


def test_edit_conflict_backup_and_reading(system):
    c,root,app,*_=system
    id_=get_id(c);d=c.get(f'/api/documents/{id_}').json()
    assert c.put(f'/api/documents/{id_}/content',json={'content':'# 新标题\n新正文','expected_hash':d['hash']}).status_code==200
    assert c.get('/api/documents',params={'q':'新正文'}).json()['total']==1
    names=c.get(f'/api/documents/{id_}/backups').json();assert len(names)==1
    saved=c.get(f'/api/documents/{id_}').json()
    p=root/saved['path'];p.write_text('# 外部修改',encoding='utf-8')
    assert c.put(f'/api/documents/{id_}/content',json={'content':'overwrite','expected_hash':saved['hash']}).status_code==409
    assert p.read_text(encoding='utf-8')=='# 外部修改'
    c.post('/api/scan');d=c.get(f'/api/documents/{id_}').json()
    assert c.post(f'/api/documents/{id_}/restore',json={'name':names[0],'expected_hash':d['hash'],'confirm':True}).status_code==200
    assert '中文知识' in p.read_text(encoding='utf-8')
    c.put(f'/api/reading/{id_}',json={'position':.65,'opened':True})
    d=c.get(f'/api/documents/{id_}').json();assert d['position']==.65 and d['last_read'] is not None and 'read_seconds' not in d and 'progress' not in d
    opened=d['last_read']
    c.put(f'/api/reading/{id_}',json={'position':.75})
    assert c.get(f'/api/documents/{id_}').json()['last_read']==opened
    assert c.get('/api/documents?view=recent').json()['total']==1
    c.delete('/api/reading');assert c.get('/api/documents?view=recent').json()['total']==0


def test_assets_links_and_traversal(system):
    c,root,app,*_=system
    id_=get_id(c)
    r=c.get('/api/files/resolve',params={'doc_id':id_,'target':'../图片 空格.png'}).json()
    assert c.get(r['url']).headers['content-type']=='image/png'
    assert c.get('/api/files/resolve',params={'doc_id':id_,'target':'../../FYP/实验.markdown'}).json()['document_id']
    for target in ['../../../LiteratureManager/私人.md','C:/Windows/win.ini','javascript:alert(1)']:
        assert c.get('/api/files/resolve',params={'doc_id':id_,'target':target}).status_code==403
    for path in ['../config/settings.yaml','LiteratureManager/私人.md','Intern/node_modules/不要.md','//untrusted.example/share/private.md']:
        assert c.get('/api/files/asset',params={'path':path}).status_code==403
    assert c.post('/api/scan',headers={'Origin':'https://evil.example'}).status_code==403
    assert c.get('/api/stats',headers={'Host':'evil.example'}).status_code==403
    assert "frame-src 'none'" in c.get('/api/health').headers['content-security-policy']


def test_database_backup_export_import(system):
    c,root,app,*_=system
    id_=get_id(c);c.patch(f'/api/documents/{id_}',json={'status':'included'})
    name=c.post('/api/backups').json()['name']
    exported=c.get('/api/management/export').json()
    c.patch(f'/api/documents/{id_}',json={'status':'uncollected'})
    assert c.post('/api/backups/restore',json={'name':name}).status_code==422
    assert c.post('/api/backups/restore',json={'name':name,'confirm':True}).status_code==200
    assert c.get(f'/api/documents/{id_}').json()['status']=='included'
    c.patch(f'/api/documents/{id_}',json={'status':'uncollected'})
    assert c.post('/api/management/import',json={'data':exported,'confirm':True}).status_code==200
    assert c.get(f'/api/documents/{id_}').json()['status']=='included'
    assert c.post('/api/search/rebuild').status_code==200
    assert c.get('/api/documents?q=中文知识').json()['total']==1


def test_settings_exclusion_and_disabled_source(system):
    c,root,app,*_=system
    path=root/'program'/'跳过.md';path.write_text('# 跳过',encoding='utf-8')
    cfg=c.get('/api/settings').json();cfg['scan']['exclude_patterns']=['*跳过.md'];cfg['scan']['enabled']=['Intern','program']
    assert c.put('/api/settings',json=cfg).status_code==200
    assert c.get('/api/documents?q=跳过').json()['total']==0
    assert c.get('/api/settings').json()['scan']['enabled']==['Intern','program']


def test_live_watcher(system):
    c,root,app,*_=system
    lib=app.state.library;lib.start_watcher()
    def eventually(predicate):
        deadline=time.monotonic()+12
        while time.monotonic()<deadline:
            if predicate(): return
            time.sleep(.2)
        pytest.fail('watchdog did not synchronize')
    try:
        p=root/'Intern'/'监听测试.md';p.write_text('# Watchdog\n第一版',encoding='utf-8')
        eventually(lambda:c.get('/api/documents?q=Watchdog').json()['total']==1)
        id_=get_id(c,'Watchdog');c.patch(f'/api/documents/{id_}',json={'status':'included'})
        p.write_text('# Watchdog\n第二版内容',encoding='utf-8')
        eventually(lambda:c.get('/api/documents?q=第二版').json()['total']==1)
        moved=root/'FYP'/'重命名.md';p.rename(moved)
        eventually(lambda:c.get(f'/api/documents/{id_}').json()['path']=='FYP/重命名.md')
        moved.unlink()
        eventually(lambda:c.get(f'/api/documents/{id_}').json()['missing']==1)
    finally:
        lib.stop_watcher()


def test_corrupt_database_preserved(tmp_path):
    from app.backend.database import Database
    p=tmp_path/'broken.db';p.write_bytes(b'not a sqlite database')
    with pytest.raises(RuntimeError): Database(p)
    assert p.read_bytes()==b'not a sqlite database'


def test_svg_image_is_sandboxed_and_scoped(system):
    c,root,app,*_=system
    p=root/'Intern'/'测试 图片.svg'
    raw='<svg xmlns="http://www.w3.org/2000/svg"><script>parent.pwned=true</script><rect width="20" height="20"/></svg>'
    p.write_text(raw,encoding='utf-8')
    response=c.get('/api/files/asset',params={'path':'Intern/测试 图片.svg'})
    assert response.status_code==200
    assert response.headers['content-type'].startswith('image/svg+xml')
    policy=response.headers['content-security-policy']
    assert 'sandbox;' in policy and "script-src 'none'" in policy and "default-src 'none'" in policy
    assert 'attachment' not in response.headers.get('content-disposition','')
    assert p.read_text(encoding='utf-8')==raw
    assert c.get('/api/files/asset',params={'path':'../outside.svg'}).status_code==403


def test_missing_local_config_uses_public_template(tmp_path):
    config=tmp_path/'settings.yaml'
    app=create_app(config,tmp_path/'data',watch=False)
    assert config.exists()
    loaded=yaml.safe_load(config.read_text(encoding='utf-8'))
    assert loaded['root_dir']=='..'
    assert loaded['scan']['sources']=={'Intern':'Intern','FYP':'FYP','program':'program'}


def test_manual_relink_duplicate_requires_confirmation(system):
    c,root,app,*_=system
    id_=get_id(c)
    c.patch(f'/api/documents/{id_}',json={'status':'included','favorite':True})
    (root/'Intern'/'中文目录'/'学习 笔记.md').unlink()
    c.post('/api/scan')
    new=root/'FYP'/'不同内容.md';new.write_text('# 完全不同的内容',encoding='utf-8');c.post('/api/scan')
    assert c.post(f'/api/documents/{id_}/relink',json={'path':str(new)}).status_code==409
    r=c.post(f'/api/documents/{id_}/relink',json={'path':str(new),'confirm':True})
    assert r.status_code==200
    assert r.json()['status']=='included' and r.json()['favorite']==1
    assert c.get('/api/stats').json()['total']==3


def test_import_hierarchy_duplicate_names_and_cycle(system):
    c,root,app,*_=system
    export=c.get('/api/management/export').json()
    export['categories']=[{'id':90,'name':'A','parent_id':None},{'id':91,'name':'相同名称','parent_id':90},{'id':92,'name':'B','parent_id':None},{'id':93,'name':'相同名称','parent_id':92}]
    assert c.post('/api/management/import',json={'data':export,'confirm':True}).status_code==200
    same=[x for x in c.get('/api/taxonomy').json()['categories'] if x['name']=='相同名称']
    assert len(same)==2 and same[0]['parent_id']!=same[1]['parent_id']
    export['categories']=[{'id':90,'name':'A','parent_id':91},{'id':91,'name':'B','parent_id':90}]
    assert c.post('/api/management/import',json={'data':export,'confirm':True}).status_code==422


def test_legacy_collection_migration_is_backed_up_lossless_and_repeatable(system, tmp_path):
    from app.backend.database import Database, SCHEMA
    c, root, app, config, _ = system
    folder = tmp_path/'legacy'; folder.mkdir()
    path = folder/'knowledge.db'
    original = sqlite3.connect(path)
    original.executescript(SCHEMA.replace("DEFAULT 'uncollected'", "DEFAULT 'pending'"))
    original.execute('INSERT INTO metadata VALUES("initialized","1")')
    original.execute('INSERT INTO categories VALUES(21,"parent",NULL,0)')
    original.execute('INSERT INTO categories VALUES(22,"child",21,1)')
    original.execute('INSERT INTO tags VALUES(31,"tag")')
    for id_, status in [(101,'pending'), (102,'ignored'), (103,'included')]:
        original.execute('INSERT INTO documents(id,path,title,filename,content,source,status,favorite,last_read,progress,read_seconds) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                         (id_,f'Intern/legacy-{id_}.md','legacy title','legacy.md','searchable content','Intern',status,1,12345,.65,80))
        original.execute('INSERT INTO document_categories VALUES(?,22)',(id_,))
        original.execute('INSERT INTO document_tags VALUES(?,31)',(id_,))
        Database.index(original,id_)
    original.commit(); original.close()
    def snapshot(file):
        with sqlite3.connect(file) as db:
            return {table:db.execute('SELECT * FROM '+table+' ORDER BY 1').fetchall() for table in
                    ('documents','categories','tags','types','document_categories','document_tags','search_index')}
    before = snapshot(path)
    database = Database(path)
    backups = list((folder/'backups').glob('before-collection-v2-*.db'))
    assert len(backups)==1 and snapshot(backups[0])==before
    after = snapshot(path)
    for table in before:
        if table!='documents': assert after[table]==before[table]
    with database.connect() as db:
        assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
        assert dict(db.execute('SELECT id,status FROM documents'))=={101:'uncollected',102:'uncollected',103:'included'}
        for row, old in zip(db.execute('SELECT * FROM documents ORDER BY id'), before['documents']):
            assert tuple(row)[:10]==old[:10] and tuple(row)[11:]==old[11:]
        assert len(db.execute("SELECT rowid FROM search_index WHERE search_index MATCH 'searchable'").fetchall())==3
    Database(path)
    assert len(list((folder/'backups').glob('before-collection-v2-*.db')))==1
    # Scanner supplies the new state explicitly even when an old table's DEFAULT remains pending.
    with TestClient(create_app(config,folder,watch=False)) as client:
        scanned=client.get('/api/documents?q=中文知识').json()['items'][0]
        assert scanned['status']=='uncollected'
        assert client.get('/api/documents/103').json()['status']=='included'


def test_restore_and_import_legacy_states_remain_compatible(system):
    c,root,app,config,data=system
    id_=get_id(c)
    c.patch(f'/api/documents/{id_}',json={'status':'included','favorite':True})
    name=c.post('/api/backups').json()['name']
    with sqlite3.connect(data/'backups'/name) as old:
        old.execute("UPDATE documents SET status='ignored' WHERE id=?",(id_,))
        old.execute('DELETE FROM metadata WHERE key="collection_version"')
    assert c.post('/api/backups/restore',json={'name':name,'confirm':True}).status_code==200
    doc=c.get(f'/api/documents/{id_}').json()
    assert doc['status']=='uncollected' and doc['favorite']==1
    exported=c.get('/api/management/export').json()
    for doc in exported['documents']: doc['status']='pending'
    assert c.post('/api/management/import',json={'data':exported,'confirm':True}).status_code==200
    assert all(doc['status']=='uncollected' for doc in c.get('/api/documents').json()['items'])
    assert c.get('/api/documents?q=中文知识').json()['total']==1
