package com.etheller.warsmash.android;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;

import com.etheller.warsmash.input.touch.RtsKeyBinding;

/**
 * One button of the RTS key layer. It draws itself, so a key can look pressed while the finger rests on it and can show
 * whether it sends a left or a right click; in layout mode it is dragged around instead of pressed.
 *
 * <p>
 * A button whose trigger is a long press shows a ring filling up while the finger rests, and the overlay fires it only
 * once the ring is complete, so brushing past a key sends nothing.
 * </p>
 */
final class RtsKeyView extends View {
	private static final int BACKGROUND = 0xC8121A1D;
	private static final int BORDER = 0x662FD8CB;
	private static final int PRESSED = 0xF22FD8CB;
	private static final int TEXT = 0xFFE8F1F2;
	private static final int TEXT_PRESSED = 0xFF06181A;
	private static final int EDIT_BORDER = 0x88FFFFFF;
	/** The one key being edited, marked in the colour the property card uses for "this one". */
	private static final int SELECTED_BORDER = 0xFF1E88E5;
	private static final int MODIFIER_TINT = 0xFFB98CFF;

	private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
	private final RectF rect = new RectF();
	private RtsKeyBinding binding;
	private RtsOverlay overlay;
	private boolean pressed;
	private boolean latched;
	private boolean editing;
	private boolean selected;
	private boolean rightMode;
	private float downRawX;
	private float downRawY;
	private boolean dragging;
	/** Set while a corner of the chosen key is being dragged to change its size. */
	private boolean resizing;
	private boolean moved;
	private Runnable longPressTask;
	private long longPressAt;
	private int longPressMs;
	private boolean longArmed;
	private String iconRef;
	private Bitmap iconBitmap;

	RtsKeyView(final Context context, final RtsKeyBinding binding) {
		super(context);
		this.binding = binding;
		setClickable(true);
		setFocusable(false);
	}

	void setOverlay(final RtsOverlay overlay) {
		this.overlay = overlay;
	}

	RtsKeyBinding binding() {
		return this.binding;
	}

	/** Points the view at a button, so one view can stand in as a preview of whichever key is being edited. */
	void setBinding(final RtsKeyBinding binding) {
		this.binding = binding;
		this.iconRef = null;
		invalidate();
	}

	void setEditing(final boolean editing) {
		this.editing = editing;
		this.selected = false;
		if (editing) {
			disarmLongPress();
		}
		invalidate();
	}

	void setChosen(final boolean selected) {
		this.selected = selected;
		invalidate();
	}

	boolean chosen() {
		return this.selected;
	}

	/** A locking key stays lit after the finger lifts, so the player can see what is still held. */
	void setLatched(final boolean latched) {
		if (this.latched != latched) {
			this.latched = latched;
			invalidate();
		}
	}

	boolean latched() {
		return this.latched;
	}

	void setRightMode(final boolean rightMode) {
		if (this.rightMode != rightMode) {
			this.rightMode = rightMode;
			invalidate();
		}
	}

	/** The size in pixels this key wants; the overlay turns dp into pixels once. */
	int sizePx(final float density) {
		return Math.round(this.binding.sizeDp * density);
	}

	/** Starts the wait of a long press button; the overlay fires it when the ring closes. */
	void armLongPress(final int ms, final Runnable fire) {
		disarmLongPress();
		this.longPressMs = Math.max(1, ms);
		this.longPressAt = SystemClock.uptimeMillis();
		this.longArmed = true;
		this.longPressTask = () -> {
			this.longPressTask = null;
			this.longArmed = false;
			fire.run();
			invalidate();
		};
		postDelayed(this.longPressTask, this.longPressMs);
		invalidate();
	}

	void disarmLongPress() {
		if (this.longPressTask != null) {
			removeCallbacks(this.longPressTask);
			this.longPressTask = null;
		}
		if (this.longArmed) {
			this.longArmed = false;
			invalidate();
		}
	}

	@Override
	protected void onDetachedFromWindow() {
		disarmLongPress();
		super.onDetachedFromWindow();
	}

	private String text() {
		final String label = this.binding.displayLabel(this.rightMode);
		return (label == null) ? "?" : label;
	}

	@Override
	protected void onDraw(final Canvas canvas) {
		super.onDraw(canvas);
		if (this.binding == null) {
			return;
		}
		final float inset = 2f;
		this.rect.set(inset, inset, getWidth() - inset, getHeight() - inset);
		final com.etheller.warsmash.input.touch.RtsKeySkin skin = this.binding.skin;
		final float radius = skin.radiusPx(this.rect.width(), this.rect.height());
		final float opacity = Math.max(0.05f, Math.min(1f, skin.opacityPercent / 100f));
		final boolean lit = this.pressed || this.longArmed || this.latched;
		final Path outline = new Path();
		outline.addRoundRect(this.rect, radius, radius, Path.Direction.CW);

		this.paint.setStyle(Paint.Style.FILL);
		this.paint.setColor(withOpacity(lit ? skin.pressed : skin.background, opacity));
		canvas.drawPath(outline, this.paint);

		// A swap key wears a different picture in each state, so the picture is asked for with the state in hand.
		final String customIcon = RtsIcons.iconOf(this.binding, this.rightMode);
		if ((this.binding.textMode != com.etheller.warsmash.input.touch.RtsKeyBinding.TextMode.TEXT)
				&& RtsIcons.isCustom(customIcon)) {
			// The player's own picture fills the button, so the fill above is only the backdrop while it loads.
			RtsIcons.drawCustom(canvas, this.paint, this.bitmap(customIcon), this.rect,
					skin.shape == com.etheller.warsmash.input.touch.RtsKeySkin.Shape.CIRCLE);
		}

		this.paint.setStyle(Paint.Style.STROKE);
		this.paint.setStrokeWidth(Math.max(2f, getWidth() * 0.035f));
		if (this.editing) {
			// The card edits one key, so it is marked in the card's colour; the rest keep their own outline.
			this.paint.setColor(this.selected ? SELECTED_BORDER : withOpacity(EDIT_BORDER, opacity));
		}
		else if (this.binding.hasModifiers() && skin.isDefault()) {
			this.paint.setColor(MODIFIER_TINT);
		}
		else {
			this.paint.setColor(withOpacity(skin.border, opacity));
		}
		canvas.drawPath(outline, this.paint);

		if (this.longArmed) {
			final float progress = Math.min(1f,
					(SystemClock.uptimeMillis() - this.longPressAt) / (float) this.longPressMs);
			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeWidth(Math.max(3f, getWidth() * 0.06f));
			this.paint.setColor(SELECTED_BORDER);
			canvas.drawArc(this.rect, -90f, 360f * progress, false, this.paint);
			postInvalidateOnAnimation();
		}

		final int ink = withOpacity(lit ? skin.pressedText : inkFor(skin), opacity);
		// A key with no picture of its own borrows the one its action suggests, and a key whose action suggests none
		// (a letter, a function key) keeps its text however it was set to display.
		final boolean drawsIcon = this.binding.textMode != com.etheller.warsmash.input.touch.RtsKeyBinding.TextMode.TEXT
				&& !customIcon.isEmpty();
		final boolean drawsText = this.binding.showsText() || !drawsIcon;
		if (drawsIcon) {
			final boolean withText = drawsText;
			final float iconSide = getWidth() * (withText ? 0.42f : 0.56f);
			final float iconY = getHeight() * (withText ? 0.38f : 0.5f);
			if (RtsIcons.isCustom(customIcon)) {
				// Already drawn as the fill above.
			}
			else if (RtsIcons.hasDefaultPair(this.binding)) {
				// One button does two jobs. With the label under it the mode is already spelled out, so only the button
				// in force is drawn; without a label both are, so the player can see that a tap will switch them. Once the
				// player picks pictures of their own there is nothing to compare, and the single picture above is used.
				final int quiet = (ink & 0x00FFFFFF) | 0x59000000;
				if (withText) {
					RtsIcons.draw(canvas, this.paint, RtsIcons.iconOf(this.binding, this.rightMode), getWidth() / 2f,
							iconY, iconSide * 0.78f, ink);
				}
				else {
					final float side = iconSide * 0.62f;
					final float shift = iconSide * 0.32f;
					RtsIcons.draw(canvas, this.paint, "mouseLeft", (getWidth() / 2f) - shift, iconY, side,
							this.rightMode ? quiet : ink);
					RtsIcons.draw(canvas, this.paint, "mouseRight", (getWidth() / 2f) + shift, iconY, side,
							this.rightMode ? ink : quiet);
				}
			}
			else {
				RtsIcons.draw(canvas, this.paint, customIcon, getWidth() / 2f, iconY, iconSide, ink);
			}
		}
		if (drawsText) {
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setTextAlign(Paint.Align.CENTER);
			final String label = text();
			float textSize = getWidth() * (drawsIcon ? 0.24f : 0.36f);
			if (label.length() >= 3) {
				textSize = getWidth() * (drawsIcon ? 0.19f : 0.27f);
			}
			else if (label.length() == 2) {
				textSize = getWidth() * (drawsIcon ? 0.22f : 0.32f);
			}
			this.paint.setTextSize(textSize);
			this.paint.setColor(ink);
			this.paint.setFakeBoldText(true);
			final float baseline = drawsIcon ? getHeight() * 0.84f
					: (getHeight() / 2f) - ((this.paint.descent() + this.paint.ascent()) / 2f);
			canvas.drawText(label, getWidth() / 2f, baseline, this.paint);
			this.paint.setFakeBoldText(false);
		}

		if (this.latched && !this.editing) {
			// A dot marks a key that stays down, so it is not mistaken for a finger resting on it.
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(ink);
			canvas.drawCircle(getWidth() - (getWidth() * 0.22f), getWidth() * 0.22f, getWidth() * 0.055f,
					this.paint);
		}

		if (this.editing && this.selected) {
			// Four corners of the chosen key drag its size. They sit inside the button rather than outside it, so the
			// touch still lands on this view and the layer needs no separate handle views to keep in step.
			final float half = Math.max(3.5f, getWidth() * 0.045f);
			final float left = this.rect.left + half;
			final float top = this.rect.top + half;
			final float right = this.rect.right - half;
			final float bottom = this.rect.bottom - half;
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(0xFFFFFFFF);
			canvas.drawRect(left - half, top - half, left + half, top + half, this.paint);
			canvas.drawRect(right - half, top - half, right + half, top + half, this.paint);
			canvas.drawRect(left - half, bottom - half, left + half, bottom + half, this.paint);
			canvas.drawRect(right - half, bottom - half, right + half, bottom + half, this.paint);
			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeWidth(Math.max(1.4f, getWidth() * 0.016f));
			this.paint.setColor(SELECTED_BORDER);
			canvas.drawRect(left - half, top - half, left + half, top + half, this.paint);
			canvas.drawRect(right - half, top - half, right + half, top + half, this.paint);
			canvas.drawRect(left - half, bottom - half, left + half, bottom + half, this.paint);
			canvas.drawRect(right - half, bottom - half, right + half, bottom + half, this.paint);
		}
	}

	/** Text that reads on the key's own colour, whichever theme it was given. */
	private static int inkFor(final com.etheller.warsmash.input.touch.RtsKeySkin skin) {
		return skin.text;
	}

	/** Scales a colour's own transparency by the key's opacity setting, so a faint key looks faint all over. */
	private static int withOpacity(final int color, final float factor) {
		if (factor >= 1f) {
			return color;
		}
		final int alpha = Math.round(((color >>> 24) & 0xFF) * factor);
		return (Math.max(0, Math.min(255, alpha)) << 24) | (color & 0x00FFFFFF);
	}

	private Bitmap bitmap(final String icon) {
		if (this.iconRef == null || !this.iconRef.equals(icon)) {
			this.iconRef = icon;
			this.iconBitmap = RtsIcons.custom(getContext(), icon);
		}
		return this.iconBitmap;
	}

	/** True inside the corner squares the chosen key draws; the reach is generous so a thumb can find them. */
	private boolean onCornerHandle(final float x, final float y) {
		final float reach = Math.max(getWidth() * 0.30f, getResources().getDisplayMetrics().density * 14f);
		final float nearX = Math.min(Math.abs(x - (getWidth() - 2f)), Math.abs(x - 2f));
		final float nearY = Math.min(Math.abs(y - (getHeight() - 2f)), Math.abs(y - 2f));
		return (nearX <= reach) && (nearY <= reach);
	}

	@Override
	public boolean onTouchEvent(final MotionEvent event) {
		switch (event.getActionMasked()) {
		case MotionEvent.ACTION_DOWN:
			if (!this.binding.skin.contains(event.getX(), event.getY(), getWidth(), getHeight())) {
				// The corner of a round button is not part of it: the touch is swallowed rather than passed on, so a
				// thumb resting on the edge of a key never becomes a click on the map behind it.
				return true;
			}
			this.downRawX = event.getRawX();
			this.downRawY = event.getRawY();
			this.moved = false;
			if (this.editing) {
				// The corners of the chosen key resize it; anywhere else moves it, which keeps the two gestures apart
				// without a separate handle view that would have to follow the key around.
				if (this.selected && onCornerHandle(event.getX(), event.getY())) {
					this.resizing = true;
					invalidate();
					return true;
				}
				this.dragging = true;
				this.selected = true;
				if (this.overlay != null) {
					this.overlay.selectKey(this);
				}
				invalidate();
			}
			else {
				this.pressed = true;
				invalidate();
				if (this.overlay != null) {
					this.overlay.pressKey(this);
				}
			}
			return true;
		case MotionEvent.ACTION_MOVE:
			if (this.editing && this.resizing) {
				if (this.overlay != null) {
					this.overlay.resizeKey(this, event.getRawX(), event.getRawY());
				}
			}
			else if (this.editing && this.dragging) {
				if (Math.abs(event.getRawX() - this.downRawX) + Math.abs(event.getRawY() - this.downRawY) > 4) {
					this.moved = true;
				}
				if (this.overlay != null) {
					this.overlay.dragKey(this, event.getRawX(), event.getRawY());
				}
			}
			else if (this.pressed) {
				if (Math.abs(event.getRawX() - this.downRawX) + Math.abs(event.getRawY() - this.downRawY) > getWidth()) {
					this.pressed = false;
					invalidate();
					if (this.overlay != null) {
						this.overlay.releaseKey(this);
					}
				}
			}
			return true;
		case MotionEvent.ACTION_UP:
			if (this.editing) {
				if (this.resizing) {
					this.resizing = false;
					invalidate();
					if (this.overlay != null) {
						this.overlay.saveLayout();
					}
					return true;
				}
				this.dragging = false;
				if (!this.moved && (this.overlay != null)) {
					this.overlay.editKey(this);
				}
				else if (this.overlay != null) {
					this.overlay.saveLayout();
				}
			}
			else if (this.pressed) {
				this.pressed = false;
				invalidate();
				if (this.overlay != null) {
					this.overlay.releaseKey(this);
				}
			}
			return true;
		case MotionEvent.ACTION_CANCEL:
			this.dragging = false;
			this.resizing = false;
			if (this.pressed) {
				this.pressed = false;
				invalidate();
				if (this.overlay != null) {
					this.overlay.releaseKey(this);
				}
			}
			return true;
		default:
			return super.onTouchEvent(event);
		}
	}

	@Override
	public boolean performClick() {
		return super.performClick();
	}

	@Override
	public CharSequence getAccessibilityClassName() {
		return "android.widget.Button";
	}

	static int labelColor(final boolean right) {
		return right ? Color.rgb(255, 158, 94) : Color.rgb(47, 216, 203);
	}
}
