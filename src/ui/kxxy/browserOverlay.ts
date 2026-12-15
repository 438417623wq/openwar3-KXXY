// KXXY 0.5.921 (62305762) RtsOverlay / RtsKeyEditor / RpgLayoutEditorView, browser UI port.
// The native sources supply the book, action catalog, themes, 36 original icons and the
// ModeProfile/RpgHudLayout v2 defaults (LOL's eight fixed skill cells are its custom layout).
import type { NativeEvent } from '../androidTouch';
import { isIOSApp } from '../../platform/kxxy';
import { IOS_BALL_MARKS, IOS_BROWSER_SNAPSHOT } from './iosDefaults';
import { PAN_RANGE, ZOOM_RANGE, isRpgLike, normalizeState, supportsEnhancedOverlay, type ControlsState, type ModeProfile, type ProfileScheme, type RpgLayoutState, type Scheme } from './state';
import { rpgLayout } from './rpgLayout';
import { activeLayout, clamp, clone, color, exportBook, KeyRuntime, readBook, readLayout, uid,
  type BrowserSnapshot, type ControlIcon, type KeyBinding, type LayoutBook } from './overlayModel';
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag); n.className = cls; n.textContent = text; return n;
};
const button = (text: string, action: () => void, cls = '') => { const b = el('button',cls,text); b.type='button'; b.onclick=action; return b; };
// KXXY 0.5.921 buildUnifiedTabbedPanel → schemeCardGrid, in ControlScheme enum order.
const MODES: [Scheme, string, string][] = [
  ['Mouse','键鼠','外接设备'], ['Touch','触控','原生触控'], ['RTS','RTS','拉屏框选'],
  ['Rpg','RPG','摇杆+双背包'], ['AutoLR','智能自动','智能左右键'], ['Custom','LOL','QWER + GCFD'],
];
const TABS = ['方案', '镜头', '专属', '显示'] as const;
const AUTO_HINT = '按所选单位的能力发送左右键：轻点空地移动或集结，轻点己方或商店查看。滑动移屏；停顿拖动框选，停顿松手强制左键。小地图短按切视角、长按右键。双指轻触取消指令，否则在地图上发右键。';
const LOL_HINT = '固定读取命令面板第二排 G C F D、第三排 Q W E R；同格多段技能和形态变化不换位置。八键常驻，无额外翻页；六格背包按真实物品槽显示。';
const MODE_HINT: Partial<Record<Scheme, string>> = { AutoLR: AUTO_HINT, Custom: LOL_HINT };
const SHORT: Partial<Record<Scheme, string>> = { Mouse: '键鼠', Touch: '触控', RTS: 'RTS', Rpg: 'RPG', AutoLR: '自动', Custom: 'LOL' };
const PROFILE_KEY = (scheme: Scheme): ProfileScheme => scheme === 'Rpg' || scheme === 'Custom' || scheme === 'AutoLR' ? scheme : 'RTS';
type EditMode = ''|'keys'|'rpg';
export class BrowserOverlay {
  private source: BrowserSnapshot;
  private state: ControlsState;
  private books: Record<Scheme,LayoutBook> = {} as Record<Scheme,LayoutBook>;
  private icons: ControlIcon[];
  private root=el('div','kxxy-overlay'); private keyLayer=el('div','kxxy-key-layer'); private groupLayer=el('div','kxxy-group-layer');
  private ball=el('button','kxxy-ball'); private ballLabel=el('span'); private badge=el('small','kxxy-lock-badge');
  // The native ball's marks (iOS only): the scheme's glyph, and in RTS the mouse that says which button a tap sends.
  private ballMark=el('i','kxxy-ball-mark'); private mouseGlyph=el('i'); private mouseBadge=el('i','kxxy-mouse-badge');
  private panel=el('section','kxxy-control-center'); private sheet=el('section','kxxy-property-sheet');
  private workbench=el('div','kxxy-workbench'); private toolbar=el('div','kxxy-edit-toolbar');
  private full=button('全屏',()=>void this.fullscreen(),'kxxy-fullscreen'); private toast=el('div','kxxy-overlay-toast');private locks=el('span');
  private runtime: KeyRuntime; private editing:EditMode='';private selected='';
  private tab: typeof TABS[number] = '方案';
  private shown=false;private ballAt={x:.025,y:.38};private dockTimer=0;private toastTimer=0;private undo:string[]=[];private redo:string[]=[];
  private pendingKeys=new Map<number,number>();
  constructor(source:BrowserSnapshot,icons:ControlIcon[],private send:(event:NativeEvent)=>void){
    const base=clone(IOS_BROWSER_SNAPSHOT);
    // Android's browserSnapshot carries the real book/catalog/themes and may predate a field;
    // normalise onto the generated defaults so old states (Moba, RpgHudLayout v1) load.
    const normalized=normalizeState(source, base);
    this.source={...base,...clone(source),...normalized} as BrowserSnapshot;
    this.state=normalized;this.icons=icons;
    for(const[scheme]of MODES)this.books[scheme]=readBook(this.source.book,this.source.catalog,this.source.themes[0]);this.restore();
    this.runtime=new KeyRuntime(this.source.catalog,(code,down)=>send({type:'key',key:this.source.catalog.find(e=>e.codes.includes(code))?.label??'',code,down}),()=>this.paintLocks());
    this.panel.hidden=this.sheet.hidden=this.workbench.hidden=this.toolbar.hidden=this.toast.hidden=true;
    this.root.classList.toggle('kxxy-native', isIOSApp());
    // An iPhone has no page fullscreen to ask for (and the shell is already the whole screen): the
    // button goes rather than promises what WebKit there cannot do.
    this.full.hidden=isIOSApp()||!document.documentElement.requestFullscreen;
    this.ball.ariaLabel='悬浮球：操作控制台';this.mouseBadge.append(this.mouseGlyph);this.ball.append(this.ballMark,this.ballLabel,this.mouseBadge,this.badge);this.badge.hidden=true;this.mouseBadge.hidden=true;this.ball.onclick=()=>this.openPanel();this.dragBall();
    this.root.append(this.keyLayer,this.groupLayer,this.workbench,this.ball,this.full,this.panel,this.toolbar,this.sheet,this.toast);document.body.append(this.root);
    this.workbench.onclick=e=>{if(e.target!==this.workbench)return;if(!this.sheet.hidden)this.sheet.hidden=true;else{this.selected='';this.renderKeys();this.renderRpgHandles();}};
    document.addEventListener('fullscreenchange',()=>this.full.textContent=document.fullscreenElement?'退出全屏':'全屏');
    window.addEventListener('resize',()=>{this.placeBall();this.renderKeys();if(this.editing==='rpg')this.renderRpgHandles();});
    window.addEventListener('blur',()=>this.release());document.addEventListener('visibilitychange',()=>{if(document.hidden)this.release();});
    this.placeBall();this.renderKeys();this.dock();
  }
  controlsState=():string=>JSON.stringify(this.state);
  controlsVisible=(show:boolean):void=>{this.shown=show;if(!show){this.release();if(this.editing)this.finishEdit();}this.renderKeys();};
  controlsFeedback=():void=>{const h=this.state.haptic??2;if(h<=0)return;const native=(window as Window&{ow3native?:{haptic?(level:number):void}}).ow3native;if(native?.haptic)native.haptic(h);else navigator.vibrate?.([0,8,16,24][h]);};
  controlsReleased=():void=>{this.cancelPending();this.runtime.reset(false);};
  controlsUpdated=(state:ControlsState):void=>{this.state.viewZoom=state.viewZoom;this.save();};
  private get book(){return this.books[this.state.scheme];} private get layout(){return activeLayout(this.book);}private get key(){return this.layout.keys.find(k=>k.id===this.selected);}
  /** RPG uses state.rpgLayout; LOL (CUSTOM) uses its own state.customRpgLayout. */
  private currentRpg():RpgLayoutState{return this.state.scheme==='Custom'?(this.state.customRpgLayout??this.state.rpgLayout):this.state.rpgLayout;}
  private setCurrentRpg(layout:RpgLayoutState):void{if(this.state.scheme==='Custom')this.state.customRpgLayout=layout;else this.state.rpgLayout=layout;}
  private profile():ModeProfile{const key=PROFILE_KEY(this.state.scheme),p=this.state.profiles?.[key];if(p)return p;
    return {groupBarVisible:this.state.groupBarVisible,shiftVisible:this.state.shiftVisible,keyLayerVisible:this.state.keyLayerVisible??true,
      healthBars:this.state.rpgHealthBars??true,damageFloatText:this.state.rpgDamageFloatText??true,healthBarColors:this.state.rpgHealthBarColors};}
  private patchProfile(patch:Partial<ModeProfile>):void{
    const key=PROFILE_KEY(this.state.scheme);
    if(!this.state.profiles){const blank=():ModeProfile=>({groupBarVisible:true,shiftVisible:true,keyLayerVisible:true,healthBars:true,damageFloatText:true,healthBarColors:this.state.rpgHealthBarColors});this.state.profiles={RTS:blank(),Rpg:blank(),AutoLR:blank(),Custom:blank()};}
    const profiles=this.state.profiles;
    const current=profiles[key]??(profiles[key]={groupBarVisible:true,shiftVisible:true,keyLayerVisible:true,healthBars:true,damageFloatText:true,healthBarColors:this.state.rpgHealthBarColors});
    Object.assign(current,patch);
    if(key==='RTS'){this.state.groupBarVisible=current.groupBarVisible;this.state.shiftVisible=current.shiftVisible;this.state.keyLayerVisible=current.keyLayerVisible;}
    if(key==='Rpg'){this.state.rpgHealthBars=current.healthBars;this.state.rpgDamageFloatText=current.damageFloatText;if(current.healthBarColors)this.state.rpgHealthBarColors=clone(current.healthBarColors);}
  }
  private save():void{try{localStorage.setItem('openwar3.browser.overlay.v2',JSON.stringify({state:this.state,books:this.books,ball:this.ballAt,icons:this.icons.filter(i=>i.id.startsWith('file:web-'))}));}catch{this.message('浏览器存储空间不足，请导出布局后清理自定义图片。');}}
  private restore():void{try{const saved=JSON.parse(localStorage.getItem('openwar3.browser.overlay.v2')??'null');if(!saved)return;
    for(const[scheme]of MODES)if(saved.books?.[scheme])this.books[scheme]=readBook(saved.books[scheme],this.source.catalog,this.source.themes[0]);
    if(saved.state&&typeof saved.state==='object')this.state=normalizeState({...saved.state,editingControls:false},this.source);
    if(Number.isFinite(saved.ball?.x)&&Number.isFinite(saved.ball?.y))this.ballAt={x:clamp(saved.ball.x,0,1),y:clamp(saved.ball.y,.05,.95)};
    if(Array.isArray(saved.icons))this.icons.push(...saved.icons.filter((i:ControlIcon)=>i.id?.startsWith('file:web-')&&/^data:image\/(png|jpeg|webp);base64,/.test(i.url)));
  }catch{this.state=clone(this.source);}}
  private publish():void{this.state.editingControls=!!this.editing||!this.panel.hidden;this.send(clone(this.state));this.save();this.paintBall();}
  private message(text:string):void{this.toast.textContent=text;this.toast.hidden=false;clearTimeout(this.toastTimer);this.toastTimer=window.setTimeout(()=>this.toast.hidden=true,3500);}
  private cancelPending():void{for(const t of this.pendingKeys.values())clearTimeout(t);this.pendingKeys.clear();}
  private release():void{this.cancelPending();this.runtime.reset();this.send({type:'release'});}
  private snapshot(){return JSON.stringify({book:this.book,rpg:this.currentRpg()});}
  private checkpoint():void{const s=this.snapshot();if(this.undo.at(-1)!==s)this.undo.push(s);if(this.undo.length>40)this.undo.shift();this.redo=[];}
  private history(back:boolean):void{const from=back?this.undo:this.redo,to=back?this.redo:this.undo,s=from.pop();if(!s)return;to.push(this.snapshot());const data=JSON.parse(s);this.books[this.state.scheme]=data.book;this.setCurrentRpg(data.rpg);this.selected='';this.sheet.hidden=true;this.publish();this.renderKeys();this.renderRpgHandles();}
  /** The ball's face. On the iPhone it is the native ball's (RtsOverlay.BallView.markName): the
   *  scheme's own glyph, and in RTS a small mouse with the button a tap will send filled in. */
  private paintBall():void{
    const mark=isIOSApp()?IOS_BALL_MARKS[this.state.scheme]:null;
    this.ballMark.hidden=!mark;
    if(mark){const image='url("'+mark+'")';this.ballMark.style.webkitMaskImage=image;this.ballMark.style.maskImage=image;}
    this.ballLabel.hidden=!!mark;
    if(!mark)this.ballLabel.textContent=this.state.scheme==='AutoLR'?'✧':this.state.scheme==='Mouse'?'⌖':this.state.scheme==='Touch'?'☝':this.state.scheme==='RTS'?(this.state.right?'RTS·R':'RTS·L'):this.state.scheme.toUpperCase();
    const mouse=this.state.scheme==='RTS'&&mark?this.icons.find(i=>i.id===(this.state.right?'mouseRight':'mouseLeft')):null;
    this.mouseBadge.hidden=!mouse;
    if(mouse){const image='url("'+mouse.url+'")';this.mouseGlyph.style.webkitMaskImage=image;this.mouseGlyph.style.maskImage=image;this.mouseBadge.classList.toggle('right',this.state.right);}
    this.ball.classList.toggle('active',!this.panel.hidden||!!this.editing);
  }
  private placeBall():void{const size=this.ball.offsetWidth||48,edge=innerWidth-size-4;this.ball.style.left=clamp(this.ballAt.x*innerWidth,4,Math.max(4,edge))+'px';this.ball.style.top=clamp(this.ballAt.y*innerHeight,4,Math.max(4,innerHeight-size-4))+'px';this.ball.classList.toggle('right-edge',this.ballAt.x>.5);this.paintBall();}
  private dock():void{clearTimeout(this.dockTimer);this.ball.classList.remove('docked');if(this.panel.hidden&&!this.editing)this.dockTimer=window.setTimeout(()=>this.ball.classList.add('docked'),3000);}
  private dragBall():void{let drag:{x:number;y:number;left:number;top:number;moved:boolean}|null=null;
    this.ball.onpointerdown=e=>{e.preventDefault();this.dock();clearTimeout(this.dockTimer);const r=this.ball.getBoundingClientRect();drag={x:e.clientX,y:e.clientY,left:r.left,top:r.top,moved:false};this.ball.setPointerCapture(e.pointerId);};
    this.ball.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.moved||=Math.hypot(dx,dy)>7;if(drag.moved){this.ballAt={x:(drag.left+dx)/innerWidth,y:(drag.top+dy)/innerHeight};this.placeBall();this.ball.classList.add('dragging');}};
    this.ball.onpointerup=e=>{if(!drag)return;const moved=drag.moved;drag=null;this.ball.classList.remove('dragging');if(moved){this.ballAt.x=this.ballAt.x<.5?0:1;this.placeBall();this.save();this.ball.onclick=()=>{};setTimeout(()=>this.ball.onclick=()=>this.openPanel(),0);}else this.controlsFeedback();if(this.ball.hasPointerCapture(e.pointerId))this.ball.releasePointerCapture(e.pointerId);this.dock();};
    this.ball.onpointercancel=()=>{drag=null;this.ball.classList.remove('dragging');this.dock();};
  }
  private async fullscreen():Promise<void>{try{if(document.fullscreenElement)await document.exitFullscreen();else{await document.documentElement.requestFullscreen({navigationUI:'hide'});try{await(screen.orientation as ScreenOrientation&{lock?:(s:string)=>Promise<void>}).lock?.('landscape');}catch{}}}catch{this.message('浏览器未允许网页全屏，请使用浏览器的全屏菜单。');}}
  private paintLocks():void{this.badge.hidden=!this.runtime.latched.size;this.badge.textContent=String(this.runtime.latched.size);this.locks.textContent=this.runtime.latched.size?'已锁定：'+this.layout.keys.filter(k=>this.runtime.latched.has(k.id)).map(k=>k.label).join(' · '):'没有锁定的按键';this.root.querySelectorAll<HTMLElement>('[data-key]').forEach(n=>n.classList.toggle('latched',this.runtime.latched.has(n.dataset.key!)));}
  private fire(key:KeyBinding):void{if(this.editing||!this.panel.hidden||!this.shown)return;this.controlsFeedback();if(key.action==='TOGGLE_LR'){this.state.right=!this.state.right;this.publish();this.renderKeys();return;}this.runtime.fire(key);if(key.action.startsWith('MOUSE_'))this.send({type:'mouse',button:key.action==='MOUSE_LEFT'?0:key.action==='MOUSE_RIGHT'?1:2});}
  private bindKey(n:HTMLElement,key:KeyBinding):void{n.onpointerdown=e=>{if(this.editing){this.dragKey(e,n,key);return;}e.preventDefault();n.setPointerCapture(e.pointerId);n.classList.add('pressed');if(key.trigger==='long'){const x=e.clientX,y=e.clientY,t=window.setTimeout(()=>{this.pendingKeys.delete(e.pointerId);this.fire(key);},key.holdMs);this.pendingKeys.set(e.pointerId,t);n.onpointermove=m=>{if(Math.hypot(m.clientX-x,m.clientY-y)>8)this.cancelKey(m.pointerId);};}else this.fire(key);};const end=(e:PointerEvent)=>{this.cancelKey(e.pointerId);n.classList.remove('pressed');if(n.hasPointerCapture(e.pointerId))n.releasePointerCapture(e.pointerId);};n.onpointerup=end;n.onpointercancel=end;n.onlostpointercapture=end;}
  private cancelKey(id:number):void{const t=this.pendingKeys.get(id);if(t!==undefined)clearTimeout(t);this.pendingKeys.delete(id);}
  private iconNode(id:string):HTMLElement|null{const icon=this.icons.find(i=>i.id===id);if(!icon)return null;if(icon.custom){const image=el('img');image.src=icon.url;image.alt=icon.label;image.draggable=false;return image;}const mask=el('i');mask.style.setProperty('-webkit-mask-image','url("'+icon.url+'")');mask.style.maskImage='url("'+icon.url+'")';return mask;}
  private paintKey(n:HTMLElement,k:KeyBinding):void{const size=Math.min(k.size,innerHeight*.4);Object.assign(n.style,{left:clamp(k.x*innerWidth,size/2,innerWidth-size/2)+'px',top:clamp(k.y*innerHeight,size/2,innerHeight-size/2)+'px',width:size+'px',height:size+'px',opacity:String(k.opacity/100),borderRadius:k.shape==='circle'?'50%':k.shape==='capsule'?'40%':k.shape==='square'?'0':k.radius/2+'%'});for(const[css,value]of [['--key-bg',k.bg],['--key-border',k.border],['--key-fg',k.fg],['--key-down',k.down],['--key-down-fg',k.downFg]]as const)n.style.setProperty(css,color(value));n.style.fontSize=Math.max(9,size*.23)+'px';n.classList.toggle('chosen',this.editing==='keys'&&k.id===this.selected);}
  private renderKeys():void{this.cancelPending();this.keyLayer.replaceChildren();const p=this.profile();
    this.keyLayer.hidden=!(this.editing==='keys'||(this.shown&&p.keyLayerVisible!==false&&supportsEnhancedOverlay(this.state.scheme)));
    if(!supportsEnhancedOverlay(this.state.scheme)&&this.editing!=='keys')this.keyLayer.hidden=true;
    for(const k of this.layout.keys){const b=el('button','kxxy-custom-key');b.dataset.key=k.id;b.ariaLabel=k.label+' · '+k.action;this.paintKey(b,k);const id=k.action==='TOGGLE_LR'?(this.state.right?k.iconAlt||'mouseRight':k.icon||'mouseLeft'):k.icon||this.source.catalog.find(c=>c.action===k.action)?.icon||'';const icon=this.iconNode(id);if(k.textMode!=='text'&&icon)b.append(icon);if(k.textMode!=='icon'||!icon)b.append(el('span','',k.action==='TOGGLE_LR'?(this.state.right?'R':'L'):k.mods.map(m=>m[0]).join('')+k.label));if(this.editing==='keys')b.append(el('b','kxxy-size-handle','↘'));this.bindKey(b,k);this.keyLayer.append(b);}this.renderGroups();this.paintLocks();
  }
  private renderGroups():void{this.groupLayer.replaceChildren();const p=this.profile();
    this.groupLayer.hidden=!this.shown||!['RTS','AutoLR'].includes(this.state.scheme)||!!this.editing;
    const base=readLayout(this.source.defaultLayout,this.source.catalog,this.source.themes[0]).keys[0];
    if(p.groupBarVisible)for(let i=1;i<=10;i++){const n=i%10,k={...base,id:'native-group-'+n,label:String(n),action:'GROUP:'+n,mods:[],trigger:'tap'}as KeyBinding,b=el('button','',String(n));b.dataset.key=k.id;this.bindKey(b,k);this.groupLayer.append(b);}
    if(p.shiftVisible){const k={...base,id:'native-shift',label:'Shift',action:'SHIFT',mods:[],trigger:'hold'}as KeyBinding,b=el('button','','Shift');b.dataset.key=k.id;this.bindKey(b,k);this.groupLayer.append(b);}
  }
  private section(title:string,collapsed=false):HTMLElement{const g=el('details','kxxy-setting-group');g.open=!collapsed;g.append(el('summary','',title));const body=el('div','kxxy-setting-body');g.append(body);this.panel.append(g);return body;}
  private toggle(p:HTMLElement,label:string,value:boolean,change:(v:boolean)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('input');input.type='checkbox';input.checked=value;input.onchange=()=>change(input.checked);row.append(input);p.append(row);}
  private select(p:HTMLElement,label:string,value:string,items:[string,string][],change:(v:string)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('select');for(const[id,text]of items){const o=el('option','',text);o.value=id;input.append(o);}input.value=value;input.onchange=()=>change(input.value);row.append(input);p.append(row);}
  private range(p:HTMLElement,label:string,value:number,min:number,max:number,step:number,change:(v:number)=>void,suffix=''):void{const row=el('label','kxxy-slider'),caption=el('span','',label),out=el('output','',value.toFixed(step<1?2:0)+suffix),input=el('input');input.type='range';input.min=String(min);input.max=String(max);input.step=String(step);input.value=String(value);input.onpointerdown=()=>{if(this.editing)this.checkpoint();};input.oninput=()=>{out.textContent=Number(input.value).toFixed(step<1?2:0)+suffix;change(Number(input.value));};row.append(caption,out,input);p.append(row);}
  private text(p:HTMLElement,label:string,value:string,change:(v:string)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('input');input.type='text';input.value=value;input.maxLength=160;input.onfocus=()=>{if(this.editing)this.checkpoint();};input.oninput=()=>change(input.value);row.append(input);p.append(row);}
  private openPanel():void{if(!this.panel.hidden){this.panel.hidden=true;this.sheet.hidden=true;this.publish();this.dock();return;}if(this.editing)this.finishEdit();this.panel.hidden=false;this.dock();clearTimeout(this.dockTimer);this.buildPanel();this.publish();}
  private chooseScheme(scheme:Scheme):void{if(scheme===this.state.scheme)return;this.release();this.state.scheme=scheme;this.selected='';this.undo=[];this.redo=[];this.sheet.hidden=true;if(isRpgLike(scheme))this.clearRpgCombatZone();this.save();this.renderKeys();this.buildPanel();this.publish();}
  /** RtsOverlay.clearRpgCombatZone: RPG/LOL's combat cluster fills the bottom-right corner, so a
   *  ball resting there is walked to the free strip on the left edge (x 0.06, between the portrait
   *  block and the joystick) the first time an RPG-like scheme is chosen; afterwards it is the player's. */
  private clearRpgCombatZone():void{
    if(this.ballAt.x<.56||this.ballAt.y<.40)return;
    const radius=24/Math.max(1,innerHeight),top=.47+radius,bottom=.72-radius,targetX=.06,targetY=top<bottom?(top+bottom)/2:.596;
    const from={...this.ballAt};
    if(typeof requestAnimationFrame!=='function'){this.ballAt={x:targetX,y:targetY};this.placeBall();return;}
    const start=performance.now();
    const step=(now:number)=>{const t=Math.min(1,(now-start)/260),k=1-(1-t)*(1-t);this.ballAt={x:from.x+(targetX-from.x)*k,y:from.y+(targetY-from.y)*k};this.placeBall();if(t<1)requestAnimationFrame(step);else{this.ballAt={x:targetX,y:targetY};this.placeBall();this.save();}};
    requestAnimationFrame(step);
  }
  private buildPanel():void{
    this.panel.replaceChildren();const header=el('header');header.append(el('strong','','操作控制台'),button('×',()=>this.openPanel()));this.panel.append(header);
    const tabs=el('div','kxxy-segments'); tabs.ariaLabel='操作控制台页签';
    for(const name of TABS){const b=button(name,()=>{this.tab=name;this.sheet.hidden=true;this.buildPanel();this.panel.scrollTop=0;});b.setAttribute('aria-pressed',String(this.tab===name));tabs.append(b);}this.panel.append(tabs);
    const scheme=this.state.scheme, profile=this.profile(), rpgLike=isRpgLike(scheme);
    if(this.tab==='方案'){
      const mode=this.section('操控方案（2×3 切换）'),cards=el('div','kxxy-mode-grid');
      for(const[id,name,sub]of MODES){const b=button(name,()=>this.chooseScheme(id));b.append(el('small','',sub));b.setAttribute('aria-pressed',String(scheme===id));cards.append(b);}mode.append(cards);
      const summary=this.section('当前方案 · '+(MODES.find(([id])=>id===scheme)?.[1]??scheme));
      summary.append(el('p','',`当前视距 ${this.state.viewZoom.toFixed(2)}×　滑屏速度 ${this.state.panSpeed.toFixed(2)}×`));
      const hint=MODE_HINT[scheme];if(hint)summary.append(el('p','',hint));
      const locks=el('div','kxxy-lock-row');locks.append(this.locks,button('全部解锁',()=>this.release()));summary.append(locks);this.paintLocks();
      if(rpgLike){summary.append(button(scheme==='Custom'?'✎ 编辑LOL 八键布局':'✎ 编辑 RPG 布局',()=>this.startEdit('rpg'),'primary'));
        summary.append(button(scheme==='Custom'?'✎ 编辑自定义按键层':'✎ 编辑自定义按键层（RPG 独立）',()=>this.startEdit('keys')));}
      else if(supportsEnhancedOverlay(scheme))summary.append(button('✎ 编辑自定义按键层（'+SHORT[scheme]+' 独立）',()=>this.startEdit('keys'),'primary'));
      else summary.append(el('p','','当前为'+SHORT[scheme]+'模式，通用镜头缩放与画质设置位于相邻页签。'));
      if(rpgLike&&scheme==='Rpg'){this.toggle(summary,'技能与物品快捷施法',this.state.rpgQuickCast,v=>{this.state.rpgQuickCast=v;this.publish();});
        this.toggle(summary,'隐藏技能栏',this.state.rpgSkillsHidden??false,v=>{this.state.rpgSkillsHidden=v;this.publish();});
        this.toggle(summary,'显示锁定目标血条',this.currentRpg().modules.targetLock?.v!==false,v=>{const l=clone(this.currentRpg());const m=l.modules.targetLock;if(m)m.v=v;this.setCurrentRpg(l);this.publish();this.renderRpgHandles();});
        this.toggle(summary,'隐藏多面板（记分板）',this.state.rpgMultiboardHidden,v=>{this.state.rpgMultiboardHidden=v;this.publish();});}
      else if(scheme==='Custom'){this.toggle(summary,'显示锁定目标血条',this.currentRpg().modules.targetLock?.v!==false,v=>{const l=clone(this.currentRpg());const m=l.modules.targetLock;if(m)m.v=v;this.setCurrentRpg(l);this.publish();this.renderRpgHandles();});}
      if(supportsEnhancedOverlay(scheme))this.layoutTransfer();else if(scheme==='RTS'){const mouse=this.section('鼠标单击');this.select(mouse,'下一次世界单击',this.state.right?'right':'left',[['left','左键'],['right','右键']],v=>{this.state.right=v==='right';this.publish();this.renderKeys();});}
    }else if(this.tab==='镜头'){
      if(rpgLike){
        const tuning=this.section('镜头与轮盘调节');
        this.range(tuning,'视野缩放',this.state.viewZoom,...ZOOM_RANGE,.05,v=>{this.state.viewZoom=v;this.publish();},'×');
        this.range(tuning,'滑屏速度',this.state.panSpeed,...PAN_RANGE,.05,v=>{this.state.panSpeed=v;this.publish();},'×');
        this.range(tuning,'轮盘底座大小',this.state.rpgJoystickScale,1.2,3.6,.01,v=>{this.state.rpgJoystickScale=v;this.publish();});
        this.range(tuning,'轮盘死区',this.state.rpgJoystickDeadzone,0,.25,.01,v=>{this.state.rpgJoystickDeadzone=v;this.publish();});
        this.range(tuning,'静止跟随保持',this.state.rpgFollowHoldSec,0,10,.1,v=>{this.state.rpgFollowHoldSec=v;this.publish();},' 秒');
        this.toggle(tuning,'开局锁定跟随',this.state.rpgDefaultCameraLocked??true,v=>{this.state.rpgDefaultCameraLocked=v;this.publish();});
        this.toggle(tuning,'反转镜头拖动',this.state.invertScreenDrag,v=>{this.state.invertScreenDrag=v;this.publish();});
      }else{
        const tuning=this.section('视野与滑屏调节（全模式通用）');
        this.range(tuning,'滑屏速度',this.state.panSpeed,...PAN_RANGE,.05,v=>{this.state.panSpeed=v;this.publish();},'×');
        this.range(tuning,'框选短按时长',this.state.boxHoldMs,120,500,10,v=>{this.state.boxHoldMs=v;this.publish();},' ms');
        tuning.append(el('p','','手指按住不动，出现绿色起点提示后拖动框选；直接拖动移动镜头。框选从最初按下的位置开始。'));
        this.range(tuning,'视野缩放',this.state.viewZoom,...ZOOM_RANGE,.05,v=>{this.state.viewZoom=v;this.publish();},'×');
      }
    }else if(this.tab==='专属'){
      if(scheme==='Rpg'){
        const priorities:[string,string][]=[['0','距离最近'],['1','血量比例最低'],['2','当前血量最低']];
        const battle=this.section('战斗与索敌');
        this.select(battle,'攻击目标优先级',String(this.state.targetPriority),priorities,v=>{this.state.targetPriority=Number(v);this.publish();});
        this.select(battle,'小兵目标优先级',String(this.state.creepPriority),priorities,v=>{this.state.creepPriority=Number(v);this.publish();});
        this.toggle(battle,'精准攻击',this.state.rpgPreciseAttack??true,v=>{this.state.rpgPreciseAttack=v;this.publish();});
        this.toggle(battle,'自动普攻',this.state.rpgAutoAttack??true,v=>{this.state.rpgAutoAttack=v;this.publish();});
        this.toggle(battle,'自动追击',this.state.rpgAutoChase??true,v=>{this.state.rpgAutoChase=v;this.publish();});
        this.toggle(battle,'快捷施法',this.state.rpgQuickCast,v=>{this.state.rpgQuickCast=v;this.publish();});
        this.toggle(battle,'范围指示圈',this.state.rpgRangeIndicators??true,v=>{this.state.rpgRangeIndicators=v;this.publish();});
        const info=this.section('RPG 专属信息与布局');
        this.toggle(info,'小地图敌人',this.state.rpgMinimapEnemies??true,v=>{this.state.rpgMinimapEnemies=v;this.state.minimapCreeps=v;this.publish();});
        this.toggle(info,'隐藏多面板',this.state.rpgMultiboardHidden,v=>{this.state.rpgMultiboardHidden=v;this.publish();});
        this.toggle(info,'隐藏技能栏',this.state.rpgSkillsHidden??false,v=>{this.state.rpgSkillsHidden=v;this.publish();});
        info.append(button('✎ 编辑布局与键位',()=>this.startEdit('rpg'),'primary'),el('p','','血条与伤害飘字设置已移至「显示」页签（三模式独立）。'));
      }else if(scheme==='Custom'){
        const info=this.section('LOL 战斗与索敌');info.append(el('p','',LOL_HINT),button('✎ 调整 LOL 八键布局',()=>this.startEdit('rpg'),'primary'));
        const keys=this.section('LOL 固定八键（QWER + GCFD）');keys.append(el('p','','Q W E R 对应原生命令面板最下排四格；G C F D 对应中间排四格。每次触发现读当前有效命令，不追踪技能身份。'));
      }else if(scheme==='AutoLR'){
        this.section('智能自动左右键规则').append(el('p','',AUTO_HINT));
      }
      if(supportsEnhancedOverlay(scheme)&&scheme!=='Rpg'&&scheme!=='Custom'){
        if(scheme!=='AutoLR'){const mouse=this.section('鼠标单击');this.select(mouse,'下一次世界单击',this.state.right?'right':'left',[['left','左键'],['right','右键']],v=>{this.state.right=v==='right';this.publish();this.renderKeys();});}
        const native=this.section('原生界面精简（'+SHORT[scheme]+' 独立）');
        this.toggle(native,'隐藏原生编队条',!profile.groupBarVisible,v=>{this.patchProfile({groupBarVisible:!v});this.publish();this.renderKeys();});
        this.toggle(native,'隐藏原生 Shift 键',!profile.shiftVisible,v=>{this.patchProfile({shiftVisible:!v});this.publish();this.renderKeys();});
      }
      if(supportsEnhancedOverlay(scheme)){
        const keys=this.section(SHORT[scheme]+' 自定义按键层（独立）');
        this.toggle(keys,'显示按键层',profile.keyLayerVisible!==false,v=>{this.patchProfile({keyLayerVisible:v});this.publish();this.renderKeys();});
        this.select(keys,'当前布局',this.book.active,this.book.layouts.map(s=>[s.id,s.name]),id=>{this.release();this.book.active=id;this.save();this.renderKeys();});
        keys.append(button('✎ 编辑按键布局',()=>this.startEdit('keys'),'primary'),button('管理布局',()=>this.layoutManager()));
      }else{
        const keys=this.section(SHORT[scheme]+' 辅助选项');
        this.toggle(keys,'显示辅助按键层',profile.keyLayerVisible!==false,v=>{this.patchProfile({keyLayerVisible:v});this.publish();this.renderKeys();});
        this.toggle(keys,'隐藏原生编队条',!profile.groupBarVisible,v=>{this.patchProfile({groupBarVisible:!v});this.publish();this.renderKeys();});
        this.toggle(keys,'隐藏原生 Shift 键',!profile.shiftVisible,v=>{this.patchProfile({shiftVisible:!v});this.publish();this.renderKeys();});
      }
      if(isRpgLike(scheme)&&scheme==='Custom')this.layoutTransfer();
    } else {
      if(supportsEnhancedOverlay(scheme)){
        const bars=this.section('血条板块（'+SHORT[scheme]+' 独立）');
        this.toggle(bars,'全部单位血条',profile.healthBars!==false,v=>{this.patchProfile({healthBars:v});this.publish();});
        this.toggle(bars,'伤害飘字',profile.damageFloatText!==false,v=>{this.patchProfile({damageFloatText:v});this.publish();});
        bars.append(button('血条颜色设置 · 实时预览',()=>this.healthBarSheet(),'primary'));
      }
      const picture=this.section('画面与震动（全模式通用）');
      // 画面比例 and 渲染分辨率 are the native Android overlay's: there it letterboxes the game and
      // scales its surface, and here they are two numbers nothing reads. The iPhone says so rather
      // than offering a control that does nothing — the engine's own Resolution row is the way down.
      if(isIOSApp())picture.append(el('p','','画面比例随屏幕铺满。渲染分辨率在游戏内「选项 → 视频 → 分辨率」调整，首次启动已设为低耗设置。'));
      else{this.select(picture,'画面比例',String(this.state.aspect),[['0','铺满'],[String(16/9),'16:9'],['1.6','16:10'],[String(4/3),'4:3']],v=>{this.state.aspect=Number(v);this.publish();});this.select(picture,'渲染分辨率',String(this.state.renderScale),[100,85,75,60,50].map(v=>[String(v),v+'%']),v=>{this.state.renderScale=Number(v);this.publish();});}
      this.select(picture,'按键震动',String(this.state.haptic??2),[['0','关'],['1','轻'],['2','中'],['3','强']],v=>{this.state.haptic=Number(v);this.publish();this.controlsFeedback();});if(!this.full.hidden)picture.append(button('全屏 / 退出全屏',()=>void this.fullscreen()));
      picture.append(button('恢复默认视野与滑屏手感',()=>{this.state.panSpeed=this.state.viewZoom=1;this.state.boxHoldMs=260;this.publish();this.buildPanel();}));
    }
    const foot=el('footer');
    // The Android app's back key returns to its resource manager; an iPhone has none, so the panel
    // has the door: the game page is left (what is not saved of the match is lost) and the launcher
    // comes back, still holding the folder.
    if(isIOSApp())foot.append(button('返回资源管理',()=>this.confirm('返回资源管理？当前对局尚未保存的进度会丢失。',ok=>{if(ok)location.assign('/');})));
    foot.append(button('完成',()=>this.openPanel(),'primary'));this.panel.append(foot);
  }
  private healthBarSheet():void{
    this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','血条颜色 · '+SHORT[this.state.scheme]),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);
    const body=el('div','kxxy-setting-body');const p=this.profile();const colors=clone(p.healthBarColors??this.state.rpgHealthBarColors??[]);
    const names=['敌方','中立','目标','己方'],stops=['低血','中血','高血'];
    for(let g=0;g<4;g++)for(let s=0;s<3;s++){const row=el('label','kxxy-setting-row',(names[g]??'组'+(g+1))+' · '+(stops[s]??'段'+(s+1))),input=el('input');input.type='color';const argb=(colors[g]?.[s]??0xffffffff)>>>0;input.value='#'+(argb&0xffffff).toString(16).padStart(6,'0');input.oninput=()=>{const rgb=parseInt(input.value.slice(1),16)|0xff000000;(colors[g]??(colors[g]=[]))[s]=rgb|0;this.patchProfile({healthBarColors:colors});this.publish();};row.append(input);body.append(row);}
    const foot=el('footer');foot.append(button('恢复默认颜色',()=>{const d=clone(this.source.profiles?.[PROFILE_KEY(this.state.scheme)]?.healthBarColors??this.source.rpgHealthBarColors??[]);this.patchProfile({healthBarColors:d});this.publish();this.healthBarSheet();}),button('完成',()=>this.sheet.hidden=true,'primary'));this.sheet.append(body,foot);
  }
  private layoutTransfer():void{
    const scheme=SHORT[this.state.scheme]??this.state.scheme;
    const transfer=this.section('方案导入导出（'+scheme+' 独立）',true);transfer.append(button('导出当前布局',()=>this.download(false)),button('导出全部布局',()=>this.download(true)),button('复制全部布局',()=>void this.copyBook()),button('分享布局',()=>void this.shareBook()),button('从文件导入',()=>this.importFile()),button('从剪贴板导入',()=>void this.importClipboard()),el('p','','兼容原版 KXXY 布局 JSON。导入只新增，各控制模式分别保存。'));
  }
  private ask(title:string,value:string,done:(value:string|null)=>void):void{
    const d=document.createElement('dialog');d.className='kxxy-dialog';const form=el('form');form.method='dialog';
    const h=el('strong','',title),input=el('input');input.type='text';input.value=value;input.maxLength=80;
    const actions=el('footer');actions.append(button('取消',()=>{d.close();d.remove();done(null)}),button('确定',()=>{d.close();d.remove();done(input.value.trim()||null),'primary'}));
    form.append(h,input,actions);d.append(form);document.body.append(d);d.addEventListener('close',()=>{if(document.body.contains(d))d.remove()},{once:true});d.showModal();input.focus();input.select();
  }
  private confirm(title:string,done:(ok:boolean)=>void):void{
    const d=document.createElement('dialog');d.className='kxxy-dialog';const form=el('form');form.method='dialog';form.append(el('strong','',title));
    const actions=el('footer');actions.append(button('取消',()=>{d.close();d.remove();done(false)}),button('确定',()=>{d.close();d.remove();done(true)},'primary'));form.append(actions);d.append(form);document.body.append(d);d.showModal();
  }
  private layoutManager():void{
    this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','布局管理'),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);
    const list=el('div','kxxy-layout-list');for(const slot of this.book.layouts){const row=el('div','kxxy-layout-row');row.append(el('span','',slot.name));
      row.append(button(slot.id===this.book.active?'当前':'使用',()=>{this.book.active=slot.id;this.save();this.renderKeys();this.layoutManager()}));
      row.append(button('复制',()=>{if(this.book.layouts.length>=16)return this.message('最多保存 16 套布局');const copy=clone(slot);copy.id=uid();copy.name=slot.name+' 副本';copy.updatedAt=Date.now();this.book.layouts.push(copy);this.book.active=copy.id;this.save();this.renderKeys();this.layoutManager()}));
      row.append(button('重命名',()=>this.ask('布局名称',slot.name,n=>{if(n){slot.name=n;slot.updatedAt=Date.now();this.save();this.layoutManager()}})));
      if(this.book.layouts.length>1)row.append(button('删除',()=>this.confirm('删除布局“'+slot.name+'”？',ok=>{if(ok){this.book.layouts=this.book.layouts.filter(x=>x.id!==slot.id);if(this.book.active===slot.id)this.book.active=this.book.layouts[0].id;this.save();this.renderKeys();this.layoutManager()}})));
      list.append(row);
    }
    const foot=el('footer');foot.append(button('新建布局',()=>{if(this.book.layouts.length>=16)return this.message('最多保存 16 套布局');this.ask('新布局名称','我的布局',n=>{if(!n)return;const base=clone(this.layout);const slot={id:uid(),name:n,updatedAt:Date.now(),layout:base};this.book.layouts.push(slot);this.book.active=slot.id;this.save();this.renderKeys();this.layoutManager()})},'primary'));this.sheet.append(list,foot);
  }
  /** A layout as a file the player keeps. A WKWebView hands a download nowhere, so in the iPhone
   *  shell the file is written by the app into its own Documents (where Files shows it) and offered
   *  to the share sheet — what RtsLayoutTransfer does on Android with Download/Warsmash/rts. */
  private download(all:boolean):void{
    const name=all?'kxxy-layouts.json':'kxxy-'+this.state.scheme+'.json',text=exportBook(this.book,all);
    const native=(window as Window&{ow3native?:{exportLayout?(name:string,text:string):Promise<{path:string}>}}).ow3native;
    if(native?.exportLayout){void native.exportLayout(name,text).then(r=>this.message('布局已保存：文件 → 我的 iPhone → OpenWar3 → '+r.path)).catch(e=>this.message('保存布局文件失败：'+(e instanceof Error?e.message:String(e))));return;}
    const blob=new Blob([text],{type:'application/json'}),a=el('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  private async copyBook():Promise<void>{try{await navigator.clipboard.writeText(exportBook(this.book,true));this.message('布局已复制到剪贴板')}catch{this.message('剪贴板不可用，请使用导出文件')}}
  private async shareBook():Promise<void>{const text=exportBook(this.book,true),file=new File([text],'kxxy-layouts.json',{type:'application/json'});try{if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]})))await navigator.share({title:'KXXY 布局',files:[file]});else this.download(true)}catch(e){if((e as Error).name!=='AbortError')this.download(true)}}
  private importText(text:string):void{try{if(text.length>2*1024*1024)throw new Error('文件过大');const raw=JSON.parse(text);const incoming=raw.layouts?readBook(raw,this.source.catalog,this.source.themes[0]):readLayout(raw,this.source.catalog,this.source.themes[0]);if('keys'in incoming){const slot={id:uid(),name:'导入布局',updatedAt:Date.now(),layout:incoming};this.book.layouts.push(slot);this.book.active=slot.id;}else{for(const slot of incoming.layouts){if(this.book.layouts.length>=16)break;const copy=clone(slot);copy.id=uid();copy.name=this.book.layouts.some(x=>x.name===copy.name)?copy.name+' (导入)':copy.name;this.book.layouts.push(copy);}}if(this.book.layouts.length>16)this.book.layouts=this.book.layouts.slice(0,16);this.save();this.renderKeys();this.message('布局导入完成')}catch(e){this.message((e as Error).message||'布局文件无效')}}
  private importFile():void{const input=el('input');input.type='file';input.accept='.json,application/json';input.onchange=()=>{const file=input.files?.[0];if(!file)return;file.text().then(t=>this.importText(t)).catch(()=>this.message('读取文件失败'))};input.click()}
  private async importClipboard():Promise<void>{try{this.importText(await navigator.clipboard.readText())}catch{this.message('无法读取剪贴板')}}
  private startEdit(mode:EditMode):void{this.release();this.panel.hidden=true;this.sheet.hidden=true;this.editing=mode;this.selected='';this.undo=[];this.redo=[];this.workbench.hidden=false;this.toolbar.hidden=false;this.publish();this.renderKeys();this.renderRpgHandles();this.renderToolbar();}
  private finishEdit():void{this.release();this.editing='';this.selected='';this.workbench.hidden=true;this.toolbar.hidden=true;this.sheet.hidden=true;this.save();this.publish();this.renderKeys();}
  private renderToolbar():void{this.toolbar.replaceChildren();this.toolbar.append(el('strong','',this.editing==='keys'?'按键布局编辑':(this.state.scheme==='Custom'?'LOL 八键布局编辑':'RPG 布局编辑')),button('撤销',()=>this.history(true)),button('重做',()=>this.history(false)));
    if(this.editing==='keys')this.toolbar.append(button('添加按键',()=>this.addControl()),button('属性',()=>this.openProperties()),button('删除',()=>this.deleteSelected()));else this.toolbar.append(button('添加指令',()=>this.addControl()),button('模块属性',()=>this.rpgProperties()));
    this.toolbar.append(button('完成',()=>this.finishEdit(),'primary'));}
  private addControl():void{this.checkpoint();if(this.editing==='keys'){if(this.layout.keys.length>=16)return this.message('每套布局最多 16 个按键');const source=clone(this.layout.keys[0]);source.id=uid();source.label='新按键';source.action=this.source.catalog[0]?.action??source.action;source.x=.5;source.y=.5;this.layout.keys.push(source);this.selected=source.id;this.renderKeys();this.openProperties();}else{const layout=clone(this.currentRpg());const c={id:uid(),l:'指令',c:'',x:.5,y:.5,s:1,a:1,v:true};layout.commands.push(c);this.setCurrentRpg(layout);this.selected='command:'+c.id;this.publish();this.renderRpgHandles();this.rpgProperties();}}
  private deleteSelected():void{if(!this.selected)return;this.checkpoint();if(this.editing==='keys'){this.book.layouts.find(s=>s.id===this.book.active)!.layout.keys=this.layout.keys.filter(k=>k.id!==this.selected);this.selected='';this.renderKeys();}else{const id=this.selected.replace('command:','');const layout=this.currentRpg();const c=layout.commands.find(x=>x.id===id);if(c)c.v=false;this.publish();this.renderRpgHandles();}}
  private dragKey(e:PointerEvent,node:HTMLElement,key:KeyBinding):void{e.preventDefault();this.selected=key.id;this.checkpoint();const move=(m:PointerEvent)=>{key.x=clamp(m.clientX/innerWidth,.02,.98);key.y=clamp(m.clientY/innerHeight,.02,.98);this.paintKey(node,key)};const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);this.renderKeys();this.publish()};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true});}
  private openProperties():void{const key=this.key;if(!key)return;this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','按键属性'),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);const body=el('div','kxxy-setting-body');this.text(body,'名称',key.label,v=>{key.label=v;this.renderKeys();this.publish()});this.select(body,'动作',key.action,this.source.catalog.map(c=>[c.action,c.label]),v=>{key.action=v;this.renderKeys();this.publish()});this.select(body,'触发',key.trigger,[['tap','点击'],['hold','锁定'],['long','延迟']],v=>{key.trigger=v as KeyBinding['trigger'];key.hold=key.trigger==='hold';this.publish()});this.range(body,'大小',key.size,24,160,1,v=>{key.size=v;this.renderKeys();this.publish()},' px');this.select(body,'显示',key.textMode,[['text','文字'],['icon','图标'],['both','图文']],v=>{key.textMode=v as KeyBinding['textMode'];this.renderKeys();this.publish()});this.sheet.append(body);const foot=el('footer');foot.append(button('删除',()=>{this.sheet.hidden=true;this.deleteSelected()}),button('完成',()=>this.sheet.hidden=true,'primary'));this.sheet.append(foot);}
  private renderRpgHandles():void{if(this.editing!=='rpg'){this.workbench.replaceChildren();return}this.workbench.replaceChildren();const layout=this.currentRpg();
    const boxes=rpgLayout(innerWidth,innerHeight,this.state,{layout});for(const[id,box]of Object.entries(boxes)){const m=id.startsWith('command:')?null:layout.modules[id.replace(/Rect$|Circle$|Btn$|Pill$|Cell$|Orbs?$/,'')];if(m?.v===false)continue;const n=el('button','kxxy-rpg-handle',id.replace(/Rect$|Circle$|Btn$|Pill$|BarRect$|PanelRect$/,''));n.style.left=box.cx+'px';n.style.top=(innerHeight-box.cy)+'px';n.style.width=Math.max(24,box.w)+'px';n.style.height=Math.max(20,box.h)+'px';n.onclick=()=>{this.selected=id;this.rpgProperties()};this.workbench.append(n);}}
  private rpgProperties():void{if(!this.selected)return;const layout=this.currentRpg();const id=this.selected.replace(/Rect$|Circle$|Btn$|Pill$|BarRect$|PanelRect$/,'');this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','RPG 属性'),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);const body=el('div','kxxy-setting-body');const module=layout.modules[id];if(module){this.range(body,'缩放',module.s,.65,1.45,.01,v=>{module.s=v;this.publish();this.renderRpgHandles()},'×');this.range(body,'宽度',module.w??1,.5,2,.01,v=>{module.w=v;this.publish();this.renderRpgHandles()},'×');this.range(body,'高度',module.h??1,.5,2,.01,v=>{module.h=v;this.publish();this.renderRpgHandles()},'×');this.range(body,'透明度',module.a,.25,1,.01,v=>{module.a=v;this.publish();this.renderRpgHandles()});this.toggle(body,'显示',module.v,v=>{module.v=v;this.publish();this.renderRpgHandles()});}else{const c=layout.commands.find(x=>'command:'+x.id===this.selected);if(c){this.text(body,'名称',c.l,v=>{c.l=v;this.publish();this.renderRpgHandles()});this.text(body,'指令',c.c,v=>{c.c=v;this.publish()});}}this.sheet.append(body);}
}
