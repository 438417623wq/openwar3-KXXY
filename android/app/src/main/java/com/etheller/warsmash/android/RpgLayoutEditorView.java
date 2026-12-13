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
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;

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
	private final LinearLayout toolbar;
	private final LinearLayout propCard;
	private final TextView propTitle;
	private final SeekBar scaleSeek;
	private final TextView scaleVal;
	private final SeekBar alphaSeek;
	private final TextView alphaVal;
	private final CheckBox visibleCheck;
	private final LinearLayout cmdActionRow;
	private boolean bindingProps;

	private String selectedModuleId;
	private String selectedCommandId;

	RpgLayoutEditorView(final Context context, final RpgHudLayout initial, final Callback callback) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		this.layout = (initial == null) ? RpgHudLayout.defaultLayout() : initial;
		this.callback = callback;

		setClickable(true);
		setFocusable(true);

		this.canvasView = new EditorCanvas(context);
		addView(this.canvasView, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

		// Top floating toolbar.
		this.toolbar = new LinearLayout(context);
		this.toolbar.setOrientation(LinearLayout.HORIZONTAL);
		this.toolbar.setGravity(Gravity.CENTER_VERTICAL);
		this.toolbar.setPadding(px(12), px(6), px(12), px(6));
		this.toolbar.setBackground(pillBg(CARD_BG, ACCENT, 24));

		final TextView title = label("RPG 编辑布局", ACCENT, 12, true);
		title.setPadding(0, 0, px(10), 0);
		this.toolbar.addView(title);
		this.toolbar.addView(toolbarChip("+ 添加指令钮", GOLD, 0xFF10181C, v -> addCustomCommandButton()));
		this.toolbar.addView(spacer(px(6)));
		this.toolbar.addView(toolbarChip("重置默认", 0x33FFFFFF, TEXT, v -> {
			this.layout = RpgHudLayout.defaultLayout();
			clearSelection();
			applyLive();
		}));
		this.toolbar.addView(spacer(px(6)));
		this.toolbar.addView(toolbarChip("完成", ACCENT, 0xFF071A1C, v -> finishEditor()));

		final LayoutParams tbLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
		tbLp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
		tbLp.topMargin = px(12);
		addView(this.toolbar, tbLp);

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

		// Command-specific edit/delete buttons.
		this.cmdActionRow = new LinearLayout(context);
		this.cmdActionRow.setOrientation(LinearLayout.HORIZONTAL);
		this.cmdActionRow.setPadding(0, px(6), 0, 0);
		final TextView editCmdBtn = toolbarChip("编辑名称与指令", GOLD, 0xFF10181C, v -> openEditCommandDialog());
		final TextView delCmdBtn = toolbarChip("删除此按钮", DANGER, Color.WHITE, v -> deleteSelectedCommand());
		this.cmdActionRow.addView(editCmdBtn,
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		this.cmdActionRow.addView(spacer(px(8)));
		this.cmdActionRow.addView(delCmdBtn);
		this.cmdActionRow.setVisibility(GONE);
		this.propCard.addView(this.cmdActionRow);

		final LayoutParams propLp = new LayoutParams(px(300), LayoutParams.WRAP_CONTENT);
		propLp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
		propLp.bottomMargin = px(14);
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

	private void updateSelectedVisual(final Float newScale, final Float newAlpha, final Boolean newVisible) {
		if (this.selectedModuleId != null) {
			final RpgHudLayout.ModuleConfig cur = this.layout.module(this.selectedModuleId);
			final RpgHudLayout.ModuleConfig next = new RpgHudLayout.ModuleConfig(cur.dx, cur.dy,
					newScale == null ? cur.scale : newScale,
					newAlpha == null ? cur.alpha : newAlpha,
					newVisible == null ? cur.visible : newVisible);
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

	private void selectModule(final String moduleId) {
		this.selectedModuleId = moduleId;
		this.selectedCommandId = null;
		final RpgHudLayout.ModuleConfig cfg = this.layout.module(moduleId);
		this.bindingProps = true;
		this.propTitle.setText("板块：" + RpgHudLayout.moduleDisplayName(moduleId));
		this.scaleSeek.setProgress(Math.round((cfg.scale - RpgHudLayout.MIN_SCALE) * 100f));
		this.alphaSeek.setProgress(Math.round((cfg.alpha - RpgHudLayout.MIN_ALPHA) * 100f));
		this.visibleCheck.setChecked(cfg.visible);
		this.cmdActionRow.setVisibility(GONE);
		this.bindingProps = false;
		this.propCard.setVisibility(VISIBLE);
		this.canvasView.invalidate();
	}

	private void selectCommand(final String commandId) {
		this.selectedModuleId = null;
		this.selectedCommandId = commandId;
		final RpgHudLayout.CommandButton cb = findCommand(commandId);
		if (cb == null) {
			clearSelection();
			return;
		}
		this.bindingProps = true;
		this.propTitle.setText("指令按钮：" + cb.label + "  [" + (RpgHudLayout.CMD_ESCAPE.equals(cb.command) ? "ESC键" : cb.command) + "]");
		this.scaleSeek.setProgress(Math.round((cb.scale - RpgHudLayout.MIN_SCALE) * 100f));
		this.alphaSeek.setProgress(Math.round((cb.alpha - RpgHudLayout.MIN_ALPHA) * 100f));
		this.visibleCheck.setChecked(cb.visible);
		this.cmdActionRow.setVisibility(VISIBLE);
		this.bindingProps = false;
		this.propCard.setVisibility(VISIBLE);
		this.canvasView.invalidate();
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
		next.add(new RpgHudLayout.CommandButton(id, "-suiji", "-suiji", 0.50f, 0.36f, 1f, 1f, true));
		this.layout = this.layout.withCommands(next);
		applyLive();
		selectCommand(id);
		openEditCommandDialog();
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

	private void applyLive() {
		RtsOverlayState.get().setRpgLayout(this.layout);
		if (this.callback != null) {
			this.callback.onLayoutChanged(this.layout);
		}
		this.canvasView.invalidate();
	}

	private void finishEditor() {
		RtsOverlayState.get().setRpgLayout(this.layout);
		if (this.callback != null) {
			this.callback.onEditorClosed(this.layout);
		}
	}

	// ----------------------------------------------------------------------------------------------- Canvas workbench

	private final class EditorCanvas extends View {
		private final Paint gridPaint = new Paint();
		private final Paint boxFill = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint boxStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Map<String, RectF> moduleRects = new LinkedHashMap<>();
		private final Map<String, RectF> commandRects = new LinkedHashMap<>();
		private final float[] skillGeometry = new float[3];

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
			putModuleRect(RpgHudLayout.MOD_PICKUP, atkX - (outer * 0.9945f) - (s * 0.06f),
					atkYDown + (outer * 0.1045f) - (s * 0.06f), s * 0.12f, s * 0.15f, w, h, l);
			putModuleRect(RpgHudLayout.MOD_NPC, w * 0.605f, (h * 0.455f) - (s * 0.064f), s * 0.21f, s * 0.064f, w, h,
					l);
			final float joyD = s * 0.10f * RtsOverlayState.get().rpgJoystickScale();
			putModuleRect(RpgHudLayout.MOD_JOYSTICK, (w * 0.112f) - (joyD * 0.5f), (h * 0.775f) - (joyD * 0.5f), joyD,
					joyD, w, h, l);
			final float statsW = Math.min(w * 0.30f, s * 0.66f);
			putModuleRect(RpgHudLayout.MOD_CLASSIC_STATS, (w * 0.375f) - (statsW * 0.5f), h - (s * 0.203f), statsW,
					s * 0.185f, w, h, l);
			putModuleRect(RpgHudLayout.MOD_COMBAT, w - (s * 0.70f), h - (s * 0.61f), s * 0.69f, s * 0.57f, w, h, l);
			for (int i = 0; i < RpgHudLayout.SKILL_SLOT_COUNT; i++) {
				l.skillGeometry(i, w, h, this.skillGeometry);
				final float cx = this.skillGeometry[0];
				final float cy = h - this.skillGeometry[1];
				final float r = this.skillGeometry[2];
				this.moduleRects.put(RpgHudLayout.skillModuleId(i), new RectF(cx - r, cy - r, cx + r, cy + r));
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
			final float rw = baseW * cfg.scale;
			final float rh = baseH * cfg.scale;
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
				final RectF r = entry.getValue();
				final RpgHudLayout.ModuleConfig cfg = RpgLayoutEditorView.this.layout.module(id);
				final boolean sel = id.equals(RpgLayoutEditorView.this.selectedModuleId);
				this.boxFill.setColor(sel ? 0x442FD8CB : (cfg.visible ? 0x28141C1F : 0x28E55353));
				this.boxStroke.setColor(sel ? ACCENT : (cfg.visible ? 0xB82FD8CB : 0xCCE55353));
				this.boxStroke.setPathEffect(sel ? null : dash);
				canvas.drawRoundRect(r, px(8), px(8), this.boxFill);
				canvas.drawRoundRect(r, px(8), px(8), this.boxStroke);
				this.textPaint.setColor(cfg.visible ? TEXT : 0xFFFF9A9A);
				final String tag = RpgHudLayout.moduleDisplayName(id) + (cfg.visible ? "" : "(隐藏)");
				canvas.drawText(tag, r.centerX(), r.centerY() + px(4), this.textPaint);
			}

			for (final RpgHudLayout.CommandButton cb : RpgLayoutEditorView.this.layout.commands()) {
				final RectF r = this.commandRects.get(cb.id);
				if (r == null) {
					continue;
				}
				final boolean sel = cb.id.equals(RpgLayoutEditorView.this.selectedCommandId);
				this.boxFill.setColor(sel ? 0x66F5B841 : (cb.visible ? 0x44F5B841 : 0x33E55353));
				this.boxStroke.setColor(sel ? Color.WHITE : GOLD);
				this.boxStroke.setPathEffect(null);
				canvas.drawRoundRect(r, px(8), px(8), this.boxFill);
				canvas.drawRoundRect(r, px(8), px(8), this.boxStroke);
				this.textPaint.setColor(Color.WHITE);
				canvas.drawText(cb.label, r.centerX(), r.centerY() + px(4), this.textPaint);
			}
		}

		private boolean startModuleDrag(final String id, final float x, final float y) {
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
				// Skills overlap the old combat group, so select their individual handles first.
				for (int i = 0; i < RpgHudLayout.SKILL_SLOT_COUNT; i++) {
					if (startModuleDrag(RpgHudLayout.skillModuleId(i), x, y)) {
						return true;
					}
				}
				for (final String id : this.moduleRects.keySet()) {
					if (startModuleDrag(id, x, y)) {
						return true;
					}
				}
				clearSelection();
				return true;

			case MotionEvent.ACTION_MOVE:
				final float dxFrac = (x - this.dragStartX) / w;
				final float dyFracUp = -(y - this.dragStartY) / h;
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
					RpgLayoutEditorView.this.layout = RpgLayoutEditorView.this.layout.withModule(this.dragModId,
							new RpgHudLayout.ModuleConfig(this.dragBaseDx + dxFrac, this.dragBaseDy + dyFracUp,
									cur.scale, cur.alpha, cur.visible));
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
