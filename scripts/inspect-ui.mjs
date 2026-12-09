// Capture the real application with dedicated public fixtures, never personal notes.
import {chromium} from '../app/frontend/node_modules/playwright/index.mjs';
import {mkdir} from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const base='http://127.0.0.1:18503';
let server,browser;
async function health(){try{return await (await fetch(base+'/api/health',{signal:AbortSignal.timeout(1000)})).json()}catch{return null}}
try{
 let state=await health();
 if(!state){server=spawn(fileURLToPath(new URL('../.venv/Scripts/python.exe',import.meta.url)),['-m','tests.frontend.fixture_server'],{cwd:root,env:{...process.env,KM_UI_PORT:'18503'},stdio:'ignore',windowsHide:true});
   for(let i=0;i<60&&!state;i++){await new Promise(r=>setTimeout(r,500));state=await health()}
 }
 if(!state?.instance?.includes('km-ui-'))throw new Error('18503 is not the isolated public screenshot fixture');
 // Populate only this isolated fixture, so screenshots demonstrate the real sidebar tree.
 async function api(path,method='GET',data){
   const response=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
   if(!response.ok)throw new Error('Screenshot fixture API failed: '+response.status);
   return response.json();
 }
 const taxonomy=await api('/taxonomy');
 async function child(rootName,name){
   const parent=taxonomy.categories.find(c=>c.name===rootName&&c.parent_id===null);
   if(!parent)throw new Error('Missing public sample root');
   const found=taxonomy.categories.find(c=>c.name===name&&c.parent_id===parent.id);
   if(found)return found.id;
   const created=await api('/taxonomy/categories','POST',{name,parent_id:parent.id,position:taxonomy.categories.filter(c=>c.parent_id===parent.id).length});
   taxonomy.categories.push({...created,name,parent_id:parent.id});return created.id;
 }
 const hardware=await child('FPGA 与数字电路','FPGA 原理与硬件架构');
 const tools=await child('FPGA 与数字电路','Vivado 与开发工具');
 const software=await child('软件开发','软件工程与 TypeScript');
 for(const doc of (await api('/documents')).items){
   const category=doc.source==='Intern'?hardware:doc.source==='FYP'?tools:software;
   await api('/documents/'+doc.id,'PATCH',{status:'included',category_ids:[...new Set([...doc.categories.map(c=>c.id),category])]});
 }
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('km-auto-hide','false'));
 await page.goto(base);
 await page.getByRole('article',{name:'知识管理验收文档',exact:true}).click();
 await page.getByRole('tree',{name:'知识分类',exact:true}).getByRole('button',{name:'FPGA 原理与硬件架构',exact:true}).click();
 await page.getByRole('tree',{name:'项目来源',exact:true}).getByRole('button',{name:'展开 Intern',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.mermaid svg').length===6);
 await mkdir(new URL('../assets/',import.meta.url),{recursive:true});
 await page.screenshot({path:fileURLToPath(new URL('../assets/screenshot.png',import.meta.url))});
 await page.getByTitle('切换主题').click();
 await page.waitForFunction(()=>document.querySelectorAll('.mermaid svg').length===6);
 await page.screenshot({path:fileURLToPath(new URL('../assets/screenshot-dark.png',import.meta.url))});
 console.log(JSON.stringify({source:'Real FastAPI/React application, isolated public Markdown fixtures',screenshots:['assets/screenshot.png','assets/screenshot-dark.png'],errors}));
 if(errors.length)throw new Error('Screenshot page reported errors');
}finally{
 await browser?.close();
 if(server){if(process.platform==='win32')spawnSync('taskkill',['/PID',String(server.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else server.kill()}
}
