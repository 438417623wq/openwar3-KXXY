package com.etheller.warsmash.android;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.PopupWindow;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The pieces the layout editor is built from, drawn here rather than taken from the platform theme so they look like the
 * screen they belong to: a dark grid to arrange keys on, a floating toolbar of line icons, and a light property card.
 *
 * <p>
 * The card is light on purpose. It is the one surface in the game that is a form rather than a control, and reading a
 * list of options against a dark map is worse than reading it on paper.
 * </p>
 */
final class RtsEditorTheme {
	/** The card the properties sit on. */
	static final int CARD = 0xFFFFFFFF;
	/** Text on the card. */
	static final int INK = 0xFF20272A;
	static final int INK_DIM = 0xFF6C787C;
	/** The line around a field and the rules between groups. */
	static final int LINE = 0xFFC6CDD0;
	/** The one colour that means "this one" on the card: the selected option, the filled part of a slider. */
	static final int ACCENT = 0xFF1E88E5;
	static final int TRACK = 0xFFDCE2E5;
	static final int DANGER = 0xFFD94A3D;
	/** The floating bar over the grid. */
	static final int TOOL = 0xE8171B1D;
	static final int TOOL_INK = 0xFFF1F5F6;
	static final int TOOL_DIM = 0xFF9AA6A9;

	private RtsEditorTheme() {
	}
}

/**
 * The dark grid the keys are arranged on. It covers the game while a layout is edited, the way a control editor on the
 * desktop takes the whole window: a key must be visible against the same background every time, not against whatever
 * part of the map happens to be under it.
 */
final class RtsGridBackdrop extends View {
	private static final int BACKGROUND = 0xF4090D0F;
	private static final int CELL = 0xFF273134;
	private static final int AXIS = 0xFF3E5054;

	private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

	RtsGridBackdrop(final Context context) {
		super(context);
		this.paint.setStyle(Paint.Style.STROKE);
		setClickable(false);
	}

	@Override
	protected void onDraw(final Canvas canvas) {
		final int width = getWidth();
		final int height = getHeight();
		if ((width <= 0) || (height <= 0)) {
			return;
		}
		canvas.drawColor(BACKGROUND);
		final int cell = Math.max(24, Math.max(width, height) / 26);
		this.paint.setAntiAlias(false);
		this.paint.setStrokeWidth(1f);
		this.paint.setColor(CELL);
		for (int x = 0; x <= width; x += cell) {
			canvas.drawLine(x, 0, x, height, this.paint);
		}
		for (int y = 0; y <= height; y += cell) {
			canvas.drawLine(0, y, width, y, this.paint);
		}
		// A cross through the middle, so the centre of the screen can be found by eye while placing a cluster of keys.
		final int cx = (width / 2 / cell) * cell;
		final int cy = (height / 2 / cell) * cell;
		this.paint.setColor(AXIS);
		canvas.drawLine(cx, 0, cx, height, this.paint);
		canvas.drawLine(0, cy, width, cy, this.paint);
	}
}

/**
 * A line icon on the toolbar. The pictures come from the same path set the keys use, so the bar needs no image files and
 * stays sharp on any screen.
 */
final class RtsIconButton extends View {
	private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
	private final String glyph;
	private final float density;
	private final int inset;
	private boolean on;
	private int ink = RtsEditorTheme.TOOL_INK;
	private int pressedFill = 0x33FFFFFF;

	RtsIconButton(final Context context, final String glyph, final int sizeDp) {
		super(context);
		this.glyph = glyph;
		this.density = context.getResources().getDisplayMetrics().density;
		this.inset = px(4);
		setClickable(true);
		setFocusable(false);
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(px(sizeDp), px(sizeDp));
		setLayoutParams(params);
	}

	/** Chooses the colour the picture is drawn in, for a button that sits on the light card rather than the dark bar. */
	void setInk(final int ink, final int pressedFill) {
		this.ink = ink;
		this.pressedFill = pressedFill;
		invalidate();
	}

	/** Marks a toggle, such as undo having something to take back. */
	void setOn(final boolean on) {
		this.on = on;
		invalidate();
	}

	@Override
	protected void onDraw(final Canvas canvas) {
		final float size = Math.min(getWidth(), getHeight());
		final float radius = size * 0.28f;
		if (isPressed() || this.on) {
			final GradientDrawable background = new GradientDrawable();
			// A lit switch is drawn in the accent colour rather than a faint black wash, which is invisible on the dark
			// bar and reads as "nothing happened" when the player presses it.
			background.setColor(isPressed() ? this.pressedFill : (this.on ? 0x3D1E88E5 : 0x1F000000));
			background.setCornerRadius(radius);
			background.setBounds(0, 0, getWidth(), getHeight());
			background.draw(canvas);
		}
		final boolean usable = isEnabled();
		final int color = !usable ? withAlpha(this.ink, 0x66) : (this.on ? 0xFF64B5F6 : this.ink);
		final float side = size - (this.inset * 2);
		RtsIcons.glyph(canvas, this.paint, this.glyph, getWidth() / 2f, getHeight() / 2f, side, color);
	}

	private static int withAlpha(final int color, final int alpha) {
		return (alpha << 24) | (color & 0x00FFFFFF);
	}

	@Override
	public boolean performClick() {
		return super.performClick();
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}

/**
 * A slider in the shape the reference editor uses: a thin track, the filled part in the accent colour, a round handle
 * and the value spelled out at the right. The value is written where it is read, so a number never has to be guessed
 * from the position of a dot.
 */
final class RtsSlider extends View {
	interface Listener {
		void onValue(RtsSlider slider, int value, boolean fromUser);
	}

	private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
	private final float density;
	private int min;
	private int max;
	private int step = 1;
	private int value;
	private String suffix = "";
	private Listener listener;
	private final float slop;
	private float downX;
	private float downY;
	private boolean dragging;

	RtsSlider(final Context context, final int min, final int max, final String suffix) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		this.slop = ViewConfiguration.get(context).getScaledTouchSlop();
		this.min = min;
		this.max = max;
		this.suffix = suffix == null ? "" : suffix;
		this.paint.setTextAlign(Paint.Align.RIGHT);
		setClickable(true);
	}

	void setStep(final int step) {
		this.step = Math.max(1, step);
	}

	void setListener(final Listener listener) {
		this.listener = listener;
	}

	int value() {
		return this.value;
	}

	/** Moves the handle without telling anyone, for filling the card in. */
	void setValueQuietly(final int wanted) {
		this.value = snap(wanted);
		invalidate();
	}

	void setValue(final int wanted) {
		final int next = snap(wanted);
		if (next == this.value) {
			return;
		}
		this.value = next;
		invalidate();
		if (this.listener != null) {
			this.listener.onValue(this, next, true);
		}
	}

	private int snap(final int wanted) {
		final int clamped = Math.max(this.min, Math.min(this.max, wanted));
		return this.min + (Math.round((clamped - this.min) / (float) this.step) * this.step);
	}

	@Override
	protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
		final int width = resolveSize(px(180), widthMeasureSpec);
		setMeasuredDimension(width, Math.round(this.density * 30));
	}

	@Override
	protected void onDraw(final Canvas canvas) {
		final float width = getWidth();
		final float height = getHeight();
		final float centerY = height / 2f;
		final float thumbRadius = this.density * 8.5f;

		this.paint.setTextSize(this.density * 12);
		this.paint.setStyle(Paint.Style.FILL);
		this.paint.setColor(RtsEditorTheme.INK_DIM);
		final String text = Math.round(this.value) + this.suffix;
		canvas.drawText(text, width, centerY + (this.density * 4.4f), this.paint);
		final float textWidth = this.paint.measureText(text);
		final float trackRight = Math.max(thumbRadius * 2, width - textWidth - (this.density * 8));
		final float trackHeight = this.density * 5;
		final RectF track = new RectF(0, centerY - (trackHeight / 2f), trackRight,
				centerY + (trackHeight / 2f));

		this.paint.setColor(RtsEditorTheme.TRACK);
		canvas.drawRoundRect(track, trackHeight / 2f, trackHeight / 2f, this.paint);

		final float progress = (this.max == this.min) ? 0f : (this.value - this.min) / (float) (this.max - this.min);
		final float thumbX = thumbRadius + (progress * Math.max(1f, trackRight - (thumbRadius * 2)));
		this.paint.setColor(RtsEditorTheme.ACCENT);
		canvas.drawRoundRect(new RectF(track.left, track.top, Math.max(track.left, thumbX), track.bottom),
				trackHeight / 2f, trackHeight / 2f, this.paint);
		canvas.drawCircle(thumbX, centerY, thumbRadius, this.paint);
		this.paint.setColor(0xFFFFFFFF);
		canvas.drawCircle(thumbX, centerY, thumbRadius * 0.42f, this.paint);
	}

	/**
	 * A slider sits inside a card that scrolls, so it may only claim the gesture once it knows the finger is moving
	 * sideways. Claiming the press outright would make the card impossible to scroll from anywhere a slider happens to
	 * be, which is most of it. A press that never turns into a sideways drag is treated as a tap on the track.
	 */
	@Override
	public boolean onTouchEvent(final MotionEvent event) {
		switch (event.getActionMasked()) {
		case MotionEvent.ACTION_DOWN:
			this.downX = event.getX();
			this.downY = event.getY();
			this.dragging = false;
			return true;
		case MotionEvent.ACTION_MOVE:
			final float dx = Math.abs(event.getX() - this.downX);
			final float dy = Math.abs(event.getY() - this.downY);
			if (!this.dragging) {
				if ((dy > this.slop) && (dy > dx)) {
					return true;
				}
				if (dx <= this.slop) {
					return true;
				}
				this.dragging = true;
				if (getParent() != null) {
					getParent().requestDisallowInterceptTouchEvent(true);
				}
			}
			apply(event.getX());
			return true;
		case MotionEvent.ACTION_UP:
			if (!this.dragging) {
				apply(event.getX());
			}
			this.dragging = false;
			if (getParent() != null) {
				getParent().requestDisallowInterceptTouchEvent(false);
			}
			performClick();
			return true;
		case MotionEvent.ACTION_CANCEL:
			this.dragging = false;
			return true;
		default:
			return super.onTouchEvent(event);
		}
	}

	private void apply(final float x) {
		final float width = getWidth();
		this.paint.setTextSize(this.density * 12);
		final String widest = Math.round(this.max) + this.suffix;
		final float textWidth = this.paint.measureText(widest);
		final float thumbRadius = this.density * 8.5f;
		final float usable = Math.max(1f, width - textWidth - (this.density * 8) - (thumbRadius * 2));
		final float progress = Math.max(0f, Math.min(1f, (x - thumbRadius) / usable));
		setValue(Math.round(this.min + (progress * (this.max - this.min))));
	}

	@Override
	public boolean performClick() {
		return super.performClick();
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}

/**
 * A labelled field that opens a list of choices, the way the reference editor lays out every option: the label above,
 * the value in a box with a chevron, the choices in a dropdown under it.
 */
final class RtsCombo extends LinearLayout {
	interface Listener {
		void onPicked(RtsCombo combo, int index);
	}

	private final float density;
	private final TextView value;
	private final LinearLayout box;
	private String[] options = new String[0];
	/** Choices that are shown but cannot be taken: the list says why a key has no other way to behave. */
	private int[] disabled = new int[0];
	private int selected;
	private Listener listener;
	private PopupWindow popup;

	RtsCombo(final Context context, final String label) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		setOrientation(VERTICAL);

		final TextView caption = new TextView(context);
		caption.setText(label);
		caption.setTextColor(RtsEditorTheme.INK_DIM);
		caption.setTextSize(11);
		addView(caption, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		this.box = new LinearLayout(context);
		this.box.setOrientation(HORIZONTAL);
		this.box.setGravity(Gravity.CENTER_VERTICAL);
		this.box.setPadding(px(10), 0, px(8), 0);
		this.box.setBackground(field());
		this.box.setClickable(true);
		this.box.setOnClickListener(v -> open());

		this.value = new TextView(context);
		this.value.setTextColor(RtsEditorTheme.INK);
		this.value.setTextSize(13);
		this.value.setSingleLine(true);
		this.value.setEllipsize(android.text.TextUtils.TruncateAt.END);
		this.box.addView(this.value, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

		final TextView chevron = new TextView(context);
		chevron.setText("▾");
		chevron.setTextColor(RtsEditorTheme.INK_DIM);
		chevron.setTextSize(12);
		this.box.addView(chevron);

		final LinearLayout.LayoutParams boxParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				px(36));
		boxParams.topMargin = px(3);
		addView(this.box, boxParams);
	}

	void setListener(final Listener listener) {
		this.listener = listener;
	}

	int selected() {
		return this.selected;
	}

	/** Replaces the choices; the value shown follows the index given. */
	void setOptions(final String[] options, final int selected) {
		this.options = (options == null) ? new String[0] : options;
		this.selected = Math.max(0, Math.min(this.options.length - 1, selected));
		this.value.setText(this.options.length == 0 ? "—" : this.options[this.selected]);
	}

	/** Moves the choice without telling anyone, for filling the card in. */
	void setSelectedQuietly(final int index) {
		this.selected = Math.max(0, Math.min(this.options.length - 1, index));
		this.value.setText(this.options.length == 0 ? "—" : this.options[this.selected]);
	}

	/** Marks choices as read-only, for the ones the current key has no use for; they are drawn dimmed. */
	void setDisabledOptions(final int... indexes) {
		this.disabled = (indexes == null) ? new int[0] : indexes;
	}

	boolean isDisabled(final int index) {
		for (final int blocked : this.disabled) {
			if (blocked == index) {
				return true;
			}
		}
		return false;
	}

	void setSelected(final int index) {
		if ((index == this.selected) || isDisabled(index)) {
			return;
		}
		setSelectedQuietly(index);
		if (this.listener != null) {
			this.listener.onPicked(this, index);
		}
	}

	private void open() {
		if ((this.options.length == 0) || (getContext() == null)) {
			return;
		}
		dismiss();
		final LinearLayout card = new LinearLayout(getContext());
		card.setOrientation(VERTICAL);
		card.setPadding(px(4), px(4), px(4), px(4));
		final GradientDrawable background = new GradientDrawable();
		background.setColor(RtsEditorTheme.CARD);
		background.setCornerRadius(px(6));
		background.setStroke(Math.max(1, px(1)), RtsEditorTheme.LINE);
		card.setBackground(background);

		final ScrollView scroll = new ScrollView(getContext());
		final LinearLayout list = new LinearLayout(getContext());
		list.setOrientation(VERTICAL);
		for (int i = 0; i < this.options.length; i++) {
			final int index = i;
			final boolean blocked = isDisabled(index);
			final TextView row = new TextView(getContext());
			row.setText(this.options[i]);
			row.setTextSize(13);
			row.setSingleLine(true);
			row.setTextColor(blocked ? 0xFFAEB8BC : (index == this.selected ? RtsEditorTheme.ACCENT : RtsEditorTheme.INK));
			row.setTypeface(!blocked && (index == this.selected) ? android.graphics.Typeface.DEFAULT_BOLD
					: android.graphics.Typeface.DEFAULT);
			row.setPadding(px(10), 0, px(10), 0);
			row.setGravity(Gravity.CENTER_VERTICAL);
			row.setEnabled(!blocked);
			if (!blocked) {
				row.setOnClickListener(v -> {
					dismiss();
					setSelected(index);
				});
			}
			list.addView(row, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(38)));
		}
		scroll.addView(list);
		card.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		final int width = Math.max(px(120), this.box.getWidth());
		final int wanted = Math.min(Math.round(this.density * 38 * Math.min(9, Math.max(1, this.options.length))),
				px(260));
		this.popup = new PopupWindow(card, width, wanted);
		this.popup.setBackgroundDrawable(new ColorDrawable(0));
		this.popup.setOutsideTouchable(true);
		this.popup.setFocusable(true);
		this.popup.setElevation(px(6));
		this.popup.showAsDropDown(this.box, 0, px(3));
	}

	/** Closes the list if it is open; the card calls this when it is hidden, so no list outlives it. */
	void closePopup() {
		dismiss();
	}

	private void dismiss() {
		if (this.popup != null) {
			this.popup.dismiss();
			this.popup = null;
		}
	}

	private GradientDrawable field() {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setColor(0xFFFFFFFF);
		drawable.setCornerRadius(px(5));
		drawable.setStroke(Math.max(1, px(1)), RtsEditorTheme.LINE);
		return drawable;
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}

/**
 * One colour of a button. The value sits in a swatch that shows the colour over a chequerboard, so a half transparent
 * one still looks like what it is rather than like a lighter colour.
 *
 * <p>
 * The palette is a set of fixed chips rather than a wheel: a touch button has to stay legible over a moving map, and a
 * wheel invites colours that do not. Anyone who wants an exact shade can take a theme and then nudge a channel.
 * </p>
 */
final class RtsColorField extends LinearLayout {
	interface Listener {
		void onColor(RtsColorField field, int color);
	}

	/** Ink, greys, brand blues and the accents; a few darker and lighter than the card so edges can be seen. */
	private static final int[] PALETTE = { 0xFF121A1D, 0xFF20272A, 0xFF3E5054, 0xFF5B6B70, 0xFF8A979B, 0xFFDCE2E5,
			0xFFFFFFFF, 0xFF000000, 0xFF1E88E5, 0xFF29B6F6, 0xFF2FD8CB, 0xFF73D68C, 0xFFC6F16B, 0xFFFFD54F,
			0xFFFFB74D, 0xFFFF8A65, 0xFFD94A3D, 0xFFC2185B, 0xFFF06292, 0xFFB98CFF, 0xFF8D6E63, 0xFF5D6B8A,
			0xCC20272A, 0x6612181A };
	private static final int COLUMNS = 6;

	private final float density;
	private final Chip chip;
	private int color;
	private Listener listener;
	private PopupWindow popup;

	RtsColorField(final Context context, final String label) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		setOrientation(HORIZONTAL);
		setGravity(Gravity.CENTER_VERTICAL);
		setPadding(0, px(2), 0, px(2));

		final TextView caption = new TextView(context);
		caption.setText(label);
		caption.setTextColor(RtsEditorTheme.INK_DIM);
		caption.setTextSize(11);
		addView(caption, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

		this.chip = new Chip(context);
		this.chip.setClickable(false);
		final LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(px(46), px(24));
		chipParams.rightMargin = px(8);
		addView(this.chip, chipParams);

		final TextView chevron = new TextView(context);
		chevron.setText("▾");
		chevron.setTextColor(RtsEditorTheme.INK_DIM);
		chevron.setTextSize(12);
		addView(chevron);

		setOnClickListener(v -> open());
	}

	void setListener(final Listener listener) {
		this.listener = listener;
	}

	int color() {
		return this.color;
	}

	/** Shows a colour without telling anyone, for filling the card in. */
	void setColorQuietly(final int argb) {
		this.color = argb;
		this.chip.setColor(argb);
	}

	void setColor(final int argb) {
		if (argb == this.color) {
			return;
		}
		setColorQuietly(argb);
		if (this.listener != null) {
			this.listener.onColor(this, argb);
		}
	}

	private void open() {
		if (getContext() == null) {
			return;
		}
		dismiss();
		final LinearLayout card = new LinearLayout(getContext());
		card.setOrientation(VERTICAL);
		card.setPadding(px(6), px(6), px(6), px(6));
		final GradientDrawable background = new GradientDrawable();
		background.setColor(RtsEditorTheme.CARD);
		background.setCornerRadius(px(6));
		background.setStroke(Math.max(1, px(1)), RtsEditorTheme.LINE);
		card.setBackground(background);

		for (int row = 0; row < Math.ceil(PALETTE.length / (double) COLUMNS); row++) {
			final LinearLayout line = new LinearLayout(getContext());
			line.setOrientation(HORIZONTAL);
			for (int column = 0; column < COLUMNS; column++) {
				final int index = (row * COLUMNS) + column;
				final Chip swatch = new Chip(getContext());
				final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(px(38), px(32));
				params.setMargins(px(3), px(3), px(3), px(3));
				if (index < PALETTE.length) {
					swatch.setColor(PALETTE[index]);
					// A theme colour keeps its own transparency, so only the hue is compared for the marker.
					swatch.setChosen((PALETTE[index] & 0xFFFFFF) == (this.color & 0xFFFFFF));
					final int picked = PALETTE[index];
					swatch.setOnClickListener(v -> {
						dismiss();
						setColor(picked);
					});
				}
				line.addView(swatch, params);
			}
			card.addView(line);
		}

		this.popup = new PopupWindow(card, ViewGroup.LayoutParams.WRAP_CONTENT,
				ViewGroup.LayoutParams.WRAP_CONTENT);
		this.popup.setBackgroundDrawable(new ColorDrawable(0));
		this.popup.setOutsideTouchable(true);
		this.popup.setFocusable(true);
		this.popup.setElevation(px(6));
		this.popup.showAsDropDown(this, -px(70), px(3));
	}

	/** Closes the palette if it is open. */
	void closePopup() {
		dismiss();
	}

	private void dismiss() {
		if (this.popup != null) {
			this.popup.dismiss();
			this.popup = null;
		}
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}

	/** A colour over a chequerboard, outlined so white and black both stay visible on the card. */
	private static final class Chip extends View {
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private int color = 0xFF000000;
		private boolean chosen;

		Chip(final Context context) {
			super(context);
			setClickable(true);
		}

		void setColor(final int argb) {
			this.color = argb;
			invalidate();
		}

		void setChosen(final boolean chosen) {
			this.chosen = chosen;
			invalidate();
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float density = getResources().getDisplayMetrics().density;
			final float radius = Math.min(getWidth(), getHeight()) * 0.28f;
			final RectF outer = new RectF(0, 0, getWidth(), getHeight());
			canvas.save();
			final android.graphics.Path clip = new android.graphics.Path();
			clip.addRoundRect(outer, radius, radius, android.graphics.Path.Direction.CW);
			canvas.clipPath(clip);

			final float square = Math.max(4f, density * 4f);
			this.paint.setStyle(Paint.Style.FILL);
			for (float y = 0; y < getHeight(); y += square) {
				for (float x = 0; x < getWidth(); x += square) {
					final boolean even = (((int) (x / square)) + ((int) (y / square))) % 2 == 0;
					this.paint.setColor(even ? 0xFFF2F4F5 : 0xFFD7DDE0);
					canvas.drawRect(x, y, x + square, y + square, this.paint);
				}
			}
			this.paint.setColor(this.color);
			canvas.drawRect(outer, this.paint);
			canvas.restore();

			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeWidth(Math.max(1f, density * (this.chosen ? 2f : 1f)));
			this.paint.setColor(this.chosen ? RtsEditorTheme.ACCENT : RtsEditorTheme.LINE);
			final float inset = this.paint.getStrokeWidth() / 2f;
			canvas.drawRoundRect(new RectF(inset, inset, getWidth() - inset, getHeight() - inset), radius, radius,
					this.paint);
		}
	}
}
