// KXXY 07a8f7c9 RtsOverlay / RtsKeyEditor / RpgLayoutEditorView, browser UI port.
// The native sources supply the book, action catalog, themes and 36 original icons.
import type { NativeEvent } from '../androidTouch';
import { isIOSApp } from '../../platform/kxxy';
import { IOS_BALL_MARKS } from './iosDefaults';
import { PAN_RANGE, ZOOM_RANGE, type ControlsState } from './state';
import { rpgLayout } from './rpgLayout';
import { activeLayout, clamp, clone, color, exportBook, KeyRuntime, readBook, readLayout, uid,
  type BrowserSnapshot, type ControlIcon, type KeyBinding, type LayoutBook } from './overlayModel';
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag); n.className = cls; n.textContent = text; return n;
};
const button = (text: string, action: () => void, cls = '') => { const b = el('button',cls,text); b.type='button'; b.onclick=action; return b; };
// KXXY 7625b804 buildUnifiedTabbedPanel → schemeCardGrid (not the unused schemeBar).
const MODES: [ControlsState['scheme'], string, string][] = [
  ['Mouse','键鼠','外接键鼠直连'], ['Touch','触控','原生经典触控'], ['RTS','RTS','拉屏框选+按键'],
  ['Moba','MOBA','轮盘扇形技能'], ['Rpg','RPG','王者风+双包'], ['AutoLR','自动','智能左右键'],
];
const TABS = ['方案', '镜头', '专属', '显示'] as const;
const AUTO_HINT = '按所选单位的能力发送左右键：轻点空地移动或集结，轻点己方或商店查看。滑动移屏；停顿拖动框选，停顿松手强制左键。小地图短按切视角、长按右键。双指轻触取消指令，否则在地图上发右键。';
type EditMode = ''|'keys'|'rpg';
export class BrowserOverlay {
  private state: ControlsState;
  private books: Record<string,LayoutBook> = {};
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
  constructor(private source:BrowserSnapshot,icons:ControlIcon[],private send:(event:NativeEvent)=>void){
    this.state=clone(source);this.icons=icons;
    for(const[scheme]of MODES)this.books[scheme]=readBook(source.book,source.catalog,source.themes[0]);this.restore();
    this.runtime=new KeyRuntime(source.catalog,(code,down)=>send({type:'key',key:source.catalog.find(e=>e.codes.includes(code))?.label??'',code,down}),()=>this.paintLocks());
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
  private save():void{try{localStorage.setItem('openwar3.browser.overlay.v2',JSON.stringify({state:this.state,books:this.books,ball:this.ballAt,icons:this.icons.filter(i=>i.id.startsWith('file:web-'))}));}catch{this.message('浏览器存储空间不足，请导出布局后清理自定义图片。');}}
  private restore():void{try{const saved=JSON.parse(localStorage.getItem('openwar3.browser.overlay.v2')??'null');if(!saved)return;
    for(const[scheme]of MODES)if(saved.books?.[scheme])this.books[scheme]=readBook(saved.books[scheme],this.source.catalog,this.source.themes[0]);
    if(MODES.some(([scheme])=>scheme===saved.state?.scheme))this.state={...this.state,...saved.state,editingControls:false};
    if(Number.isFinite(saved.ball?.x)&&Number.isFinite(saved.ball?.y))this.ballAt={x:clamp(saved.ball.x,0,1),y:clamp(saved.ball.y,.05,.95)};
    if(Array.isArray(saved.icons))this.icons.push(...saved.icons.filter((i:ControlIcon)=>i.id?.startsWith('file:web-')&&/^data:image\/(png|jpeg|webp);base64,/.test(i.url)));
  }catch{this.state=clone(this.source);}}
  private publish():void{this.state.editingControls=!!this.editing||!this.panel.hidden;this.send(clone(this.state));this.save();this.paintBall();}
  private message(text:string):void{this.toast.textContent=text;this.toast.hidden=false;clearTimeout(this.toastTimer);this.toastTimer=window.setTimeout(()=>this.toast.hidden=true,3500);}
  private cancelPending():void{for(const t of this.pendingKeys.values())clearTimeout(t);this.pendingKeys.clear();}
  private release():void{this.cancelPending();this.runtime.reset();this.send({type:'release'});}
  private checkpoint():void{const s=JSON.stringify({book:this.book,rpg:this.state.rpgLayout});if(this.undo.at(-1)!==s)this.undo.push(s);if(this.undo.length>40)this.undo.shift();this.redo=[];}
  private history(back:boolean):void{const from=back?this.undo:this.redo,to=back?this.redo:this.undo,s=from.pop();if(!s)return;to.push(JSON.stringify({book:this.book,rpg:this.state.rpgLayout}));const data=JSON.parse(s);this.books[this.state.scheme]=data.book;this.state.rpgLayout=data.rpg;this.selected='';this.sheet.hidden=true;this.publish();this.renderKeys();this.renderRpgHandles();}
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
  private renderKeys():void{this.cancelPending();this.keyLayer.replaceChildren();this.keyLayer.hidden=!(this.editing==='keys'||(this.shown&&this.state.keyLayerVisible!==false&&!['Rpg','Moba','AutoLR'].includes(this.state.scheme)));
    for(const k of this.layout.keys){const b=el('button','kxxy-custom-key');b.dataset.key=k.id;b.ariaLabel=k.label+' · '+k.action;this.paintKey(b,k);const id=k.action==='TOGGLE_LR'?(this.state.right?k.iconAlt||'mouseRight':k.icon||'mouseLeft'):k.icon||this.source.catalog.find(c=>c.action===k.action)?.icon||'';const icon=this.iconNode(id);if(k.textMode!=='text'&&icon)b.append(icon);if(k.textMode!=='icon'||!icon)b.append(el('span','',k.action==='TOGGLE_LR'?(this.state.right?'R':'L'):k.mods.map(m=>m[0]).join('')+k.label));if(this.editing==='keys')b.append(el('b','kxxy-size-handle','↘'));this.bindKey(b,k);this.keyLayer.append(b);}this.renderGroups();this.paintLocks();
  }
  private renderGroups():void{this.groupLayer.replaceChildren();this.groupLayer.hidden=!this.shown||this.state.scheme!=='RTS'||!!this.editing;
    const base=readLayout(this.source.defaultLayout,this.source.catalog,this.source.themes[0]).keys[0];
    if(this.state.groupBarVisible)for(let i=1;i<=10;i++){const n=i%10,k={...base,id:'native-group-'+n,label:String(n),action:'GROUP:'+n,mods:[],trigger:'tap'}as KeyBinding,b=el('button','',String(n));b.dataset.key=k.id;this.bindKey(b,k);this.groupLayer.append(b);}
    if(this.state.shiftVisible){const k={...base,id:'native-shift',label:'Shift',action:'SHIFT',mods:[],trigger:'hold'}as KeyBinding,b=el('button','','Shift');b.dataset.key=k.id;this.bindKey(b,k);this.groupLayer.append(b);}
  }
  private section(title:string,collapsed=false):HTMLElement{const g=el('details','kxxy-setting-group');g.open=!collapsed;g.append(el('summary','',title));const body=el('div','kxxy-setting-body');g.append(body);this.panel.append(g);return body;}
  private toggle(p:HTMLElement,label:string,value:boolean,change:(v:boolean)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('input');input.type='checkbox';input.checked=value;input.onchange=()=>change(input.checked);row.append(input);p.append(row);}
  private select(p:HTMLElement,label:string,value:string,items:[string,string][],change:(v:string)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('select');for(const[id,text]of items){const o=el('option','',text);o.value=id;input.append(o);}input.value=value;input.onchange=()=>change(input.value);row.append(input);p.append(row);}
  private range(p:HTMLElement,label:string,value:number,min:number,max:number,step:number,change:(v:number)=>void,suffix=''):void{const row=el('label','kxxy-slider'),caption=el('span','',label),out=el('output','',value.toFixed(step<1?2:0)+suffix),input=el('input');input.type='range';input.min=String(min);input.max=String(max);input.step=String(step);input.value=String(value);input.onpointerdown=()=>{if(this.editing)this.checkpoint();};input.oninput=()=>{out.textContent=Number(input.value).toFixed(step<1?2:0)+suffix;change(Number(input.value));};row.append(caption,out,input);p.append(row);}
  private text(p:HTMLElement,label:string,value:string,change:(v:string)=>void):void{const row=el('label','kxxy-setting-row',label),input=el('input');input.type='text';input.value=value;input.maxLength=160;input.onfocus=()=>{if(this.editing)this.checkpoint();};input.oninput=()=>change(input.value);row.append(input);p.append(row);}
  private openPanel():void{if(!this.panel.hidden){this.panel.hidden=true;this.sheet.hidden=true;this.publish();this.dock();return;}if(this.editing)this.finishEdit();this.panel.hidden=false;this.dock();clearTimeout(this.dockTimer);this.buildPanel();this.publish();}
  private buildPanel():void{
    this.panel.replaceChildren();const header=el('header');header.append(el('strong','','操作控制台'),button('×',()=>this.openPanel()));this.panel.append(header);
    const tabs=el('div','kxxy-segments'); tabs.ariaLabel='操作控制台页签';
    for(const name of TABS){const b=button(name,()=>{this.tab=name;this.sheet.hidden=true;this.buildPanel();this.panel.scrollTop=0;});b.setAttribute('aria-pressed',String(this.tab===name));tabs.append(b);}this.panel.append(tabs);
    if(this.tab==='方案'){
      const mode=this.section('操控方案（2×3 切换）'),cards=el('div','kxxy-mode-grid');
      for(const[scheme,name,sub]of MODES){const b=button(name,()=>{if(scheme===this.state.scheme)return;this.release();this.state.scheme=scheme;this.selected='';this.renderKeys();this.openPanel();});b.append(el('small','',sub));b.setAttribute('aria-pressed',String(this.state.scheme===scheme));cards.append(b);}mode.append(cards);
      const summary=this.section('当前方案 · '+MODES.find(([id])=>id===this.state.scheme)![1]);
      summary.append(el('p','',`当前视距 ${this.state.viewZoom.toFixed(2)}×　滑屏速度 ${this.state.panSpeed.toFixed(2)}×`));
      if(this.state.scheme==='AutoLR')summary.append(el('p','',AUTO_HINT));
      if(this.state.scheme==='Rpg')summary.append(button('编辑 RPG 布局',()=>this.startEdit('rpg'),'primary'));
      if(this.state.scheme==='RTS')summary.append(button('编辑自定义按键层',()=>this.startEdit('keys'),'primary'));
    }else if(this.tab==='专属'){
    if(this.state.scheme==='AutoLR')this.section('智能自动左右键规则').append(el('p','',AUTO_HINT));
    else if(!['Rpg','Moba'].includes(this.state.scheme)){
      const mouse=this.section('鼠标单击');this.select(mouse,'下一次世界单击',this.state.right?'right':'left',[['left','左键'],['right','右键']],v=>{this.state.right=v==='right';this.publish();this.renderKeys();});
      const locks=this.section('锁定的按键');locks.append(this.locks,button('全部解锁',()=>this.release()));this.paintLocks();
      const native=this.section('原生控件（RTS）',true);for(const[key,label]of [['groupBarVisible','显示编队条'],['shiftVisible','显示 Shift 键']]as const)this.toggle(native,label,this.state[key],v=>{this.state[key]=v;this.publish();this.renderKeys();});
      const keys=this.section('自定义按键层');this.toggle(keys,'显示按键层',this.state.keyLayerVisible!==false,v=>{this.state.keyLayerVisible=v;this.publish();this.renderKeys();});
      this.select(keys,'当前布局',this.book.active,this.book.layouts.map(s=>[s.id,s.name]),id=>{this.release();this.book.active=id;this.save();this.renderKeys();});keys.append(button('编辑按键布局',()=>this.startEdit('keys'),'primary'),button('管理布局',()=>this.layoutManager()));
    }else{
      const mobile=this.section(this.state.scheme==='Rpg'?'RPG 专用操作':'MOBA 操作'),priorities:[string,string][]=[['0','距离最近'],['1','血量比例最低'],['2','当前血量最低']];
      this.select(mobile,'攻击目标',String(this.state.targetPriority),priorities,v=>{this.state.targetPriority=Number(v);this.publish();});this.select(mobile,'小兵目标',String(this.state.creepPriority),priorities,v=>{this.state.creepPriority=Number(v);this.publish();});this.toggle(mobile,'反转镜头拖动',this.state.invertScreenDrag,v=>{this.state.invertScreenDrag=v;this.publish();});
      if(this.state.scheme==='Rpg'){
        this.range(mobile,'轮盘底座大小',this.state.rpgJoystickScale,1.2,3.6,.01,v=>{this.state.rpgJoystickScale=v;this.publish();});this.range(mobile,'轮盘死区',this.state.rpgJoystickDeadzone,0,.25,.01,v=>{this.state.rpgJoystickDeadzone=v;this.publish();});this.range(mobile,'静止跟随保持',this.state.rpgFollowHoldSec,0,10,.1,v=>{this.state.rpgFollowHoldSec=v;this.publish();},' 秒');
        for(const[key,label]of [['rpgQuickCast','技能 / 物品快捷施法'],['rpgInventoryCollapsed','英雄包默认折叠'],['rpgMultiboardHidden','隐藏多面板']]as const)this.toggle(mobile,label,this.state[key],v=>{this.state[key]=v;this.publish();});mobile.append(button('编辑布局（含自定义指令）',()=>this.startEdit('rpg'),'primary'));
      }
    }
    if(this.state.scheme!=='AutoLR')this.layoutTransfer();
    } else if(this.tab==='镜头') {
    const tuning=this.section('手感调节');this.range(tuning,'滑屏速度',this.state.panSpeed,...PAN_RANGE,.05,v=>{this.state.panSpeed=v;this.publish();},'×');
    if(!['Moba','Rpg'].includes(this.state.scheme)){this.range(tuning,'框选短按时长',this.state.boxHoldMs,120,500,10,v=>{this.state.boxHoldMs=v;this.publish();},' ms');tuning.append(el('p','','手指按住不动，出现绿色起点提示后拖动框选；直接拖动移动镜头。框选从最初按下的位置开始。'));}
    this.range(tuning,'视野缩放',this.state.viewZoom,...ZOOM_RANGE,.05,v=>{this.state.viewZoom=v;this.publish();},'×');
    } else {
    const picture=this.section('画面与震动');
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
  private layoutTransfer():void{
    const transfer=this.section('方案导入导出',true);transfer.append(button('导出当前布局',()=>this.download(false)),button('导出全部布局',()=>this.download(true)),button('复制全部布局',()=>void this.copyBook()),button('分享布局',()=>void this.shareBook()),button('从文件导入',()=>this.importFile()),button('从剪贴板导入',()=>void this.importClipboard()),el('p','','兼容原版 KXXY 布局 JSON。导入只新增，各控制模式分别保存。'));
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
  private renderToolbar():void{this.toolbar.replaceChildren();this.toolbar.append(el('strong','',this.editing==='keys'?'按键布局编辑':'RPG 布局编辑'),button('撤销',()=>this.history(true)),button('重做',()=>this.history(false)));
    if(this.editing==='keys')this.toolbar.append(button('添加按键',()=>this.addControl()),button('属性',()=>this.openProperties()),button('删除',()=>this.deleteSelected()));else this.toolbar.append(button('添加指令',()=>this.addControl()),button('模块属性',()=>this.rpgProperties()));
    this.toolbar.append(button('完成',()=>this.finishEdit(),'primary'));}
  private addControl():void{this.checkpoint();if(this.editing==='keys'){if(this.layout.keys.length>=16)return this.message('每套布局最多 16 个按键');const source=clone(this.layout.keys[0]);source.id=uid();source.label='新按键';source.action=this.source.catalog[0]?.action??source.action;source.x=.5;source.y=.5;this.layout.keys.push(source);this.selected=source.id;this.renderKeys();this.openProperties();}else{const c={id:uid(),l:'指令',c:'',x:.5,y:.5,s:1,a:1,v:true};this.state.rpgLayout.commands.push(c);this.selected='command:'+c.id;this.publish();this.renderRpgHandles();this.rpgProperties();}}
  private deleteSelected():void{if(!this.selected)return;this.checkpoint();if(this.editing==='keys'){this.book.layouts.find(s=>s.id===this.book.active)!.layout.keys=this.layout.keys.filter(k=>k.id!==this.selected);this.selected='';this.renderKeys();}else{const id=this.selected.replace('command:','');const c=this.state.rpgLayout.commands.find(x=>x.id===id);if(c)c.v=false;this.publish();this.renderRpgHandles();}}
  private dragKey(e:PointerEvent,node:HTMLElement,key:KeyBinding):void{e.preventDefault();this.selected=key.id;this.checkpoint();const move=(m:PointerEvent)=>{key.x=clamp(m.clientX/innerWidth,.02,.98);key.y=clamp(m.clientY/innerHeight,.02,.98);this.paintKey(node,key)};const up=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);this.renderKeys();this.publish()};window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true});}
  private openProperties():void{const key=this.key;if(!key)return;this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','按键属性'),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);const body=el('div','kxxy-setting-body');this.text(body,'名称',key.label,v=>{key.label=v;this.renderKeys();this.publish()});this.select(body,'动作',key.action,this.source.catalog.map(c=>[c.action,c.label]),v=>{key.action=v;this.renderKeys();this.publish()});this.select(body,'触发',key.trigger,[['tap','点击'],['hold','锁定'],['long','延迟']],v=>{key.trigger=v as KeyBinding['trigger'];key.hold=key.trigger==='hold';this.publish()});this.range(body,'大小',key.size,24,160,1,v=>{key.size=v;this.renderKeys();this.publish()},' px');this.select(body,'显示',key.textMode,[['text','文字'],['icon','图标'],['both','图文']],v=>{key.textMode=v as KeyBinding['textMode'];this.renderKeys();this.publish()});this.sheet.append(body);const foot=el('footer');foot.append(button('删除',()=>{this.sheet.hidden=true;this.deleteSelected()}),button('完成',()=>this.sheet.hidden=true,'primary'));this.sheet.append(foot);}
  private renderRpgHandles():void{if(this.editing!=='rpg'){this.workbench.replaceChildren();return}this.workbench.replaceChildren();const boxes=rpgLayout(innerWidth,innerHeight,this.state);for(const[id,box]of Object.entries(boxes)){const m=id.startsWith('command:')?null:this.state.rpgLayout.modules[id.replace(/Rect$|Circle$|Btn$|Pill$|BarRect$|PanelRect$/,'')];if(m?.v===false)continue;const n=el('button','kxxy-rpg-handle',id.replace(/Rect$|Circle$|Btn$|Pill$|BarRect$|PanelRect$/,''));n.style.left=box.cx+'px';n.style.top=box.cy+'px';n.style.width=Math.max(24,box.w)+'px';n.style.height=Math.max(20,box.h)+'px';n.onclick=()=>{this.selected=id;this.rpgProperties()};this.workbench.append(n);}}
  private rpgProperties():void{if(!this.selected)return;const id=this.selected.replace(/Rect$|Circle$|Btn$|Pill$|BarRect$|PanelRect$/,'');this.sheet.replaceChildren();this.sheet.hidden=false;const h=el('header');h.append(el('strong','','RPG 属性'),button('×',()=>this.sheet.hidden=true));this.sheet.append(h);const body=el('div','kxxy-setting-body');const module=this.state.rpgLayout.modules[id];if(module){this.range(body,'缩放',module.s,.65,1.45,.01,v=>{module.s=v;this.publish();this.renderRpgHandles()},'×');this.range(body,'透明度',module.a,.25,1,.01,v=>{module.a=v;this.publish();this.renderRpgHandles()});this.toggle(body,'显示',module.v,v=>{module.v=v;this.publish();this.renderRpgHandles()});}else{const c=this.state.rpgLayout.commands.find(x=>'command:'+x.id===this.selected);if(c){this.text(body,'名称',c.l,v=>{c.l=v;this.publish();this.renderRpgHandles()});this.text(body,'指令',c.c,v=>{c.c=v;this.publish()});}}this.sheet.append(body);}
}
