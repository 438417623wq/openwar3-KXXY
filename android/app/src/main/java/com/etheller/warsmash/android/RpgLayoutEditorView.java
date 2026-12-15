package com.etheller.warsmash.android;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import android.app.AlertDialog;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import com.etheller.warsmash.input.touch.RpgHealthBarPalette;
import com.etheller.warsmash.input.touch.RpgHudLayout;
import com.etheller.warsmash.input.touch.RtsOverlayState;

/**
 * Full-screen interactive workbench for {@link com.etheller.warsmash.input.touch.ControlScheme#RPG}: lets the player
 * drag, scale, fade, hide/show every RPG HUD module, and add, edit, drag or delete custom text command buttons
 * ({@code hg}, {@code qb}, {@code ESC}, {@code -suiji}, etc.) live over the running game.
 */
final class RpgLayoutEditorView extends FrameLayout {

	interface Callback {
		void onLayoutChanged(RpgHudLayout layout);

		void onEditorClosed(RpgHudLayout layout);
	}

	private static final int CARD_BG = 0xEE141C1F;
	private static final int ACCENT = 0xFF2FD8CB;
	private static final int GOLD = 0xFFF5B841;
	private static final int TEXT = 0xFFE8F1F2;
	private static final int TEXT_DIM = 0xFF93A8AD;
	private static final int DANGER = 0xFFE55353;

	private final float density;
	private final Callback callback;
	private RpgHudLayout layout;

	private final EditorCanvas canvasView;
	private final HorizontalScrollView toolbarScroll;
	private final LinearLayout toolbar;
	private final TextView dockToggleBtn;
	private final TextView expandToolbarPill;
	private boolean toolbarAtTop;
	private final LinearLayout propCard;
	private final TextView propTitle;
	private final SeekBar scaleSeek;
	private final TextView scaleVal;
	private final SeekBar widthSeek;
	private final TextView widthVal;
	private final SeekBar heightSeek;
	private final TextView heightVal;
	private final LinearLayout targetSizeRows;
	private final SeekBar alphaSeek;
	private final TextView alphaVal;
	private final CheckBox visibleCheck;
	private final LinearLayout cmdActionRow;
	private final TextView editCmdBtn;
	private final LinearLayout shopActionRow;
	private final TextView shopPositionHint;
	private boolean bindingProps;
	private boolean snapToGrid;

	private String selectedModuleId;
	private String selectedCommandId;

	private final boolean lolMode;

	private String moduleLabel(final String id) {
		if (this.lolMode) {
			for (int i = 0; i < RpgHudLayout.CUSTOM_ACTIVE_SLOTS; i++) {
				if (RpgHudLayout.lolSkillModuleId(i).equals(id)) return "技能 " + "QWERGCFD".charAt(i);
			}
			if (RpgHudLayout.MOD_COMBAT.equals(id)) return "普攻与索敌按钮";
		}
		return this.lolMode && RpgHudLayout.MOD_CLASSIC_STATS.equals(id) ? "翡翠金纹 · 英雄状态栏"
				: RpgHudLayout.moduleDisplayName(id);
	}

	private RpgHudLayout defaultEditorLayout() {
		return this.lolMode ? RpgHudLayout.lolDefaultLayout() : RpgHudLayout.defaultLayout();
	}

	RpgLayoutEditorView(final Context context, final RpgHudLayout initial, final Callback callback) {
		this(context, initial, false, callback);
	}

	RpgLayoutEditorView(final Context context, final RpgHudLayout initial, final boolean lolMode, final Callback callback) {
		super(context);
		this.lolMode = lolMode;
		this.density = context.getResources().getDisplayMetrics().density;
		this.layout = (initial == null) ? defaultEditorLayout() : initial;
		this.callback = callback;

		setClickable(true);
		setFocusable(true);

		this.canvasView = new EditorCanvas(context);
		addView(this.canvasView, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

		// Dockable & collapsible floating toolbar (defaults to BOTTOM so TOP-CENTER is 100% free for placing buttons!).
		this.toolbar = new LinearLayout(context);
		this.toolbar.setOrientation(LinearLayout.HORIZONTAL);
		this.toolbar.setGravity(Gravity.CENTER_VERTICAL);
		this.toolbar.setPadding(px(10), px(5), px(10), px(5));
		this.toolbar.setBackground(pillBg(CARD_BG, ACCENT, 24));

		this.dockToggleBtn = toolbarChip("⇅移顶", 0x33FFFFFF, TEXT, v -> toggleToolbarDock());
		this.toolbar.addView(this.dockToggleBtn);
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("拾取布局", GOLD, 0xFF10181C, v -> new AlertDialog.Builder(getContext())
				.setTitle("拾取布局")
				.setItems(new String[] { "拾取按钮与入口", "附近掉落面板" },
						(dialog, which) -> selectModule(which == 0 ? RpgHudLayout.MOD_PICKUP : RpgHudLayout.MOD_LOOT_DRAWER))
				.show()));
		if (this.lolMode) {
			this.toolbar.addView(spacer(px(5)));
			this.toolbar.addView(toolbarChip("八键", ACCENT, 0xFF071A1C, v -> new AlertDialog.Builder(getContext())
					.setTitle("每个技能可单独调整")
					.setItems(new String[] { "技能 Q", "技能 W", "技能 E", "技能 R", "技能 G", "技能 C", "技能 F", "技能 D", "G / C / F / D 整排调整" },
							(dialog, which) -> { if (which < 8) selectModule(RpgHudLayout.lolSkillModuleId(which)); else editUtilityRow(); })
					.show()));
		}
		final CheckBox snap = new CheckBox(context);
		snap.setText("吸附网格");
		snap.setTextSize(12);
		snap.setTextColor(TEXT);
		snap.setOnCheckedChangeListener((button, checked) -> this.snapToGrid = checked);
		this.toolbar.addView(snap);
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("+指令钮", GOLD, 0xFF10181C, v -> addCustomCommandButton()));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("+键盘钮", ACCENT, 0xFF071A1C, v -> addCustomKeyButton()));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("⚙预设", 0xFF9B7BFF, Color.WHITE, v -> openPresetsDialog()));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("商店", GOLD, 0xFF10181C, v -> new AlertDialog.Builder(getContext())
				.setTitle("商店布局")
				.setItems(new String[] { "商店／NPC 交互按钮", "商店面板" },
						(dialog, which) -> selectModule(which == 0 ? RpgHudLayout.MOD_NPC : RpgHudLayout.MOD_SHOP))
				.show()));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("学习条", ACCENT, 0xFF071A1C, v -> editLearningSettings()));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("重置", 0x33FFFFFF, TEXT, v -> {
			this.layout = defaultEditorLayout();
			clearSelection();
			applyLive();
		}));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("收起", 0x28FFFFFF, TEXT_DIM, v -> setToolbarCollapsed(true)));
		this.toolbar.addView(spacer(px(5)));
		this.toolbar.addView(toolbarChip("完成", 0xFF34D399, 0xFF071A1C, v -> finishEditor()));

		this.toolbarScroll = new HorizontalScrollView(context);
		this.toolbarScroll.setHorizontalScrollBarEnabled(false);
		this.toolbarScroll.addView(this.toolbar);

		final LayoutParams tbLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
		tbLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
		tbLp.bottomMargin = px(10);
		addView(this.toolbarScroll, tbLp);

		// Tiny corner pill when toolbar is collapsed for completely unobstructed dragging.
		this.expandToolbarPill = toolbarChip("✎ 展开编辑栏", GOLD, 0xFF10181C, v -> setToolbarCollapsed(false));
		this.expandToolbarPill.setVisibility(GONE);
		final LayoutParams expLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
		expLp.gravity = Gravity.TOP | Gravity.END;
		expLp.topMargin = px(10);
		expLp.rightMargin = px(10);
		addView(this.expandToolbarPill, expLp);

		// Floating property card for selected module or custom command button.
		this.propCard = new LinearLayout(context);
		this.propCard.setOrientation(LinearLayout.VERTICAL);
		this.propCard.setPadding(px(14), px(10), px(14), px(10));
		this.propCard.setBackground(pillBg(CARD_BG, ACCENT, 16));
		this.propCard.setVisibility(GONE);

		final LinearLayout head = new LinearLayout(context);
		head.setOrientation(LinearLayout.HORIZONTAL);
		head.setGravity(Gravity.CENTER_VERTICAL);
		this.propTitle = label("未选择", ACCENT, 13, true);
		head.addView(this.propTitle, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final TextView closeProp = label("收起", TEXT_DIM, 12, false);
		closeProp.setPadding(px(8), px(2), px(2), px(2));
		closeProp.setOnClickListener(v -> clearSelection());
		head.addView(closeProp);
		this.propCard.addView(head);

		// Scale slider (0.65 - 1.45 -> 0..80).
		this.scaleVal = label("1.00×", TEXT, 12, false);
		this.scaleSeek = new SeekBar(context);
		this.scaleSeek.setMax(80);
		this.propCard.addView(sliderRow("缩放", this.scaleSeek, this.scaleVal));
		this.targetSizeRows = new LinearLayout(context);
		this.targetSizeRows.setOrientation(LinearLayout.VERTICAL);
		this.widthVal = label("100%", TEXT, 12, false);
		this.widthSeek = new SeekBar(context);
		this.widthSeek.setMax(150);
		this.targetSizeRows.addView(sliderRow("宽度", this.widthSeek, this.widthVal));
		this.heightVal = label("100%", TEXT, 12, false);
		this.heightSeek = new SeekBar(context);
		this.heightSeek.setMax(150);
		this.targetSizeRows.addView(sliderRow("高度", this.heightSeek, this.heightVal));
		final TextView targetColorBtn = toolbarChip("🎨 自定义血条颜色", GOLD, 0xFF10181C, v ->
				new RpgHealthBarEditor(getContext(), RtsOverlayState.get(), RpgHealthBarPalette.TARGET_PANEL, () -> {
					this.canvasView.invalidate();
					this.callback.onLayoutChanged(this.layout);
				}).show());
		final LinearLayout.LayoutParams colorLp = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		colorLp.topMargin = px(6);
		this.targetSizeRows.addView(targetColorBtn, colorLp);
		this.targetSizeRows.setVisibility(GONE);
		this.propCard.addView(this.targetSizeRows);

		// Alpha slider (0.25 - 1.00 -> 0..75).
		this.alphaVal = label("100%", TEXT, 12, false);
		this.alphaSeek = new SeekBar(context);
		this.alphaSeek.setMax(75);
		this.propCard.addView(sliderRow("透明", this.alphaSeek, this.alphaVal));

		// Visible checkbox.
		this.visibleCheck = new CheckBox(context);
		this.visibleCheck.setText("实战中显示此板块");
		this.visibleCheck.setTextColor(TEXT);
		this.visibleCheck.setTextSize(12);
		this.propCard.addView(this.visibleCheck);
		final LinearLayout fineRow = new LinearLayout(context);
		fineRow.setGravity(Gravity.CENTER_VERTICAL);
		fineRow.addView(label("微调", TEXT_DIM, 12, false));
		fineRow.addView(toolbarChip("←", 0x22FFFFFF, TEXT, v -> nudgeSelection(-1, 0)));
		fineRow.addView(toolbarChip("↑", 0x22FFFFFF, TEXT, v -> nudgeSelection(0, 1)));
		fineRow.addView(toolbarChip("↓", 0x22FFFFFF, TEXT, v -> nudgeSelection(0, -1)));
		fineRow.addView(toolbarChip("→", 0x22FFFFFF, TEXT, v -> nudgeSelection(1, 0)));
		fineRow.addView(toolbarChip("复位", 0x22FFFFFF, GOLD, v -> {
			if (this.selectedModuleId != null) {
				this.layout = this.layout.withModule(this.selectedModuleId, defaultEditorLayout().module(this.selectedModuleId));
				applyLive();
				selectModule(this.selectedModuleId);
			}
		}));
		this.propCard.addView(fineRow);

		this.shopActionRow = new LinearLayout(context);
		this.shopActionRow.addView(toolbarChip("设置坐标", GOLD, 0xFF10181C, v -> editShopPosition()));
		this.shopActionRow.addView(spacer(px(6)));
		this.shopActionRow.addView(toolbarChip("恢复此项", 0x33FFFFFF, TEXT, v -> {
			if (isShopSelection()) {
				this.layout = this.layout.withModule(this.selectedModuleId, RpgHudLayout.ModuleConfig.defaults());
				applyLive();
				selectModule(this.selectedModuleId);
			}
		}));
		this.shopActionRow.setVisibility(GONE);
		this.propCard.addView(this.shopActionRow);
		this.shopPositionHint = label("", TEXT_DIM, 11, false);
		this.shopPositionHint.setVisibility(GONE);
		this.propCard.addView(this.shopPositionHint);

		// Command-specific edit/delete buttons.
		this.cmdActionRow = new LinearLayout(context);
		this.cmdActionRow.setOrientation(LinearLayout.HORIZONTAL);
		this.cmdActionRow.setPadding(0, px(6), 0, 0);
		this.editCmdBtn = toolbarChip("编辑名称与指令", GOLD, 0xFF10181C, v -> openEditCommandDialog());
		final TextView delCmdBtn = toolbarChip("删除此按钮", DANGER, Color.WHITE, v -> deleteSelectedCommand());
		this.cmdActionRow.addView(this.editCmdBtn,
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		this.cmdActionRow.addView(spacer(px(8)));
		this.cmdActionRow.addView(delCmdBtn);
		this.cmdActionRow.setVisibility(GONE);
		this.propCard.addView(this.cmdActionRow);

		final LayoutParams propLp = new LayoutParams(px(300), LayoutParams.WRAP_CONTENT);
		propLp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
		propLp.topMargin = px(12);
		addView(this.propCard, propLp);

		wirePropertyListeners();
	}

	private void wirePropertyListeners() {
		this.scaleSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
			@Override
			public void onProgressChanged(final SeekBar seekBar, final int progress, final boolean fromUser) {
				final float scale = RpgHudLayout.MIN_SCALE + (progress * 0.01f);
				RpgLayoutEditorView.this.scaleVal.setText(String.format(Locale.ROOT, "%.2f×", scale));
				if (fromUser && !RpgLayoutEditorView.this.bindingProps) {
					updateSelectedVisual(scale, null, null);
				}
			}

			@Override
			public void onStartTrackingTouch(final SeekBar seekBar) {
			}

			@Override
			public void onStopTrackingTouch(final SeekBar seekBar) {
			}
		});
		this.widthSeek.setOnSeekBarChangeListener(dimensionListener(true));
		this.heightSeek.setOnSeekBarChangeListener(dimensionListener(false));
		this.alphaSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
			@Override
			public void onProgressChanged(final SeekBar seekBar, final int progress, final boolean fromUser) {
				final float alpha = RpgHudLayout.MIN_ALPHA + (progress * 0.01f);
				RpgLayoutEditorView.this.alphaVal.setText(Math.round(alpha * 100f) + "%");
				if (fromUser && !RpgLayoutEditorView.this.bindingProps) {
					updateSelectedVisual(null, alpha, null);
				}
			}

			@Override
			public void onStartTrackingTouch(final SeekBar seekBar) {
			}

			@Override
			public void onStopTrackingTouch(final SeekBar seekBar) {
			}
		});
		this.visibleCheck.setOnCheckedChangeListener((buttonView, isChecked) -> {
			if (!this.bindingProps) {
				updateSelectedVisual(null, null, isChecked);
			}
		});
	}

	private SeekBar.OnSeekBarChangeListener dimensionListener(final boolean width) {
		return new SeekBar.OnSeekBarChangeListener() {
			@Override public void onProgressChanged(final SeekBar seekBar, final int progress, final boolean fromUser) {
				final float factor = RpgHudLayout.MIN_DIMENSION_SCALE + (progress * 0.01f);
				(width ? RpgLayoutEditorView.this.widthVal : RpgLayoutEditorView.this.heightVal)
						.setText(Math.round(factor * 100f) + "%");
				if (fromUser && !RpgLayoutEditorView.this.bindingProps
						&& RpgHudLayout.MOD_TARGET_LOCK.equals(RpgLayoutEditorView.this.selectedModuleId)) {
					final RpgHudLayout.ModuleConfig cur = RpgLayoutEditorView.this.layout.module(RpgHudLayout.MOD_TARGET_LOCK);
					final RpgHudLayout.ModuleConfig next = new RpgHudLayout.ModuleConfig(cur.dx, cur.dy, cur.scale,
							cur.alpha, cur.visible, width ? factor : cur.widthScale, width ? cur.heightScale : factor);
					RpgLayoutEditorView.this.layout = RpgLayoutEditorView.this.layout.withModule(
							RpgHudLayout.MOD_TARGET_LOCK, next);
					RpgLayoutEditorView.this.applyLive();
				}
			}
			@Override public void onStartTrackingTouch(final SeekBar seekBar) { }
			@Override public void onStopTrackingTouch(final SeekBar seekBar) { }
		};
	}

	private void updateSelectedVisual(final Float newScale, final Float newAlpha, final Boolean newVisible) {
		if (this.selectedModuleId != null) {
			final RpgHudLayout.ModuleConfig cur = this.layout.module(this.selectedModuleId);
			final RpgHudLayout.ModuleConfig next = new RpgHudLayout.ModuleConfig(cur.dx, cur.dy,
					newScale == null ? cur.scale : newScale,
					newAlpha == null ? cur.alpha : newAlpha,
					newVisible == null ? cur.visible : newVisible, cur.widthScale, cur.heightScale);
			this.layout = this.layout.withModule(this.selectedModuleId, next);
			applyLive();
		}
		else if (this.selectedCommandId != null) {
			final List<RpgHudLayout.CommandButton> updated = new ArrayList<>(this.layout.commands().size());
			for (final RpgHudLayout.CommandButton c : this.layout.commands()) {
				if (c.id.equals(this.selectedCommandId)) {
					updated.add(new RpgHudLayout.CommandButton(c.id, c.label, c.command, c.xFrac, c.yFrac,
							newScale == null ? c.scale : newScale,
							newAlpha == null ? c.alpha : newAlpha,
							newVisible == null ? c.visible : newVisible));
				}
				else {
					updated.add(c);
				}
			}
			this.layout = this.layout.withCommands(updated);
			applyLive();
		}
	}

	private void nudgeSelection(final int dx, final int dy) {
		if (this.selectedModuleId == null) return;
		final RpgHudLayout.ModuleConfig cur = this.layout.module(this.selectedModuleId);
		this.layout = this.layout.withModule(this.selectedModuleId, new RpgHudLayout.ModuleConfig(
				cur.dx + dx * 0.002f, cur.dy + dy * 0.002f, cur.scale, cur.alpha, cur.visible, cur.widthScale, cur.heightScale));
		applyLive();
	}

	private void editUtilityRow() {
		final LinearLayout root = new LinearLayout(getContext());
		root.setOrientation(LinearLayout.VERTICAL);
		root.setPadding(px(16), px(12), px(16), px(12));
		root.addView(label("移动整排会保留四个按钮之间的相对位置", TEXT_DIM, 12, false));
		final LinearLayout move = new LinearLayout(getContext());
		final int[][] offsets = { { -1, 0 }, { 0, 1 }, { 0, -1 }, { 1, 0 } };
		final String[] arrows = { "←", "↑", "↓", "→" };
		for (int i = 0; i < arrows.length; i++) {
			final int dx = offsets[i][0], dy = offsets[i][1];
			move.addView(toolbarChip(arrows[i], 0x33556666, TEXT, v -> {
				for (int slot = 4; slot < 8; slot++) {
					final String id = RpgHudLayout.lolSkillModuleId(slot);
					final RpgHudLayout.ModuleConfig cur = this.layout.module(id);
					this.layout = this.layout.withModule(id, new RpgHudLayout.ModuleConfig(
							cur.dx + dx * 0.01f, cur.dy + dy * 0.01f, cur.scale, cur.alpha, true));
				}
				applyLive();
			}));
		}
		root.addView(move);
		root.addView(toolbarChip("恢复四键默认排列", GOLD, 0xFF10181C, v -> {
			for (int slot = 4; slot < 8; slot++) this.layout = this.layout.withModule(
					RpgHudLayout.lolSkillModuleId(slot), RpgHudLayout.ModuleConfig.defaults());
			applyLive();
		}));
		new AlertDialog.Builder(getContext()).setTitle("G / C / F / D 整排调整").setView(root)
				.setPositiveButton("完成", (dialog, which) -> { if (this.selectedModuleId != null) selectModule(this.selectedModuleId); }).show();
	}

	private void toggleToolbarDock() {
		this.toolbarAtTop = !this.toolbarAtTop;
		final LayoutParams lp = (LayoutParams) this.toolbarScroll.getLayoutParams();
		if (this.toolbarAtTop) {
			lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
			lp.topMargin = px(10);
			lp.bottomMargin = 0;
			this.dockToggleBtn.setText("⇅移底");
		}
		else {
			lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
			lp.topMargin = 0;
			lp.bottomMargin = px(10);
			this.dockToggleBtn.setText("⇅移顶");
		}
		this.toolbarScroll.setLayoutParams(lp);
		positionPropCardForSelection();
	}

	private void setToolbarCollapsed(final boolean collapsed) {
		this.toolbarScroll.setVisibility(collapsed ? GONE : VISIBLE);
		this.expandToolbarPill.setVisibility(collapsed ? VISIBLE : GONE);
		positionPropCardForSelection();
	}

	private void positionPropCardForSelection() {
		if (this.propCard.getVisibility() != VISIBLE) {
			return;
		}
		float selectedYFrac = 0.5f;
		if (this.selectedCommandId != null) {
			final RpgHudLayout.CommandButton cb = findCommand(this.selectedCommandId);
			if (cb != null) {
				selectedYFrac = 1f - cb.yFrac;
			}
		}
		else if (this.selectedModuleId != null) {
			final RectF r = this.canvasView.moduleRects.get(this.selectedModuleId);
			if ((r != null) && (getHeight() > 0)) {
				selectedYFrac = r.centerY() / getHeight();
			}
		}
		final boolean toolbarShown = (this.toolbarScroll.getVisibility() == VISIBLE);
		final boolean putAtBottom = selectedYFrac < 0.48f;
		final LayoutParams lp = (LayoutParams) this.propCard.getLayoutParams();
		if (putAtBottom) {
			lp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
			lp.topMargin = 0;
			lp.bottomMargin = (toolbarShown && !this.toolbarAtTop) ? px(56) : px(12);
		}
		else {
			lp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
			lp.bottomMargin = 0;
			lp.topMargin = (toolbarShown && this.toolbarAtTop) ? px(56) : px(12);
		}
		this.propCard.setLayoutParams(lp);
	}

	private void selectModule(final String moduleId) {
		this.selectedModuleId = moduleId;
		this.selectedCommandId = null;
		final RpgHudLayout.ModuleConfig cfg = this.layout.module(moduleId);
		this.bindingProps = true;
		this.propTitle.setText("板块：" + moduleLabel(moduleId));
		this.scaleSeek.setProgress(Math.round((cfg.scale - RpgHudLayout.MIN_SCALE) * 100f));
		this.targetSizeRows.setVisibility(RpgHudLayout.MOD_TARGET_LOCK.equals(moduleId) ? VISIBLE : GONE);
		this.widthSeek.setProgress(Math.round((cfg.widthScale - RpgHudLayout.MIN_DIMENSION_SCALE) * 100f));
		this.heightSeek.setProgress(Math.round((cfg.heightScale - RpgHudLayout.MIN_DIMENSION_SCALE) * 100f));
		this.alphaSeek.setProgress(Math.round((cfg.alpha - RpgHudLayout.MIN_ALPHA) * 100f));
		this.visibleCheck.setChecked(cfg.visible || (this.lolMode && (RpgHudLayout.MOD_COMBAT.equals(moduleId) || RpgHudLayout.MOD_INVENTORY.equals(moduleId) || moduleId.startsWith("skill"))));
		this.visibleCheck.setEnabled(!RpgHudLayout.MOD_SHOP.equals(moduleId) && !(this.lolMode && (RpgHudLayout.MOD_COMBAT.equals(moduleId) || RpgHudLayout.MOD_INVENTORY.equals(moduleId) || moduleId.startsWith("skill"))));
		this.visibleCheck.setText(RpgHudLayout.MOD_SHOP.equals(moduleId) ? "商店面板随商店开关显示（不可隐藏）"
				: "实战中显示此板块");
		this.shopActionRow.setVisibility(isShopSelection() ? VISIBLE : GONE);
		this.shopPositionHint.setVisibility(isShopSelection() ? VISIBLE : GONE);
		this.cmdActionRow.setVisibility(GONE);
		this.bindingProps = false;
		this.propCard.setVisibility(VISIBLE);
		positionPropCardForSelection();
		this.canvasView.invalidate();
		updateShopPositionHint();
	}

	private void editLearningSettings() {
		final RpgHudLayout.LearningConfig current = this.layout.learning();
		final String[] directions = { "向左", "向右", "向上" };
		new AlertDialog.Builder(getContext()).setTitle("学习条设置")
				.setSingleChoiceItems(directions, current.direction, (dialog, which) -> {
					final RpgHudLayout.LearningConfig latest = this.layout.learning();
					this.layout = this.layout.withLearning(new RpgHudLayout.LearningConfig(
							latest.pageSize, which, latest.spacing, latest.autoOpen));
					applyLive();
				})
				.setNeutralButton("自动展开：" + (current.autoOpen ? "开" : "关"), (dialog, which) -> {
					final RpgHudLayout.LearningConfig latest = this.layout.learning();
					this.layout = this.layout.withLearning(new RpgHudLayout.LearningConfig(
							latest.pageSize, latest.direction, latest.spacing, !latest.autoOpen));
					applyLive();
				})
				.setPositiveButton("每行/列技能数 " + current.pageSize, (dialog, which) -> {
					final String[] counts = { "2", "3", "4", "5", "6", "7", "8" };
					new AlertDialog.Builder(getContext()).setTitle("每行/列技能数，全部技能自动换行")
							.setItems(counts, (countDialog, count) -> {
								final RpgHudLayout.LearningConfig latest = this.layout.learning();
								this.layout = this.layout.withLearning(new RpgHudLayout.LearningConfig(
										Integer.parseInt(counts[count]), latest.direction, latest.spacing, latest.autoOpen));
								applyLive();
							}).show();
				}).show();
	}

	private void selectCommand(final String commandId) {
		this.visibleCheck.setEnabled(true);
		this.visibleCheck.setText("实战中显示此板块");
		this.shopActionRow.setVisibility(GONE);
		this.shopPositionHint.setVisibility(GONE);
		this.targetSizeRows.setVisibility(GONE);
		this.selectedModuleId = null;
		this.selectedCommandId = commandId;
		final RpgHudLayout.CommandButton cb = findCommand(commandId);
		if (cb == null) {
			clearSelection();
			return;
		}
		final boolean isKey = RpgHudLayout.isKeyCommand(cb.command);
		this.bindingProps = true;
		this.propTitle.setText((isKey ? "键盘钮：" : "指令钮：") + cb.label + "  ["
				+ (isKey ? (RpgHudLayout.keyDisplayName(cb.command) + "键") : cb.command) + "]");
		this.editCmdBtn.setText(isKey ? "更换按键与名称" : "编辑名称与指令");
		this.scaleSeek.setProgress(Math.round((cb.scale - RpgHudLayout.MIN_SCALE) * 100f));
		this.alphaSeek.setProgress(Math.round((cb.alpha - RpgHudLayout.MIN_ALPHA) * 100f));
		this.visibleCheck.setChecked(cb.visible);
		this.cmdActionRow.setVisibility(VISIBLE);
		this.bindingProps = false;
		this.propCard.setVisibility(VISIBLE);
		positionPropCardForSelection();
		this.canvasView.invalidate();
	}

	private boolean isShopSelection() {
		return RpgHudLayout.MOD_NPC.equals(this.selectedModuleId) || RpgHudLayout.MOD_SHOP.equals(this.selectedModuleId);
	}

	private void updateShopPositionHint() {
		if (!isShopSelection() || this.canvasView.getWidth() <= 0 || this.canvasView.getHeight() <= 0) return;
		this.canvasView.computeRects(this.canvasView.getWidth(), this.canvasView.getHeight());
		final RectF r = this.canvasView.moduleRects.get(this.selectedModuleId);
		String warning = "";
		for (final Map.Entry<String, RectF> entry : this.canvasView.moduleRects.entrySet()) {
			if (!entry.getKey().equals(this.selectedModuleId) && !RpgHudLayout.MOD_SHOP.equals(entry.getKey())
					&& this.layout.module(entry.getKey()).visible && RectF.intersects(r, entry.getValue())) {
				warning = "\n与其他控件重叠，仍可保留此位置";
				break;
			}
		}
		this.shopPositionHint.setText(String.format(Locale.ROOT, "中心：横向 %.1f%% · 距顶部 %.1f%%%s\n拖金色「拖动商店面板」把手或面板内部即可移动",
				r.centerX() * 100f / this.canvasView.getWidth(), r.centerY() * 100f / this.canvasView.getHeight(), warning));
	}

	private void editShopPosition() {
		if (!isShopSelection() || this.canvasView.getWidth() <= 0 || this.canvasView.getHeight() <= 0) return;
		final String id = this.selectedModuleId;
		updateShopPositionHint();
		final RectF r = this.canvasView.moduleRects.get(id);
		final LinearLayout form = new LinearLayout(getContext());
		form.setOrientation(LinearLayout.VERTICAL);
		form.setPadding(px(18), px(8), px(18), px(8));
		form.addView(label("中心位置百分比（0—100），超出屏幕会自动收回边缘", TEXT_DIM, 12, false));
		final EditText x = new EditText(getContext()), y = new EditText(getContext());
		for (final EditText input : new EditText[] { x, y }) {
			input.setSingleLine(true);
			input.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL);
		}
		x.setHint("横向百分比"); y.setHint("距顶部百分比");
		x.setText(String.format(Locale.ROOT, "%.1f", r.centerX() * 100f / this.canvasView.getWidth()));
		y.setText(String.format(Locale.ROOT, "%.1f", r.centerY() * 100f / this.canvasView.getHeight()));
		form.addView(label("横向", TEXT_DIM, 12, false)); form.addView(x);
		form.addView(label("距顶部", TEXT_DIM, 12, false)); form.addView(y);
		final AlertDialog dialog = new AlertDialog.Builder(getContext()).setTitle("设置" + moduleLabel(id))
				.setView(form).setPositiveButton("应用", null).setNegativeButton("取消", null).create();
		dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
			try {
				final float fx = Float.parseFloat(x.getText().toString().trim());
				final float fy = Float.parseFloat(y.getText().toString().trim());
				if (!Float.isFinite(fx) || !Float.isFinite(fy) || fx < 0 || fx > 100 || fy < 0 || fy > 100)
					throw new NumberFormatException();
				this.layout = this.layout.withShopCenter(id, this.canvasView.getWidth(), this.canvasView.getHeight(), fx / 100f, fy / 100f);
				applyLive(); dialog.dismiss();
			}
			catch (final NumberFormatException invalid) { x.setError("请填写 0—100 的位置百分比"); }
		}));
		dialog.show();
	}

	private void clearSelection() {
		this.selectedModuleId = null;
		this.selectedCommandId = null;
		this.propCard.setVisibility(GONE);
		this.canvasView.invalidate();
	}

	private RpgHudLayout.CommandButton findCommand(final String id) {
		for (final RpgHudLayout.CommandButton c : this.layout.commands()) {
			if (c.id.equals(id)) {
				return c;
			}
		}
		return null;
	}

	private void addCustomCommandButton() {
		final String id = "cmd_" + System.currentTimeMillis();
		final List<RpgHudLayout.CommandButton> next = new ArrayList<>(this.layout.commands());
		next.add(new RpgHudLayout.CommandButton(id, "-suiji", "-suiji", 0.50f, 0.52f, 1f, 1f, true));
		this.layout = this.layout.withCommands(next);
		applyLive();
		selectCommand(id);
		openEditCommandDialog();
	}

	private void addCustomKeyButton() {
		openKeyPickerDialog(null);
	}

	private void deleteSelectedCommand() {
		if (this.selectedCommandId == null) {
			return;
		}
		final List<RpgHudLayout.CommandButton> next = new ArrayList<>();
		for (final RpgHudLayout.CommandButton c : this.layout.commands()) {
			if (!c.id.equals(this.selectedCommandId)) {
				next.add(c);
			}
		}
		this.layout = this.layout.withCommands(next);
		clearSelection();
		applyLive();
	}

	private void openEditCommandDialog() {
		final RpgHudLayout.CommandButton current = findCommand(this.selectedCommandId);
		if (current == null) {
			return;
		}
		if (RpgHudLayout.isKeyCommand(current.command)) {
			openKeyPickerDialog(current);
			return;
		}
		final LinearLayout form = new LinearLayout(getContext());
		form.setOrientation(LinearLayout.VERTICAL);
		final int pad = px(16);
		form.setPadding(pad, px(10), pad, px(4));

		final EditText labelInput = new EditText(getContext());
		labelInput.setHint("按钮显示名称（如：回城 / hg / ESC）");
		labelInput.setText(current.label);
		labelInput.setSingleLine(true);

		final EditText cmdInput = new EditText(getContext());
		cmdInput.setHint("点击发送的文本指令（填 __ESC__ 则触发 ESC 键）");
		cmdInput.setText(current.command);
		cmdInput.setSingleLine(true);

		form.addView(label("按钮显示文字：", TEXT_DIM, 12, false));
		form.addView(labelInput);
		form.addView(label("发送指令文本（如 hg、qb、-suiji、__ESC__）：", TEXT_DIM, 12, false));
		form.addView(cmdInput);

		new AlertDialog.Builder(getContext())
				.setTitle("编辑自定义指令按钮")
				.setView(form)
				.setPositiveButton("确定", (dialog, which) -> {
					final String lbl = labelInput.getText() == null ? "" : labelInput.getText().toString().trim();
					final String cmd = cmdInput.getText() == null ? "" : cmdInput.getText().toString().trim();
					final List<RpgHudLayout.CommandButton> updated = new ArrayList<>();
					for (final RpgHudLayout.CommandButton c : this.layout.commands()) {
						if (c.id.equals(current.id)) {
							final String finalCmd = cmd.isEmpty() ? lbl : cmd;
							final String finalLbl = lbl.isEmpty() ? finalCmd : lbl;
							updated.add(new RpgHudLayout.CommandButton(c.id, finalLbl, finalCmd, c.xFrac, c.yFrac,
									c.scale, c.alpha, c.visible));
						}
						else {
							updated.add(c);
						}
					}
					this.layout = this.layout.withCommands(updated);
					applyLive();
					selectCommand(current.id);
				})
				.setNegativeButton("取消", null)
				.show();
	}

	private void openKeyPickerDialog(final RpgHudLayout.CommandButton existing) {
		final String[] pickedKey = { existing == null ? "F1" : RpgHudLayout.keyName(existing.command) };
		if (pickedKey[0].isEmpty()) {
			pickedKey[0] = "F1";
		}
		final LinearLayout root = new LinearLayout(getContext());
		root.setOrientation(LinearLayout.VERTICAL);
		root.setPadding(px(14), px(8), px(14), px(4));

		final TextView pickedLabel = label("当前按键：" + RpgHudLayout.keyDisplayName(RpgHudLayout.keyCommand(pickedKey[0])),
				ACCENT, 13, true);
		root.addView(pickedLabel);

		final EditText nameInput = new EditText(getContext());
		nameInput.setHint("按钮显示文字（如：F1 / 显血 / 空格）");
		nameInput.setText(existing == null ? RpgHudLayout.keyDisplayName(RpgHudLayout.keyCommand(pickedKey[0])) : existing.label);
		nameInput.setSingleLine(true);
		root.addView(nameInput);

		final String[][][] groups = {
				{ { "常用功能键" }, { "ESCAPE", "ESC" }, { "F1", "F1" }, { "F2", "F2" }, { "F3", "F3" }, { "F4", "F4" },
						{ "F5", "F5" }, { "F6", "F6" }, { "F7", "F7" }, { "F8", "F8" }, { "TAB", "Tab" },
						{ "SPACE", "空格" }, { "ENTER", "回车" }, { "ALT", "Alt" }, { "CTRL", "Ctrl" }, { "SHIFT", "Shift" } },
				{ { "方向键" }, { "UP", "↑" }, { "DOWN", "↓" }, { "LEFT", "←" }, { "RIGHT", "→" } },
				{ { "数字与小键盘物品键" }, { "1", "1" }, { "2", "2" }, { "3", "3" }, { "4", "4" }, { "5", "5" }, { "6", "6" },
						{ "7", "7" }, { "8", "8" }, { "9", "9" }, { "0", "0" }, { "NUMPAD_7", "小7" },
						{ "NUMPAD_8", "小8" }, { "NUMPAD_4", "小4" }, { "NUMPAD_5", "小5" }, { "NUMPAD_1", "小1" },
						{ "NUMPAD_2", "小2" } },
				{ { "字母键 (A-Z)" }, { "A", "A" }, { "B", "B" }, { "C", "C" }, { "D", "D" }, { "E", "E" }, { "F", "F" },
						{ "G", "G" }, { "H", "H" }, { "I", "I" }, { "J", "J" }, { "K", "K" }, { "L", "L" }, { "M", "M" },
						{ "N", "N" }, { "O", "O" }, { "P", "P" }, { "Q", "Q" }, { "R", "R" }, { "S", "S" }, { "T", "T" },
						{ "U", "U" }, { "V", "V" }, { "W", "W" }, { "X", "X" }, { "Y", "Y" }, { "Z", "Z" } }
		};

		final ScrollView scroll = new ScrollView(getContext());
		final LinearLayout list = new LinearLayout(getContext());
		list.setOrientation(LinearLayout.VERTICAL);
		for (final String[][] group : groups) {
			final TextView header = label(group[0][0], TEXT_DIM, 11, true);
			header.setPadding(0, px(8), 0, px(4));
			list.addView(header);
			LinearLayout row = null;
			for (int i = 1; i < group.length; i++) {
				if (((i - 1) % 6) == 0) {
					row = new LinearLayout(getContext());
					row.setOrientation(LinearLayout.HORIZONTAL);
					row.setPadding(0, 0, 0, px(4));
					list.addView(row);
				}
				final String code = group[i][0];
				final String disp = group[i][1];
				final TextView chip = toolbarChip(disp, 0xFF1F2D33, TEXT, v -> {
					pickedKey[0] = code;
					pickedLabel.setText("当前按键：" + disp);
					nameInput.setText(disp);
				});
				final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
				lp.setMargins(px(2), 0, px(2), 0);
				row.addView(chip, lp);
			}
		}
		scroll.addView(list);
		root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(220)));

		new AlertDialog.Builder(getContext())
				.setTitle(existing == null ? "添加自定义键盘按钮" : "更换键盘按键")
				.setView(root)
				.setPositiveButton("确定放置", (dialog, which) -> {
					final String cmd = RpgHudLayout.keyCommand(pickedKey[0]);
					final String rawLbl = nameInput.getText() == null ? "" : nameInput.getText().toString().trim();
					final String finalLbl = rawLbl.isEmpty() ? RpgHudLayout.keyDisplayName(cmd) : rawLbl;
					final List<RpgHudLayout.CommandButton> next = new ArrayList<>();
					String focusId;
					if (existing != null) {
						focusId = existing.id;
						for (final RpgHudLayout.CommandButton c : this.layout.commands()) {
							if (c.id.equals(existing.id)) {
								next.add(new RpgHudLayout.CommandButton(c.id, finalLbl, cmd, c.xFrac, c.yFrac,
										c.scale, c.alpha, c.visible));
							}
							else {
								next.add(c);
							}
						}
					}
					else {
						focusId = "key_" + System.currentTimeMillis();
						next.addAll(this.layout.commands());
						next.add(new RpgHudLayout.CommandButton(focusId, finalLbl, cmd, 0.50f, 0.62f, 1f, 1f, true));
					}
					this.layout = this.layout.withCommands(next);
					applyLive();
					selectCommand(focusId);
				})
				.setNegativeButton("取消", null)
				.show();
	}

	private void openPresetsDialog() {
		final RtsOverlayState state = RtsOverlayState.get();
		final ScrollView scroll = new ScrollView(getContext());
		final LinearLayout root = new LinearLayout(getContext());
		root.setOrientation(LinearLayout.VERTICAL);
		root.setPadding(px(14), px(8), px(14), px(6));

		// Default View Zoom (0.35..5.00 -> progress 0..93 step 0.05)
		final TextView zoomVal = label(String.format(Locale.ROOT, "%.2f×", state.viewZoom()), GOLD, 12, true);
		final SeekBar zoomSeek = new SeekBar(getContext());
		zoomSeek.setMax(Math.round((RtsOverlayState.MAX_VIEW_ZOOM - RtsOverlayState.MIN_VIEW_ZOOM) / 0.05f));
		zoomSeek.setProgress(Math.round((state.viewZoom() - RtsOverlayState.MIN_VIEW_ZOOM) / 0.05f));
		zoomSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
			@Override
			public void onProgressChanged(final SeekBar seekBar, final int progress, final boolean fromUser) {
				final float z = RtsOverlayState.MIN_VIEW_ZOOM + (progress * 0.05f);
				zoomVal.setText(String.format(Locale.ROOT, "%.2f×", z));
				if (fromUser) {
					state.setViewZoom(z);
				}
			}

			@Override
			public void onStartTrackingTouch(final SeekBar seekBar) {
			}

			@Override
			public void onStopTrackingTouch(final SeekBar seekBar) {
			}
		});
		root.addView(sliderRow("默认视距", zoomSeek, zoomVal));

		// Default Pan Speed (0.20..4.00 -> progress 0..38 step 0.1)
		final TextView panVal = label(String.format(Locale.ROOT, "%.2f×", state.panSpeed()), ACCENT, 12, true);
		final SeekBar panSeek = new SeekBar(getContext());
		panSeek.setMax(Math.round((RtsOverlayState.MAX_PAN_SPEED - RtsOverlayState.MIN_PAN_SPEED) / 0.1f));
		panSeek.setProgress(Math.round((state.panSpeed() - RtsOverlayState.MIN_PAN_SPEED) / 0.1f));
		panSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
			@Override
			public void onProgressChanged(final SeekBar seekBar, final int progress, final boolean fromUser) {
				final float p = RtsOverlayState.MIN_PAN_SPEED + (progress * 0.1f);
				panVal.setText(String.format(Locale.ROOT, "%.2f×", p));
				if (fromUser) {
					state.setPanSpeed(p);
				}
			}

			@Override
			public void onStartTrackingTouch(final SeekBar seekBar) {
			}

			@Override
			public void onStopTrackingTouch(final SeekBar seekBar) {
			}
		});
		root.addView(sliderRow("默认滑屏", panSeek, panVal));

		// Top-bar Zoom Cycle Stops
		final TextView stopsHeader = label("顶栏「视距」快切循环档位（可多选）：", TEXT_DIM, 11, true);
		stopsHeader.setPadding(0, px(8), 0, px(4));
		root.addView(stopsHeader);

		final float[] allStops = { 0.45f, 0.65f, 0.85f, 1.00f, 1.35f, 1.65f, 2.20f, 3.00f, 4.00f };
		final float[] curStops = state.rpgZoomPresets();
		final boolean[] checked = new boolean[allStops.length];
		for (int i = 0; i < allStops.length; i++) {
			for (final float cs : curStops) {
				if (Math.abs(cs - allStops[i]) < 0.06f) {
					checked[i] = true;
					break;
				}
			}
		}
		final CheckBox[] stopBoxes = new CheckBox[allStops.length];
		LinearLayout row = null;
		for (int i = 0; i < allStops.length; i++) {
			if ((i % 3) == 0) {
				row = new LinearLayout(getContext());
				row.setOrientation(LinearLayout.HORIZONTAL);
				root.addView(row);
			}
			final CheckBox cb = new CheckBox(getContext());
			cb.setText(String.format(Locale.ROOT, "%.2f×", allStops[i]));
			cb.setTextSize(12);
			cb.setChecked(checked[i]);
			stopBoxes[i] = cb;
			row.addView(cb, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		}

		// Default Camera Lock & Quick Presets
		final CheckBox lockBox = new CheckBox(getContext());
		lockBox.setText("开局默认智能锁定跟随英雄");
		lockBox.setTextSize(12);
		lockBox.setChecked(state.rpgDefaultCameraLocked());
		root.addView(lockBox);

		final LinearLayout quickRow = new LinearLayout(getContext());
		quickRow.setOrientation(LinearLayout.HORIZONTAL);
		quickRow.setPadding(0, px(8), 0, 0);
		quickRow.addView(toolbarChip("标准 1.0×", GOLD, 0xFF10181C, v -> {
			zoomSeek.setProgress(Math.round((1.00f - RtsOverlayState.MIN_VIEW_ZOOM) / 0.05f));
			panSeek.setProgress(Math.round((1.20f - RtsOverlayState.MIN_PAN_SPEED) / 0.1f));
			state.setViewZoom(1.00f);
			state.setPanSpeed(1.20f);
		}));
		quickRow.addView(spacer(px(6)));
		quickRow.addView(toolbarChip("广角防守 2.2×", ACCENT, 0xFF071A1C, v -> {
			zoomSeek.setProgress(Math.round((2.20f - RtsOverlayState.MIN_VIEW_ZOOM) / 0.05f));
			panSeek.setProgress(Math.round((1.80f - RtsOverlayState.MIN_PAN_SPEED) / 0.1f));
			state.setViewZoom(2.20f);
			state.setPanSpeed(1.80f);
		}));
		root.addView(quickRow);

		scroll.addView(root);
		new AlertDialog.Builder(getContext())
				.setTitle("功能预设与默认视距档位")
				.setView(scroll)
				.setPositiveButton("保存预设", (dialog, which) -> {
					final List<Float> selected = new ArrayList<>();
					for (int i = 0; i < stopBoxes.length; i++) {
						if (stopBoxes[i].isChecked()) {
							selected.add(allStops[i]);
						}
					}
					if (!selected.isEmpty()) {
						final float[] arr = new float[selected.size()];
						for (int i = 0; i < selected.size(); i++) {
							arr[i] = selected.get(i);
						}
						state.setRpgZoomPresets(arr);
					}
					state.setRpgDefaultCameraLocked(lockBox.isChecked());
					applyLive();
				})
				.setNegativeButton("取消", null)
				.show();
	}

	private void applyLive() {
		updateShopPositionHint();
		if (this.lolMode) RtsOverlayState.get().setCustomRpgLayout(this.layout);
		else RtsOverlayState.get().setRpgLayout(this.layout);
		if (this.callback != null) {
			this.callback.onLayoutChanged(this.layout);
		}
		this.canvasView.invalidate();
	}

	private void finishEditor() {
		if (this.lolMode) RtsOverlayState.get().setCustomRpgLayout(this.layout);
		else RtsOverlayState.get().setRpgLayout(this.layout);
		if (this.callback != null) {
			this.callback.onEditorClosed(this.layout);
		}
	}

	// ----------------------------------------------------------------------------------------------- Canvas workbench

	private final class EditorCanvas extends View {
		private final Paint gridPaint = new Paint();
		private final Paint boxFill = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint boxStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint shopHintStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Map<String, RectF> moduleRects = new LinkedHashMap<>();
		private final Map<String, RectF> commandRects = new LinkedHashMap<>();
		private final RectF shopGripRect = new RectF();
		private final float[] skillGeometry = new float[3];
		private final float[] targetGeometry = new float[4];

		private String dragModId;
		private String dragCmdId;
		private float dragStartX;
		private float dragStartY;
		private float dragBaseDx;
		private float dragBaseDy;

		EditorCanvas(final Context context) {
			super(context);
			this.gridPaint.setColor(0x222FD8CB);
			this.gridPaint.setStrokeWidth(Math.max(1f, RpgLayoutEditorView.this.density));
			this.boxFill.setStyle(Paint.Style.FILL);
			this.boxStroke.setStyle(Paint.Style.STROKE);
			this.boxStroke.setStrokeWidth(px(1.8f));
			this.shopHintStroke.setStyle(Paint.Style.STROKE);
			this.shopHintStroke.setStrokeWidth(px(1f));
			this.shopHintStroke.setColor(0x66F5B841);
			this.shopHintStroke.setPathEffect(new DashPathEffect(new float[] { px(6), px(4) }, 0));
			this.textPaint.setTextAlign(Paint.Align.CENTER);
			this.textPaint.setTypeface(Typeface.DEFAULT_BOLD);
			this.textPaint.setTextSize(px(11));
		}

		private void computeRects(final float w, final float h) {
			this.moduleRects.clear();
			this.commandRects.clear();
			if ((w <= 0f) || (h <= 0f)) {
				return;
			}
			final float s = Math.min(w, h);
			final RpgHudLayout l = RpgLayoutEditorView.this.layout;

			putModuleRect(RpgHudLayout.MOD_MINIMAP, w * 0.014f, h * 0.022f, Math.min(w * 0.155f, s * 0.32f), s * 0.315f,
					w, h, l);
			putModuleRect(RpgHudLayout.MOD_UNITS, w * 0.014f, (h * 0.022f) + (s * 0.331f), s * 0.32f, s * 0.114f, w, h,
					l);
			putModuleRect(RpgHudLayout.MOD_TOP_ACTIONS, w * 0.178f, h * 0.022f, s * 0.39f, s * 0.068f, w, h, l);
			// The resource pills sit against the menu block on the right, leaving the middle of the screen alone.
			putModuleRect(RpgHudLayout.MOD_TOP_RESOURCES, (w * 0.986f) - (s * 0.607f), h * 0.022f, s * 0.366f,
					s * 0.068f, w, h, l);
			putModuleRect(RpgHudLayout.MOD_TOP_MENU, (w * 0.986f) - (s * 0.225f), h * 0.022f, s * 0.225f, s * 0.068f, w,
					h, l);
			putModuleRect(RpgHudLayout.MOD_INVENTORY, (w * 0.986f) - (s * 0.164f), (h * 0.022f) + (s * 0.070f),
					s * 0.164f, s * 0.342f, w, h, l);
			// Stop, Hold and Pickup ride an outer arc around the Attack orb, at the same angles as the skills.
			final float atkX = w - (s * 0.195f);
			final float atkYDown = h - (s * 0.182f);
			final float outer = s * 0.44f;
			putModuleCircle(RpgHudLayout.MOD_STOP, atkX - (outer * 0.8988f),
					atkYDown - (outer * 0.4384f), s * 0.042f, w, h, l);
			putModuleCircle(RpgHudLayout.MOD_HOLD, atkX - (outer * 0.5299f),
					atkYDown - (outer * 0.8480f), s * 0.042f, w, h, l);
			final float[] lootBounds = new float[4];
			l.pickupGeometry(w, h, lootBounds);
			final float pickCx = lootBounds[0], pickCy = lootBounds[1], pickR = lootBounds[2];
			l.lootToggleGeometry(w, h, lootBounds);
			this.moduleRects.put(RpgHudLayout.MOD_PICKUP, new RectF(
					Math.min(pickCx - pickR, lootBounds[0]), h - pickCy - pickR,
					Math.max(pickCx + pickR, lootBounds[0] + lootBounds[2]), h - lootBounds[1]));
			l.lootDrawerGeometry(3, w, h, lootBounds);
			this.moduleRects.put(RpgHudLayout.MOD_LOOT_DRAWER, new RectF(lootBounds[0], h - lootBounds[1] - lootBounds[3],
					lootBounds[0] + lootBounds[2], h - lootBounds[1]));
			final float[] shopBounds = new float[4];
			l.recallGeometry(w, h, shopBounds);
			this.moduleRects.put(RpgHudLayout.MOD_RECALL, new RectF(shopBounds[0], h - shopBounds[1] - shopBounds[3],
					shopBounds[0] + shopBounds[2], h - shopBounds[1]));
			l.npcGeometry(w, h, shopBounds);
			this.moduleRects.put(RpgHudLayout.MOD_NPC, new RectF(shopBounds[0], h - shopBounds[1] - shopBounds[3],
					shopBounds[0] + shopBounds[2], h - shopBounds[1]));
			l.targetLockGeometry(w, h, this.targetGeometry);
			this.moduleRects.put(RpgHudLayout.MOD_TARGET_LOCK,
					new RectF(this.targetGeometry[0], h - this.targetGeometry[1] - this.targetGeometry[3],
							this.targetGeometry[0] + this.targetGeometry[2], h - this.targetGeometry[1]));
			final float joyD = s * 0.10f * RtsOverlayState.get().rpgJoystickScale();
			putModuleRect(RpgHudLayout.MOD_JOYSTICK, (w * 0.112f) - (joyD * 0.5f), (h * 0.775f) - (joyD * 0.5f), joyD,
					joyD, w, h, l);
			final float statsW = Math.min(w * 0.30f, s * 0.66f);
			putModuleRect(RpgHudLayout.MOD_CLASSIC_STATS, (w * 0.375f) - (statsW * 0.5f), h - (s * 0.203f), statsW,
					s * 0.185f, w, h, l);
			putModuleRect(RpgHudLayout.MOD_COMBAT, w - (s * 0.70f), h - (s * 0.61f), s * 0.69f, s * 0.57f, w, h, l);
			l.shopGeometry(w, h, shopBounds);
			this.moduleRects.put(RpgHudLayout.MOD_SHOP, new RectF(shopBounds[0], h - shopBounds[1] - shopBounds[3],
					shopBounds[0] + shopBounds[2], h - shopBounds[1]));
			// The shop panel covers most of the screen, so it gets one small, always-visible grab handle instead of
			// letting its huge rectangle swallow every touch on the workbench.
			final RectF shop = this.moduleRects.get(RpgHudLayout.MOD_SHOP);
			final float gripW = s * 0.20f, gripH = s * 0.034f;
			final float gripCx = Math.max(gripW * 0.5f, Math.min(w - (gripW * 0.5f), shop.centerX()));
			final float gripTop = Math.max(0f, shop.top - (gripH * 0.5f));
			this.shopGripRect.set(gripCx - (gripW * 0.5f), gripTop, gripCx + (gripW * 0.5f), gripTop + gripH);
			for (int i = 0; i < (RpgLayoutEditorView.this.lolMode ? RpgHudLayout.CUSTOM_ACTIVE_SLOTS : RpgHudLayout.SKILL_SLOT_COUNT); i++) {
				if (RpgLayoutEditorView.this.lolMode) l.lolSkillGeometry(i, w, h, this.skillGeometry);
				else l.skillGeometry(i, w, h, this.skillGeometry);
				final float cx = this.skillGeometry[0];
				final float cy = h - this.skillGeometry[1];
				final float r = this.skillGeometry[2];
				this.moduleRects.put(RpgLayoutEditorView.this.lolMode ? RpgHudLayout.lolSkillModuleId(i) : RpgHudLayout.skillModuleId(i),
						new RectF(cx - r, cy - r, cx + r, cy + r));
			}
			final float[] passiveBounds = new float[4];
			l.passiveBarGeometry(4, w, h, passiveBounds);
			this.moduleRects.put(RpgHudLayout.MOD_PASSIVE_BAR, new RectF(passiveBounds[0],
					 h - passiveBounds[1] - passiveBounds[3], passiveBounds[0] + passiveBounds[2],
					 h - passiveBounds[1]));
			final float[] itemSkillBounds = new float[4];
			l.itemSkillBarGeometry(w, h, itemSkillBounds);
			this.moduleRects.put(RpgHudLayout.MOD_ITEM_SKILLS, new RectF(itemSkillBounds[0],
					h - itemSkillBounds[1] - itemSkillBounds[3], itemSkillBounds[0] + itemSkillBounds[2],
					h - itemSkillBounds[1]));
			for (final String id : new String[] { RpgHudLayout.MOD_LEARN_BUTTON, RpgHudLayout.MOD_LEARN_BAR,
					RpgHudLayout.MOD_LEARN_BADGE }) {
				final float[] bounds = new float[4];
				l.learningGeometry(id, w, h, bounds);
				this.moduleRects.put(id, new RectF(bounds[0], h - bounds[1] - bounds[3],
						bounds[0] + bounds[2], h - bounds[1]));
			}

			for (final RpgHudLayout.CommandButton c : l.commands()) {
				final float bw = s * 0.095f * c.scale;
				final float bh = s * 0.068f * c.scale;
				final float cx = c.xFrac * w;
				final float cy = (1f - c.yFrac) * h; // Android Y-down <-> engine Y-up
				this.commandRects.put(c.id,
						new RectF(cx - (bw * 0.5f), cy - (bh * 0.5f), cx + (bw * 0.5f), cy + (bh * 0.5f)));
			}
		}

		private void putModuleCircle(final String id, final float baseX, final float baseY, final float baseRadius,
				final float w, final float h, final RpgHudLayout layout) {
			final RpgHudLayout.ModuleConfig cfg = layout.module(id);
			final float radius = baseRadius * cfg.scale;
			final float cx = baseX + (cfg.dx * w);
			final float cy = baseY - (cfg.dy * h);
			this.moduleRects.put(id, new RectF(cx - radius, cy - radius, cx + radius, cy + radius));
		}

		private void putModuleRect(final String id, final float baseLeft, final float baseTop, final float baseW,
				final float baseH, final float w, final float h, final RpgHudLayout l) {
			final RpgHudLayout.ModuleConfig cfg = l.module(id);
			final float rw = baseW * cfg.scale * cfg.widthScale;
			final float rh = baseH * cfg.scale * cfg.heightScale;
			// Note: cfg.dy is y-up in engine, so Android y-down subtracts cfg.dy * h!
			final float left = baseLeft + (cfg.dx * w);
			final float top = baseTop - (cfg.dy * h);
			this.moduleRects.put(id, new RectF(left, top, left + rw, top + rh));
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float w = getWidth();
			final float h = getHeight();
			canvas.drawColor(0x55080E12);
			final float step = px(28);
			for (float x = step; x < w; x += step) {
				canvas.drawLine(x, 0, x, h, this.gridPaint);
			}
			for (float y = step; y < h; y += step) {
				canvas.drawLine(0, y, w, y, this.gridPaint);
			}
			computeRects(w, h);

			final DashPathEffect dash = new DashPathEffect(new float[] { px(6), px(4) }, 0);
			for (final Map.Entry<String, RectF> entry : this.moduleRects.entrySet()) {
				final String id = entry.getKey();
				if (RpgHudLayout.MOD_SHOP.equals(id) && !id.equals(RpgLayoutEditorView.this.selectedModuleId)) {
					// Unselected, the shop keeps a thin dashed frame so its extent stays discoverable without its
					// full box covering every other module on the workbench.
					final RectF r = entry.getValue();
					canvas.drawRoundRect(r, px(8), px(8), this.shopHintStroke);
					continue;
				}
				final RectF r = entry.getValue();
				final RpgHudLayout.ModuleConfig cfg = RpgLayoutEditorView.this.layout.module(id);
				final boolean sel = id.equals(RpgLayoutEditorView.this.selectedModuleId);
				this.boxFill.setColor(sel ? 0x442FD8CB : (cfg.visible ? 0x28141C1F : 0x28E55353));
				this.boxStroke.setColor(sel ? ACCENT : (cfg.visible ? 0xB82FD8CB : 0xCCE55353));
				this.boxStroke.setPathEffect(sel ? null : dash);
				canvas.drawRoundRect(r, px(8), px(8), this.boxFill);
				canvas.drawRoundRect(r, px(8), px(8), this.boxStroke);
				if (RpgLayoutEditorView.this.lolMode && (RpgHudLayout.isSkillModule(id) || RpgHudLayout.isLolUtilityModule(id))) {
					this.boxFill.setColor(0xEE14221F);
					canvas.drawCircle(r.centerX(), r.centerY(), r.width() * 0.5f, this.boxFill);
					this.boxStroke.setColor(sel ? GOLD : ACCENT);
					this.boxStroke.setPathEffect(null);
					canvas.drawCircle(r.centerX(), r.centerY(), r.width() * 0.5f, this.boxStroke);
					this.textPaint.setColor(sel ? GOLD : TEXT);
					this.textPaint.setTextSize(Math.max(px(10), r.width() * 0.32f));
					final String name = moduleLabel(id);
					canvas.drawText(name.substring(name.length() - 1), r.centerX(),
							r.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);
					this.textPaint.setTextSize(px(11));
				}
				else if (RpgHudLayout.MOD_TARGET_LOCK.equals(id)) {
					final float pad = Math.max(px(3), r.height() * 0.085f);
					final float innerH = Math.max(px(8), r.height() - (pad * 2f));
					final float portrait = innerH;
					final float portR = portrait * 0.5f;
					final float portCx = r.right - pad - portR;
					final float portCy = r.centerY();
					final float cardRad = Math.min(r.height() * 0.24f, px(12));

					// Scheme A dark obsidian-plum card + crimson-gold border.
					this.boxFill.setColor(0xF218151D);
					canvas.drawRoundRect(r, cardRad, cardRad, this.boxFill);
					this.boxStroke.setColor(sel ? ACCENT : 0xF0F25C62);
					this.boxStroke.setPathEffect(sel ? null : dash);
					canvas.drawRoundRect(r, cardRad, cardRad, this.boxStroke);

					// Right circular metallic portrait + bottom Lv.12 pill.
					this.boxFill.setColor(0xFFE8B85B);
					canvas.drawCircle(portCx, portCy, portR, this.boxFill);
					this.boxFill.setColor(0xFF1A1412);
					canvas.drawCircle(portCx, portCy, portR * 0.90f, this.boxFill);
					this.boxFill.setColor(0xFF4E3170);
					canvas.drawCircle(portCx, portCy, portR * 0.83f, this.boxFill);
					this.boxFill.setColor(0xFFD6B5E0);
					canvas.drawCircle(portCx, portCy - portR * 0.05f, portR * 0.44f, this.boxFill);
					final float lvH = Math.max(px(8), portrait * 0.24f);
					final float lvW = Math.min(portrait * 1.04f, Math.max(lvH * 2.2f, px(28)));
					final RectF lvRect = new RectF(portCx - lvW * 0.5f, portCy + portR - lvH * 0.88f,
							portCx + lvW * 0.5f, portCy + portR + lvH * 0.12f);
					this.boxFill.setColor(0xFFD9AF52);
					canvas.drawRoundRect(lvRect, lvH * 0.5f, lvH * 0.5f, this.boxFill);
					final RectF lvIn = new RectF(lvRect.left + 1.5f, lvRect.top + 1.5f, lvRect.right - 1.5f, lvRect.bottom - 1.5f);
					this.boxFill.setColor(0xFF1F1710);
					canvas.drawRoundRect(lvIn, lvH * 0.5f, lvH * 0.5f, this.boxFill);
					this.textPaint.setColor(0xFFFFD874);
					this.textPaint.setTextSize(Math.max(px(6), lvH * 0.68f));
					this.textPaint.setTextAlign(Paint.Align.CENTER);
					canvas.drawText("Lv.12", lvRect.centerX(), lvRect.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);

					// Left main area (top-down in Android Y-down coords, matching game Y-up layout).
					final float mainLeft = r.left + pad;
					final float mainW = Math.max(px(20), r.width() - portrait - (pad * 3.2f));
					final float rowGap = Math.max(px(2), innerH * 0.045f);
					final float topH = innerH * 0.24f;
					final float topRowTop = r.top + pad;
					final float chipH = innerH * 0.26f;
					final float chipTop = r.bottom - pad - chipH;
					final float midTop = topRowTop + topH + rowGap;
					final float midBottom = chipTop - rowGap;
					final float midH = Math.max(px(8), midBottom - midTop);

					// 1) Top Row: 英雄 tag + Target Name + 锁定 × pill.
					final float tagW = Math.min(mainW * 0.18f, Math.max(topH * 1.7f, px(26)));
					final RectF tagRect = new RectF(mainLeft, topRowTop, mainLeft + tagW, topRowTop + topH);
					this.boxFill.setColor(0xFFDBA838);
					canvas.drawRoundRect(tagRect, topH * 0.26f, topH * 0.26f, this.boxFill);
					this.textPaint.setColor(0xFF211405);
					this.textPaint.setTextSize(Math.max(px(6), topH * 0.64f));
					canvas.drawText("英雄", tagRect.centerX(), tagRect.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);

					final float pillW = Math.min(mainW * 0.32f, Math.max(topH * 2.5f, px(42)));
					final RectF lockPill = new RectF(mainLeft + mainW - pillW, topRowTop, mainLeft + mainW, topRowTop + topH);
					this.boxFill.setColor(0xFF701C24);
					canvas.drawRoundRect(lockPill, topH * 0.5f, topH * 0.5f, this.boxFill);
					this.textPaint.setColor(0xFFFFD8DC);
					this.textPaint.setTextSize(Math.max(px(6), topH * 0.62f));
					canvas.drawText("锁定 ×", lockPill.centerX(), lockPill.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);

					this.textPaint.setColor(0xFFFFF4DC);
					this.textPaint.setTextSize(Math.max(px(7), topH * 0.74f));
					canvas.drawText("恶魔猎手 · 伊利丹", (tagRect.right + lockPill.left) * 0.5f,
							topRowTop + topH * 0.5f + this.textPaint.getTextSize() * 0.34f, this.textPaint);

					// 2) Middle Row: Live Custom-Colored HP Bar + thin MP bar underneath.
					final float mpH = Math.max(px(3), midH * 0.24f);
					final float mpGap = Math.max(px(1.5f), innerH * 0.028f);
					final float hpH = Math.max(px(6), midH - mpH - mpGap);
					final RectF hpBg = new RectF(mainLeft, midTop, mainLeft + mainW, midTop + hpH);
					final float hpRad = Math.min(hpH * 0.32f, px(5));
					this.boxFill.setColor(0xFF170A0D);
					canvas.drawRoundRect(hpBg, hpRad, hpRad, this.boxFill);

					final RtsOverlayState st = RtsOverlayState.get();
					final float sampleFrac = 0.78f;
					final int customHpColor = RpgHealthBarPalette.colorAt(
							st.rpgHealthBarColor(RpgHealthBarPalette.TARGET_PANEL, RpgHealthBarPalette.LOW),
							st.rpgHealthBarColor(RpgHealthBarPalette.TARGET_PANEL, RpgHealthBarPalette.MID),
							st.rpgHealthBarColor(RpgHealthBarPalette.TARGET_PANEL, RpgHealthBarPalette.HIGH),
							sampleFrac);
					final RectF hpFill = new RectF(hpBg.left + 1f, hpBg.top + 1f,
							hpBg.left + 1f + Math.max(0f, (hpBg.width() - 2f) * sampleFrac), hpBg.bottom - 1f);
					this.boxFill.setColor(customHpColor);
					canvas.drawRoundRect(hpFill, Math.max(1f, hpRad - 1f), Math.max(1f, hpRad - 1f), this.boxFill);
					this.boxFill.setColor(0x30FFFFFF);
					canvas.drawRect(hpFill.left + 1f, hpFill.top, Math.max(hpFill.left + 1f, hpFill.right - 1f),
							hpFill.top + Math.max(1.5f, hpFill.height() * 0.28f), this.boxFill);
					this.textPaint.setColor(Color.WHITE);
					this.textPaint.setTextSize(Math.max(px(7), hpH * 0.64f));
					canvas.drawText("2170 / 2772  78%", hpBg.centerX(),
							hpBg.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);

					final RectF mpBg = new RectF(mainLeft, midBottom - mpH, mainLeft + mainW, midBottom);
					this.boxFill.setColor(0xFF0D1728);
					canvas.drawRoundRect(mpBg, mpH * 0.5f, mpH * 0.5f, this.boxFill);
					final RectF mpFill = new RectF(mpBg.left, mpBg.top, mpBg.left + mpBg.width() * 0.62f, mpBg.bottom);
					this.boxFill.setColor(0xFF3D94F5);
					canvas.drawRoundRect(mpFill, mpH * 0.5f, mpH * 0.5f, this.boxFill);

					// 3) Bottom Row: 4 dark micro-chips (攻 / 甲 / 速 / 型).
					final String[] chipLabels = { "攻 120-145+24", "甲 18-4", "速 350", "型 英雄" };
					final float chipGap = Math.max(px(2), mainW * 0.015f);
					final float chipW = (mainW - (chipGap * 3f)) * 0.25f;
					final float chipRad = Math.min(chipH * 0.30f, px(4));
					this.textPaint.setTextSize(Math.max(px(6), chipH * 0.56f));
					for (int i = 0; i < chipLabels.length; i++) {
						final float cx0 = mainLeft + i * (chipW + chipGap);
						final RectF cRect = new RectF(cx0, chipTop, cx0 + chipW, chipTop + chipH);
						this.boxFill.setColor(0xDB0D1017);
						canvas.drawRoundRect(cRect, chipRad, chipRad, this.boxFill);
						this.textPaint.setColor(0xFFEDF2F7);
						canvas.drawText(chipLabels[i], cRect.centerX(),
								cRect.centerY() + this.textPaint.getTextSize() * 0.34f, this.textPaint);
					}

					// 4) Mini buff strip preview below card.
					final float buffSz = Math.max(px(10), Math.min(px(16), r.height() * 0.24f));
					final float buffGap = Math.max(px(2.5f), buffSz * 0.22f);
					final float buffTop = r.bottom + px(3);
					for (int i = 0; i < 4; i++) {
						final float bx = mainLeft + i * (buffSz + buffGap);
						final RectF bRect = new RectF(bx, buffTop, bx + buffSz, buffTop + buffSz);
						this.boxFill.setColor(i < 2 ? 0xFF1F5E3B : 0xFF702028);
						canvas.drawRoundRect(bRect, px(3), px(3), this.boxFill);
					}
					this.textPaint.setTextAlign(Paint.Align.CENTER);
					this.textPaint.setTextSize(px(11));
				}
				else if (RpgHudLayout.MOD_ITEM_SKILLS.equals(id)) {
					final float[] orb = new float[3];
					this.textPaint.setTextAlign(Paint.Align.CENTER);
					for (int k = 0; k < RpgHudLayout.ITEM_SKILL_SLOT_COUNT; k++) {
						RpgLayoutEditorView.this.layout.itemSkillCellGeometry(k, w, h, orb);
						final float cx = orb[0];
						final float cy = h - orb[1];
						final float rad = orb[2];
						this.boxFill.setColor(cfg.visible ? 0xCC12202B : 0x66401C20);
						canvas.drawCircle(cx, cy, rad, this.boxFill);
						this.boxStroke.setColor(sel ? GOLD : (cfg.visible ? 0xE64AD4DA : 0xCCE55353));
						this.boxStroke.setPathEffect(null);
						canvas.drawCircle(cx, cy, rad, this.boxStroke);
						this.textPaint.setColor(cfg.visible ? 0xFFF2E6C4 : 0xFFFF9A9A);
						this.textPaint.setTextSize(Math.max(px(7), rad * 0.56f));
						canvas.drawText("物" + (k + 1), cx, cy + (this.textPaint.getTextSize() * 0.34f), this.textPaint);
					}
					this.textPaint.setTextSize(px(11));
				}
				else {
					this.textPaint.setColor(cfg.visible ? TEXT : 0xFFFF9A9A);
					final String tag = moduleLabel(id) + (cfg.visible ? "" : "(隐藏)");
					canvas.drawText(tag, r.centerX(), r.centerY() + px(4), this.textPaint);
				}
			}
			for (int i = 0; i < (RpgLayoutEditorView.this.lolMode ? 0 : RpgHudLayout.EXTRA_SKILL_SLOT_COUNT); i++) {
				if (RpgLayoutEditorView.this.lolMode) RpgLayoutEditorView.this.layout.lolSkillGeometry(i + 4, w, h, this.skillGeometry);
				else RpgLayoutEditorView.this.layout.extraSkillGeometry(i, w, h, this.skillGeometry);
				final float cx = this.skillGeometry[0];
				final float cy = h - this.skillGeometry[1];
				final float r = this.skillGeometry[2];
				this.boxFill.setColor(0x282FD8CB);
				this.boxStroke.setColor(0xB82FD8CB);
				this.boxStroke.setPathEffect(dash);
				canvas.drawCircle(cx, cy, r, this.boxFill);
				canvas.drawCircle(cx, cy, r, this.boxStroke);
				this.textPaint.setColor(TEXT);
				canvas.drawText(RpgLayoutEditorView.this.lolMode ? String.valueOf(com.etheller.warsmash.input.touch.LolCommandGrid.letter(i + 4)) : "技能" + (RpgHudLayout.SKILL_SLOT_COUNT + i + 1), cx, cy + px(4), this.textPaint);
			}

			for (final RpgHudLayout.CommandButton cb : RpgLayoutEditorView.this.layout.commands()) {
				final RectF r = this.commandRects.get(cb.id);
				if (r == null) {
					continue;
				}
				final boolean sel = cb.id.equals(RpgLayoutEditorView.this.selectedCommandId);
				final boolean isKey = RpgHudLayout.isKeyCommand(cb.command);
				final int baseStroke = isKey ? ACCENT : GOLD;
				this.boxFill.setColor(sel ? (isKey ? 0x662FD8CB : 0x66F5B841)
						: (cb.visible ? (isKey ? 0x442FD8CB : 0x44F5B841) : 0x33E55353));
				this.boxStroke.setColor(sel ? Color.WHITE : baseStroke);
				this.boxStroke.setPathEffect(null);
				canvas.drawRoundRect(r, px(8), px(8), this.boxFill);
				canvas.drawRoundRect(r, px(8), px(8), this.boxStroke);
				this.textPaint.setColor(Color.WHITE);
				canvas.drawText(cb.label, r.centerX(), r.centerY() + px(4), this.textPaint);
			}

			// Shop grab handle. Always on top: it is the only place where the shop panel can be picked up.
			final boolean shopSelected = RpgHudLayout.MOD_SHOP.equals(RpgLayoutEditorView.this.selectedModuleId);
			this.boxFill.setColor(shopSelected ? 0xFFF5B841 : 0xCCF5B841);
			this.boxStroke.setColor(shopSelected ? Color.WHITE : 0xFF10181C);
			this.boxStroke.setPathEffect(null);
			canvas.drawRoundRect(this.shopGripRect, px(15), px(15), this.boxFill);
			canvas.drawRoundRect(this.shopGripRect, px(15), px(15), this.boxStroke);
			this.textPaint.setColor(0xFF10181C);
			this.textPaint.setTextSize(px(11));
			canvas.drawText("⇕ 拖动商店面板", this.shopGripRect.centerX(), this.shopGripRect.centerY() + px(4),
					this.textPaint);
		}

		/**
		 * Picks the shop panel up by its handle. Unlike the other modules the shop cannot be grabbed by its body: the
		 * rectangle is nearly the whole screen, so that would eat every other tap on the workbench.
		 */
		private boolean startShopDrag(final float x, final float y) {
			final RectF rect = this.moduleRects.get(RpgHudLayout.MOD_SHOP);
			if (rect == null) {
				return false;
			}
			selectModule(RpgHudLayout.MOD_SHOP);
			this.dragModId = RpgHudLayout.MOD_SHOP;
			this.dragStartX = x;
			this.dragStartY = y;
			this.dragBaseDx = rect.centerX() / Math.max(1f, getWidth());
			this.dragBaseDy = rect.centerY() / Math.max(1f, getHeight());
			return true;
		}

		private boolean startModuleDrag(final String id, final float x, final float y) {
			if (RpgHudLayout.MOD_SHOP.equals(id) && !id.equals(RpgLayoutEditorView.this.selectedModuleId)) return false;
			final RectF rect = this.moduleRects.get(id);
			if ((rect == null) || !rect.contains(x, y)) {
				return false;
			}
			this.dragModId = id;
			final RpgHudLayout.ModuleConfig cfg = RpgLayoutEditorView.this.layout.module(id);
			this.dragStartX = x;
			this.dragStartY = y;
			this.dragBaseDx = cfg.dx;
			this.dragBaseDy = cfg.dy;
			if (RpgHudLayout.MOD_NPC.equals(id) || RpgHudLayout.MOD_SHOP.equals(id)) {
				this.dragBaseDx = rect.centerX() / Math.max(1f, getWidth());
				this.dragBaseDy = rect.centerY() / Math.max(1f, getHeight());
			}
			selectModule(id);
			return true;
		}

		@Override
		public boolean onTouchEvent(final MotionEvent event) {
			final float x = event.getX();
			final float y = event.getY();
			final float w = Math.max(1f, getWidth());
			final float h = Math.max(1f, getHeight());

			switch (event.getActionMasked()) {
			case MotionEvent.ACTION_DOWN:
				computeRects(w, h);
				this.dragModId = null;
				this.dragCmdId = null;
				// Hit-test custom command buttons first (smaller & above panels).
				for (final RpgHudLayout.CommandButton cb : RpgLayoutEditorView.this.layout.commands()) {
					final RectF r = this.commandRects.get(cb.id);
					if ((r != null) && r.contains(x, y)) {
						this.dragCmdId = cb.id;
						this.dragStartX = x;
						this.dragStartY = y;
						this.dragBaseDx = cb.xFrac;
						this.dragBaseDy = cb.yFrac;
						selectCommand(cb.id);
						return true;
					}
				}
				// The shop's grab handle works from anywhere, selected or not.
				if (this.shopGripRect.contains(x, y)) {
					return startShopDrag(x, y);
				}
				// Skills overlap the old combat group, so select their individual handles first.
				for (int i = 0; i < (RpgLayoutEditorView.this.lolMode ? RpgHudLayout.CUSTOM_ACTIVE_SLOTS : RpgHudLayout.SKILL_SLOT_COUNT); i++) {
					if (startModuleDrag(RpgLayoutEditorView.this.lolMode ? RpgHudLayout.lolSkillModuleId(i) : RpgHudLayout.skillModuleId(i), x, y)) {
						return true;
					}
				}
				if (startModuleDrag(RpgHudLayout.MOD_LEARN_BUTTON, x, y)) return true;
				if (startModuleDrag(RpgHudLayout.MOD_LEARN_BAR, x, y)) return true;
				if (startModuleDrag(RpgHudLayout.MOD_LEARN_BADGE, x, y)) return true;
				for (final String id : this.moduleRects.keySet()) {
					if (startModuleDrag(id, x, y)) {
						return true;
					}
				}
				// Last resort: the rest of an already selected shop panel drags it as a whole, so its empty body
				// still moves it without stealing touches from the NPC list or the skill orbs it overlaps.
				if (isShopSelection() && startModuleDrag(RpgLayoutEditorView.this.selectedModuleId, x, y)) return true;
				clearSelection();
				return true;

			case MotionEvent.ACTION_MOVE:
				final float dxFrac = RpgLayoutEditorView.this.snapToGrid ? Math.round((x - this.dragStartX) / px(28)) * px(28) / w : (x - this.dragStartX) / w;
				final float dyFracUp = RpgLayoutEditorView.this.snapToGrid ? Math.round(-(y - this.dragStartY) / px(28)) * px(28) / h : -(y - this.dragStartY) / h;
				if (this.dragCmdId != null) {
					final List<RpgHudLayout.CommandButton> updated = new ArrayList<>();
					for (final RpgHudLayout.CommandButton c : RpgLayoutEditorView.this.layout.commands()) {
						if (c.id.equals(this.dragCmdId)) {
							updated.add(new RpgHudLayout.CommandButton(c.id, c.label, c.command,
									this.dragBaseDx + dxFrac, this.dragBaseDy + dyFracUp, c.scale, c.alpha, c.visible));
						}
						else {
							updated.add(c);
						}
					}
					RpgLayoutEditorView.this.layout = RpgLayoutEditorView.this.layout.withCommands(updated);
					applyLive();
				}
				else if (this.dragModId != null) {
					final RpgHudLayout.ModuleConfig cur = RpgLayoutEditorView.this.layout.module(this.dragModId);
					RpgLayoutEditorView.this.layout = (RpgHudLayout.MOD_NPC.equals(this.dragModId) || RpgHudLayout.MOD_SHOP.equals(this.dragModId))
							? RpgLayoutEditorView.this.layout.withShopCenter(this.dragModId, w, h,
									this.dragBaseDx + dxFrac, this.dragBaseDy - dyFracUp)
							: RpgLayoutEditorView.this.layout.withModule(this.dragModId,
							new RpgHudLayout.ModuleConfig(this.dragBaseDx + dxFrac, this.dragBaseDy + dyFracUp,
									cur.scale, cur.alpha, cur.visible, cur.widthScale, cur.heightScale));
					applyLive();
				}
				return true;

			case MotionEvent.ACTION_UP:
			case MotionEvent.ACTION_CANCEL:
				this.dragModId = null;
				this.dragCmdId = null;
				return true;

			default:
				return super.onTouchEvent(event);
			}
		}
	}

	// ----------------------------------------------------------------------------------------------- UI helpers

	private LinearLayout sliderRow(final String title, final SeekBar bar, final TextView readout) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setPadding(0, px(4), 0, px(2));
		row.addView(label(title, TEXT_DIM, 12, false), new LinearLayout.LayoutParams(px(36), ViewGroup.LayoutParams.WRAP_CONTENT));
		row.addView(bar, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		readout.setGravity(Gravity.END);
		row.addView(readout, new LinearLayout.LayoutParams(px(44), ViewGroup.LayoutParams.WRAP_CONTENT));
		return row;
	}

	private TextView toolbarChip(final String text, final int bg, final int fg, final OnClickListener click) {
		final TextView tv = label(text, fg, 12, true);
		tv.setGravity(Gravity.CENTER);
		tv.setPadding(px(10), px(5), px(10), px(5));
		tv.setBackground(pillBg(bg, 0, 14));
		tv.setOnClickListener(click);
		return tv;
	}

	private TextView label(final String text, final int color, final float sp, final boolean bold) {
		final TextView tv = new TextView(getContext());
		tv.setText(text);
		tv.setTextColor(color);
		tv.setTextSize(sp);
		if (bold) {
			tv.setTypeface(Typeface.DEFAULT_BOLD);
		}
		return tv;
	}

	private View spacer(final int widthPx) {
		final View v = new View(getContext());
		v.setLayoutParams(new LinearLayout.LayoutParams(widthPx, 1));
		return v;
	}

	private GradientDrawable pillBg(final int fill, final int stroke, final float radiusDp) {
		final GradientDrawable gd = new GradientDrawable();
		gd.setColor(fill);
		gd.setCornerRadius(px(radiusDp));
		if (stroke != 0) {
			gd.setStroke(px(1.2f), stroke);
		}
		return gd;
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}
