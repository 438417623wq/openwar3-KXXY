package com.etheller.warsmash.android;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable.Orientation;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import com.etheller.warsmash.input.touch.ControlScheme;
import com.etheller.warsmash.input.touch.RpgHealthBarPalette;
import com.etheller.warsmash.input.touch.RtsOverlayState;

/** Single-page editor for the RPG health-bar palettes. */
final class RpgHealthBarEditor {
	private static final int CARD = 0xFF141C1F;
	private static final int CARD_2 = 0xFF192327;
	private static final int ACCENT = 0xFF2FD8CB;
	private static final int[] SWATCHES = { 0xFFE53935, 0xFFFF8F00, 0xFFFFD600, 0xFF43A047, 0xFF00ACC1,
			0xFF1E88E5, 0xFF8E24AA, 0xFFE91E63, 0xFFFFFFFF, 0xFF202124, 0xFF8D6E63, 0xFF90A4AE };
	private static final String[] GROUP_NAMES = { "己方", "敌方", "中立", "敌方面板" };
	private static final String[] WORLD_GROUP_NAMES = { "己方", "敌方", "中立" };
	private static final String[] STOP_NAMES = { "低血量", "半血", "高血量" };
	private final Context context;
	private final RtsOverlayState state;
	private final ControlScheme scheme;
	private final String[] activeGroupNames;
	private final Runnable onChanged;
	private int group;
	private int stop;
	private int color;
	private float[] hsv = new float[3];
	private LinearLayout content;
	private LinearLayout preview;
	private TextView colorValue;
	private EditText hex;
	private SeekBar hueBar;
	private SeekBar satBar;
	private SeekBar valueBar;
	private TextView[] groupTabs;
	private TextView[] stopTabs;
	private boolean syncing;
	private Dialog dialog;

	RpgHealthBarEditor(final Context context, final RtsOverlayState state, final Runnable onChanged) {
		this(context, state, ControlScheme.RPG, RpgHealthBarPalette.OWN, onChanged);
	}

	RpgHealthBarEditor(final Context context, final RtsOverlayState state, final int initialGroup,
			final Runnable onChanged) {
		this(context, state, ControlScheme.RPG, initialGroup, onChanged);
	}

	RpgHealthBarEditor(final Context context, final RtsOverlayState state, final ControlScheme scheme,
			final int initialGroup, final Runnable onChanged) {
		this.context = context;
		this.state = state;
		this.scheme = (scheme == null) ? ControlScheme.RPG : scheme;
		this.activeGroupNames = (this.scheme == ControlScheme.RPG) ? GROUP_NAMES : WORLD_GROUP_NAMES;
		this.group = (initialGroup >= 0 && initialGroup < this.activeGroupNames.length) ? initialGroup
				: RpgHealthBarPalette.OWN;
		this.onChanged = onChanged;
	}

	private String schemeTitleSuffix() {
		if (this.scheme == ControlScheme.RTS) {
			return "（RTS 独立）";
		}
		if (this.scheme == ControlScheme.AUTO_LR) {
			return "（智能左右键独立）";
		}
		return "（RPG 独立）";
	}

	void show() {
		this.dialog = new Dialog(this.context);
		final LinearLayout card = new LinearLayout(this.context);
		card.setOrientation(LinearLayout.VERTICAL);
		card.setPadding(dp(14), dp(10), dp(14), dp(10));
		card.setBackground(round(CARD, 0x992FD8CB));
		card.setElevation(dp(12));
		final LinearLayout header = new LinearLayout(this.context);
		header.setGravity(Gravity.CENTER_VERTICAL);
		final TextView title = label("血条颜色设置" + schemeTitleSuffix());
		title.setTextSize(16);
		title.setTypeface(null, android.graphics.Typeface.BOLD);
		header.addView(title, new LinearLayout.LayoutParams(0, dp(44), 1f));
		final TextView close = label("✕");
		close.setGravity(Gravity.CENTER);
		close.setBackground(round(CARD_2, 0x56FFFFFF));
		close.setOnClickListener(v -> this.dialog.dismiss());
		header.addView(close, new LinearLayout.LayoutParams(dp(42), dp(38)));
		card.addView(header);
		final CappedScrollView scroll = new CappedScrollView(this.context);
		scroll.setFillViewport(false);
		scroll.setVerticalScrollBarEnabled(true);
		scroll.setScrollbarFadingEnabled(true);
		scroll.addView(buildContent());
		card.addView(scroll, new LinearLayout.LayoutParams(-1, -2));
		final TextView done = label("完成");
		done.setGravity(Gravity.CENTER);
		done.setTextColor(0xFF06181A);
		done.setTypeface(null, android.graphics.Typeface.BOLD);
		done.setBackground(round(ACCENT, 0));
		done.setOnClickListener(v -> this.dialog.dismiss());
		final LinearLayout.LayoutParams doneLp = new LinearLayout.LayoutParams(-1, dp(42));
		doneLp.topMargin = dp(8);
		card.addView(done, doneLp);
		this.dialog.setContentView(card);
		final Window window = this.dialog.getWindow();
		if (window != null) {
			window.setBackgroundDrawableResource(android.R.color.transparent);
			window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
			final WindowManager.LayoutParams params = window.getAttributes();
			params.dimAmount = 0.58f;
			window.setAttributes(params);
		}
		this.dialog.show();
		if (window != null) {
			final int screenWidth = this.context.getResources().getDisplayMetrics().widthPixels;
			window.setLayout(Math.min(screenWidth - dp(28), dp(440)), -2);
		}
	}

	private LinearLayout buildContent() {
		this.content = new LinearLayout(this.context);
		this.content.setOrientation(LinearLayout.VERTICAL);
		this.content.setPadding(dp(18), dp(4), dp(18), dp(14));
		rowTabs(this.activeGroupNames, this.group, index -> { this.group = index; loadColor(); refresh(); });
		this.preview = new LinearLayout(this.context);
		this.preview.setOrientation(LinearLayout.HORIZONTAL);
		this.preview.setGravity(Gravity.CENTER_VERTICAL);
		this.preview.setPadding(0, dp(12), 0, dp(12));
		this.content.addView(this.preview, new LinearLayout.LayoutParams(-1, dp(18)));
		rowTabs(STOP_NAMES, this.stop, index -> { this.stop = index; loadColor(); refresh(); });
		this.colorValue = label("当前颜色");
		this.content.addView(this.colorValue);
		final LinearLayout swatches = new LinearLayout(this.context);
		swatches.setOrientation(LinearLayout.VERTICAL);
		swatches.setPadding(0, dp(6), 0, dp(8));
		for (int row = 0; row < 2; row++) {
			final LinearLayout swatchRow = new LinearLayout(this.context);
			swatchRow.setGravity(Gravity.CENTER);
			for (int column = 0; column < 6; column++) {
				final int picked = SWATCHES[(row * 6) + column];
				final TextView swatch = new TextView(this.context);
				swatch.setBackground(round(picked, 0x66FFFFFF));
				swatch.setText("  ");
				swatch.setOnClickListener(v -> setColor(picked));
				final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(28), 1f);
				lp.setMargins(dp(3), dp(2), dp(3), dp(2));
				swatchRow.addView(swatch, lp);
			}
			swatches.addView(swatchRow);
		}
		this.content.addView(swatches);
		this.hueBar = slider("色相", 360);
		this.satBar = slider("饱和度", 100);
		this.valueBar = slider("亮度", 100);
		final EditText field = new EditText(this.context);
		this.hex = field;
		field.setSingleLine(true);
		field.setHint("HEX，例如 #39C96B，也可输入 128,200,64");
		this.content.addView(field);
		field.addTextChangedListener(new TextWatcher() {
			@Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
			@Override public void onTextChanged(CharSequence s, int start, int before, int count) {
				if (!syncing) { final Integer parsed = parse(s.toString()); if (parsed != null) setColor(parsed); }
			}
			@Override public void afterTextChanged(Editable e) { }
		});
		final LinearLayout actions = new LinearLayout(this.context);
		actions.setOrientation(LinearLayout.HORIZONTAL);
		button(actions, "猩红", () -> preset(new int[] { 0xFFB81E24, 0xFFD92B38, 0xFFEE4A54 }));
		button(actions, "绿黄红", () -> preset(new int[] { 0xFFE4473C, 0xFFFFD43B, 0xFF39C96B }));
		button(actions, "蓝青白", () -> preset(new int[] { 0xFF2557C7, 0xFF39D4E8, 0xFFF0FBFF }));
		button(actions, "默认", () -> preset(RpgHealthBarPalette.DEFAULTS[this.group]));
		this.content.addView(actions);
		loadColor();
		refresh();
		return this.content;
	}

	private interface Pick { void accept(int index); }
	private void rowTabs(final String[] names, final int selected, final Pick pick) {
		final LinearLayout row = new LinearLayout(this.context);
		row.setOrientation(LinearLayout.HORIZONTAL);
		final TextView[] tabs = new TextView[names.length];
		for (int i = 0; i < names.length; i++) {
			final int index = i;
			final TextView tab = label(names[i]);
			tab.setGravity(Gravity.CENTER);
			tab.setBackground(round(i == selected ? 0xFF246D6A : 0xFF263337, 0x56FFFFFF));
			tab.setOnClickListener(v -> { pick.accept(index); updateTabs(); });
			tabs[i] = tab;
			final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(42), 1f);
			lp.setMargins(dp(2), dp(3), dp(2), dp(3)); row.addView(tab, lp);
		}
		if (names == this.activeGroupNames) this.groupTabs = tabs; else this.stopTabs = tabs;
		this.content.addView(row);
	}

	private SeekBar slider(final String name, final int max) {
		this.content.addView(label(name));
		final SeekBar bar = new SeekBar(this.context);
		bar.setMax(max);
		bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
			@Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
				if (fromUser && !syncing) {
					if (seekBar == hueBar) hsv[0] = progress;
					else if (seekBar == satBar) hsv[1] = progress / 100f;
					else hsv[2] = progress / 100f;
					setColor(Color.HSVToColor(hsv));
				}
			}
			@Override public void onStartTrackingTouch(SeekBar seekBar) { }
			@Override public void onStopTrackingTouch(SeekBar seekBar) { }
		});
		this.content.addView(bar);
		return bar;
	}

	private void refresh() {
		if (this.content == null) return;
		final int low = this.state.healthBarColor(this.scheme, this.group, RpgHealthBarPalette.LOW);
		final int mid = this.state.healthBarColor(this.scheme, this.group, RpgHealthBarPalette.MID);
		final int high = this.state.healthBarColor(this.scheme, this.group, RpgHealthBarPalette.HIGH);
		final GradientDrawable gradient = new GradientDrawable(Orientation.LEFT_RIGHT, new int[] { low, mid, high });
		gradient.setCornerRadius(dp(8));
		this.preview.setBackground(gradient);
		this.colorValue.setText(String.format(java.util.Locale.ROOT, "%s · #%06X", STOP_NAMES[this.stop], this.color & 0xFFFFFF));
	}

	private void updateTabs() {
		for (int i = 0; i < this.groupTabs.length; i++) this.groupTabs[i].setBackground(round(i == this.group ? 0xFF246D6A : 0xFF263337, 0x56FFFFFF));
		for (int i = 0; i < this.stopTabs.length; i++) this.stopTabs[i].setBackground(round(i == this.stop ? 0xFF246D6A : 0xFF263337, 0x56FFFFFF));
	}

	private void loadColor() {
		this.color = this.state.healthBarColor(this.scheme, this.group, this.stop);
		Color.colorToHSV(this.color, this.hsv);
		this.syncing = true;
		if (this.hueBar != null) this.hueBar.setProgress(Math.round(this.hsv[0]));
		if (this.satBar != null) this.satBar.setProgress(Math.round(this.hsv[1] * 100));
		if (this.valueBar != null) this.valueBar.setProgress(Math.round(this.hsv[2] * 100));
		if (this.hex != null) this.hex.setText(String.format(java.util.Locale.ROOT, "#%06X", this.color & 0xFFFFFF));
		this.syncing = false;
	}

	private void setColor(final int color) {
		this.color = color | 0xFF000000;
		this.state.setHealthBarColor(this.scheme, this.group, this.stop, this.color);
		this.onChanged.run();
		Color.colorToHSV(this.color, this.hsv);
		this.syncing = true;
		if (this.hueBar != null) this.hueBar.setProgress(Math.round(this.hsv[0]));
		if (this.satBar != null) this.satBar.setProgress(Math.round(this.hsv[1] * 100));
		if (this.valueBar != null) this.valueBar.setProgress(Math.round(this.hsv[2] * 100));
		if (this.hex != null) this.hex.setText(String.format(java.util.Locale.ROOT, "#%06X", this.color & 0xFFFFFF));
		this.syncing = false;
		refresh();
	}

	private void preset(final int[] colors) {
		for (int i = 0; i < 3; i++) this.state.setHealthBarColor(this.scheme, this.group, i, colors[i]);
		loadColor(); refresh(); this.onChanged.run();
	}
	private void button(final LinearLayout row, final String text, final Runnable run) {
		final TextView b = label(text); b.setGravity(Gravity.CENTER); b.setBackground(round(0xFF246D6A, 0x56FFFFFF));
		b.setOnClickListener(v -> run.run());
		final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(42), 1f); lp.setMargins(dp(2), 0, dp(2), 0); row.addView(b, lp);
	}
	private TextView label(final String text) { final TextView v = new TextView(this.context); v.setText(text); v.setTextColor(Color.WHITE); v.setTextSize(13); return v; }
	private GradientDrawable round(final int color, final int stroke) { final GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(8)); d.setStroke(dp(1), stroke); return d; }
	private int dp(final int n) { return Math.round(n * this.context.getResources().getDisplayMetrics().density); }

	private final class CappedScrollView extends ScrollView {
		CappedScrollView(final Context context) { super(context); }
		@Override protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
			final int maxHeight = Math.round(RpgHealthBarEditor.this.context.getResources().getDisplayMetrics().heightPixels * 0.62f);
			super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(maxHeight, MeasureSpec.AT_MOST));
		}
	}
	private static Integer parse(final String raw) {
		try { final String s = raw.trim(); if (s.matches("#?[0-9a-fA-F]{6}")) return 0xFF000000 | Integer.parseInt(s.replace("#", ""), 16);
			final String[] c = s.split(","); if (c.length == 3) { int r = Integer.parseInt(c[0].trim()), g = Integer.parseInt(c[1].trim()), b = Integer.parseInt(c[2].trim()); if (r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255) return Color.rgb(r,g,b); }
		} catch (RuntimeException ignored) { }
		return null;
	}
}
