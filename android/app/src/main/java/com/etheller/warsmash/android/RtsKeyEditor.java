package com.etheller.warsmash.android;

import android.content.Context;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.etheller.warsmash.input.touch.RtsKeyBinding;
import com.etheller.warsmash.input.touch.RtsKeyCatalog;
import com.etheller.warsmash.input.touch.RtsKeySkin;

import java.util.ArrayList;
import java.util.List;

/**
 * The properties of the key that is being edited, on a card that stands beside it.
 *
 * <p>
 * The card is laid out the way the reference control editor does it: a label over each field, the value in a box that
 * opens a list, sliders that spell their own value out at the right. That shape was borrowed on purpose — it is what a
 * player who has configured a Windows emulator already knows how to read, and it keeps a field from looking like a
 * button that does something when tapped.
 * </p>
 *
 * <p>
 * The card is light while the rest of the game is dark. It is a form rather than a control: a list of options has to be
 * read, and reading it over a moving map is worse than reading it on paper. It closes with the cross, and the key stays
 * selected so the toolbar can still act on it.
 * </p>
 */
final class RtsKeyEditor extends ScrollView {
	interface Host {
		/** The button changed and the layer should be redrawn and saved. */
		void onKeyChanged();

		void onDelete(RtsKeyBinding key);

		void onDuplicate(RtsKeyBinding key);

		/** The player put the card away without leaving layout mode. */
		void onClose();

		/** The player wants a picture of their own on this key; the slot is 0 for the left state, 1 for the right. */
		void onPickImage(RtsKeyBinding key, int slot);

		/** A picture of the player's own was removed from the library. */
		void onIconDeleted(String icon);

		/** The card may have changed height, so it has to be measured and placed again. */
		void onResized();
	}

	/** The families a binding is chosen from, in the order the card lists them. */
	private static final String FAMILY_KEY = "key";
	private static final String FAMILY_MOUSE = "mouse";
	private static final String FAMILY_GROUP = "group";
	private static final String FAMILY_MOD = "mod";
	private static final String[] FAMILY_IDS = { FAMILY_KEY, FAMILY_MOUSE, FAMILY_GROUP, FAMILY_MOD };
	private static final String[] FAMILY_NAMES = { "键盘按键", "鼠标按键", "编队键", "修饰键" };

	/** A key is 46dp at 100%, which is the size the default layer uses for its letters. */
	private static final float BASE_DP = 46f;

	private final Host host;
	private final float density;
	private final LinearLayout column;
	/** The property rows, hidden while the icon page is showing. */
	private final LinearLayout body;
	/** The pictures, as a page of the card rather than a sheet over the screen. */
	private final RtsIconPicker iconPage;
	private TextView tabPropertiesText;
	private TextView tabIconsText;
	private View tabPropertiesBar;
	private View tabIconsBar;
	private final RtsKeyView preview;
	private final TextView caption;
	private RtsKeyBinding binding;
	/** Set while the card is being filled in, so writing a value does not count as the player changing it. */
	private boolean loading;

	private RtsCombo familyCombo;
	private RtsCombo bindingCombo;
	private LinearLayout modRow;
	private EditText labelField;
	private RtsCombo shapeCombo;
	private LinearLayout radiusGroup;
	private RtsSlider radiusSlider;
	private RtsSlider sizeSlider;
	private RtsSlider opacitySlider;
	private RtsCombo themeCombo;
	private RtsColorField backgroundField;
	private RtsColorField borderField;
	private RtsColorField textField;
	private RtsColorField pressedField;
	private RtsColorField pressedTextField;
	private RtsCombo displayCombo;
	private TextView iconNote;
	private RtsCombo triggerCombo;
	private TextView triggerNote;
	private LinearLayout holdGroup;
	private RtsSlider holdSlider;
	private RtsIconButton closeButton;

	/** What the picture page asks for; a pick only changes the key, everything else is the host's to do. */
	private final RtsIconPicker.Sink iconSink = new RtsIconPicker.Sink() {
		@Override
		public void onPicked(final int slot, final String icon) {
			setIcon(slot, icon);
		}

		@Override
		public void onImport(final int slot) {
			if (RtsKeyEditor.this.binding != null) {
				RtsKeyEditor.this.host.onPickImage(RtsKeyEditor.this.binding, slot);
			}
		}

		@Override
		public void onDeleted(final String icon) {
			RtsKeyEditor.this.host.onIconDeleted(icon);
		}

		@Override
		public void onAuto(final int slot) {
			setIcon(slot, "");
		}
	};

	/** The tallest the card may grow before it scrolls, in pixels; the overlay sets it from the screen height. */
	private int maxHeightPx;

	RtsKeyEditor(final Context context, final Host host) {
		super(context);
		this.host = host;
		this.density = context.getResources().getDisplayMetrics().density;
		setFillViewport(false);
		setVerticalScrollBarEnabled(true);
		setClipToOutline(true);
		setElevation(px(10));
		setBackground(card());

		this.column = new LinearLayout(context);
		this.column.setOrientation(LinearLayout.VERTICAL);
		this.column.setPadding(px(12), px(10), px(12), px(10));
		addView(this.column, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		// The preview is a real key, so a shape or colour change is seen on the thing it applies to.
		this.preview = new RtsKeyView(context, null);
		this.caption = new TextView(context);
		this.column.addView(buildHeader());
		this.column.addView(buildTabs());

		// The property rows live in a group of their own so the icon page can take their place without the header and
		// the tabs moving, which would otherwise make the card jump every time the page changes.
		this.body = new LinearLayout(context);
		this.body.setOrientation(LinearLayout.VERTICAL);
		this.column.addView(this.body, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		buildBindingRows();
		buildAppearanceRows();
		buildColorRows();
		buildIconRows();
		buildBehaviorRows();
		buildFooter();

		this.iconPage = new RtsIconPicker(context, this.iconSink);
		this.iconPage.setVisibility(GONE);
		this.column.addView(this.iconPage, new LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));

		setVisibility(GONE);
	}

	@Override
	protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
		final int cap = (this.maxHeightPx > 0) ? this.maxHeightPx : MeasureSpec.getSize(heightMeasureSpec);
		final int mode = MeasureSpec.getMode(heightMeasureSpec);
		final int limit = (mode == MeasureSpec.UNSPECIFIED) ? cap
				: Math.min(MeasureSpec.getSize(heightMeasureSpec), cap);
		super.onMeasure(widthMeasureSpec, MeasureSpec.makeMeasureSpec(Math.max(1, limit), MeasureSpec.AT_MOST));
	}

	/** The overlay knows how much of the screen the card may take; the rest scrolls. */
	void setMaxHeight(final int pixels) {
		this.maxHeightPx = pixels;
		requestLayout();
	}

	// ------------------------------------------------------------------ header

	private View buildHeader() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);

		// A live copy of the key, so a shape, colour or picture change is seen on the thing it applies to.
		final LinearLayout.LayoutParams previewParams = new LinearLayout.LayoutParams(px(40), px(40));
		previewParams.rightMargin = px(10);
		this.preview.setOnTouchListener((v, event) -> true);
		this.preview.setClickable(false);
		row.addView(this.preview, previewParams);

		final LinearLayout titles = new LinearLayout(getContext());
		titles.setOrientation(LinearLayout.VERTICAL);
		final TextView title = new TextView(getContext());
		title.setText("编辑按键");
		title.setTextColor(RtsEditorTheme.INK);
		title.setTextSize(14);
		title.setTypeface(Typeface.DEFAULT_BOLD);
		titles.addView(title);
		this.caption.setTextColor(RtsEditorTheme.INK_DIM);
		this.caption.setTextSize(10);
		this.caption.setSingleLine(true);
		titles.addView(this.caption);
		row.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

		final RtsIconButton close = new RtsIconButton(getContext(), "close", 32);
		close.setContentDescription("关闭属性");
		// The card is light, so the icon is drawn in ink rather than the toolbar's white.
		close.setInk(RtsEditorTheme.INK_DIM, 0x14000000);
		close.setOnClickListener(v -> this.host.onClose());
		row.addView(close);
		this.closeButton = close;
		return row;
	}

	// ----------------------------------------------------------------- binding

	private void buildBindingRows() {
		rule(px(10));

		this.familyCombo = new RtsCombo(getContext(), "类型");
		this.familyCombo.setOptions(FAMILY_NAMES, 0);
		this.familyCombo.setListener((combo, index) -> chooseFamily(FAMILY_IDS[index]));
		addRow(this.familyCombo);

		this.bindingCombo = new RtsCombo(getContext(), "绑定");
		this.bindingCombo.setListener((combo, index) -> chooseBinding(index));
		addRow(this.bindingCombo);

		// The modifiers ride on the binding, the way the reference editor stacks an extra binding under the first: a
		// key can send Ctrl+1 without a second button being pressed first.
		final LinearLayout modGroup = new LinearLayout(getContext());
		modGroup.setOrientation(LinearLayout.VERTICAL);
		modGroup.setPadding(0, px(6), 0, 0);
		final TextView modLabel = new TextView(getContext());
		modLabel.setText("同时按住");
		modLabel.setTextColor(RtsEditorTheme.INK_DIM);
		modLabel.setTextSize(11);
		modGroup.addView(modLabel);
		this.modRow = new LinearLayout(getContext());
		this.modRow.setOrientation(LinearLayout.HORIZONTAL);
		this.modRow.setPadding(0, px(3), 0, 0);
		final String[] mods = { RtsKeyBinding.SHIFT, RtsKeyBinding.CTRL, RtsKeyBinding.ALT };
		final String[] names = { "Shift", "Ctrl", "Alt" };
		for (int i = 0; i < mods.length; i++) {
			final String mod = mods[i];
			final TextView chip = pill(names[i], false);
			chip.setTag("mod:" + mod);
			chip.setOnClickListener(v -> toggleMod(mod));
			final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, px(32), 1f);
			params.rightMargin = px(4);
			this.modRow.addView(chip, params);
		}
		modGroup.addView(this.modRow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT));
		this.body.addView(modGroup);

		final TextView labelCaption = new TextView(getContext());
		labelCaption.setText("文字");
		labelCaption.setTextColor(RtsEditorTheme.INK_DIM);
		labelCaption.setTextSize(11);
		final LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		labelParams.topMargin = px(8);
		this.body.addView(labelCaption, labelParams);

		this.labelField = new EditText(getContext());
		this.labelField.setSingleLine(true);
		this.labelField.setTextSize(13);
		this.labelField.setTextColor(RtsEditorTheme.INK);
		this.labelField.setHintTextColor(0xFF9AA5A9);
		this.labelField.setHint("按键上显示的字");
		this.labelField.setInputType(InputType.TYPE_CLASS_TEXT);
		this.labelField.setPadding(px(10), 0, px(10), 0);
		this.labelField.setBackground(field());
		this.labelField.addTextChangedListener(new TextWatcher() {
			@Override
			public void beforeTextChanged(final CharSequence s, final int start, final int count, final int after) {
			}

			@Override
			public void onTextChanged(final CharSequence s, final int start, final int before, final int count) {
			}

			@Override
			public void afterTextChanged(final Editable s) {
				if (RtsKeyEditor.this.loading || (RtsKeyEditor.this.binding == null)) {
					return;
				}
				RtsKeyEditor.this.binding.label = s.toString();
				refreshPreview();
				RtsKeyEditor.this.host.onKeyChanged();
			}
		});
		final LinearLayout.LayoutParams fieldParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, px(36));
		fieldParams.topMargin = px(3);
		this.body.addView(this.labelField, fieldParams);
	}

	private void chooseFamily(final String family) {
		if ((this.binding == null) || this.loading) {
			return;
		}
		final String[] actions = actionsOf(family);
		if (actions.length == 0) {
			return;
		}
		this.binding.action = actions[0];
		this.binding.label = labelsOf(family)[0];
		if (FAMILY_MOD.equals(family)) {
			// A key that is nothing but a modifier cannot also carry one, or it would press Shift twice.
			this.binding.mods.clear();
		}
		refresh();
		this.host.onKeyChanged();
	}

	private void chooseBinding(final int index) {
		if ((this.binding == null) || this.loading) {
			return;
		}
		final String family = familyOf(this.binding.action);
		final String[] actions = actionsOf(family);
		final String[] labels = labelsOf(family);
		if ((index < 0) || (index >= actions.length)) {
			return;
		}
		this.binding.action = actions[index];
		// The label follows the new binding unless the player has written their own, which would be lost otherwise.
		if (this.binding.label == null || this.binding.label.isEmpty()
				|| isBindingLabel(this.binding.label, family)) {
			this.binding.label = labels[index];
		}
		refresh();
		this.host.onKeyChanged();
	}

	/** Whether the text is just the name of one of the family's bindings, rather than something the player typed. */
	private static boolean isBindingLabel(final String text, final String family) {
		for (final String label : labelsOf(family)) {
			if (label.equals(text)) {
				return true;
			}
		}
		return false;
	}

	private void toggleMod(final String mod) {
		if ((this.binding == null) || this.loading) {
			return;
		}
		if (this.binding.mods.contains(mod)) {
			this.binding.mods.remove(mod);
		}
		else {
			this.binding.mods.add(mod);
		}
		refresh();
		this.host.onKeyChanged();
	}

	// -------------------------------------------------------------- appearance

	private void buildAppearanceRows() {
		rule(px(12));

		this.shapeCombo = new RtsCombo(getContext(), "形状");
		this.shapeCombo.setOptions(new String[] { "圆形", "圆角", "胶囊", "正方形" }, 1);
		this.shapeCombo.setListener((combo, index) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.shape = RtsKeySkin.Shape.values()[index];
			refresh();
			this.host.onKeyChanged();
		});
		addRow(this.shapeCombo);

		this.radiusGroup = new LinearLayout(getContext());
		this.radiusGroup.setOrientation(LinearLayout.VERTICAL);
		final TextView radiusLabel = new TextView(getContext());
		radiusLabel.setText("圆角大小");
		radiusLabel.setTextColor(RtsEditorTheme.INK_DIM);
		radiusLabel.setTextSize(11);
		final LinearLayout.LayoutParams radiusLabelParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		radiusLabelParams.topMargin = px(8);
		this.radiusGroup.addView(radiusLabel, radiusLabelParams);
		this.radiusSlider = new RtsSlider(getContext(), 0, 50, "%");
		this.radiusSlider.setListener((slider, value, fromUser) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.radiusPercent = value;
			this.binding.skin.shape = RtsKeySkin.Shape.ROUNDED;
			refreshPreview();
			this.host.onKeyChanged();
		});
		this.radiusGroup.addView(this.radiusSlider);
		this.body.addView(this.radiusGroup);

		final TextView sizeLabel = new TextView(getContext());
		sizeLabel.setText("大小");
		sizeLabel.setTextColor(RtsEditorTheme.INK_DIM);
		sizeLabel.setTextSize(11);
		final LinearLayout.LayoutParams sizeLabelParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		sizeLabelParams.topMargin = px(8);
		this.body.addView(sizeLabel, sizeLabelParams);
		this.sizeSlider = new RtsSlider(getContext(), 55, 220, "%");
		this.sizeSlider.setStep(5);
		this.sizeSlider.setListener((slider, value, fromUser) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.sizeDp = BASE_DP * value / 100f;
			this.host.onKeyChanged();
		});
		this.body.addView(this.sizeSlider);

		final TextView opacityLabel = new TextView(getContext());
		opacityLabel.setText("不透明度");
		opacityLabel.setTextColor(RtsEditorTheme.INK_DIM);
		opacityLabel.setTextSize(11);
		final LinearLayout.LayoutParams opacityLabelParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		opacityLabelParams.topMargin = px(8);
		this.body.addView(opacityLabel, opacityLabelParams);
		this.opacitySlider = new RtsSlider(getContext(), 20, 100, "%");
		this.opacitySlider.setStep(5);
		this.opacitySlider.setListener((slider, value, fromUser) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.opacityPercent = value;
			refreshPreview();
			this.host.onKeyChanged();
		});
		this.body.addView(this.opacitySlider);
	}

	// ------------------------------------------------------------------ colour

	/** The last theme a button was made from, so "back to the theme" still works after a colour was overridden. */
	private String lastThemeId = RtsKeySkin.THEME_DARK;
	private String[] themeNames;

	/**
	 * The colours. A theme fills all five at once, and each can then be changed on its own, so a player who likes the
	 * amber button but wants its label white does not have to give up the rest of the theme.
	 */
	private void buildColorRows() {
		rule(px(12));

		this.themeNames = new String[RtsKeySkin.THEMES.length + 1];
		for (int i = 0; i < RtsKeySkin.THEMES.length; i++) {
			this.themeNames[i] = RtsKeySkin.THEMES[i].label;
		}
		this.themeNames[RtsKeySkin.THEMES.length] = "自定义配色";
		this.themeCombo = new RtsCombo(getContext(), "主题");
		this.themeCombo.setOptions(this.themeNames, 0);
		this.themeCombo.setListener((combo, index) -> {
			if ((this.binding == null) || this.loading || (index >= RtsKeySkin.THEMES.length)) {
				return;
			}
			this.binding.skin.applyTheme(RtsKeySkin.THEMES[index].id);
			refresh();
			this.host.onKeyChanged();
		});
		addRow(this.themeCombo);

		this.backgroundField = colorField("底色", (field, color) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.setBackground(color);
			// Changing one colour leaves the theme, so the card has to say "custom" rather than keep the old name.
			refresh();
			this.host.onKeyChanged();
		});
		this.borderField = colorField("描边", (field, color) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.setBorder(color);
			// Changing one colour leaves the theme, so the card has to say "custom" rather than keep the old name.
			refresh();
			this.host.onKeyChanged();
		});
		this.textField = colorField("文字", (field, color) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.setText(color);
			// Changing one colour leaves the theme, so the card has to say "custom" rather than keep the old name.
			refresh();
			this.host.onKeyChanged();
		});
		this.pressedField = colorField("按下色", (field, color) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.setPressed(color);
			// Changing one colour leaves the theme, so the card has to say "custom" rather than keep the old name.
			refresh();
			this.host.onKeyChanged();
		});
		this.pressedTextField = colorField("按下文字", (field, color) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.setPressedText(color);
			refresh();
			this.host.onKeyChanged();
		});

		addRow(pair(this.backgroundField, this.borderField));
		addRow(pair(this.textField, this.pressedField));

		final TextView restore = pill("回到主题配色", false);
		restore.setOnClickListener(v -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.skin.applyTheme(this.lastThemeId);
			refresh();
			this.host.onKeyChanged();
		});
		addRow(pair(this.pressedTextField, restore));
	}

	private RtsColorField colorField(final String label, final RtsColorField.Listener listener) {
		final RtsColorField field = new RtsColorField(getContext(), label);
		field.setListener(listener);
		return field;
	}

	/** Two fields on one line, so five colours do not push the rest of the card off the screen. */
	private LinearLayout pair(final View left, final View right) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.addView(left, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final LinearLayout.LayoutParams rightParams = new LinearLayout.LayoutParams(0,
				ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
		rightParams.leftMargin = px(8);
		row.addView(right, rightParams);
		return row;
	}

	private static int themeIndex(final String id) {
		for (int i = 0; i < RtsKeySkin.THEMES.length; i++) {
			if (RtsKeySkin.THEMES[i].id.equals(id)) {
				return i;
			}
		}
		return 0;
	}

	// -------------------------------------------------------------------- icon

	private void buildIconRows() {
		rule(px(12));

		this.displayCombo = new RtsCombo(getContext(), "显示");
		this.displayCombo.setOptions(new String[] { "文字", "图标", "两者" }, 0);
		this.displayCombo.setListener((combo, index) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.textMode = RtsKeyBinding.TextMode.values()[index];
			refresh();
			this.host.onKeyChanged();
		});
		addRow(this.displayCombo);

		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setPadding(0, px(8), 0, 0);
		final TextView library = pill("图标库", true);
		library.setOnClickListener(v -> showIconPage());
		row.addView(library, new LinearLayout.LayoutParams(0, px(34), 1f));
		final TextView album = pill("相册", false);
		final LinearLayout.LayoutParams albumParams = new LinearLayout.LayoutParams(0, px(34), 1f);
		albumParams.leftMargin = px(4);
		album.setOnClickListener(v -> {
			if (this.binding != null) {
				this.host.onPickImage(this.binding, 0);
			}
		});
		row.addView(album, albumParams);
		final TextView auto = pill("自动", false);
		final LinearLayout.LayoutParams autoParams = new LinearLayout.LayoutParams(0, px(34), 1f);
		autoParams.leftMargin = px(4);
		auto.setOnClickListener(v -> setIcon(0, ""));
		row.addView(auto, autoParams);
		this.body.addView(row);

		this.iconNote = new TextView(getContext());
		this.iconNote.setTextColor(RtsEditorTheme.INK_DIM);
		this.iconNote.setTextSize(10);
		this.iconNote.setPadding(0, px(5), 0, 0);
		this.body.addView(this.iconNote);
	}

	// ---------------------------------------------------------------- behaviour

	private void buildBehaviorRows() {
		rule(px(12));

		this.triggerCombo = new RtsCombo(getContext(), "触发");
		this.triggerCombo.setOptions(new String[] { "点按就发", "点一下锁定", "按住一会儿" }, 0);
		this.triggerCombo.setListener((combo, index) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			final RtsKeyBinding.Trigger trigger = RtsKeyBinding.Trigger.values()[index];
			if (!RtsKeyBinding.triggerAllowed(this.binding.action, trigger)) {
				// The list greys these out, so this only guards a stray call: the key keeps the trigger it had.
				combo.setSelectedQuietly(this.binding.effectiveTrigger().ordinal());
				return;
			}
			this.binding.setTrigger(trigger);
			refresh();
			this.host.onKeyChanged();
			this.host.onResized();
		});
		addRow(this.triggerCombo);

		// What the trigger choice means for this kind of key, said on the card: an unlit choice would otherwise leave
		// the player guessing why a digit cannot be locked or a modifier does nothing on a tap.
		this.triggerNote = new TextView(getContext());
		this.triggerNote.setTextColor(RtsEditorTheme.INK_DIM);
		this.triggerNote.setTextSize(10);
		this.triggerNote.setPadding(0, px(5), 0, 0);
		this.body.addView(this.triggerNote);

		this.holdGroup = new LinearLayout(getContext());
		this.holdGroup.setOrientation(LinearLayout.VERTICAL);
		final TextView holdLabel = new TextView(getContext());
		holdLabel.setText("按住时长");
		holdLabel.setTextColor(RtsEditorTheme.INK_DIM);
		holdLabel.setTextSize(11);
		final LinearLayout.LayoutParams holdLabelParams = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		holdLabelParams.topMargin = px(8);
		this.holdGroup.addView(holdLabel, holdLabelParams);
		this.holdSlider = new RtsSlider(getContext(), RtsKeyBinding.MIN_HOLD_MS, RtsKeyBinding.MAX_HOLD_MS, "ms");
		this.holdSlider.setStep(RtsKeyBinding.HOLD_STEP_MS);
		this.holdSlider.setListener((slider, value, fromUser) -> {
			if ((this.binding == null) || this.loading) {
				return;
			}
			this.binding.holdMs = RtsKeyBinding.clampHoldMs(value);
			this.host.onKeyChanged();
		});
		this.holdGroup.addView(this.holdSlider);
		this.body.addView(this.holdGroup);
	}

	private void buildFooter() {
		rule(px(12));
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setPadding(0, px(2), 0, 0);
		final TextView duplicate = pill("复制", false);
		duplicate.setOnClickListener(v -> {
			if (this.binding != null) {
				this.host.onDuplicate(this.binding);
			}
		});
		row.addView(duplicate, new LinearLayout.LayoutParams(0, px(36), 1f));
		final TextView delete = pill("删除", false);
		delete.setTextColor(RtsEditorTheme.DANGER);
		final LinearLayout.LayoutParams deleteParams = new LinearLayout.LayoutParams(0, px(36), 1f);
		deleteParams.leftMargin = px(6);
		delete.setOnClickListener(v -> {
			if (this.binding != null) {
				this.host.onDelete(this.binding);
			}
		});
		row.addView(delete, deleteParams);
		this.body.addView(row);
	}

	// ------------------------------------------------------------------ pages

	/**
	 * Two pages, because the card does two jobs: it describes a key, and it picks the picture on it. Tabs rather than
	 * one long list keep the pictures from pushing the properties off the card, and the properties from making a player
	 * scroll past twelve rows to reach the pictures.
	 */
	private View buildTabs() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setPadding(0, px(8), 0, 0);

		row.addView(tabView("属性", false), new LinearLayout.LayoutParams(0,
				ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(0,
				ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
		iconParams.leftMargin = px(4);
		row.addView(tabView("图标", true), iconParams);
		syncTabs(false);
		return row;
	}

	private LinearLayout tabView(final String label, final boolean icons) {
		final LinearLayout tab = new LinearLayout(getContext());
		tab.setOrientation(LinearLayout.VERTICAL);
		tab.setGravity(Gravity.CENTER_HORIZONTAL);
		final TextView text = new TextView(getContext());
		text.setText(label);
		text.setTextSize(12);
		text.setGravity(Gravity.CENTER);
		tab.addView(text, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(26)));
		final View bar = new View(getContext());
		bar.setBackgroundColor(RtsEditorTheme.ACCENT);
		tab.addView(bar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, px(2)));
		tab.setOnClickListener(v -> {
			if (icons) {
				showIconPage();
			}
			else {
				showProperties();
			}
		});
		if (icons) {
			this.tabIconsText = text;
			this.tabIconsBar = bar;
		}
		else {
			this.tabPropertiesText = text;
			this.tabPropertiesBar = bar;
		}
		return tab;
	}

	private void syncTabs(final boolean iconPageOpen) {
		if (this.tabPropertiesText == null) {
			return;
		}
		this.tabPropertiesText.setTextColor(iconPageOpen ? RtsEditorTheme.INK_DIM : RtsEditorTheme.INK);
		this.tabIconsText.setTextColor(iconPageOpen ? RtsEditorTheme.INK : RtsEditorTheme.INK_DIM);
		this.tabPropertiesBar.setVisibility(iconPageOpen ? INVISIBLE : VISIBLE);
		this.tabIconsBar.setVisibility(iconPageOpen ? VISIBLE : INVISIBLE);
	}

	void showProperties() {
		if ((this.body == null) || (this.iconPage == null)) {
			return;
		}
		this.body.setVisibility(VISIBLE);
		this.iconPage.setVisibility(GONE);
		syncTabs(false);
		scrollTo(0, 0);
		this.host.onResized();
	}

	/**
	 * Turns the card to the pictures. The card already stands beside the key, so nothing moves but its contents; this is
	 * what the toolbar's picture button does, and it brings the card back first if the player had put it away.
	 */
	void showIconPage() {
		if ((this.binding == null) || (this.iconPage == null)) {
			return;
		}
		this.iconPage.bind(this.binding);
		this.body.setVisibility(GONE);
		this.iconPage.setVisibility(VISIBLE);
		syncTabs(true);
		scrollTo(0, 0);
		this.host.onResized();
	}

	boolean showsIcons() {
		return (this.iconPage != null) && (this.iconPage.getVisibility() == VISIBLE);
	}

	/** Writes a picture into one of the key's states; an empty one puts the action's own picture back. */
	private void setIcon(final int slot, final String icon) {
		if (this.binding == null) {
			return;
		}
		if ((slot == 1) && this.binding.swapsMouseButtons()) {
			this.binding.iconAlt = icon;
		}
		else {
			this.binding.icon = icon;
		}
		if (!icon.isEmpty()) {
			// Picking a picture is a request to see it; the display switch can still put the name back.
			this.binding.textMode = RtsKeyBinding.TextMode.ICON;
		}
		this.preview.invalidate();
		this.host.onKeyChanged();
		// The grid is rebuilt after the touch that chose the picture has finished, since it removes that very cell.
		post(() -> {
			if (this.binding != null) {
				refresh();
			}
		});
	}

	/** Fills the picture page again, after the gallery added one or the library lost one. */
	void refreshIcons() {
		if ((this.binding != null) && (this.iconPage != null)) {
			this.iconPage.bind(this.binding);
		}
	}

	// ------------------------------------------------------------------- bind

	/** Shows the card for a button; the fields then follow its values. */
	void bind(final RtsKeyBinding binding) {
		this.binding = binding;
		setVisibility(VISIBLE);
		this.loading = true;
		try {
			refresh();
		}
		finally {
			this.loading = false;
		}
		// A newly chosen key is described before it is decorated: the pictures are where a player ends up, not where
		// they start.
		showProperties();
	}

	void unbind() {
		this.binding = null;
		closePopups();
		this.body.setVisibility(VISIBLE);
		this.iconPage.setVisibility(GONE);
		syncTabs(false);
		setVisibility(GONE);
	}

	/**
	 * A dropdown is its own window, so it does not disappear with the card. The game leaving the screen is the common
	 * case: without this an open list stays behind on the launcher when the player comes back.
	 */
	void closePopups() {
		this.familyCombo.closePopup();
		this.bindingCombo.closePopup();
		this.shapeCombo.closePopup();
		this.displayCombo.closePopup();
		this.triggerCombo.closePopup();
		this.themeCombo.closePopup();
		this.backgroundField.closePopup();
		this.borderField.closePopup();
		this.textField.closePopup();
		this.pressedField.closePopup();
		this.pressedTextField.closePopup();
	}

	@Override
	protected void onWindowVisibilityChanged(final int visibility) {
		super.onWindowVisibilityChanged(visibility);
		if (visibility != VISIBLE) {
			closePopups();
		}
	}

	/** Follows a resize made by dragging a corner of the button, so the slider and the button always agree. */
	void syncSize() {
		if (this.binding == null) {
			return;
		}
		final boolean wasLoading = this.loading;
		this.loading = true;
		try {
			this.sizeSlider.setValueQuietly(Math.round(this.binding.sizeDp / BASE_DP * 100f));
			refreshPreview();
		}
		finally {
			this.loading = wasLoading;
		}
	}

	boolean bound() {
		return this.binding != null;
	}

	RtsKeyBinding boundKey() {
		return this.binding;
	}

	private void refresh() {
		if (this.binding == null) {
			return;
		}
		final boolean wasLoading = this.loading;
		this.loading = true;
		try {
			// A layout made by an older build may lock a group key or tap a modifier, which does nothing. The card
			// shows the trigger the key will really use, and writes it back so the layout says the same.
			if (!RtsKeyBinding.triggerAllowed(this.binding.action, this.binding.trigger)) {
				this.binding.setTrigger(RtsKeyBinding.defaultTrigger(this.binding.action));
				this.host.onKeyChanged();
			}
			this.preview.setBinding(this.binding);
			refreshPreview();
			final String family = familyOf(this.binding.action);
			this.familyCombo.setOptions(FAMILY_NAMES, indexOf(FAMILY_IDS, family));
			this.bindingCombo.setOptions(labelsOf(family), indexOf(actionsOf(family), this.binding.action));
			for (int i = 0; i < this.modRow.getChildCount(); i++) {
				final TextView chip = (TextView) this.modRow.getChildAt(i);
				final String tag = (String) chip.getTag();
				final boolean on = this.binding.mods.contains(tag.substring(4));
				stylePill(chip, on);
				// A key that is itself a modifier cannot carry one, or it would press it twice.
				final boolean usable = !FAMILY_MOD.equals(family);
				chip.setEnabled(usable);
				chip.setAlpha(usable ? 1f : 0.35f);
			}
			if (!this.labelField.getText().toString().equals(textOrEmpty(this.binding.label))) {
				this.labelField.setText(textOrEmpty(this.binding.label));
			}
			final RtsKeySkin skin = this.binding.skin;
			this.shapeCombo.setSelectedQuietly(skin.shape.ordinal());
			this.radiusGroup.setVisibility(skin.shape == RtsKeySkin.Shape.ROUNDED ? VISIBLE : GONE);
			this.radiusSlider.setValueQuietly(skin.radiusPercent);
			this.sizeSlider.setValueQuietly(Math.round(this.binding.sizeDp / BASE_DP * 100f));
			this.opacitySlider.setValueQuietly(skin.opacityPercent);
			if (!skin.theme.isEmpty()) {
				this.lastThemeId = skin.theme;
			}
			this.themeCombo.setOptions(this.themeNames,
					skin.theme.isEmpty() ? RtsKeySkin.THEMES.length : themeIndex(skin.theme));
			this.backgroundField.setColorQuietly(skin.background);
			this.borderField.setColorQuietly(skin.border);
			this.textField.setColorQuietly(skin.text);
			this.pressedField.setColorQuietly(skin.pressed);
			this.pressedTextField.setColorQuietly(skin.pressedText);
			this.displayCombo.setSelectedQuietly(this.binding.textMode.ordinal());
			this.iconNote.setText(iconNoteText());
			if (showsIcons()) {
				this.iconPage.bind(this.binding);
			}
			this.triggerCombo.setSelectedQuietly(this.binding.effectiveTrigger().ordinal());
			this.triggerCombo.setDisabledOptions(blockedTriggers(this.binding.action));
			this.triggerNote.setVisibility(triggerNoteText(this.binding.action).isEmpty() ? GONE : VISIBLE);
			this.triggerNote.setText(triggerNoteText(this.binding.action));
			final boolean waits = this.binding.effectiveTrigger() == RtsKeyBinding.Trigger.LONG_PRESS;
			this.holdGroup.setVisibility(waits ? VISIBLE : GONE);
			this.holdSlider.setValueQuietly(this.binding.holdMs);
			String detail = RtsKeyCatalog.describe(this.binding.action);
			if (isInstant(this.binding.action)) {
				detail = detail + " · 按下就发";
			}
			else if (RtsKeyBinding.isGroupAction(this.binding.action)) {
				detail = detail + " · 空按选中，Ctrl 覆盖，Shift 加入";
			}
			else if (RtsKeyBinding.isModifier(this.binding.action)) {
				detail = detail + " · 点一下按住，再点一下松开";
			}
			this.caption.setText(detail);
		}
		finally {
			this.loading = wasLoading;
		}
		this.host.onResized();
	}

	private static boolean isInstant(final String action) {
		return RtsKeyBinding.isInstant(action);
	}

	/** The trigger choices this key has no use for, so the list can grey them instead of hiding what exists. */
	private static int[] blockedTriggers(final String action) {
		final RtsKeyBinding.Trigger[] triggers = RtsKeyBinding.Trigger.values();
		int count = 0;
		for (final RtsKeyBinding.Trigger trigger : triggers) {
			if (!RtsKeyBinding.triggerAllowed(action, trigger)) {
				count++;
			}
		}
		final int[] blocked = new int[count];
		int at = 0;
		for (final RtsKeyBinding.Trigger trigger : triggers) {
			if (!RtsKeyBinding.triggerAllowed(action, trigger)) {
				blocked[at++] = trigger.ordinal();
			}
		}
		return blocked;
	}

	/** Why the greyed trigger is greyed, in the words the key's own job uses. */
	private static String triggerNoteText(final String action) {
		if (RtsKeyBinding.isGroupAction(action)) {
			return "编队键按一下发一次：空按选中该队，加 Ctrl 覆盖，加 Shift 加入，不能锁定。";
		}
		if (RtsKeyBinding.isModifier(action)) {
			return "修饰键只有锁定才有用：点一下按住，再点一下松开；点按和延时都发不出按住的状态。";
		}
		if (isInstant(action)) {
			return "鼠标键按下就发，没有可锁定的东西。";
		}
		return "";
	}

	private void refreshPreview() {
		this.preview.invalidate();
		this.closeButton.invalidate();
	}

	private String iconNoteText() {
		if (this.binding == null) {
			return "";
		}
		if (this.binding.swapsMouseButtons()) {
			return "左 " + describeIcon(RtsIcons.iconOf(this.binding, false)) + " · 右 "
					+ describeIcon(RtsIcons.iconOf(this.binding, true));
		}
		return "当前：" + describeIcon(RtsIcons.iconOf(this.binding));
	}

	private static String describeIcon(final String icon) {
		if (RtsIcons.isCustom(icon)) {
			return "我的图片";
		}
		if ((icon == null) || icon.isEmpty()) {
			return "无";
		}
		return RtsIcons.labelOf(icon);
	}

	private static String textOrEmpty(final String text) {
		return text == null ? "" : text;
	}

	// ------------------------------------------------------------- families

	private static final java.util.Map<String, String[]> LABELS = new java.util.HashMap<>();
	private static final java.util.Map<String, String[]> ACTIONS = new java.util.HashMap<>();

	private static String[] labelsOf(final String family) {
		fill(family);
		return LABELS.get(family);
	}

	private static String[] actionsOf(final String family) {
		fill(family);
		return ACTIONS.get(family);
	}

	private static void fill(final String family) {
		if (LABELS.containsKey(family)) {
			return;
		}
		final List<String> labels = new ArrayList<>();
		final List<String> actions = new ArrayList<>();
		if (FAMILY_MOD.equals(family)) {
			labels.add("Shift");
			labels.add("Ctrl");
			labels.add("Alt");
			actions.add(RtsKeyBinding.SHIFT);
			actions.add(RtsKeyBinding.CTRL);
			actions.add(RtsKeyBinding.ALT);
		}
		else {
			for (final String group : groupsOf(family)) {
				for (final RtsKeyCatalog.Entry entry : RtsKeyCatalog.of(group)) {
					if (FAMILY_KEY.equals(family) && !entry.isKey()) {
						// A modifier of its own has its own family; mixing it in would make the list confusing.
						continue;
					}
					labels.add(entry.label);
					actions.add(entry.action);
				}
			}
		}
		LABELS.put(family, labels.toArray(new String[0]));
		ACTIONS.put(family, actions.toArray(new String[0]));
	}

	private static String[] groupsOf(final String family) {
		if (FAMILY_MOUSE.equals(family)) {
			return new String[] { RtsKeyCatalog.MOUSE };
		}
		if (FAMILY_GROUP.equals(family)) {
			return new String[] { RtsKeyCatalog.GROUP };
		}
		return new String[] { RtsKeyCatalog.COMMON, RtsKeyCatalog.LETTER, RtsKeyCatalog.DIGIT,
				RtsKeyCatalog.FUNCTION, RtsKeyCatalog.DIRECTION, RtsKeyCatalog.SYMBOL, RtsKeyCatalog.NUMPAD };
	}

	private static String familyOf(final String action) {
		if (action == null) {
			return FAMILY_KEY;
		}
		if (RtsKeyBinding.isModifier(action)) {
			return FAMILY_MOD;
		}
		if (action.startsWith(RtsKeyBinding.GROUP_PREFIX)) {
			return FAMILY_GROUP;
		}
		if (RtsKeyBinding.isInstant(action)) {
			return FAMILY_MOUSE;
		}
		return FAMILY_KEY;
	}

	private static int indexOf(final String[] values, final String value) {
		for (int i = 0; i < values.length; i++) {
			if (values[i].equals(value)) {
				return i;
			}
		}
		return 0;
	}

	// ------------------------------------------------------------------ chrome

	private void addRow(final View view) {
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
		params.topMargin = px(8);
		this.body.addView(view, params);
	}

	/** A hairline between groups, so the form reads as three blocks rather than ten loose fields. */
	private void rule(final int topMargin) {
		final View line = new View(getContext());
		line.setBackgroundColor(0x14000000);
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
				ViewGroup.LayoutParams.MATCH_PARENT, Math.max(1, px(1)));
		params.topMargin = topMargin;
		this.body.addView(line, params);
	}

	private TextView pill(final String text, final boolean accent) {
		final TextView view = new TextView(getContext());
		view.setText(text);
		view.setTextSize(12);
		view.setGravity(Gravity.CENTER);
		view.setSingleLine(true);
		view.setPadding(px(10), px(4), px(10), px(4));
		stylePill(view, accent);
		return view;
	}

	private void stylePill(final TextView view, final boolean on) {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setCornerRadius(px(6));
		if (on) {
			drawable.setColor(RtsEditorTheme.ACCENT);
			drawable.setStroke(Math.max(1, px(1)), RtsEditorTheme.ACCENT);
			view.setTextColor(0xFFFFFFFF);
			view.setTypeface(Typeface.DEFAULT_BOLD);
		}
		else {
			drawable.setColor(0xFFF4F6F7);
			drawable.setStroke(Math.max(1, px(1)), RtsEditorTheme.LINE);
			view.setTextColor(RtsEditorTheme.INK);
			view.setTypeface(Typeface.DEFAULT);
		}
		view.setBackground(drawable);
	}

	private GradientDrawable card() {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setColor(RtsEditorTheme.CARD);
		drawable.setCornerRadius(px(12));
		drawable.setStroke(Math.max(1, px(1)), 0x1A000000);
		return drawable;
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
