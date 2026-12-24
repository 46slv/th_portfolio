const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const root=path.resolve('.local/mobile-review');
fs.mkdirSync(root,{recursive:true});
const localNew=process.env.TH_PREVIEW_URL || 'http://127.0.0.1:4283/archive-rebuild/';
const localOld=process.env.TH_BASELINE_URL || 'http://127.0.0.1:4282/archive-rebuild/';
const urls={before:localOld,after:localNew};
for(const u of Object.values(urls)) assert(['localhost','127.0.0.1'].includes(new URL(u).hostname),'local previews only');
const visible=(e)=>{let s=getComputedStyle(e);return !!(e.getBoundingClientRect().width && e.getBoundingClientRect().height && s.visibility!=='hidden' && s.display!=='none');};
async function start(browser, url, w,h,touch) {
  const ctx=await browser.newContext({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch,reducedMotion:'reduce',serviceWorkers:'block'});
  // Local UI-only test: never load or play a music asset.
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(/\.mp3($|\?)/i.test(u.pathname)||u.origin!==new URL(url).origin)return r.abort();return r.continue()});
  const p=await ctx.newPage(), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.goto(url);
  await p.locator('#start-overlay').click();
  await p.locator('#start-overlay').waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.body.dataset.archiveAudio==='retry'||document.querySelector('[data-hud-audio-state]').textContent==='UNAVAILABLE');
  await p.waitForTimeout(250);
  return {p,ctx,errors};
}
const boxSelectors=['#site-shell>header','#archive-trial-controls','[data-trial-panel="audio"]','[data-trial-panel="tag"]','[data-trial-panel="year"]','#map-target','#archive-wheel','[data-wheel-toggle]','.contact-bar','.contact-link','#hud-corpus','#hud-filter','#hud-mode','#hud-signal','#hud-selection','[data-archive-stop]'];
async function measure(p) {
  return p.evaluate(sels=>{
    const box=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {x:Math.round(r.x*100)/100,y:Math.round(r.y*100)/100,w:Math.round(r.width*100)/100,h:Math.round(r.height*100)/100,visible:r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none',font:s.fontSize,color:s.color}};
    return {view:[innerWidth,innerHeight,document.documentElement.scrollWidth],boxes:Object.fromEntries(sels.map(s=>[s,box(document.querySelector(s))])),works:document.querySelectorAll('#map-target [data-work]').length};
  },boxSelectors)
}
async function capture(p,id){await p.screenshot({path:path.join(root,id+'.png')});}
async function mobile(p,id,w,h){
  let initial=await measure(p), b=initial.boxes;
  assert(initial.view[2]<=initial.view[0], id+' overflow');
  assert(b['[data-trial-panel="audio"]'].y===b['[data-trial-panel="tag"]'].y && b['[data-trial-panel="tag"]'].y===b['[data-trial-panel="year"]'].y,id+' one row');
  assert(b['[data-trial-panel="year"]'].x+b['[data-trial-panel="year"]'].w<=b['#hud-filter'].x+1,id+' count not overlap');
  assert(!b['#hud-corpus'].visible&&!b['#hud-mode'].visible&&!b['#hud-signal'].visible&&!b['#hud-selection'].visible);
  assert(b['[data-wheel-toggle]'].w>=138 && b['[data-wheel-toggle]'].h>=44);
  assert(b['.contact-link'].h>=44);
  await p.locator('[data-wheel-toggle]').tap();
  await p.waitForFunction(()=>!document.querySelector('#archive-wheel').classList.contains('is-collapsed'));
  await p.waitForTimeout(220); await capture(p,id+'-wheel');
  const selected=()=>p.locator('[data-wheel-work].is-selected').getAttribute('data-work-id');
  const before=await selected();
  await p.getByRole('button',{name:'Next work',exact:true}).tap();
  await p.waitForFunction(x=>document.querySelector('[data-wheel-work].is-selected')?.dataset.workId!==x,before);
  const after=await selected(); assert.notEqual(before,after);
  await p.locator('[data-wheel-work].is-selected').tap();
  await p.locator('#trial-detail').waitFor({state:'visible'});
  await p.waitForTimeout(220);
  assert.equal(await p.locator('#archive-wheel').evaluate(e=>getComputedStyle(e).visibility),'hidden');
  assert.equal(await p.locator('#archive-wheel').evaluate(e=>getComputedStyle(e).opacity),'0');
  assert.equal(await p.locator('[data-wheel-work].is-selected').evaluate(e=>getComputedStyle(e).visibility),'hidden');
  assert((await p.locator('#trial-detail-title').textContent()).trim());
  assert(await p.locator('#trial-detail-link').getAttribute('href'));
  await capture(p,id+'-detail');
  await p.locator('#trial-detail-close').tap();
  await p.locator('#trial-detail').waitFor({state:'hidden'});
  assert.equal(await selected(),after);
  assert.equal(await p.locator('#archive-wheel').evaluate(e=>getComputedStyle(e).visibility),'visible');
  await p.locator('[data-wheel-toggle]').tap();
  await p.waitForFunction(()=>document.querySelector('#archive-wheel').classList.contains('is-collapsed'));
  await p.locator('[data-trial-panel="year"]').tap();
  await p.locator('#trial-year').waitFor({state:'visible'});
  const y=await p.locator('#trial-year [data-filter-year]:not([data-filter-year="__all__"])').first().getAttribute('data-filter-year');
  await p.locator('#trial-year [data-filter-year="'+y+'"]').tap();
  await p.waitForFunction(()=>document.querySelector('#hud-filter').dataset.year);
  assert.equal(await p.locator('[data-trial-panel="year"] [data-trial-filter-value]').textContent(),y);
  assert.equal(await p.locator('[data-trial-panel="year"] [data-trial-filter-value]').evaluate(e=>getComputedStyle(e).display),'block');
  assert(Number(await p.locator('[data-hud-matches]').textContent())<Number(await p.locator('[data-hud-filter-total]').textContent()));
  await capture(p,id+'-year');
  // Change to Tag; its rotary control and close must remain available.
  await p.locator('[data-trial-panel="tag"]').tap();
  await p.locator('#trial-tag').waitFor({state:'visible'});
  assert(await p.getByRole('group',{name:'Tags, horizontal rotary selector'}).isVisible());
  await p.locator('[aria-label="Close Tag filter"]').tap();
  await p.locator('#trial-tag').waitFor({state:'hidden'});
  await p.locator('[data-trial-panel="audio"]').tap();
  await p.locator('#trial-audio').waitFor({state:'visible'});
  assert(await p.locator('.th-mobile-archive-summary').isVisible());
  assert.equal(await p.locator('[data-mobile-archive-audio-state]').textContent(),await p.locator('[data-hud-audio-state]').textContent());
  assert(await p.locator('#vol-fader').isVisible());
  await capture(p,id+'-setting');
  await p.locator('[aria-label="Close audio controls"]').tap();
  await p.locator('#trial-audio').waitFor({state:'hidden'});
  await p.locator('[data-archive-stop]').tap(); await p.waitForFunction(()=>document.body.hasAttribute('data-archive-stopped'));
  await p.locator('[data-archive-stop]').tap(); await p.waitForFunction(()=>!document.body.hasAttribute('data-archive-stopped'));
  return initial;
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--mute-audio']});
 const out={};
 try{
 for(const [label,url] of Object.entries(urls)) {
  for(const [w,h,touch] of [[1440,900,false],[390,676,true],[320,568,true],[390,844,true]]){
   const key=label+'-'+w+'x'+h;
   const {p,ctx,errors}=await start(browser,url,w,h,touch);
   try{
    await capture(p,key);
    out[key]=label==='after'&&touch?await mobile(p,key,w,h):await measure(p);
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log('PASS',key, JSON.stringify(out[key].view));
   }finally{await ctx.close()}
  }
 }
 assert.deepEqual(out['before-1440x900'],out['after-1440x900'],'Desktop geometry/font/color differs');
 console.log('PASS desktop 1440x900 geometry+font+color unchanged');
 }finally{fs.writeFileSync(path.join(root,'result.json'),JSON.stringify(out,null,2));await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

