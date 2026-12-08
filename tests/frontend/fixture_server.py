"""Generate isolated UI fixtures, never alter the user's projects."""
import tempfile
import os
import shutil
from pathlib import Path
import yaml
import uvicorn
from app.backend.main import create_app

temp=Path(tempfile.mkdtemp(prefix='km-ui-'))
root=temp/'大学'
for name in ('Intern','FYP','program'):
    (root/name).mkdir(parents=True)
body=Path(__file__).with_name('reading-sample.md').read_text(encoding='utf-8')
body+='\n\n$$'+ '+'.join(f'x_{{{i}}}' for i in range(80))+'$$\n\n'
body+='\n'.join(f'## 第 {i} 节\n\n这是一段用于验证独立滚动的长文内容，含有中文与 English。\n' for i in range(1,65))
(root/'Intern'/'中文 测试.md').write_text(body,encoding='utf-8')
for source,name in [('demo.png','图片 测试.png'),('demo.jpg','中文 示例.jpg'),('demo.svg','安全 图.svg')]:
    shutil.copyfile(Path(__file__).parent/'assets'/source,root/'Intern'/name)
(root/'Intern'/'不安全.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><script>window.__svgUnsafe=true;parent.__svgUnsafe=true</script><rect width="40" height="40" fill="green"/></svg>',encoding='utf-8')
(root/'FYP'/'另一篇.markdown').write_text('# 另一篇跨项目文档\n知识关联正常。',encoding='utf-8')
(root/'program'/'软件.md').write_text('# 软件工程\nTypeScript document',encoding='utf-8')
cfg=temp/'settings.yaml'
cfg.write_text(yaml.safe_dump({'root_dir':str(root),'scan':{'sources':{n:n for n in ('Intern','FYP','program')},'enabled':['Intern','FYP','program'],'exclude_dirs':['.git','node_modules'],'exclude_patterns':[],'watch_enabled':True}}),encoding='utf-8')
app=create_app(cfg,temp/'data')
if __name__=='__main__': uvicorn.run(app,host='127.0.0.1',port=int(os.environ.get('KM_UI_PORT','18502')))
