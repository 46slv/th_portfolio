// No server needed: replay the built site, or verify the same behaviour on TH_PREVIEW_URL.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const live = process.env.TH_PREVIEW_URL;
const url = new URL(live || 'http://candidate.test/archive-rebuild/');
const dist = path.resolve(__dirname, '../dist');
const out = process.env.TH_CAMERA_EVIDENCE;
const round = n => Math.round(n * 100) / 100;
async function measure(page) {
  return page.evaluate(() => {
    const $ = s => document.querySelector(s);
    const box = e => { const r=e.getBoundingClientRect(); return [r.x,r.y,r.width,r.height]; };
    const visible = e => e.checkVisibility({opacityProperty:true,visibilityProperty:true}) && getComputedStyle(e).display !== 'none';
    const controls=['.trial-audio-launcher','[data-trial-panel="tag"]','[data-trial-panel="year"]','[data-archive-stop]','#site-shell > header','.contact-bar','#site-shell > footer'];
    const mapStyle=getComputedStyle($('#map-target')),skyStyle=getComputedStyle($('#trial-ambient'));
    const liss=$('#map-lissajous'),lissStyle=liss?getComputedStyle(liss):null;
    return {map:box($('#map-target')),sky:box($('#archive-galaxy')),ambient:box($('#trial-ambient')),lissajous:liss?box(liss):box($('#map-target')),ui:controls.map(s=>box($(s))),
      mapTranslate:mapStyle.translate,mapScale:mapStyle.scale,skyTranslate:skyStyle.translate,skyScale:skyStyle.scale,
      lissajousTranslate:lissStyle?lissStyle.translate:'none',lissajousScale:lissStyle?lissStyle.scale:'none',
      lissajousTransform:lissStyle?lissStyle.transform:'none',
      ticks:[...document.querySelectorAll('.archive-wheel__trial-arc line')].filter(visible).length,
      arc:box($('.archive-wheel__trial-arc')),arcDisplay:getComputedStyle($('.archive-wheel__trial-arc')).display,
      arcRimCount:document.querySelectorAll('.archive-wheel__arc-rim').length,
      paintedArcs:[...document.querySelectorAll('.archive-wheel__trial-arc path')].filter(p=>{
        const s=getComputedStyle(p);
        const m=s.stroke.match(/^rgba?\([^)]*,\s*([\d.]+)\)$/);
        return s.display!=='none'&&s.visibility!=='hidden'&&s.stroke!=='none'&&s.strokeOpacity!=='0'&&(!m||+m[1]>0);
      }).length,
      id:$('[data-wheel-work].is-selected')?.dataset.workId,
      mapId:$('#map-target [data-work].is-selected')?.dataset.workId,
      tracks:document.querySelectorAll('[data-trial-track]').length};
  });
}
function delta(a,b){return Math.max(...a.flat(Infinity).map((x,i)=>Math.abs(x-b.flat(Infinity)[i])));}
const unitScale=v=>!v||v==='none'||Math.abs(parseFloat(v)-1)<.001;
const zeroTranslate=v=>!v||v==='none'||/^0(?:px)?(?:\s+0(?:px)?)?$/.test(v.trim());
function assertStatic(state,idle,width,label){
  for(const key of ['map','sky','ambient','lissajous'])assert.ok(delta(state[key],idle[key])<.5,`${label}: ${key} must not move or resize`);
  assert.ok(zeroTranslate(state.mapTranslate),`${label}: map translate ${state.mapTranslate}`);
  assert.ok(zeroTranslate(state.skyTranslate),`${label}: backdrop translate ${state.skyTranslate}`);
  assert.ok(zeroTranslate(state.lissajousTranslate),`${label}: lissajous translate ${state.lissajousTranslate}`);
  assert.ok(unitScale(state.mapScale),`${label}: map scale ${state.mapScale}`);
  assert.ok(unitScale(state.skyScale),`${label}: backdrop scale ${state.skyScale}`);
  assert.ok(unitScale(state.lissajousScale),`${label}: lissajous scale ${state.lissajousScale}`);
  assert.equal(state.lissajousTransform,idle.lissajousTransform,`${label}: lissajous centre transform unchanged`);
  if(width)for(const key of ['map','sky','ambient','lissajous']){
    const b=state[key],ib=idle[key];
    assert.ok(Math.abs((b[0]+b[2]/2)-(ib[0]+ib[2]/2))<.5,`${label}: ${key} centre x`);
    assert.ok(Math.abs((b[1]+b[3]/2)-(ib[1]+ib[3]/2))<.5,`${label}: ${key} centre y`);
  }
}
async function exercise(browser,width,height,reducedMotion,stop=false){
  const phone=width===390;
  const context=await browser.newContext({viewport:{width,height},reducedMotion,serviceWorkers:'block',hasTouch:phone});
  try {
    await context.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==url.origin)return r.abort();if(live)return r.continue();const f=path.resolve(dist,'.'+decodeURIComponent(u.pathname)+(u.pathname.endsWith('/')?'index.html':''));return f.startsWith(dist+path.sep)&&fs.existsSync(f)?r.fulfill({path:f}):r.abort();});
    const p=await context.newPage();p.setDefaultTimeout(6000);
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    const resp=await p.goto(url.href);const html=createHash('sha256').update(await resp.body()).digest('hex');
    await p.locator('#start-overlay').click();await p.locator('#start-overlay').waitFor({state:'hidden'});await p.waitForTimeout(1550);
    if(stop)await p.locator('[data-archive-stop]').click();
    const toggle=p.locator('[data-wheel-toggle]');const idle=await measure(p);
    if(!phone)assert.ok(idle.ticks>0,'idle wheel has ticks');
    assert.equal(idle.arcRimCount,0,'no arc-rim SVG path exists');
    assert.equal(idle.paintedArcs,0,'idle arc paints no enclosing rim path');
    assert.equal(idle.tracks,1,'invisible trial-track hit path remains');
    await toggle.click(); const samples=[]; for(let i=0;i<8;i++){samples.push(await measure(p));await p.waitForTimeout(42);}
    await p.waitForTimeout(500);const open=await measure(p);
    assert.equal(open.ticks,0,'open wheel has no individual tick marks');
    assert.equal(open.arcRimCount,0,'open wheel has no arc-rim SVG path');
    assert.equal(open.paintedArcs,0,'open wheel paints no enclosing arc line');
    assert.equal(open.tracks,1,'invisible trial-track hit path remains');
    if (phone) assert.equal(open.arcDisplay,'none','portrait dock hides the desktop trial arc');
    else {
      // Owner 2026-12-22: labels float with no enclosing boundary line.
      assert.notEqual(open.arcDisplay,'none','open desktop trial arc stays present for ticks/hit track');
    }
    // The existing phone dock hides Contact while open. Do not count a hidden box as motion.
    const fixed=ui=>phone?ui.slice(0,5):ui;
    const drift=Math.max(...[...samples,open].map(s=>delta(fixed(idle.ui),fixed(s.ui))));
    assert.ok(drift<.5,`fixed controls drifted ${drift}px`);
    assert.ok(Math.abs(idle.map[0]+idle.map[2]/2-width/2)<.5,'idle graph must be centred');
    assertStatic(idle,idle,width,'idle');
    for(const [i,s] of [...samples,open].entries())assertStatic(s,idle,width,`open frame ${i}`);
    if(phone){assert.match(await toggle.innerText(),/Close/i);}
    else {
      const cx=b=>b[0]+b[2]/2;
      // Latest owner rule: Wheel open/close is a pure overlay, the world stays 100% still.
      assert.ok(delta(open.map,idle.map)<.5,'map does not move or zoom when Wheel opens');
      assert.ok(delta(open.sky,idle.sky)<.5,'backdrop does not move or zoom when Wheel opens');
      assert.ok(Math.abs(cx(open.map)-width/2)<.5,'open map centre stays at viewport centre');
      assert.ok(Math.abs(cx(open.sky)-width/2)<.5,'open sky centre stays at viewport centre');
      assert.ok(samples.every(s=>delta(s.map,idle.map)<.5&&delta(s.sky,idle.sky)<.5),'no frame during opening moves or scales the map/backdrop');
      assert.ok(samples.every(s=>Math.abs(cx(s.map)-width/2)<.5&&Math.abs(cx(s.sky)-width/2)<.5),'camera never pans sideways');
      // First packet over blank space in the half-disc, never over a label or track.
      const xy=await p.evaluate(()=>{const r=document.querySelector('.archive-wheel__trial-arc').getBoundingClientRect();for(const fy of [-.62,.62,0])for(const fx of [.32,.44,.57,.64]){const x=Math.floor(r.right-r.width*fx),y=Math.floor(r.y+r.height*(1+fy)/2);const e=document.elementFromPoint(x,y);if(e&&!e.closest('[data-work],button,a,[data-trial-track],[data-wheel-work],.trial-drawer,#point-preview'))return{x,y};}});
      assert.ok(xy,'no passive hit point');await p.mouse.move(xy.x,xy.y);await p.mouse.wheel(0,120);
      await p.waitForFunction(id=>document.querySelector('[data-wheel-work].is-selected')?.dataset.workId!==id,open.id);
      await p.waitForTimeout(500);const moved=await measure(p);assert.equal(moved.id,moved.mapId);
    }
    const station=p.locator('[data-wheel-work].is-selected');const id=await station.getAttribute('data-work-id');await station.click();
    const card=p.locator('#trial-detail');await card.waitFor({state:'visible'});assert.equal(await card.getAttribute('data-work-id'),id);
    await p.waitForTimeout(500);const cardLink=p.locator('#trial-detail-link');assert.ok(await cardLink.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),'card link must be hittable');
    if(!phone){
      const withCard=async()=>{const scene=await measure(p);const rect=await card.boundingBox();assert.ok(rect,'card must stay open');return {...scene,card:[rect.x,rect.y,rect.width,rect.height]};};
      const cardOpen=await withCard();await toggle.click();await p.waitForTimeout(450);const cardClosed=await withCard();
      assert.ok(delta(cardOpen.card,cardClosed.card)<.5,'wheel must not reposition the open card');
      assertStatic(cardClosed,cardOpen,width,'card open, Wheel closed');
      await toggle.click();await p.waitForTimeout(450);const again=await withCard();assert.ok(delta(again.card,cardOpen.card)<.5,'Wheel open by a card leaves the card fixed');assertStatic(again,cardOpen,width,'card open, Wheel reopened');
    }
    await p.locator('#trial-detail-close').click();await card.waitFor({state:'hidden'});if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();await p.waitForTimeout(800);
    const closed=await measure(p);assertStatic(closed,idle,width,'closed');assert.equal(idle.ticks,closed.ticks);assert.deepEqual(errors,[]);
    return {width,height,reducedMotion,stop,html,idle,open,mid:samples.map(s=>[round(s.map[2]),round(s.sky[2])]),closed,drift};
  }finally{await context.close();}
}
(async()=>{const b=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,args:['--no-proxy-server','--mute-audio']});try{const records=[];for(const args of [[1192,1255,'no-preference'],[1440,900,'reduce'],[1024,768,'no-preference',true],[1200,500,'no-preference'],[800,1000,'reduce'],[390,844,'no-preference']]){const s=await exercise(b,...args);records.push(s);console.log(...args,'ticks',s.idle.ticks,s.open.ticks,s.closed.ticks,'map scale',s.open.mapScale,'translate',s.open.mapTranslate,'sky scale',s.open.skyScale,'translate',s.open.skyTranslate,'UI drift',s.drift);}if(out)fs.writeFileSync(out,JSON.stringify(records,null,2));}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1});
