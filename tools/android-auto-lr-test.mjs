// KXXY 7625b804 AutoMouseControlTest / AutoMouseResolver / GestureRecognizer.
// Our host, our handlers, a deterministic pointer clock. No install, device or donor code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

class Element {
  children = []; className = ''; dataset = {}; attrs = {}; style = {setProperty() {}}; captures = new Set();
  constructor(tag) { this.tag = tag; }
  classList = {contains: k => this.className.split(' ').includes(k), add: k => {this.className += ' '+k;},
    remove: k => {this.className=this.className.split(' ').filter(x=>x!==k).join(' ');},
    toggle: (k,on) => on ? this.classList.add(k) : this.classList.remove(k)};
  append(...xs) { this.children.push(...xs); }
  replaceChildren(...xs) { this.children=xs; }
  setAttribute(k,v) { this.attrs[k]=v; }
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); }
  querySelectorAll() { return []; }
  closest() { return this.id==='map' || this.classList.contains('hud-minimap-view') ? this : null; }
  find(test) { return test(this) ? this : this.children.map(c=>c.find(test)).find(Boolean); }
}
const map=new Element('canvas'), mini=new Element('div'), hud=new Element('button');
map.id='map'; mini.className='hud-minimap-view'; let under=map, now=0, seq=0, saved=null;
const handlers=new Map(), timers=new Map();
const document={documentElement:new Element('html'),body:new Element('body'),createElement:tag=>new Element(tag),getElementById:id=>id==='map'?map:null,
  elementFromPoint:()=>under,addEventListener:(name,fn)=>handlers.set(name,fn)};
const window={addEventListener(){},setTimeout(fn,delay){const id=++seq;timers.set(id,{fn,at:now+delay});return id;}};
function tick(n) { now+=n; for(const [id,t] of timers) if(t.at<=now){timers.delete(id);t.fn();} }
const globals={document,window,Element,performance:{now:()=>now},clearTimeout:id=>timers.delete(id),innerWidth:900,innerHeight:480,
  localStorage:{getItem:()=>saved,setItem:(_,v)=>{saved=v;}}};
function load(name, deps={}) {
  const path=new URL(`../src/ui/kxxy/${name}.ts`,import.meta.url);
  const js=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={}; vm.runInNewContext(js,{...globals,exports,require:id=>{assert.ok(id in deps,`Unexpected dependency: ${id}`);return deps[id];}}, {filename:path.pathname});
  return exports;
}
const state=load('state'), gestures=load('rtsGesture');
const {autoMouseButton,autoWorldButton,CAP}=load('autoMouse',{'../../sim/world':{isOffField:u=>u.hidden}});
const mask={ground:CAP.move|CAP.rally,enemy:CAP.attack|CAP.move,destructible:CAP.attack|CAP.move,
  resource:CAP.worker|CAP.rally,item:CAP.inventory,own:0,shop:0,other:0,interface:0,minimap:0};
for(let caps=0;caps<32;caps++){
  for(const [kind,bits] of Object.entries(mask)) assert.equal(autoMouseButton(kind,caps),(bits&caps)?2:0,`${kind}/${caps}`);
  assert.equal(autoMouseButton('smart',caps),2);
}

// Selection capabilities belong to all visible controllable bodies, not to the portrait.
const unit=(id,extra={})=>({id,hp:100,maxHp:100,inventory:[],abilities:[],...extra});
const units=new Map([unit(1),unit(2,{isPeon:true,worker:{carryGold:10},move:true}),unit(3,{hidden:true,inventory:[null]}),
  unit(4,{inventory:[null]}),unit(5,{building:{constructionLeft:0},depotGold:true}),unit(6,{rally:true}),unit(7,{shop:true})].map(u=>[u.id,u]));
let picked={kind:'mine'}, selection=[1,2,3,4];
const world={units,acceptsRally:id=>!!units.get(id)?.rally,isShopUnit:id=>!!units.get(id)?.shop,
  isTransport:()=>false,isReplenisher:()=>false,holdRoom:()=>0,repairRefusal:()=> 'Cantrepair'};
const rts={simWorld:world,simView:{units},inspectWorldAt:()=>picked,selectedUnitIds:()=>selection,
  localCommands:id=>id!==4,selectionCanMove:ids=>ids.some(id=>units.get(id).move),selectionCanAttack:()=>false};
const resolve=()=>autoWorldButton(rts,100,100);
assert.equal(resolve(),2,'a worker elsewhere in the group gathers'); picked={kind:'item'};
assert.equal(resolve(),0,'hidden and inspected foreign inventories are not capabilities');
picked={kind:'unit',id:5,side:'own'}; assert.equal(resolve(),2,'return gold to this depot');
units.get(2).worker.carryGold=0;assert.equal(resolve(),0,'empty-handed worker selects rather than follows the hall');
picked={kind:'unit',id:7,side:'neutral'};assert.equal(resolve(),0,'open the shop');
selection=[6];picked={kind:'ground'};assert.equal(resolve(),2,'production building rallies');
picked={kind:'unit',id:2,side:'enemy'};assert.equal(resolve(),0,'rally alone does not attack an enemy');
selection=[];picked={kind:'ground'};assert.equal(resolve(),0);

// Feed the actual contact handlers: verify the number, kind, location and time of mouse presses.
let active=false, placing=false, live=true, reads=0, shifts=[], zooms=[], pans=[], events=[];
const settings={scheme:'AutoLR',boxHoldMs:200,panSpeed:1.5,viewZoom:1,right:true};
const host={targeting:()=>active||placing,placingBuilding:()=>placing,autoButton:()=>{reads++;return 2;},
  pan:(x,y)=>pans.push([x,y]),zoom:z=>zooms.push(z)};
const {installAutoTouch}=load('autoTouch',{'./state':state,'./rtsGesture':gestures,'../androidMatch':{androidMatch:host}});
const anchor=new Element('div');anchor.hidden=true;
const controls=installAutoTouch(()=>settings,()=>live,(s,t,p,b)=>events.push([s,t,b,p.x,p.y]),()=>{},v=>shifts.push(v),()=>{},anchor);
function contact(type, target=map, id=1, x=100, y=100) {
  const e={target,pointerType:'touch',pointerId:id,clientX:x,clientY:y,timeStamp:now,preventDefault(){this.consumed=true;},stopImmediatePropagation(){}};
  handlers.get(type)(e);return e.consumed===true;
}
const down=(...v)=>contact('pointerdown',...v), up=(...v)=>contact('pointerup',...v), move=(...v)=>contact('pointermove',...v);
function presses(){const a=events.filter(e=>e[1]==='pointerdown').map(([s,,b,x,y])=>[s===mini?'mini':'world',b,x,y]);events=[];return a;}
assert.equal(down(hud),false,'ordinary HUD widgets own their input');
down(); assert.deepEqual(presses(),[]);tick(25);up();assert.deepEqual(presses(),[['world',2,100,100]]);
down();tick(25);up();assert.deepEqual(presses(),[['world',2,100,100]],'two quick taps do not add the RTS extra right click');
down();tick(201);assert.equal(anchor.hidden,false);up();assert.deepEqual(presses(),[['world',0,100,100]],'hold forces inspection');
down();now+=205;up();assert.deepEqual(presses(),[['world',0,100,100]],'slow frame: time stamp wins even before timer callback');
down();tick(201);move(map,1,123,125);up(map,1,130,132);assert.deepEqual(presses(),[['world',0,100,100]],'box begins at original contact');
down();move(map,1,120,100);up(map,1,140,100);assert.deepEqual(pans.pop(),[30,0]);assert.deepEqual(presses(),[],'pan gives no order');
active=true;const queries=reads;down();move(map,1,140,100);assert.deepEqual(presses(),[],'aim does not cast at drag origin');up(map,1,150,106);
assert.deepEqual(presses(),[['world',0,150,106]]);assert.equal(reads,queries,'armed spell/carried item bypasses resolver');active=false;
placing=true;down();tick(10);up();assert.deepEqual(presses(),[['world',0,100,100]],'tap confirms placement');
down();move(map,1,140,200);up(map,1,140,200);assert.deepEqual(presses(),[],'drag positions the ghost without also building');placing=false;
under=mini;down(mini);tick(20);up(mini);assert.deepEqual(presses(),[['mini',0,100,100]]);
down(mini);tick(201);assert.deepEqual(presses(),[['mini',2,100,100]],'minimap issues at the hold threshold');
move(mini,1,135,100);up(mini);assert.deepEqual(presses(),[],'no camera jump after a minimap order');
down(mini);move(mini,1,123,130);up(mini,1,140,145);assert.deepEqual(presses(),[['mini',0,100,100]],'short drag keeps the minimap camera drag');
under=map;down();down(map,2,180,100);tick(40);up(map,2,180,100);up();assert.deepEqual(presses(),[['world',2,140,100]],'idle two-finger fallback at centroid');
active=true;under=hud;down();down(map,2,180,100);tick(40);up(map,2,180,100);up();assert.deepEqual(presses(),[['world',2,140,100]],'cancel an armed command even if midpoint is over UI');active=false;
down();down(map,2,180,100);tick(40);up(map,2,180,100);up();assert.deepEqual(presses(),[],'idle fallback never clicks through UI');under=map;
down();down(map,2,180,100);move(map,2,240,100);move(map,2,260,100);up(map,2,260,100);move(map,1,125,100);up(map,1,125,100);
assert.ok(zooms[0]>1);assert.deepEqual(presses(),[],'pinch/pan cannot become a fallback order');
down();down(map,2,180,100);tick(251);up(map,2,180,100);up();assert.deepEqual(presses(),[],'expired two-finger tap is consumed');
down(mini);controls.cancel();tick(220);up(mini);assert.deepEqual(presses(),[],'switch/dispose clears pending hold and capture');
controls.update();const shift=document.body.children[0];assert.equal(shift.hidden,false);shift.onpointerdown({pointerType:'touch',pointerId:4,preventDefault(){}});
live=false;controls.update();assert.equal(shift.hidden,true);assert.deepEqual(shifts,[true,false]);
settings.scheme='RTS';live=true;assert.equal(down(),false,'non-AutoLR schemes left to their existing input handler');

// Exercise the browser card, its real persistence format, and restoration from a five-mode store.
const {BrowserOverlay}=load('browserOverlay',{
  './state':state,'./overlayModel':load('overlayModel'),'./rpgLayout':{},
  '../../platform/kxxy':{isIOSApp:()=>false},'./iosDefaults':load('iosDefaults'),
});
const key={id:'shift',label:'Shift',action:'SHIFT',x:.2,y:.3};
const layout={version:3,keys:[key]}, slot={id:'my-old-keys',name:'My RTS',json:JSON.stringify(layout)}, book={active:slot.id,layouts:[slot]};
const snapshot={...settings,type:'state',themes:[{}],catalog:[{action:'SHIFT',codes:[59],label:'Shift'}],book,defaultLayout:layout,
  rpgLayout:{modules:{},commands:[]}};
saved=JSON.stringify({state:{...snapshot,scheme:'RTS',boxHoldMs:370},books:{RTS:book},ball:{x:.18,y:.36}});
const overlay=new BrowserOverlay(snapshot,[],()=>{});
const ball=document.body.find(e=>e.ariaLabel==='悬浮球：操作控制台');ball.onclick();
const grid=document.body.find(e=>e.className==='kxxy-mode-grid');assert.deepEqual(grid.children.map(b=>b.textContent),['键鼠','触控','RTS','MOBA','RPG','自动']);
grid.children[5].onclick();assert.equal(JSON.parse(overlay.controlsState()).scheme,'AutoLR');
const persisted=JSON.parse(saved);assert.equal(persisted.state.boxHoldMs,370);assert.equal(persisted.books.RTS.active,slot.id);assert.deepEqual(persisted.ball,{x:.18,y:.36});
const restored=new BrowserOverlay(snapshot,[],()=>{});assert.equal(JSON.parse(restored.controlsState()).scheme,'AutoLR');
console.log('AutoLR passed: all 32 capability masks, visible/group smart actions, world/minimap/multitouch routing, cancel/Shift, six browser cards and old layout persistence');
