// KXXY controls 07a8f7c9, AGPL-3.0. Geometry and gesture thresholds originate in
// MeleeUIRpg/MeleeUIMobile; HudDriver replaces the Warsmash engine connection.
import { androidMatch } from '../androidMatch';
import type { CommandButton } from '../hud';
import type { ControlsState } from './state';
import { rpgLayout, type Box } from './rpgLayout';
import { mobaLayout } from './mobaLayout';
import './mobile.css';
const NL = String.fromCharCode(10);
const plain = (s: string) => s.replace(/[|]c[0-9a-f]{8}|[|]r/gi,'').replace(/[|]n/g,' ');
type Action = {id:number;slot:number;kind:'skill'|'item'|'attack';x:number;y:number;cx:number;cy:number;at:number;drag:boolean;cancel:boolean;button?:CommandButton};
export class KxxyMobile {
  private root = document.createElement('nav');
  private nodes = new Map<string, HTMLElement>();
  private boxes: Record<string,Box> = {};
  private page = 0; private kind = ''; private bagCollapsed = false; private bagOverride: boolean | null = null; private lootOpen = false;
  private stick: {id:number;x:number;y:number;lastX:number;lastY:number;at:number;busyAt:number;walked:boolean} | null = null;
  private action: Action | null = null; private followUntil=0; private timer=0;
  private minimap: {el:HTMLElement;parent:Node;next:ChildNode|null;style:string}|null=null;
  private info=document.createElement('aside');
  constructor(private state:()=>ControlsState,private live:()=>boolean,private key:(key:string)=>void,private feedback:()=>void){
    this.root.className='kxxy-mobile';this.root.ariaLabel='KXXY 移动操控';this.root.hidden=true;
    this.info.className='kxxy-info';this.info.hidden=true;document.body.append(this.root,this.info);
  }
  private get driver(){return androidMatch?.driver;}
  private get rpg(){return this.state().scheme==='Rpg';}
  private commands():CommandButton[]{return this.driver?.commandCard().filter(c=>!['move','stop','hold','attack','patrol','learnpage'].includes(c.id))??[];}
  private command(id:string):void{if(this.live())this.driver?.runCommand(id);}
  private active():boolean{return ['Moba','Rpg'].includes(this.state().scheme);}
  private place(el:HTMLElement,id:string):void{
    const b=this.boxes[id];if(!b)return;
    Object.assign(el.style,{left:b.x+'px',top:(innerHeight-b.y-b.h)+'px',width:b.w+'px',height:b.h+'px',borderRadius:b.r?'50%':''});
    el.style.setProperty('--control-font',Math.max(7,Math.min(b.w*.23,b.h*.3))+'px');
  }
  private module(el:HTMLElement,id:string):void{if(!this.rpg)return;const m=this.state().rpgLayout.modules[id];if(m){el.style.opacity=String(m.a);el.hidden=!m.v;}}
  private element(id:string,label:string,action?:()=>void,mod?:string,cls=''):HTMLButtonElement{
    const b=document.createElement('button');b.type='button';b.className='kxxy-button '+cls;b.textContent=label;b.ariaLabel=label;b.dataset.control=id;
    this.place(b,id);if(mod)this.module(b,mod);if(action)b.onclick=()=>{if(this.live()){this.feedback();action();}};
    this.root.append(b);this.nodes.set(id,b);return b;
  }
  private panel(id:string,mod?:string):HTMLElement{const el=document.createElement('section');el.className='kxxy-panel';el.dataset.control=id;this.place(el,id);if(mod)this.module(el,mod);this.root.append(el);this.nodes.set(id,el);return el;}
  layout():void{
    this.release();this.restoreMinimap();this.root.replaceChildren();this.nodes.clear();this.kind=this.state().scheme;this.root.dataset.scheme=this.kind;
    if(!this.active()){this.root.hidden=true;document.body.classList.remove('kxxy-active');return;}
    const st=this.state();this.bagCollapsed=this.bagOverride??st.rpgInventoryCollapsed;
    this.boxes=this.rpg?rpgLayout(innerWidth,innerHeight,{...st,rpgInventoryCollapsed:this.bagCollapsed}):mobaLayout(innerWidth,innerHeight);
    if(this.rpg)this.buildRpg();else this.buildMoba();this.bindStick(this.rpg?'joystickCircle':'JOYSTICK');this.mountMinimap();
  }
  private buildRpg():void{
    this.panel('inventoryPanelRect','inventory');
    this.element('inventoryHeaderRect',this.bagCollapsed?'英雄包 ▸':'英雄包 ▾',()=>{this.bagOverride=!this.bagCollapsed;this.layout();},'inventory','teal');
    this.element('bagSwitchBtn','切换背包',()=>this.cycleBag(),'inventory','teal');
    for(let i=0;i<6;i++){const b=this.element('itemSlotRects'+i,String(i+1),undefined,'inventory','item');b.hidden||=this.bagCollapsed;this.bindAction(b,'item',i);}
    this.element('heroPortraitRect','英雄',()=>this.driver?.selectHero(0,true),'units','portrait');
    this.element('warehousePortraitRect','仓库',()=>this.cycleBag(),'units','portrait');
    this.element('transferBtn','传物',()=>this.showInfo('长按物品后拖到接收单位，或先长按物品再点接收单位。'),'units','teal');
    this.element('cameraLockBtn','跟随',()=>this.driver?.toggleCameraLock(),'units','teal');
    this.element('questBtn','任务',()=>this.key('F9'),'topActions');this.element('alliesBtn','盟友',()=>this.key('F11'),'topActions');
    this.element('chatBtn','聊天',()=>this.driver?.openConsolePanel('chat'),'topActions');
    this.element('zoomBtn','视野',()=>{const s=this.state();s.viewZoom=s.viewZoom>=1.5?.6:s.viewZoom+.3;androidMatch?.zoom(s.viewZoom);},'topActions');
    this.element('menuBtn','菜单',()=>this.driver?.openConsolePanel('menu'),'topMenu');
    this.element('multiboardBtn','藏面板',()=>document.body.classList.toggle('kxxy-hide-board'),'topMenu');
    for(const id of ['goldPill','lumberPill','foodPill'])this.panel(id,'topResources');
    this.element('pingBtn','信号',()=>this.driver?.armSignal(),'minimap','teal');this.panel('statsBarRect','classicStats');
    this.element('stopCircle','停 S',()=>this.command('stop'),'stop','slate');this.element('holdCircle','守 H',()=>this.command('hold'),'hold','slate');
    this.bindAction(this.element('attackCircle','⚔'+NL+'攻击',undefined,'combat','attack'),'attack',0);
    this.bindAction(this.element('minionCircle','兵',undefined,'combat','teal'),'attack',1);this.bindAction(this.element('gateCircle','城',undefined,'combat'),'attack',2);
    this.element('skillPageCircle','1/1页',()=>{this.page++;if(this.page>=Math.max(1,Math.ceil(this.commands().length/4))){this.page=0;if(this.driver?.cardPage()!=='root')this.key('Escape');}},'combat','teal');
    for(let i=0;i<4;i++){
      this.bindAction(this.element('skillCircles'+i,'技能 '+(i+1),undefined,'skill'+(i+1),'skill'),'skill',i);
      this.element('learnCircles'+i,'+',()=>this.learn(i),'skill'+(i+1),'learn');
      this.element('autoCastCircles'+i,'自',()=>{const c=this.commands()[this.page*4+i];if(c?.altId)this.command(c.altId);},'skill'+(i+1),'teal autocast');
    }
    this.element('pickupBtn','拾取',()=>this.pickup(),'pickup','teal');this.element('lootListBtn','物品列表',()=>{this.lootOpen=!this.lootOpen;this.refreshLoot();},'pickup','teal');
    this.panel('lootDrawerRect');this.element('lootPetBtn','宠物拾取',()=>{this.cycleBag();this.pickup();});for(let i=0;i<6;i++)this.element('lootRowRects'+i,'',()=>this.pickup(i));
    this.element('npcInteractBtn','交互',()=>this.nearbyNpc(),'npc','teal');
    for(const c of this.state().rpgLayout.commands){const b=this.element('command:'+c.id,c.l,()=>c.c==='__ESC__'?this.key('Escape'):this.driver?.sendChat(c.c,{scope:'all'}));b.hidden=!c.v;b.style.opacity=String(c.a);}
    this.element('cancelCircle','×',()=>this.key('Escape'),undefined,'cancel').hidden=true;
  }
  private buildMoba():void{
    for(const id of ['BARS','TOPBAR','GOLD','INVENTORY'])this.panel(id);this.element('LEVEL','英雄',()=>this.driver?.selectHero(0,true));
    for(const [id,text,fn] of [['SHOP','商店',()=>this.nearbyNpc()],['SETTINGS','菜单',()=>this.driver?.openConsolePanel('menu')],['COURIER','信使',()=>this.cycleBag()],['PING','信号',()=>this.driver?.armSignal()],['CHAT','聊天',()=>this.driver?.openConsolePanel('chat')]] as const)this.element(id,text,fn);
    for(const [id,index] of [['ATTACK',0],['MINION',1],['GATE',2]] as const)this.bindAction(this.element(id,index===0?'⚔'+NL+'攻击':index===1?'兵':'城',undefined,undefined,index===0?'attack':''),'attack',index);
    for(let i=0;i<7;i++){const id=i<5?'SKILL'+(i+1):'EXTRA'+(i-4);this.bindAction(this.element(id,'技能 '+(i+1),undefined,undefined,'skill'),'skill',i);}
    for(let i=0;i<6;i++)this.bindAction(this.element('ITEM'+i,String(i+1),undefined,undefined,'item'),'item',i);
    for(let i=0;i<3;i++)this.bindAction(this.element('QUICK'+(i+1),'物品',undefined,undefined,'item'),'item',i);
    this.element('TP','回城',()=>{const i=this.driver?.inventory().findIndex(it=>it&&/回城|Town Portal/i.test(it.name));if(i!==undefined&&i>=0)this.driver?.useInventory(i);});
    this.element('CANCEL','×',()=>this.key('Escape'),undefined,'cancel').hidden=true;
  }
  private bindStick(id:string):void{
    const stick=this.element(id,'',undefined,this.rpg?'joystick':undefined,'joystick');stick.ariaLabel='移动摇杆';const knob=document.createElement('i');stick.append(knob);
    const move=(e:PointerEvent)=>{const b=this.boxes[id],dx=e.clientX-b.cx,dy=e.clientY-(innerHeight-b.cy),reach=b.r*.65,k=Math.max(reach,Math.hypot(dx,dy));if(!this.stick)return;this.stick.x=dx/k;this.stick.y=dy/k;knob.style.transform=`translate(${dx/k*reach}px,${dy/k*reach}px)`;};
    stick.onpointerdown=e=>{if(!this.live()||this.stick)return;e.preventDefault();stick.setPointerCapture(e.pointerId);this.stick={id:e.pointerId,x:0,y:0,lastX:0,lastY:0,at:0,busyAt:performance.now(),walked:false};move(e);this.walk();this.timer=window.setInterval(()=>this.walk(),30);};
    stick.onpointermove=e=>{if(this.stick?.id===e.pointerId)move(e);};
    const end=(e:PointerEvent)=>{if(this.stick?.id!==e.pointerId)return;this.stopStick();knob.style.transform='';};stick.onpointerup=end;stick.onpointercancel=end;stick.onlostpointercapture=end;
  }
  private walk():void{
    const p=this.stick;if(!p||!this.live()){this.stopStick();return;}const now=performance.now(),length=Math.hypot(p.x,p.y),dead=this.rpg?this.state().rpgJoystickDeadzone:.2;
    if(length<=dead){if(p.walked)this.driver?.stopSelected();p.walked=false;p.busyAt=now;return;}if(this.action||androidMatch?.targeting())return;
    if(androidMatch?.busy()&&now-p.busyAt<1500)return;const dot=(p.x*p.lastX+p.y*p.lastY)/(length*Math.hypot(p.lastX,p.lastY)||1);
    if(now-p.at<(this.rpg?110:120)||(dot>Math.cos(Math.PI/15)&&now-p.at<(this.rpg?320:350)))return;
    androidMatch?.walkDirection(p.x,p.y,this.rpg?520:500);this.driver?.followSelection(true);p.walked=true;p.lastX=p.x;p.lastY=p.y;p.at=now;
  }
  private stopStick():void{clearInterval(this.timer);this.timer=0;if(this.stick?.walked&&this.live()&&!androidMatch?.busy())this.driver?.stopSelected();if(this.stick)this.followUntil=performance.now()+(this.rpg?this.state().rpgFollowHoldSec*1000:0);this.stick=null;this.root.querySelectorAll<HTMLElement>('.joystick i').forEach(e=>e.style.transform='');}
  private bindAction(b:HTMLButtonElement,kind:Action['kind'],slot:number):void{
    b.onpointerdown=e=>{if(!this.live()||this.action)return;e.preventDefault();b.setPointerCapture(e.pointerId);const r=b.getBoundingClientRect();
      this.action={id:e.pointerId,slot,kind,x:e.clientX,y:e.clientY,cx:r.x+r.width/2,cy:r.y+r.height/2,at:performance.now(),drag:false,cancel:false,button:kind==='skill'?this.commands()[this.page*(this.rpg?4:7)+slot]:undefined};b.classList.add('pressed');this.feedback();};
    b.onpointermove=e=>{const a=this.action;if(!a||a.id!==e.pointerId)return;a.x=e.clientX;a.y=e.clientY;a.drag ||= Math.hypot(a.x-a.cx,a.y-a.cy)>innerHeight*(this.rpg?.025:.03);const c=this.boxes[this.rpg?'cancelCircle':'CANCEL'];a.cancel=Math.hypot(a.x-c.cx,a.y-(innerHeight-c.cy))<c.r*1.25;this.nodes.get(this.rpg?'cancelCircle':'CANCEL')!.hidden=!a.drag;this.root.classList.toggle('aim-cancel',a.cancel);};
    const end=(e:PointerEvent)=>{const a=this.action;if(!a||a.id!==e.pointerId)return;this.action=null;b.classList.remove('pressed');this.nodes.get(this.rpg?'cancelCircle':'CANCEL')!.hidden=true;if(e.type!=='pointerup'||a.cancel||!this.live())return;const held=performance.now()-a.at;
      if(a.kind==='skill'){if(!a.button)return;if(held>=450&&!a.drag){if(a.button.altId)this.command(a.button.altId);else this.showInfo(plain(a.button.name)+NL+plain(a.button.desc));return;}if(a.button.disabled||a.button.passive)return;this.command(a.button.id);}
      else if(a.kind==='item'){if(!this.driver?.inventory()[slot])return;if(held>=350){this.driver?.moveInventory(slot,false);if(a.drag)androidMatch?.aim(a.x,a.y);return;}this.driver?.useInventory(slot);}
      else {if(!a.drag){this.attack(slot);return;}this.command('attack');}
      if(a.drag&&androidMatch?.targeting()){const anchor=androidMatch.anchor();if(anchor){const dx=a.x-a.cx,dy=a.y-a.cy,m=Math.min(1,innerHeight*.55/(Math.hypot(dx,dy)||1));androidMatch.aim(anchor.x+dx*m,anchor.y+dy*m);}}
    };b.onpointerup=end;b.onpointercancel=end;b.onlostpointercapture=end;
  }
  private attack(kind:number):void{const targets=androidMatch?.nearby('enemies',this.rpg?880:800).filter(t=>kind===1?!t.hero&&!t.building:kind===2?t.building:true)??[];const priority=kind===1?this.state().creepPriority:this.state().targetPriority;if(priority)targets.sort((a,b)=>priority===1?a.hp/a.maxHp-b.hp/b.maxHp:a.hp-b.hp);this.command('attack');const p=targets[0]??androidMatch?.anchor();if(p)androidMatch?.aim(p.x,p.y);}
  private learn(i:number):void{this.command('learnpage');const c=this.driver?.commandCard().filter(c=>c.id.startsWith('learn:'))[this.page*4+i];if(c&&!c.disabled)this.command(c.id);}
  private cycleBag():void{const units=androidMatch?.nearby('owned',Infinity).filter(t=>!t.building)??[],id=this.driver?.selection()?.id,next=units[(units.findIndex(t=>t.id===id)+1)%units.length];if(next)this.driver?.selectSingle(next.id);}
  private pickup(i=0):void{const p=androidMatch?.nearby('items',950)[i];if(p)androidMatch?.smart(p.x,p.y);else this.showInfo('附近没有可拾取的物品');}
  private nearbyNpc():void{const p=androidMatch?.nearby('neutral',950)[0];if(p)this.driver?.selectSingle(p.id);else this.showInfo('附近没有可交互单位');}
  private showInfo(text:string):void{this.info.textContent=text;this.info.hidden=false;window.setTimeout(()=>this.info.hidden=true,3500);}
  private refreshLoot():void{if(!this.rpg)return;const items=androidMatch?.nearby('items',950)??[];this.nodes.get('lootDrawerRect')!.hidden=!this.lootOpen;this.nodes.get('lootPetBtn')!.hidden=!this.lootOpen;for(let i=0;i<6;i++){const el=this.nodes.get('lootRowRects'+i)!;el.hidden=!this.lootOpen||!items[i];if(items[i])el.textContent=plain(items[i].name);}}
  private paint(id:string,c:CommandButton|undefined,label:string):void{const b=this.nodes.get(id);if(!b)return;const icon=c?.disabled?c.disabledIcon:c?.icon,bg=icon?`url("${icon}")`:'';if(b.style.backgroundImage!==bg)b.style.backgroundImage=bg;b.textContent=c?.cooldownLeft?String(Math.ceil(c.cooldownLeft)):icon?'':label;b.ariaLabel=c?plain(c.name):label;b.classList.toggle('unavailable',!!c?.disabled);b.style.setProperty('--cooldown',String((c?.cooldownFrac??0)*360)+'deg');}
  update(live:boolean):void{
    if(this.kind!==this.state().scheme)this.layout();const enabled=live&&this.active();this.root.hidden=!enabled;document.body.classList.toggle('kxxy-active',enabled);if(!enabled){this.restoreMinimap();return;}this.mountMinimap();
    if(!this.stick&&performance.now()>this.followUntil)this.driver?.followSelection(false);const selection=this.driver?.selection(),r=this.driver?.resources(),card=this.commands();document.body.classList.toggle('kxxy-building',!!selection?.isBuilding);
    const count=this.rpg?4:7;this.page=Math.min(this.page,Math.max(0,Math.ceil(card.length/count)-1));
    for(let i=0;i<count;i++){const id=this.rpg?'skillCircles'+i:i<5?'SKILL'+(i+1):'EXTRA'+(i-4),c=card[this.page*count+i];this.paint(id,c,'');if(!this.rpg)this.nodes.get(id)!.hidden=!c;else{const m=this.state().rpgLayout.modules['skill'+(i+1)];this.nodes.get('learnCircles'+i)!.hidden=!m?.v||!selection?.skillPoints;this.nodes.get('autoCastCircles'+i)!.hidden=!m?.v||!c?.altId;}}
    const items=this.driver?.inventory()??[];for(let i=0;i<6;i++){const b=this.nodes.get(this.rpg?'itemSlotRects'+i:'ITEM'+i)!,it=items[i],bg=it?.icon?`url("${it.icon}")`:'';if(b.style.backgroundImage!==bg)b.style.backgroundImage=bg;b.textContent=it?.cooldownLeft?String(Math.ceil(it.cooldownLeft)):it?.charges?String(it.charges):'';b.ariaLabel=it?plain(it.name):'空物品栏 '+(i+1);}
    if(this.rpg){
      this.nodes.get('skillPageCircle')!.textContent=`${this.page+1}/${Math.max(1,Math.ceil(card.length/4))}页`;
      if(r){this.nodes.get('goldPill')!.textContent='金 '+Math.floor(r.gold);this.nodes.get('lumberPill')!.textContent='木 '+Math.floor(r.lumber);this.nodes.get('foodPill')!.textContent=`人 ${r.foodUsed}/${r.foodMax}`;}
      this.nodes.get('statsBarRect')!.textContent=selection?[`${plain(selection.properName||selection.name)}${selection.isHero?' · '+selection.level+'级':''}`,`生命 ${Math.ceil(selection.hp)}/${selection.maxHp}　魔法 ${Math.floor(selection.mana)}/${selection.maxMana}`,`攻击 ${selection.damageMin}–${selection.damageMax}　护甲 ${selection.armorTotal.toFixed(1)}`,selection.isHero?`力量 ${selection.strength}　敏捷 ${selection.agility}　智力 ${selection.intelligence}`:''].join(NL):'';
      const hero=this.driver?.heroBar()[0],portrait=this.nodes.get('heroPortraitRect')!;if(hero){const url=this.driver?.blpUrl(hero.icon);portrait.style.backgroundImage=url?`url("${url}")`:'';}
      const npc=androidMatch?.nearby('neutral',950)[0],button=this.nodes.get('npcInteractBtn')!;button.hidden=!npc||!this.state().rpgLayout.modules.npc?.v;if(npc)button.textContent=plain(npc.name);this.refreshLoot();
    }else{
      if(r)this.nodes.get('GOLD')!.textContent='金 '+Math.floor(r.gold);if(selection){this.nodes.get('BARS')!.textContent=`生命 ${Math.ceil(selection.hp)}/${selection.maxHp}`+NL+`魔法 ${Math.floor(selection.mana)}/${selection.maxMana}`;this.nodes.get('LEVEL')!.textContent=String(selection.level||1);}
      const t=this.driver?.matchSeconds()??0;this.nodes.get('TOPBAR')!.textContent=`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;for(let i=0;i<3;i++){const b=this.nodes.get('QUICK'+(i+1))!,it=items[i];b.hidden=!it;b.style.backgroundImage=it?`url("${it.icon}")`:'';b.textContent=it?.cooldownLeft?String(Math.ceil(it.cooldownLeft)):'';}
    }
  }
  private mountMinimap():void{if(this.minimap||!this.active())return;const el=document.querySelector<HTMLElement>('.hud-minimap');if(!el?.parentNode)return;this.minimap={el,parent:el.parentNode,next:el.nextSibling,style:el.style.cssText};this.root.prepend(el);el.classList.add('kxxy-minimap');this.place(el,this.rpg?'minimapRect':'MINIMAP');if(this.rpg)this.module(el,'minimap');}
  private restoreMinimap():void{if(!this.minimap)return;const {el,parent,next,style}=this.minimap;if(next?.parentNode===parent)parent.insertBefore(el,next);else parent.appendChild(el);el.style.cssText=style;el.classList.remove('kxxy-minimap');el.hidden=false;this.minimap=null;}
  release():void{this.stopStick();this.action=null;this.info.hidden=true;this.driver?.followSelection(false);this.followUntil=0;this.root.querySelectorAll('.pressed').forEach(e=>e.classList.remove('pressed'));const cancel=this.nodes.get(this.rpg?'cancelCircle':'CANCEL');if(cancel)cancel.hidden=true;}
}
