// Ported from KXXY 07a8f7c9 MeleeUIRpg.ensureLayout and RpgHudLayout.skillGeometry.
// AGPL-3.0; see android/CONTROLS-SOURCE.md. All geometry and module offsets retained.
import type { ControlsState } from './state';
export interface Box { x: number; y: number; w: number; h: number; cx: number; cy: number; r: number }
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b,x));
export function rpgLayout(w: number, h: number, state: ControlsState): Record<string, Box> {
 const s = Math.min(w,h), rects: Record<string, Box> = {};
 const module = (id: string) => { const m=state.rpgLayout.modules[id]; return {dx:m?.dx??0,dy:m?.dy??0,scale:m?.s??1,alpha:m?.a??1,visible:m?.v??true}; };
 const set = (id: string,x: number,y: number,a: number,b?: number) => { rects[id] = b===undefined ? {x:x-a,y:y-a,w:a*2,h:a*2,cx:x,cy:y,r:a} : {x,y,w:a,h:b,cx:x+a/2,cy:y+b/2,r:0}; };
 const skill = (i: number) => { const m=module('skill'+(i+1)), u=s*m.scale, angle=[186,154,122,88][i]*Math.PI/180, r=u*(i===3?.065:.058), margin=r*1.15; return [clamp(w-u*.195+Math.cos(angle)*u*.302+m.dx*w,margin,Math.max(margin,w-margin)),clamp(u*.182+Math.sin(angle)*u*.302+m.dy*h,margin,Math.max(margin,h-margin)),r]; };
// ① Top-left minimap.
		const mMini = module('minimap');
		const mmW = Math.min(w * 0.155, s * 0.32) * mMini.scale;
		const mmH = (s * 0.315) * mMini.scale;
		const mmX = clamp((w * 0.014) + (mMini.dx * w), 0, Math.max(0, w - mmW));
		const mmY = clamp((h - (h * 0.022) - mmH) + (mMini.dy * h), 0, Math.max(0, h - mmH));
		set('minimapRect', mmX, mmY, mmW, mmH);
		set('pingBtn', (mmX + mmW) - (s * 0.068 * mMini.scale), mmY + (s * 0.008), s * 0.060 * mMini.scale,
				s * 0.036 * mMini.scale);

		// ②③ Hero & Warehouse & Transfer / Follow.
		const mUnits = module('units');
		const uSc = mUnits.scale;
		const portW = s * 0.102 * uSc;
		const portH = s * 0.114 * uSc;
		const portX = (w * 0.014) + (mUnits.dx * w);
		const portY = (h - (h * 0.022) - (s * 0.315) - (s * 0.016) - portH) + (mUnits.dy * h);
		set('heroPortraitRect', portX, portY, portW, portH);
		set('warehousePortraitRect', portX + portW + (s * 0.010 * uSc), portY, portW, portH);
		const sideBtnX = rects.warehousePortraitRect.x + portW + (s * 0.010 * uSc);
		const sideBtnW = s * 0.098 * uSc;
		const sideBtnH = (portH - (s * 0.010 * uSc)) * 0.5;
		set('transferBtn', sideBtnX, portY + sideBtnH + (s * 0.010 * uSc), sideBtnW, sideBtnH);
		set('cameraLockBtn', sideBtnX, portY, sideBtnW, sideBtnH);

		// ⑩ Separate Top Pills — A: Quests / Allies / Chat / Zoom.
		const mTopAct = module('topActions');
		const taSc = mTopAct.scale;
		const pillH = s * 0.068 * taSc;
		const taX = (w * 0.178) + (mTopAct.dx * w);
		const taY = (h - (h * 0.022) - pillH) + (mTopAct.dy * h);
		const pGap = s * 0.009 * taSc;
		set('questBtn', taX, taY, s * 0.088 * taSc, pillH);
		set('alliesBtn', rects.questBtn.x + rects.questBtn.w + pGap, taY, s * 0.082 * taSc, pillH);
		set('chatBtn', rects.alliesBtn.x + rects.alliesBtn.w + pGap, taY, s * 0.082 * taSc, pillH);
		set('zoomBtn', rects.chatBtn.x + rects.chatBtn.w + pGap, taY, s * 0.108 * taSc, pillH);

		// ⑧ Separate Top Pills — C: Multiboard toggle + Menu. Computed before the resource pills, because those now sit
		// against this block instead of floating in the middle of the screen.
		const mTopMenu = module('topMenu');
		const tmSc = mTopMenu.scale;
		const tmH = s * 0.068 * tmSc;
		const menuW = s * 0.118 * tmSc;
		const mbW = s * 0.098 * tmSc;
		const tmRight = (w - (w * 0.014)) + (mTopMenu.dx * w);
		const tmY = (h - (h * 0.022) - tmH) + (mTopMenu.dy * h);
		set('menuBtn', tmRight - menuW, tmY, menuW, tmH);
		set('multiboardBtn', rects.menuBtn.x - (s * 0.009 * tmSc) - mbW, tmY, mbW, tmH);

		// ⑩ Separate Top Pills — B: Gold / Lumber / Food. Anchored to the right block so the whole top bar reads as a
		// left group and a right group with the middle of the screen left alone, which is what it was always for.
		const mTopRes = module('topResources');
		const trSc = mTopRes.scale;
		const resH = s * 0.068 * trSc;
		const rGap = s * 0.008 * trSc;
		const goldW = s * 0.132 * trSc;
		const lumberW = s * 0.106 * trSc;
		const foodW = s * 0.112 * trSc;
		const resBlockW = goldW + lumberW + foodW + (rGap * 2);
		const resX = ((w - (w * 0.014)) - (menuW + (s * 0.009 * tmSc) + mbW) - (s * 0.016) - resBlockW)
				+ (mTopRes.dx * w);
		const resY = (h - (h * 0.022) - resH) + (mTopRes.dy * h);
		set('goldPill', resX, resY, goldW, resH);
		set('lumberPill', rects.goldPill.x + goldW + rGap, resY, lumberW, resH);
		set('foodPill', rects.lumberPill.x + lumberW + rGap, resY, foodW, resH);

		// ⑨ Collapsible right-side 2x3 inventory + Backpack Switch. The slots are a touch smaller and the panel a touch
		// higher than they were, so the bag switch clears the top of Skill 4 instead of touching it.
		const mInv = module('inventory');
		const iSc = mInv.scale;
		const collapsed = state.rpgInventoryCollapsed;
		const slotSize = s * 0.068 * iSc;
		const slotGap = s * 0.008 * iSc;
		const invPad = s * 0.010 * iSc;
		const invHeaderH = s * 0.044 * iSc;
		const invW = (slotSize * 2) + slotGap + (invPad * 2);
		const invH = collapsed ? invHeaderH : (invHeaderH + (slotSize * 3) + (slotGap * 2) + (invPad * 1.6));
		const invX = (w - (w * 0.014) - invW) + (mInv.dx * w);
		const invTop = (h - (h * 0.022) - (s * 0.070)) + (mInv.dy * h);
		const invY = invTop - invH;
		set('inventoryPanelRect', invX, invY, invW, invH);
		set('inventoryHeaderRect', invX, invTop - invHeaderH, invW, invHeaderH);
		for (let i = 0; i < 6; i++) {
			const row = Math.floor(i / 2);
			const col = i % 2;
			const sx = invX + invPad + (col * (slotSize + slotGap));
			const sy = (invTop - invHeaderH - (invPad * 0.6)) - ((row + 1) * slotSize) - (row * slotGap);
			set('itemSlotRects'+i, sx, sy, slotSize, slotSize);
		}
		const bagBtnH = s * 0.052 * iSc;
		set('bagSwitchBtn', invX, invY - (s * 0.010 * iSc) - bagBtnH, invW, bagBtnH);

		// ⑦ MOBA-grade Combat Cluster (Attack orb C-position + 136px-equivalent golden fan + satellite S/H + 1/2页).
		const mCombat = module('combat');
		const cSc = mCombat.scale;
		const atkR = s * 0.098 * cSc;
		const atkCx = (w - (s * 0.195 * cSc)) + (mCombat.dx * w);
		const atkCy = (s * 0.182 * cSc) + (mCombat.dy * h);
		set('attackCircle', atkCx, atkCy, atkR);

		for (let i = 0; i < 4; i++) {
			const skillGeometry = skill(i);
			const cx = skillGeometry[0];
			const cy = skillGeometry[1];
			const r = skillGeometry[2];
			set('skillCircles'+i, cx, cy, r);
			set('learnCircles'+i, cx + (r * 0.72), cy + (r * 0.72), r * 0.40);
			set('autoCastCircles'+i, cx + (r * 0.72), cy - (r * 0.72), r * 0.40);
		}
		// MOBA's creep and structure/portal buttons stay beside Attack.
		const microR = s * 0.042 * cSc;
		set('minionCircle', atkCx - (s * 0.132 * cSc), atkCy - (s * 0.095 * cSc), microR);
		set('gateCircle', atkCx + (s * 0.115 * cSc), atkCy + (s * 0.138 * cSc), microR);

		// The second ring. Stop, Hold, Pickup and the loot list used to hang half way up the screen, a thumb's reach
		// from nothing; they now sit on an outer arc around the Attack orb at the same angles as the skills, so the
		// whole cluster is one fan the right thumb can sweep without leaving the corner.
		const outerR = s * 0.44 * cSc;
		const mStop = module('stop');
		set('stopCircle', atkCx + (Math.cos((154 * Math.PI / 180)) * outerR) + (mStop.dx * w),
				atkCy + (Math.sin((154 * Math.PI / 180)) * outerR) + (mStop.dy * h), s * 0.042 * mStop.scale);
		const mHold = module('hold');
		set('holdCircle', atkCx + (Math.cos((122 * Math.PI / 180)) * outerR) + (mHold.dx * w),
				atkCy + (Math.sin((122 * Math.PI / 180)) * outerR) + (mHold.dy * h), s * 0.042 * mHold.scale);
		// Page navigation moves out to the top of the outer arc, clear of the Stop button it used to sit on.
		set('skillPageCircle', atkCx + (Math.cos((100 * Math.PI / 180)) * outerR),
				atkCy + (Math.sin((100 * Math.PI / 180)) * outerR), s * 0.045 * cSc);
		set('cancelCircle', atkCx - (s * 0.44 * cSc), atkCy + (s * 0.42 * cSc), s * 0.056 * cSc);

		// Item Pickup button and its loot list ride the bottom of the outer arc.
		const mPick = module('pickup');
		const pSc = mPick.scale;
		const pickR = s * 0.054 * pSc;
		const pickCx = atkCx + (Math.cos((186 * Math.PI / 180)) * outerR) + (mPick.dx * w);
		const pickCy = atkCy + (Math.sin((186 * Math.PI / 180)) * outerR) + (mPick.dy * h);
		set('pickupBtn', pickCx, pickCy, pickR);
		set('lootListBtn', pickCx - (s * 0.052 * pSc), Math.max(s * 0.012, pickCy - pickR - (s * 0.044 * pSc)),
				s * 0.104 * pSc, s * 0.036 * pSc);
		const drawerW = s * 0.34;
		const drawerH = s * 0.36;
		set('lootDrawerRect', Math.max(s * 0.04, pickCx - pickR - (s * 0.016) - drawerW),
				clamp(pickCy - (drawerH * 0.45), s * 0.12, h - drawerH - (s * 0.12)), drawerW, drawerH);
		set('lootPetBtn', (rects.lootDrawerRect.x + drawerW) - (s * 0.122),
				(rects.lootDrawerRect.y + drawerH) - (s * 0.048), s * 0.112, s * 0.038);
		const rowH = (drawerH - (s * 0.066)) / 6;
		for (let i = 0; i < 6; i++) {
			set('lootRowRects'+i, rects.lootDrawerRect.x + (s * 0.012),
					(rects.lootDrawerRect.y + drawerH) - (s * 0.060) - ((i + 1) * rowH),
					drawerW - (s * 0.024), rowH - (s * 0.006));
		}

		// Contextual NPC / Shop / Waygate interact button. Its default sits at mid screen, which on a 4:3 display is
		// exactly where the outer ring of the combat cluster lands, so it slides left of whichever satellite it meets.
		const mNpc = module('npc');
		const nSc = mNpc.scale;
		const npcW = s * 0.21 * nSc;
		const npcH = s * 0.064 * nSc;
		const npcY = (h * 0.545) + (mNpc.dy * h);
		let npcRight = (w * 0.605) + (mNpc.dx * w) + npcW;
		for (const sat of [rects.stopCircle, rects.holdCircle, rects.cancelCircle]) {
			if (((sat.cy + sat.r) > npcY) && ((sat.cy - sat.r) < (npcY + npcH))) {
				npcRight = Math.min(npcRight, (sat.cx - sat.r) - (s * 0.012));
			}
		}
		const npcX = Math.max(s * 0.02, npcRight - npcW);
		set('npcInteractBtn', npcX, npcY, npcW, npcH);

		// ④ Bottom-left movement joystick (base 2.63 default, scales with both rpgJoystickScale & layout scale).
		const mJoy = module('joystick');
		const joyRadius = s * (0.050 * state.rpgJoystickScale) * mJoy.scale;
		const joyCx = Math.max(joyRadius + (s * 0.038), (w * 0.112) + (mJoy.dx * w));
		const joyCy = Math.max(joyRadius + (s * 0.045), (h * 0.225) + (mJoy.dy * h));
		set('joystickCircle', joyCx, joyCy, joyRadius);

		// ⑤ Classic War3 bottom-center info panel (Portrait + below HP/MP | Hero Name + XP + Attack/Armor + Str/Agi/Int).
		const mStats = module('classicStats');
		const sSc = mStats.scale;
		// The panel is information, not a control, so it gives way to the joystick on its left and to the pickup
		// button on its right rather than letting either of them overlap it. Every label inside is width fitted, so a
		// narrower panel stays readable instead of spilling its text into the neighbouring column.
		const statsX = Math.max((w * 0.375) - (Math.min(w * 0.30, s * 0.66) * sSc * 0.5) + (mStats.dx * w),
				(joyCx + joyRadius) + (s * 0.012));
		const statsY = (s * 0.018) + (mStats.dy * h);
		const statsRoom = (pickCx - pickR) - (s * 0.014) - statsX;
		const statsW = Math.max(s * 0.18, Math.min(Math.min(w * 0.30, s * 0.66) * sSc, statsRoom));
		const statsH = (s * 0.185) * sSc;
		set('statsBarRect', statsX, statsY, statsW, statsH);


 for (const c of state.rpgLayout.commands) { const bw=s*.095*c.s,bh=s*.068*c.s;set('command:'+c.id,c.x*w-bw/2,c.y*h-bh/2,bw,bh); }
 return rects;
}
