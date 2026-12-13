package com.etheller.warsmash.android;

import java.util.ArrayList;
import java.util.List;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.etheller.warsmash.input.touch.RtsKeyBinding;

/**
 * The pictures a key can wear, as a page of the property card rather than a sheet over the screen.
 *
 * <p>
 * A sheet had to be dismissed before the key underneath could be seen, and it covered the very key being changed. As a
 * page it inherits the card's place beside that key, disappears with the card and needs no close button.
 * </p>
 *
 * <p>
 * Nothing is grouped or searched: there are only a few dozen pictures and a thumb reaches any of them in one flick. The
 * grid is six across so the whole set is a screen rather than three, and the player's own pictures lead it, because
 * those are the ones they came for.
 * </p>
 */
final class RtsIconPicker extends LinearLayout {
	interface Sink {
		/** @param slot 0 for the left state, 1 for the right one, which only a swap key has */
		void onPicked(int slot, String icon);

		/** The player wants a picture from their gallery added to the library and put on this slot. */
		void onImport(int slot);

		/** A picture of the player's own was deleted and is no longer available. */
		void onDeleted(String icon);

		/** Back to the picture the action suggests. */
		void onAuto(int slot);
	}

	private static final int COLUMNS = 6;
	private static final int CELL_DP = 48;
	private static final int BADGE_DP = 7;

	private final float density;
	private final Sink sink;
	private RtsKeyBinding binding;
	/** Which of the two pictures the grid writes to; always 0 for a key that has just one. */
	private int slot;

	RtsIconPicker(final Context context, final Sink sink) {
		super(context);
		this.density = context.getResources().getDisplayMetrics().density;
		this.sink = sink;
		setOrientation(VERTICAL);
		setPadding(0, px(2), 0, 0);
	}

	/** Fills the page from a key. Call again after a picture is chosen or the slot changes. */
	void bind(final RtsKeyBinding binding) {
		this.binding = binding;
		if ((binding == null) || !binding.swapsMouseButtons()) {
			this.slot = 0;
		}
		removeAllViews();
		if (binding == null) {
			return;
		}
		if (binding.swapsMouseButtons()) {
			addView(slots());
		}
		// The two actions sit above the grid so they never require a scroll to find; the grid is what scrolls.
		addView(footer());
		addView(grid());
		addView(hint());
	}

	int slot() {
		return this.slot;
	}

	// -------------------------------------------------------------------- slots

	/**
	 * The two states of a key that swaps mouse buttons. Until the player changes one they wear the built-in pair, so
	 * the first thing the page shows is what the key already looks like rather than two empty boxes.
	 */
	private View slots() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(HORIZONTAL);
		row.setPadding(0, px(2), 0, px(6));

		final LinearLayout.LayoutParams left = new LinearLayout.LayoutParams(0, px(56), 1f);
		left.rightMargin = px(4);
		row.addView(slotView(0, "左键时"), left);

		final LinearLayout.LayoutParams right = new LinearLayout.LayoutParams(0, px(56), 1f);
		right.leftMargin = px(4);
		row.addView(slotView(1, "右键时"), right);
		return row;
	}

	private View slotView(final int which, final String caption) {
		final boolean active = which == this.slot;
		final LinearLayout box = new LinearLayout(getContext());
		box.setOrientation(LinearLayout.VERTICAL);
		box.setGravity(Gravity.CENTER);
		box.setBackground(rounded(active ? 0x141E88E5 : 0xFFF7F9FA,
				active ? RtsEditorTheme.ACCENT : RtsEditorTheme.LINE, 8, active ? 1.6f : 1f));

		final String icon = RtsIcons.iconOf(this.binding, which == 1);
		box.addView(new SlotFace(getContext(), icon), new LinearLayout.LayoutParams(px(22), px(22)));

		final TextView label = new TextView(getContext());
		label.setText(caption);
		label.setTextSize(10);
		label.setTextColor(active ? RtsEditorTheme.ACCENT : RtsEditorTheme.INK_DIM);
		label.setPadding(0, px(2), 0, 0);
		box.addView(label);

		box.setOnClickListener(v -> {
			if (this.slot == which) {
				return;
			}
			// The choice of slot only changes where the next tap writes, so the page is rebuilt to move the ring.
			this.slot = which;
			bind(this.binding);
		});
		return box;
	}

	// --------------------------------------------------------------------- grid

	private View grid() {
		final List<String> icons = new ArrayList<>();
		icons.addAll(RtsIcons.customIds(getContext()));
		for (final RtsIcons.Icon icon : RtsIcons.ALL) {
			icons.add(icon.id);
		}

		final String chosen = (this.binding == null) ? "" : RtsIcons.iconOf(this.binding, this.slot == 1);

		final LinearLayout sheet = new LinearLayout(getContext());
		sheet.setOrientation(VERTICAL);
		LinearLayout line = null;
		for (int i = 0; i < icons.size(); i++) {
			if ((i % COLUMNS) == 0) {
				line = new LinearLayout(getContext());
				line.setOrientation(HORIZONTAL);
				sheet.addView(line, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
						ViewGroup.LayoutParams.WRAP_CONTENT));
			}
			final String id = icons.get(i);
			final Cell cell = new Cell(getContext(), id, id.equals(chosen));
			cell.setOnClickListener(v -> {
				if (this.sink != null) {
					this.sink.onPicked(this.slot, id);
				}
			});
			final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, px(CELL_DP), 1f);
			params.setMargins(px(1), px(1), px(1), px(1));
			line.addView(cell, params);
		}
		return sheet;
	}

	// ------------------------------------------------------------------- footer

	private View footer() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(HORIZONTAL);
		row.setPadding(0, px(8), 0, 0);

		final TextView album = new TextView(getContext());
		album.setText("＋ 相册");
		album.setTextSize(11);
		album.setTextColor(RtsEditorTheme.ACCENT);
		album.setGravity(Gravity.CENTER);
		album.setBackground(rounded(0x141E88E5, RtsEditorTheme.ACCENT, 8, 1f));
		album.setOnClickListener(v -> {
			if (this.sink != null) {
				this.sink.onImport(this.slot);
			}
		});
		row.addView(album, new LinearLayout.LayoutParams(0, px(32), 1f));

		final TextView auto = new TextView(getContext());
		auto.setText("自动");
		auto.setTextSize(11);
		auto.setTextColor(RtsEditorTheme.INK_DIM);
		auto.setGravity(Gravity.CENTER);
		auto.setBackground(rounded(0xFFF2F4F5, RtsEditorTheme.LINE, 8, 1f));
		auto.setOnClickListener(v -> {
			if (this.sink != null) {
				this.sink.onAuto(this.slot);
			}
		});
		final LinearLayout.LayoutParams autoParams = new LinearLayout.LayoutParams(0, px(32), 1f);
		autoParams.leftMargin = px(6);
		row.addView(auto, autoParams);
		return row;
	}

	private View hint() {
		final TextView note = new TextView(getContext());
		note.setText("点一张即换上；自己的图片右上角 ✕ 可删除");
		note.setTextSize(9);
		note.setTextColor(RtsEditorTheme.INK_DIM);
		note.setPadding(0, px(6), 0, px(2));
		return note;
	}

	// --------------------------------------------------------------------- bits

	private GradientDrawable rounded(final int fill, final int stroke, final int radius, final float strokeDp) {
		final GradientDrawable background = new GradientDrawable();
		background.setColor(fill);
		background.setCornerRadius(px(radius));
		background.setStroke(Math.max(1, px(strokeDp)), stroke);
		return background;
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}

	/** A picture on its own, used by the two state slots. */
	private final class SlotFace extends View {
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final String icon;

		SlotFace(final Context context, final String icon) {
			super(context);
			this.icon = icon;
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float side = Math.min(getWidth(), getHeight());
			if (RtsIcons.isCustom(this.icon)) {
				RtsIcons.drawCustom(canvas, this.paint, RtsIcons.thumb(getContext(), this.icon),
						new RectF(0, 0, getWidth(), getHeight()), false);
			}
			else {
				RtsIcons.draw(canvas, this.paint, this.icon, getWidth() / 2f, getHeight() / 2f, side * 0.92f,
						RtsEditorTheme.INK);
			}
		}
	}

	/** One picture in the grid, with its name under it and, for the player's own, a remove badge in the corner. */
	private final class Cell extends View {
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final String id;
		private final boolean chosen;
		private final boolean custom;

		Cell(final Context context, final String id, final boolean chosen) {
			super(context);
			this.id = id;
			this.chosen = chosen;
			this.custom = RtsIcons.isCustom(id);
			setClickable(true);
			setContentDescription(RtsIcons.labelOf(id));
		}

		@Override
		public boolean onTouchEvent(final MotionEvent event) {
			if (!this.custom) {
				return super.onTouchEvent(event);
			}
			// The badge is small and sits in the corner, so it is checked before the cell takes the tap as a choice.
			if ((event.getActionMasked() == MotionEvent.ACTION_UP) && inBadge(event.getX(), event.getY())) {
				confirmDelete(this.id);
				return true;
			}
			return super.onTouchEvent(event);
		}

		private boolean inBadge(final float x, final float y) {
			final float reach = px(BADGE_DP + 6);
			return (x >= getWidth() - reach) && (y <= reach);
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final GradientDrawable background = new GradientDrawable();
			background.setColor(this.chosen ? 0x141E88E5 : 0xFFF7F9FA);
			background.setCornerRadius(px(7));
			background.setStroke(Math.max(1, px(this.chosen ? 1.6f : 1f)),
					this.chosen ? RtsEditorTheme.ACCENT : RtsEditorTheme.LINE);
			background.setBounds(0, 0, getWidth(), getHeight());
			background.draw(canvas);

			final float side = Math.min(getWidth(), getHeight()) * 0.54f;
			final float cx = getWidth() / 2f;
			final float cy = getHeight() * 0.40f;
			if (this.custom) {
				final Bitmap bitmap = RtsIcons.thumb(getContext(), this.id);
				RtsIcons.drawCustom(canvas, this.paint, bitmap,
						new RectF(cx - (side / 2f), cy - (side / 2f), cx + (side / 2f), cy + (side / 2f)), false);
			}
			else {
				RtsIcons.draw(canvas, this.paint, this.id, cx, cy, side, RtsEditorTheme.INK);
			}

			final String label = this.custom ? "" : RtsIcons.labelOf(this.id);
			if (!label.isEmpty()) {
				this.paint.setStyle(Paint.Style.FILL);
				this.paint.setColor(RtsEditorTheme.INK_DIM);
				this.paint.setTextAlign(Paint.Align.CENTER);
				this.paint.setTextSize(px(9));
				canvas.drawText(label, cx, getHeight() - px(4), this.paint);
			}

			if (this.custom) {
				final float radius = px(BADGE_DP);
				final float bx = getWidth() - radius - px(1);
				final float by = radius + px(1);
				this.paint.setStyle(Paint.Style.FILL);
				this.paint.setColor(RtsEditorTheme.DANGER);
				canvas.drawCircle(bx, by, radius, this.paint);
				this.paint.setStyle(Paint.Style.STROKE);
				this.paint.setStrokeWidth(Math.max(1f, px(1.2f)));
				this.paint.setColor(0xFFFFFFFF);
				final float arm = radius * 0.45f;
				final Path cross = new Path();
				cross.moveTo(bx - arm, by - arm);
				cross.lineTo(bx + arm, by + arm);
				cross.moveTo(bx + arm, by - arm);
				cross.lineTo(bx - arm, by + arm);
				canvas.drawPath(cross, this.paint);
				this.paint.setStyle(Paint.Style.FILL);
			}
		}
	}

	/** Deleting one of the player's own pictures, after asking, because every key that wore it loses it. */
	private void confirmDelete(final String icon) {
		RtsDialog.create(getContext()).title("删除图标").message("这张图片会从图标库删除，用过它的按键会回到自动图标。")
				.action("删除", false, () -> {
					if (this.sink != null) {
						this.sink.onDeleted(icon);
					}
				}).show();
	}
}
