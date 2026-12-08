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
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>localStorage.setItem('km-auto-hide','false'));
 await page.goto(base);
 await page.getByRole('article',{name:'知识管理验收文档',exact:true}).click();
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
