package com.etheller.warsmash.android;

import android.app.Dialog;
import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The small dark card the overlay puts in the middle of the screen: the layout schemes, their management and the name
 * field. It is written here rather than taken from the system so it looks like the panel it belongs to, which is dark
 * with a cyan edge; the system dialog would come up light and look like another program.
 */
final class RtsDialog {
	static final int CARD = 0xFF141C1F;
	static final int ACCENT = 0xFF2FD8CB;
	static final int TEXT = 0xFFE8F1F2;
	static final int TEXT_DIM = 0xFF8FA3A8;
	static final int ROW = 0xFF1B2529;
	static final int DANGER = 0xFFFF9E5E;

	private final Context context;
	private final Dialog dialog;
	private final LinearLayout body;
	private final LinearLayout list;
	private final LinearLayout actions;
	private final float density;
	private final int rowHeight;
	private EditText field;

	private RtsDialog(final Context context) {
		this.context = context;
		this.density = context.getResources().getDisplayMetrics().density;
		this.rowHeight = px(42);
		this.dialog = new Dialog(context);
		this.dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);

		this.body = new LinearLayout(context);
		this.body.setOrientation(LinearLayout.VERTICAL);
		this.body.setBackground(rounded(CARD, 0x772FD8CB, 16, 1));
		this.body.setPadding(px(16), px(14), px(16), px(14));

		this.list = new LinearLayout(context);
		this.list.setOrientation(LinearLayout.VERTICAL);
		this.body.addView(this.list, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		this.actions = new LinearLayout(context);
		this.actions.setOrientation(LinearLayout.HORIZONTAL);
		this.actions.setGravity(Gravity.CENTER_VERTICAL);
		final LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		actionParams.topMargin = px(12);
		this.body.addView(this.actions, actionParams);

		final ScrollView scroll = new ScrollView(context);
		scroll.setVerticalScrollBarEnabled(false);
		scroll.addView(this.body);
		this.dialog.setContentView(scroll);
		final Window window = this.dialog.getWindow();
		if (window != null) {
			window.setBackgroundDrawable(new ColorDrawable(0));
		}
	}

	static RtsDialog create(final Context context) {
		return new RtsDialog(context);
	}

	/** The heading, in the same weight as the panel title. */
	RtsDialog title(final String text) {
		final TextView title = new TextView(this.context);
		title.setText(text);
		title.setTextColor(TEXT);
		title.setTextSize(14);
		title.setTypeface(Typeface.DEFAULT_BOLD);
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		params.bottomMargin = px(10);
		addHeader(title, params);
		return this;
	}

	/** A line of explanation under the heading. */
	RtsDialog message(final String text) {
		final TextView message = new TextView(this.context);
		message.setText(text);
		message.setTextColor(TEXT_DIM);
		message.setTextSize(12);
		message.setLineSpacing(px(3), 1f);
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		params.bottomMargin = px(10);
		addHeader(message, params);
		return this;
	}

	/** One choice of a list, drawn as a card row with a dot at its right when it is the one in force. */
	RtsDialog choice(final String text, final String note, final boolean selected, final Runnable onClick) {
		return row(text, note, selected ? ACCENT : TEXT, true, selected, onClick);
	}

	/** A row that does something rather than selecting something, so it carries no dot. */
	RtsDialog actionRow(final String text, final int color, final Runnable onClick) {
		return row(text, null, color, false, false, onClick);
	}

	private RtsDialog row(final String text, final String note, final int color, final boolean dotVisible,
			final boolean selected, final Runnable onClick) {
		final LinearLayout row = new LinearLayout(this.context);
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setPadding(px(12), 0, px(12), 0);
		row.setBackground(rounded(selected ? 0xFF1B3034 : ROW, selected ? 0x882FD8CB : 0x22FFFFFF, 10, 1));

		final TextView label = new TextView(this.context);
		label.setText(text);
		label.setTextSize(13);
		label.setTextColor(color);
		label.setTypeface(selected ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
		label.setSingleLine(true);
		row.addView(label, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

		if (note != null) {
			final TextView hint = new TextView(this.context);
			hint.setText(note);
			hint.setTextSize(11);
			hint.setTextColor(TEXT_DIM);
			row.addView(hint);
		}

		if (dotVisible) {
			final TextView dot = new TextView(this.context);
			dot.setBackground(selected ? rounded(ACCENT, 0, 20, 0) : ring());
			final LinearLayout.LayoutParams dotParams = new LinearLayout.LayoutParams(px(14), px(14));
			dotParams.leftMargin = px(10);
			row.addView(dot, dotParams);
		}

		row.setOnClickListener(v -> {
			dismiss();
			if (onClick != null) {
				onClick.run();
			}
		});
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, this.rowHeight);
		params.bottomMargin = px(6);
		this.list.addView(row, params);
		return this;
	}

	/** Puts a button in the footer; the last one added sits at the right. */
	RtsDialog action(final String text, final boolean primary, final Runnable onClick) {
		return addButton(button(text, primary, TEXT), onClick);
	}

	/** A button that destroys something, in the warm colour the panel uses for delete. */
	RtsDialog danger(final String text, final Runnable onClick) {
		return addButton(button(text, false, DANGER), onClick);
	}

	private RtsDialog addButton(final TextView button, final Runnable onClick) {
		button.setOnClickListener(v -> {
			dismiss();
			if (onClick != null) {
				onClick.run();
			}
		});
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		params.leftMargin = px(8);
		this.actions.addView(button, params);
		return this;
	}

	private TextView button(final String text, final boolean primary, final int plainColor) {
		final TextView button = new TextView(this.context);
		button.setText(text);
		button.setTextSize(12);
		button.setGravity(Gravity.CENTER);
		button.setSingleLine(true);
		button.setMinWidth(px(64));
		button.setPadding(px(14), px(8), px(14), px(8));
		if (primary) {
			button.setTextColor(0xFF06181A);
			button.setTypeface(Typeface.DEFAULT_BOLD);
			button.setBackground(rounded(ACCENT, 0, 10, 0));
		}
		else {
			button.setTextColor(plainColor);
			button.setBackground(rounded(ROW, 0x33FFFFFF, 10, 1));
		}
		return button;
	}

	/** Fills the gap in the footer so the buttons stay at the right. */
	RtsDialog spacer() {
		this.actions.addView(new View(this.context),
				new LinearLayout.LayoutParams(0, px(1), 1f));
		return this;
	}

	/** A name field, for the layout schemes. */
	RtsDialog input(final String initial) {
		final EditText input = new EditText(this.context);
		input.setInputType(InputType.TYPE_CLASS_TEXT);
		input.setText(initial == null ? "" : initial);
		input.setSelection(input.getText().length());
		input.setTextColor(TEXT);
		input.setTextSize(14);
		input.setPadding(px(12), px(8), px(12), px(8));
		input.setBackground(rounded(ROW, 0x662FD8CB, 10, 1));
		this.field = input;
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		params.bottomMargin = px(4);
		addHeader(input, params);
		return this;
	}


	/** The text the player typed, or the empty string. */
	String text() {
		return this.field == null ? "" : this.field.getText().toString();
	}

	void show() {
		this.dialog.setCanceledOnTouchOutside(true);
		this.dialog.show();
		final Window window = this.dialog.getWindow();
		if (window == null) {
			return;
		}
		final int screenWidth = this.context.getResources().getDisplayMetrics().widthPixels;
		final int screenHeight = this.context.getResources().getDisplayMetrics().heightPixels;
		final int width = Math.min(Math.round(screenWidth * 0.62f), px(440));
		// As tall as the card needs, and no taller: a guessed height left a band of empty card under the last row.
		window.setLayout(width, ViewGroup.LayoutParams.WRAP_CONTENT);
		this.body.post(() -> {
			final int cap = Math.round(screenHeight * 0.84f);
			if (this.body.getHeight() > cap) {
				window.setLayout(width, cap);
			}
		});
	}

	void dismiss() {
		if (this.dialog.isShowing()) {
			this.dialog.dismiss();
		}
	}

	/** Headings and the name field stand above the list, in the order they are added. */
	private void addHeader(final View view, final LinearLayout.LayoutParams params) {
		this.body.addView(view, this.body.indexOfChild(this.list), params);
	}

	// ---------------------------------------------------------------- painting

	private GradientDrawable ring() {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setShape(GradientDrawable.OVAL);
		drawable.setColor(0);
		drawable.setStroke(Math.max(1, px(1)), 0x66FFFFFF);
		return drawable;
	}

	private GradientDrawable rounded(final int fill, final int stroke, final float radiusDp, final int strokeDp) {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setColor(fill);
		drawable.setCornerRadius(px(radiusDp));
		if (stroke != 0) {
			drawable.setStroke(Math.max(1, px(Math.max(1, strokeDp))), stroke);
		}
		return drawable;
	}

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}
}
