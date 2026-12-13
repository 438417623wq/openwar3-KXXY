package com.etheller.warsmash.android;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The bar that floats at the top of the screen while a layout is edited, laid out the way the reference control editor
 * does it: a grip to move the bar out of the way, the scheme in force, then one icon per action, and the way out at the
 * end.
 *
 * <p>
 * The actions that need a key are dimmed until one is picked, so it is visible at a glance whether "bin" would remove
 * anything, instead of a tap doing nothing.
 * </p>
 */
final class RtsEditToolbar extends LinearLayout {
	interface Host {
		void onAdd();

		void onRemove();

		void onSettings();

		void onIcons();

		void onUndo();

		void onRedo();

		void onDone();

		void onPlan();
	}

	private final float density;
	private final RtsIconButton grip;
	private final RtsIconButton remove;
	private final RtsIconButton settings;
	private final RtsIconButton icons;
	private final RtsIconButton undo;
	private final RtsIconButton redo;
	private final TextView planName;
	/** How far the bar has been dragged from where its layout puts it, in pixels. */
	private float shiftX;
	private float shiftY;

	RtsEditToolbar(final Context context, final Host host) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		setOrientation(HORIZONTAL);
		setGravity(Gravity.CENTER_VERTICAL);
		setPadding(px(4), px(3), px(6), px(3));
		final GradientDrawable background = new GradientDrawable();
		background.setColor(RtsEditorTheme.TOOL);
		background.setCornerRadius(px(14));
		background.setStroke(Math.max(1, px(1)), 0x33FFFFFF);
		setBackground(background);
		setElevation(px(8));

		final RtsIconButton grip = new RtsIconButton(context, "move", 34);
		grip.setContentDescription("移动工具栏");
		addView(grip);
		this.grip = grip;
		final LinearLayout titles = new LinearLayout(context);
		titles.setOrientation(VERTICAL);
		titles.setPadding(px(6), 0, px(6), 0);
		titles.setClickable(true);
		final TextView caption = new TextView(context);
		caption.setText("方案");
		caption.setTextColor(RtsEditorTheme.TOOL_DIM);
		caption.setTextSize(9);
		titles.addView(caption);
		this.planName = new TextView(context);
		this.planName.setTextColor(0xFF6FC7F2);
		this.planName.setTextSize(12);
		this.planName.setTypeface(Typeface.DEFAULT_BOLD);
		this.planName.setSingleLine(true);
		titles.addView(this.planName);
		titles.setOnClickListener(v -> host.onPlan());
		addView(titles);

		addView(divider());

		tool(context, "add", "添加按键", host::onAdd);
		this.remove = tool(context, "trash", "删除选中按键", host::onRemove);
		this.settings = tool(context, "settings", "编辑选中按键", host::onSettings);
		this.icons = tool(context, "image", "图标库", host::onIcons);
		addView(divider());

		this.undo = tool(context, "undo", "撤销", host::onUndo);
		this.redo = tool(context, "redo", "重做", host::onRedo);

		addView(divider());

		final TextView done = new TextView(context);
		done.setText("完成");
		done.setTextSize(12);
		done.setTypeface(Typeface.DEFAULT_BOLD);
		done.setTextColor(0xFFFFFFFF);
		done.setGravity(Gravity.CENTER);
		done.setPadding(px(12), px(7), px(12), px(7));
		final GradientDrawable accent = new GradientDrawable();
		accent.setColor(RtsEditorTheme.ACCENT);
		accent.setCornerRadius(px(9));
		done.setBackground(accent);
		done.setOnClickListener(v -> host.onDone());
		final LinearLayout.LayoutParams doneParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
				ViewGroup.LayoutParams.WRAP_CONTENT);
		doneParams.leftMargin = px(4);
		addView(done, doneParams);

		setHistory(false, false);
		setSelection(false);
	}

	/** The grip is offered to the overlay, which knows how far the bar may be dragged. */
	View grip() {
		return this.grip;
	}

	/**
	 * Lights the two buttons that own the property card, so the bar says whether the card is up without the player
	 * having to look past it.
	 *
	 * @param card  whether the card is showing
	 * @param icons whether it is showing its picture page rather than its properties
	 */
	void setPanelOpen(final boolean card, final boolean icons) {
		this.settings.setOn(card && !icons);
		this.icons.setOn(card && icons);
	}

	/**
	 * Lets the bar be dragged by its handle. It starts centred at the top and only shifts from there, so turning the
	 * screen keeps it in the same place relative to the centre, and a drag can never push it off either edge.
	 */
	void makeDraggable() {
		this.grip.setOnTouchListener(new OnTouchListener() {
			private float grabX;
			private float grabY;

			@Override
			public boolean onTouch(final View touched, final MotionEvent event) {
				switch (event.getActionMasked()) {
				case MotionEvent.ACTION_DOWN:
					// Kept as an offset from where the bar is, so it never jumps to the finger.
					this.grabX = event.getRawX() - RtsEditToolbar.this.shiftX;
					this.grabY = event.getRawY() - RtsEditToolbar.this.shiftY;
					return true;
				case MotionEvent.ACTION_MOVE:
					final float sideways = Math.max(0f, (parentWidth() - getWidth()) / 2f);
					final float down = Math.max(0f, parentHeight() - getHeight() - px(8));
					RtsEditToolbar.this.shiftX = Math.max(-sideways,
							Math.min(sideways, event.getRawX() - this.grabX));
					RtsEditToolbar.this.shiftY = Math.max(-px(8),
							Math.min(down, event.getRawY() - this.grabY));
					setTranslationX(RtsEditToolbar.this.shiftX);
					setTranslationY(RtsEditToolbar.this.shiftY);
					return true;
				case MotionEvent.ACTION_UP:
				case MotionEvent.ACTION_CANCEL:
					return true;
				default:
					return false;
				}
			}
		});
	}

	private float parentWidth() {
		final ViewGroup parent = (ViewGroup) getParent();
		return parent == null ? getResources().getDisplayMetrics().widthPixels : parent.getWidth();
	}

	private float parentHeight() {
		final ViewGroup parent = (ViewGroup) getParent();
		return parent == null ? getResources().getDisplayMetrics().heightPixels : parent.getHeight();
	}

	private RtsIconButton tool(final Context context, final String glyph, final String description,
			final Runnable action) {
		final RtsIconButton button = new RtsIconButton(context, glyph, 36);
		button.setContentDescription(description);
		button.setOnClickListener(v -> action.run());
		addView(button);
		return button;
	}

	private View divider() {
		final View line = new View(getContext());
		line.setBackgroundColor(0x33FFFFFF);
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(Math.max(1, px(1)), px(20));
		params.leftMargin = px(5);
		params.rightMargin = px(5);
		line.setLayoutParams(params);
		return line;
	}

	void setPlanName(final String name) {
		this.planName.setText(name);
	}

	void setHistory(final boolean canUndo, final boolean canRedo) {
		this.undo.setEnabled(canUndo);
		this.redo.setEnabled(canRedo);
		this.undo.invalidate();
		this.redo.invalidate();
	}

	void setSelection(final boolean chosen) {
		this.remove.setEnabled(chosen);
		this.settings.setEnabled(chosen);
		this.icons.setEnabled(chosen);
		this.remove.invalidate();
		this.settings.invalidate();
		this.icons.invalidate();
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}
