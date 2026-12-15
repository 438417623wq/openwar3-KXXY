package com.etheller.warsmash.android;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.RectF;
import android.net.Uri;
import android.graphics.Paint;
import android.text.TextUtils;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.SparseBooleanArray;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.Interpolator;
import android.view.animation.OvershootInterpolator;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.badlogic.gdx.Input;
import com.etheller.warsmash.input.touch.ControlScheme;
import com.etheller.warsmash.input.touch.RtsKeyBinding;
import com.etheller.warsmash.input.touch.RtsKeyLayout;
import com.etheller.warsmash.input.touch.RtsLayoutBook;
import com.etheller.warsmash.input.touch.RtsOverlayState;
import com.etheller.warsmash.input.touch.RpgHealthBarPalette;
import com.etheller.warsmash.input.touch.TouchInputRouter;
import com.etheller.warsmash.input.touch.VirtualModifiers;

/**
 * The floating layer over the running game: a ball that can be dragged and tucked against the edge, a control centre
 * that switches schemes and tunes the feel, and the custom key layer. It is a plain view over the game surface, so it
 * needs no permission to draw over other apps and disappears with the game.
 * <p>
 * Touches are split by pointer: a finger on the ball, the panel or a key belongs to the layer, every other finger goes
 * to the game. That is what lets one hand hold Shift while the other sweeps the camera.
 */
final class RtsOverlay extends FrameLayout {
	interface Listener {
		/** The player picked another scheme; the game applies it at once. */
		void onSchemeChanged(ControlScheme scheme);

		/** A native control was hidden or shown, or the key layer moved; the interface redraws from the new state. */
		void onStateChanged();
	}

	/** Where the fingers that do not belong to the layer go. */
	interface GameSink {
		boolean dispatch(MotionEvent event);
	}

	private interface BoolSink {
		void accept(boolean value);
	}

	private interface FloatSink {
		void accept(float value);
	}

	private static final int CARD = 0xFF141C1F;
	private static final int ACCENT = 0xFF2FD8CB;
	private static final int TEXT = 0xFFE8F1F2;
	private static final int TEXT_DIM = 0xFF8FA3A8;
	private static final int WARN = 0xFFFF9E5E;
	private static final int CARD_2 = 0xFF192327;
	private static final int LINE = 0x14FFFFFF;
	/** Every tappable row in the panel is at least this tall, so a thumb does not have to aim. */
	private static final float ROW_DP = 40f;
	/** How long the panel takes to appear, and how long a control takes to answer a finger. */
	private static final long PANEL_OPEN_MS = 200;
	private static final long CONTROL_MS = 160;
	private static final float BALL_DP = 52;
	private static final long COLLAPSE_DELAY_MS = 3000;
	/** How much of the ball stays on the screen once it has tucked itself against the edge, as a share of its width. */
	private static final float BALL_TUCKED_VISIBLE = 0.54f;
	/** Room left around the ball for its shadow, which is drawn inside the view rather than cast by the window. */
	private static final float BALL_MARGIN_DP = 6f;
	private static final long BALL_MOVE_MS = 160;
	/** Answers from the activity: a layout file to import, and a picture for a key. */
	static final int REQUEST_IMPORT_FILE = 0x5254;
	static final int REQUEST_PICK_IMAGE = 0x5255;
	/** The game looks at held keys once a frame, so a tap keeps its key down at least this long. */
	private static final int TAP_PRESS_MS = 90;
	/** A direction key is held longer, so one tap moves the camera far enough to be seen. */
	private static final int PAN_PRESS_MS = 180;

	private final TouchInputRouter router;
	private final RtsOverlaySettings settings;
	private final RtsHaptics haptics;
	/** The picture picker while it is open, and the key waiting for a picture from the gallery. */
	private RtsKeyBinding pendingIconKey;
	/** Which of the key's two pictures the gallery answer belongs to. */
	private int pendingIconSlot;
	/** Where the last touch on empty canvas started, so a drag across the grid is not read as a tap. */
	private float blankDownX;
	private float blankDownY;
	private final RtsOverlayState state = RtsOverlayState.get();
	private final Listener listener;
	private final float density;

	private final BallView ball;
	private final FrameLayout panelHolder;
	private RpgLayoutEditorView rpgLayoutEditor;
	private final LinearLayout panelCard;
	private final View panelHeader;
	private final View panelFooter;
	private final View panelFadeTop;
	private final View panelFadeBottom;
	private final ArrowView panelArrow;
	private final MaxHeightScrollView panelScroll;
	private final LinearLayout panel;
	private final RtsGridBackdrop grid;
	private final FrameLayout keyLayer;
	private final RtsEditToolbar toolbar;
	private final RtsKeyEditor editor;
	private final List<RtsKeyView> keyViews = new ArrayList<>();
	private final Set<Integer> heldKeys = new HashSet<>();
	private final Map<Integer, Integer> modRefs = new HashMap<>();
	/** Buttons whose key stays down after the finger lifts, until the button is tapped again. */
	private final Set<RtsKeyBinding> latchedKeys = new HashSet<>();
	/** Keys let go a moment after the tap that sent them, so one frame of the game sees them held. */
	private final Map<Integer, Runnable> pendingRelease = new HashMap<>();
	private final SparseBooleanArray overlayPointers = new SparseBooleanArray();
	private final Runnable collapseRunnable = this::collapse;
	private final Runnable saveSettings = this::saveNow;

	private ControlScheme scheme = ControlScheme.TOUCH;
	private SegmentedBar mouseBar;
	private TextView hintView;
	private float ballX;
	private float ballY;
	private boolean collapsed;
	private boolean panelOpen;
	private int rpgPanelTab;
	private boolean editing;
	private boolean draggingBall;
	private boolean ballMoved;
	private float ballDownRawX;
	private float ballDownRawY;
	private float ballStartX;
	private float ballStartY;
	/** How far the ball is tucked against the edge: 0 standing out, 1 tucked. It travels between the two. */
	private float ballTuck;
	private ValueAnimator ballTuckAnimator;
	/** The ring's colour as drawn, which moves towards the colour of the state rather than snapping to it. */
	private int ballRing = ACCENT;
	private ValueAnimator ballRingAnimator;
	private RtsKeyView selectedKey;
	private LinearLayout lockBox;
	private TextView lockNames;

	RtsOverlay(final Context context, final TouchInputRouter router, final RtsOverlaySettings settings,
			final Listener listener) {
		super(context);
		this.router = router;
		this.settings = settings;
		this.haptics = new RtsHaptics(context);
		this.listener = listener;
		this.density = context.getResources().getDisplayMetrics().density;
		setClipChildren(false);
		setClipToPadding(false);
		this.ballX = settings.ballX(0.93f);
		this.ballY = settings.ballY(0.40f);
		this.collapsed = settings.collapsed();
		this.ballTuck = this.collapsed ? 1f : 0f;
		// The gesture runs on the render thread; the shake must be asked for on the view's own thread.
		state.setFeedback(() -> post(this::haptic));

		this.keyLayer = new FrameLayout(context);
		// The grid goes under the keys rather than over them, so a key is arranged against the same dark surface every
		// time instead of against whatever part of the map happens to be behind it.
		this.grid = new RtsGridBackdrop(context);
		this.grid.setVisibility(GONE);
		addView(this.grid, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
		addView(this.keyLayer, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

		this.ball = new BallView(context);
		this.ball.setOnTouchListener((view, event) -> {
			handleBallTouch(event);
			return true;
		});
		final int ballSide = px(BALL_DP + (BALL_MARGIN_DP * 2));
		addView(this.ball, new LayoutParams(ballSide, ballSide));

		this.panelHolder = new FrameLayout(context);
		this.panelHolder.setVisibility(GONE);
		this.panelHolder.setClipChildren(false);
		addView(this.panelHolder, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));

		this.panelCard = new LinearLayout(context);
		this.panelCard.setOrientation(LinearLayout.VERTICAL);
		this.panelCard.setBackground(rounded(CARD, 0x3D2FD8CB, 18, 1));
		this.panelCard.setElevation(px(10));
		this.panelHolder.addView(this.panelCard,
				new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
		this.panelHeader = buildPanelHeader();
		this.panelCard.addView(this.panelHeader);

		final FrameLayout scrollWrap = new FrameLayout(context);
		this.panelScroll = new MaxHeightScrollView(context);
		this.panelScroll.setVerticalScrollBarEnabled(true);
		this.panelScroll.setScrollbarFadingEnabled(true);
		this.panelScroll.setSmoothScrollingEnabled(true);
		this.panelScroll.setOnScroll(this::updatePanelFades);
		scrollWrap.addView(this.panelScroll,
				new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
		this.panelFadeTop = fade(true);
		this.panelFadeBottom = fade(false);
		scrollWrap.addView(this.panelFadeTop,
				new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, px(24), Gravity.TOP));
		scrollWrap.addView(this.panelFadeBottom,
				new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, px(24), Gravity.BOTTOM));
		this.panelCard.addView(scrollWrap,
				new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
		this.panelFooter = buildPanelFooter();
		this.panelCard.addView(this.panelFooter);

		this.panelArrow = new ArrowView(context);
		this.panelHolder.addView(this.panelArrow, new FrameLayout.LayoutParams(px(12), px(12)));

		this.panel = new LinearLayout(context);
		this.panel.setOrientation(LinearLayout.VERTICAL);
		this.panel.setPadding(px(12), px(12), px(12), px(14));
		this.panelScroll.addView(this.panel,
				new FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
		this.toolbar = new RtsEditToolbar(context, this.toolbarHost);
		addView(this.toolbar, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
		this.toolbar.setVisibility(GONE);
		this.toolbar.makeDraggable();

		this.editor = new RtsKeyEditor(context, this.editorHost);
		final LayoutParams editorParams = new LayoutParams(LayoutParams.WRAP_CONTENT,
				LayoutParams.WRAP_CONTENT);
		editorParams.gravity = Gravity.TOP | Gravity.START;
		addView(this.editor, editorParams);
		this.editor.setVisibility(GONE);

		buildPanel();
		updateKeyLayerVisibility();
	}

	/** What the property card asks the overlay to do while a button is being changed. */
	private final RtsKeyEditor.Host editorHost = new RtsKeyEditor.Host() {
		@Override
		public void onKeyChanged() {
			applyEditorChange();
		}

		@Override
		public void onDelete(final RtsKeyBinding key) {
			deleteKey(key);
		}

		@Override
		public void onDuplicate(final RtsKeyBinding key) {
			duplicateKey(key);
		}

		@Override
		public void onClose() {
			deselectKey();
		}

		@Override
		public void onPickImage(final RtsKeyBinding key, final int slot) {
			pendingIconKey = key;
			pendingIconSlot = slot;
			pickImage();
		}

		@Override
		public void onIconDeleted(final String icon) {
			deleteIcon(icon);
		}

		@Override
		public void onResized() {
			positionEditor();
		}
	};

	/** What the floating bar asks the overlay to do; it acts on the key that is selected, if there is one. */
	private final RtsEditToolbar.Host toolbarHost = new RtsEditToolbar.Host() {
		@Override
		public void onAdd() {
			addKey();
		}

		@Override
		public void onRemove() {
			if (RtsOverlay.this.selectedKey == null) {
				return;
			}
			deleteKey(RtsOverlay.this.selectedKey.binding());
		}

		@Override
		public void onSettings() {
			// A switch rather than "open again": the button has to be able to put the card away, or the screen is left
			// with a card the player can only dismiss by finding the small cross.
			if (RtsOverlay.this.editor.getVisibility() == VISIBLE) {
				hideEditor();
			}
			else {
				showEditor();
			}
		}

		@Override
		public void onIcons() {
			if (RtsOverlay.this.selectedKey == null) {
				return;
			}
			if (RtsOverlay.this.editor.getVisibility() != VISIBLE) {
				showEditor();
				RtsOverlay.this.editor.showIconPage();
			}
			else if (RtsOverlay.this.editor.showsIcons()) {
				hideEditor();
			}
			else {
				showEditor();
				RtsOverlay.this.editor.showIconPage();
			}
		}

		@Override
		public void onUndo() {
			undoLayout();
		}

		@Override
		public void onRedo() {
			redoLayout();
		}

		@Override
		public void onDone() {
			leaveEditMode();
			openPanel();
		}

		@Override
		public void onPlan() {
			showLayoutDialog();
		}
	};

	@Override
	protected void onDetachedFromWindow() {
		releaseAll();
		state.setFeedback(null);
		removeCallbacks(this.collapseRunnable);
		removeCallbacks(this.saveSettings);
		super.onDetachedFromWindow();
	}

	// ---------------------------------------------------------------- geometry

	private int px(final float dp) {
		return Math.round(dp * this.density);
	}

	private float screenWidth() {
		return Math.max(1, getWidth());
	}

	private float screenHeight() {
		return Math.max(1, getHeight());
	}

	private void haptic() {
		this.haptics.tap(this.state.hapticLevel());
	}

	@Override
	protected void onSizeChanged(final int w, final int h, final int oldw, final int oldh) {
		super.onSizeChanged(w, h, oldw, oldh);
		positionBall();
		positionKeys();
		if (this.panelOpen) {
			openPanelLayout();
		}
		positionToolbar();
		positionEditor();
	}

	/** The middle of the ball across the screen, standing out or tucked, whichever it is closer to at the moment. */
	private float ballCenterX() {
		final float size = px(BALL_DP);
		final float out = this.ballX * screenWidth();
		// Tucked, the ball is at the edge itself rather than a little way in: it is a tab on the edge of the screen.
		final float tucked = (this.ballX < 0.5f) ? (size * (0.5f - BALL_TUCKED_VISIBLE))
				: (screenWidth() - (size * (0.5f - BALL_TUCKED_VISIBLE)));
		return out + ((tucked - out) * this.ballTuck);
	}

	private void positionBall() {
		final float side = px(BALL_DP + (BALL_MARGIN_DP * 2));
		final LayoutParams params = (LayoutParams) this.ball.getLayoutParams();
		params.leftMargin = Math.round(ballCenterX() - (side / 2f));
		params.topMargin = Math.round((this.ballY * screenHeight()) - (side / 2f));
		params.width = Math.round(side);
		params.height = Math.round(side);
		this.ball.setLayoutParams(params);
		// Tucked, the ball is still a thing to grab, so it is only quietened, not faded away.
		this.ball.setAlpha(1f - (0.15f * this.ballTuck));
		this.ball.invalidate();
	}

	private void positionKeys() {
		for (final RtsKeyView view : this.keyViews) {
			positionKey(view);
		}
	}

	private void positionKey(final RtsKeyView view) {
		final int size = view.sizePx(this.density);
		final LayoutParams params = new LayoutParams(size, size);
		params.leftMargin = Math.round((view.binding().x * screenWidth()) - (size / 2f));
		params.topMargin = Math.round((view.binding().y * screenHeight()) - (size / 2f));
		view.setLayoutParams(params);
	}

	/**
	 * Measures the panel, caps it to the screen and puts it beside the ball, on whichever side has room. The arrow goes
	 * on the side that faces the ball, at the height the ball sits at.
	 */
	private void openPanelLayout() {
		final int width = Math.min(px(320), Math.round(screenWidth() - px(24)));
		int chrome = px(104);
		if ((this.panelHeader.getMeasuredHeight() > 0) && (this.panelFooter.getMeasuredHeight() > 0)) {
			chrome = this.panelHeader.getMeasuredHeight() + this.panelFooter.getMeasuredHeight();
		}
		this.panelScroll.setMaxHeight(Math.max(px(160), Math.round(screenHeight() - px(24)) - chrome));
		this.panelHolder.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
				MeasureSpec.makeMeasureSpec(Math.round(screenHeight()), MeasureSpec.AT_MOST));
		final int height = Math.max(px(120), this.panelHolder.getMeasuredHeight());
		final LayoutParams params = (LayoutParams) this.panelHolder.getLayoutParams();
		params.width = width;
		params.height = height;
		final boolean right = this.ballX >= 0.5f;
		params.leftMargin = right ? Math.max(px(8), Math.round((this.ballX * screenWidth()) - width - px(34)))
				: Math.min(Math.round(screenWidth() - width - px(8)),
						Math.round((this.ballX * screenWidth()) + px(34)));
		params.topMargin = Math.max(px(8), Math.min(Math.round((this.ballY * screenHeight()) - (height / 2f)),
				Math.round(screenHeight() - height - px(8))));
		this.panelHolder.setLayoutParams(params);

		final FrameLayout.LayoutParams arrow = (FrameLayout.LayoutParams) this.panelArrow.getLayoutParams();
		arrow.width = px(12);
		arrow.height = px(12);
		arrow.leftMargin = right ? (width - px(6)) : -px(6);
		arrow.topMargin = Math.max(px(8), Math.round(height * 0.4f) - px(6));
		this.panelArrow.setLayoutParams(arrow);
		this.panelArrow.setRight(right);
		updatePanelFades();
	}

	/** The bar sits centred at the top, where a thumb reaches without covering the keys along the sides. */
	private void positionToolbar() {
		final LayoutParams params = (LayoutParams) this.toolbar.getLayoutParams();
		params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
		params.topMargin = px(8);
		params.width = LayoutParams.WRAP_CONTENT;
		params.height = LayoutParams.WRAP_CONTENT;
		this.toolbar.setLayoutParams(params);
	}

	// ------------------------------------------------------------------- state

	private boolean supportsEnhancedOverlay() {
		return RtsOverlayState.supportsEnhancedOverlay(this.scheme);
	}

	private RtsLayoutBook activeBook() {
		return this.state.book(this.scheme);
	}

	private RtsKeyLayout activeLayout() {
		return this.state.layout(this.scheme);
	}

	private String activeLayoutName() {
		return this.state.activeLayoutName(this.scheme);
	}

	void applyScheme(final ControlScheme scheme) {
		final boolean changed = (this.scheme != scheme);
		if (changed) {
			leaveEditMode();
			releaseAll();
		}
		this.scheme = scheme;
		syncBallRing();
		this.ball.invalidate();
		if (!supportsEnhancedOverlay()) {
			leaveEditMode();
			this.keyLayer.removeAllViews();
			this.keyViews.clear();
			this.selectedKey = null;
		}
		else if (changed || this.keyViews.isEmpty()) {
			syncKeys();
			forgetHistory();
		}
		if (!scheme.isRpgLike()) {
			closeRpgLayoutEditor();
		}
		else {
			clearRpgCombatZone();
		}
		updateKeyLayerVisibility();
		buildPanel();
		if (!this.panelOpen && !this.editing) {
			scheduleCollapse();
		}
	}

	/**
	 * The RPG HUD fills the bottom-right corner with its combat cluster, and a ball resting there sits on top of the
	 * skill buttons. The first time RPG is chosen the ball is walked across to the free strip on the left edge, between
	 * the portrait block and the joystick; after that it is the player's own to place, so this never runs again while
	 * the scheme stays RPG.
	 */
	private void clearRpgCombatZone() {
		if ((this.ballX < 0.56f) || (this.ballY < 0.40f)) {
			return;
		}
		final float radius = (px(BALL_DP) / 2f) / Math.max(1f, screenHeight());
		final float top = 0.47f + radius;
		final float bottom = 0.72f - radius;
		final float targetX = 0.06f;
		final float targetY = (top < bottom) ? ((top + bottom) * 0.5f) : 0.596f;
		final float fromX = this.ballX;
		final float fromY = this.ballY;
		final ValueAnimator animator = ValueAnimator.ofFloat(0f, 1f);
		animator.setDuration(260);
		animator.setInterpolator(new DecelerateInterpolator());
		animator.addUpdateListener(animation -> {
			final float t = (float) animation.getAnimatedValue();
			this.ballX = fromX + ((targetX - fromX) * t);
			this.ballY = fromY + ((targetY - fromY) * t);
			positionBall();
		});
		animator.start();
		this.settings.setBall(targetX, targetY);
	}

	ControlScheme scheme() {
		return this.scheme;
	}

	/** Called once the router already knows the scheme, to make the layer follow. */
	void syncFromState() {
		updateKeyLayerVisibility();
		refreshMouseRow();
		refreshLocks();
	}

	private void updateKeyLayerVisibility() {
		final boolean visible = supportsEnhancedOverlay() && this.state.keyLayerVisible(this.scheme);
		this.keyLayer.setVisibility(visible || this.editing ? VISIBLE : GONE);
	}

	private void syncKeys() {
		this.keyLayer.removeAllViews();
		this.keyViews.clear();
		this.selectedKey = null;
		if (!supportsEnhancedOverlay()) {
			return;
		}
		for (final RtsKeyBinding binding : activeLayout().keys()) {
			final RtsKeyView view = new RtsKeyView(getContext(), binding);
			view.setOverlay(this);
			view.setEditing(this.editing);
			view.setRightMode(this.state.rightButton());
			this.keyLayer.addView(view, new LayoutParams(px(binding.sizeDp), px(binding.sizeDp)));
			this.keyViews.add(view);
		}
		positionKeys();
		syncLatches();
	}

	void saveLayout() {
		recordHistory();
		this.settings.saveLayout(this.scheme, activeLayout());
	}

	// ------------------------------------------------------------ undo history

	/** How many changes can be taken back; deep enough for an arranging session, shallow enough to stay small. */
	private static final int HISTORY_LIMIT = 40;
	private final java.util.ArrayDeque<String> undoHistory = new java.util.ArrayDeque<>();
	private final java.util.ArrayDeque<String> redoHistory = new java.util.ArrayDeque<>();
	/** The layout as it was last written, so a save that changed nothing adds no step. */
	private String committed;
	/** When the last step was recorded, so a dragged slider counts as one change rather than fifty. */
	private long lastHistoryAt;

	/**
	 * Every write of the layer passes through the save, so that is where a step is recorded: whatever the change was —
	 * a drag, a colour, a deletion — it can be taken back without every control having to report it.
	 */
	private void recordHistory() {
		final String now = activeLayout().toJson();
		if (this.committed == null) {
			this.committed = now;
			this.lastHistoryAt = android.os.SystemClock.uptimeMillis();
			syncHistoryButtons();
			return;
		}
		if (now.equals(this.committed)) {
			return;
		}
		final long at = android.os.SystemClock.uptimeMillis();
		// A slider reports every step while a finger moves it. Those steps are one change to the player, so they share
		// one entry instead of filling the forty slots with the same drag.
		if ((at - this.lastHistoryAt) < 600) {
			this.committed = now;
			return;
		}
		this.undoHistory.push(this.committed);
		while (this.undoHistory.size() > HISTORY_LIMIT) {
			this.undoHistory.removeLast();
		}
		this.redoHistory.clear();
		this.committed = now;
		this.lastHistoryAt = at;
		syncHistoryButtons();
	}

	private void undoLayout() {
		stepHistory(this.undoHistory, this.redoHistory);
	}

	private void redoLayout() {
		stepHistory(this.redoHistory, this.undoHistory);
	}

	private void stepHistory(final java.util.ArrayDeque<String> from, final java.util.ArrayDeque<String> to) {
		if (from.isEmpty()) {
			return;
		}
		final String target = from.pop();
		to.push(activeLayout().toJson());
		restoreLayout(target);
		// The restore is the state that was in place, so it must not be recorded as a new step of its own.
		this.committed = target;
		syncHistoryButtons();
	}

	/** Puts a saved layer back in place of the live one, keeping the selected key when it still exists. */
	private void restoreLayout(final String json) {
		final RtsKeyLayout parsed = RtsKeyLayout.read(json);
		if (parsed == null) {
			return;
		}
		final String selectedId = (this.selectedKey == null) ? null : this.selectedKey.binding().id;
		activeLayout().editableKeys().clear();
		activeLayout().editableKeys().addAll(parsed.editableKeys());
		syncKeys();
		this.settings.saveLayout(this.scheme, activeLayout());
		final RtsKeyBinding again = (selectedId == null) ? null : activeLayout().byId(selectedId);
		if (again != null) {
			// The restored layer holds fresh copies, so the panel has to follow the object that is in it now.
			this.editor.bind(again);
			for (final RtsKeyView view : this.keyViews) {
				if (view.binding() == again) {
					this.selectedKey = view;
					view.setChosen(true);
				}
			}
		}
		else {
			deselectKey();
		}
	}

	private void syncHistoryButtons() {
		if (this.toolbar != null) {
			this.toolbar.setHistory(!this.undoHistory.isEmpty(), !this.redoHistory.isEmpty());
		}
	}

	/** A different layout starts with nothing to take back. */
	private void forgetHistory() {
		this.undoHistory.clear();
		this.redoHistory.clear();
		this.committed = activeLayout().toJson();
		syncHistoryButtons();
	}

	private void saveNow() {
		this.settings.saveFrom(this.state);
	}

	private void scheduleSave() {
		this.listener.onStateChanged(); // OpenWar3: push the shared state across the WebView boundary.
		removeCallbacks(this.saveSettings);
		postDelayed(this.saveSettings, 320);
	}

	void refreshKeyLabels() {
		this.listener.onStateChanged(); // OpenWar3: push L/R state immediately.
		for (final RtsKeyView view : this.keyViews) {
			view.setRightMode(this.state.rightButton());
		}
		refreshMouseRow();
		syncLatches();
	}

	// ------------------------------------------------------------- key presses

	void pressKey(final RtsKeyView view) {
		if (!supportsEnhancedOverlay()) {
			return;
		}
		final RtsKeyBinding binding = view.binding();
		if (RtsKeyBinding.TOGGLE_LR.equals(binding.action)) {
			if (this.scheme != ControlScheme.RTS) {
				hint("当前模式自动处理左右键，L/R 仅 RTS 生效");
				return;
			}
			this.state.toggleRightButton();
			refreshKeyLabels();
			return;
		}
		switch (binding.effectiveTrigger()) {
		case LONG_PRESS:
			// The key goes out only once the ring closes, so a finger passing over the button sends nothing.
			view.armLongPress(binding.holdMs, this.router.bindToCurrentMode(() -> tap(binding)));
			this.haptics.tap(this.state.hapticLevel());
			break;
		case LATCH:
			// A locking button acts on the press alone: lifting the finger must not let the key go.
			final boolean locked = !this.latchedKeys.contains(binding);
			toggleLatch(binding);
			if (locked) {
				this.haptics.latchOn(this.state.hapticLevel());
			}
			else {
				this.haptics.latchOff(this.state.hapticLevel());
			}
			break;
		default:
			tap(binding);
			this.haptics.tap(this.state.hapticLevel());
			break;
		}
	}

	void releaseKey(final RtsKeyView view) {
		final RtsKeyBinding binding = view.binding();
		if (binding.effectiveTrigger() == RtsKeyBinding.Trigger.LONG_PRESS) {
			view.disarmLongPress();
		}
	}

	/**
	 * A tap sends the key and lets go of it a moment later. The wait is what makes a single tap work at all: the game
	 * asks the camera and the command card whether a key is held once a frame, so a press and a release in the same
	 * frame would never be seen.
	 */
	private void tap(final RtsKeyBinding binding) {
		final List<Integer> mods = effectiveMods(binding);
		for (final Integer code : mods) {
			pressMod(code.intValue());
		}
		final int main = effectiveMain(binding);
		if (main != 0) {
			cancelPendingRelease(main);
		}
		fire(binding);
		if (main == 0) {
			// A lone modifier or a mouse click has nothing to keep down; the click has already gone out.
			releaseMods(mods);
			return;
		}
		final Runnable release = this.router.bindToCurrentMode(() -> {
			this.pendingRelease.remove(Integer.valueOf(main));
			this.heldKeys.remove(Integer.valueOf(main));
			this.router.releaseKey(main);
			releaseMods(mods);
		});
		this.pendingRelease.put(Integer.valueOf(main), release);
		postDelayed(release, minPressMs(binding));
	}

	/**
	 * A 长按 button: the first tap presses the key and leaves it down, lighting the button, and the second tap lets it
	 * go. A locked Shift keeps working for every other tap meanwhile, which is what a held key does on a keyboard.
	 */
	private void toggleLatch(final RtsKeyBinding binding) {
		if (RtsKeyBinding.isInstant(binding.action)) {
			// A click is over the moment it is made, so a lock on one would only leave the light on.
			tap(binding);
			return;
		}
		if (this.latchedKeys.remove(binding)) {
			letGo(binding);
		}
		else {
			this.latchedKeys.add(binding);
			holdDown(binding);
		}
		syncLatches();
	}

	private void holdDown(final RtsKeyBinding binding) {
		for (final Integer code : effectiveMods(binding)) {
			pressMod(code.intValue());
		}
		fire(binding);
	}

	private void letGo(final RtsKeyBinding binding) {
		final int main = effectiveMain(binding);
		if (main != 0) {
			cancelPendingRelease(main);
			this.heldKeys.remove(Integer.valueOf(main));
			this.router.releaseKey(main);
		}
		releaseMods(effectiveMods(binding));
	}

	/**
	 * The modifiers a button presses, including a button that is nothing but a modifier such as a lone Shift; a key
	 * set too, so it is not pressed twice when the action itself is Shift.
	 */
	private static List<Integer> effectiveMods(final RtsKeyBinding binding) {
		final List<Integer> mods = new ArrayList<>(binding.modifierCodes());
		if (RtsKeyBinding.isModifier(binding.action)) {
			final int code = RtsKeyBinding.modifierCode(binding.action);
			if ((code != 0) && !mods.contains(Integer.valueOf(code))) {
				mods.add(Integer.valueOf(code));
			}
		}
		return mods;
	}

	private static int effectiveMain(final RtsKeyBinding binding) {
		return RtsKeyBinding.isModifier(binding.action) ? 0 : binding.mainKeyCode();
	}

	private void releaseMods(final List<Integer> mods) {
		for (int i = mods.size() - 1; i >= 0; i--) {
			releaseModsOne(mods.get(i).intValue());
		}
	}

	/** Sends the action itself, without the modifiers the caller already pressed. */
	private void fire(final RtsKeyBinding binding) {
		final String action = binding.action;
		if (RtsKeyBinding.MOUSE_LEFT.equals(action)) {
			this.router.clickMouse(Input.Buttons.LEFT);
			return;
		}
		if (RtsKeyBinding.MOUSE_RIGHT.equals(action)) {
			this.router.clickMouse(Input.Buttons.RIGHT);
			return;
		}
		if (RtsKeyBinding.MOUSE_MIDDLE.equals(action)) {
			this.router.clickMouse(Input.Buttons.MIDDLE);
			return;
		}
		final int code = effectiveMain(binding);
		if (code == 0) {
			return;
		}
		this.router.pressKey(code);
		this.heldKeys.add(Integer.valueOf(code));
	}

	/** The engine looks at held keys once a frame, so even a quick tap keeps its key down for a moment. */
	private static int minPressMs(final RtsKeyBinding binding) {
		return RtsKeyBinding.isPanKey(binding.mainKeyCode()) ? PAN_PRESS_MS : TAP_PRESS_MS;
	}

	private void cancelPendingRelease(final int code) {
		final Runnable pending = this.pendingRelease.remove(Integer.valueOf(code));
		if (pending != null) {
			removeCallbacks(pending);
		}
	}

	/**
	 * Presses a modifier once. Two buttons that both carry Ctrl share it, so letting go of one does not lift the other,
	 * and a locked key keeps it down after every button that borrowed it has let go.
	 */
	private void pressMod(final int code) {
		final Integer key = Integer.valueOf(code);
		final Integer count = this.modRefs.get(key);
		final int next = (count == null) ? 1 : (count.intValue() + 1);
		this.modRefs.put(key, Integer.valueOf(next));
		if (next == 1) {
			VirtualModifiers.setHeld(code, true);
			this.router.pressKey(code);
		}
	}

	private void releaseModsOne(final int code) {
		final Integer key = Integer.valueOf(code);
		final Integer count = this.modRefs.get(key);
		if (count == null) {
			return;
		}
		final int next = count.intValue() - 1;
		if (next > 0) {
			this.modRefs.put(key, Integer.valueOf(next));
			return;
		}
		this.modRefs.remove(key);
		VirtualModifiers.setHeld(code, false);
		this.router.releaseKey(code);
	}

	/** Lights the keys that are locked, so the player can see what is still held. */
	private void syncLatches() {
		for (final RtsKeyView view : this.keyViews) {
			view.setLatched(this.latchedKeys.contains(view.binding()));
		}
		refreshLocks();
	}

	/** Shows what is still held on the panel, and marks the ball while anything is. */
	private void refreshLocks() {
		if (this.lockBox != null) {
			this.lockBox.setVisibility(this.latchedKeys.isEmpty() ? GONE : VISIBLE);
		}
		if (this.lockNames != null) {
			final StringBuilder names = new StringBuilder();
			for (final RtsKeyBinding key : this.latchedKeys) {
				if (names.length() > 0) {
					names.append('、');
				}
				names.append(key.displayLabel(this.state.rightButton()));
			}
			this.lockNames.setText(names.toString());
		}
		this.ball.invalidate();
	}

	/** Lets go of everything a finger or a lock was holding, so nothing stays down across a change. */
	void releaseAll() {
		for (final RtsKeyView view : this.keyViews) {
			view.disarmLongPress();
		}
		this.latchedKeys.clear();
		for (final Runnable pending : this.pendingRelease.values()) {
			removeCallbacks(pending);
		}
		this.pendingRelease.clear();
		for (final Integer code : this.modRefs.keySet()) {
			VirtualModifiers.setHeld(code.intValue(), false);
			this.router.releaseKey(code.intValue());
		}
		this.modRefs.clear();
		VirtualModifiers.setShiftHeld(false);
		for (final Integer code : this.heldKeys) {
			this.router.releaseKey(code.intValue());
		}
		this.heldKeys.clear();
		syncLatches();
	}

	// --------------------------------------------------------------- key layer

	void selectKey(final RtsKeyView view) {
		for (final RtsKeyView other : this.keyViews) {
			other.setChosen(other == view);
		}
		this.selectedKey = view;
		this.toolbar.setSelection(view != null);
	}

	void editKey(final RtsKeyView view) {
		selectKey(view);
		this.editor.bind(view.binding());
		positionEditor();
	}

	/**
	 * Brings the card back for the key that is still chosen. The card and the choice are separate on purpose: putting
	 * the card away is a way to see the layout, not a way to stop working on a key, and the toolbar's switch relies on
	 * the choice surviving it.
	 */
	void showEditor() {
		if (this.selectedKey == null) {
			return;
		}
		if (this.editor.getVisibility() != VISIBLE) {
			this.editor.bind(this.selectedKey.binding());
		}
		positionEditor();
	}

	/** Puts the card away and leaves the key chosen, so the same switch can bring it back. */
	void hideEditor() {
		if (this.editor.getVisibility() != VISIBLE) {
			return;
		}
		this.editor.unbind();
		syncToolbarState();
	}

	/**
	 * A tap on empty canvas is the other way out of the card, and the one everybody reaches for first. The card and the
	 * toolbar keep their own touches, so what arrives here is genuinely empty space; a press that travels is a drag
	 * across the grid and does nothing.
	 */
	@Override
	public boolean onTouchEvent(final MotionEvent event) {
		if (!this.editing) {
			return super.onTouchEvent(event);
		}
		switch (event.getActionMasked()) {
		case MotionEvent.ACTION_DOWN:
			this.blankDownX = event.getRawX();
			this.blankDownY = event.getRawY();
			return true;
		case MotionEvent.ACTION_UP:
			final float dx = event.getRawX() - this.blankDownX;
			final float dy = event.getRawY() - this.blankDownY;
			if ((dx * dx) + (dy * dy) < (px(10) * px(10))) {
				onBlankTap();
			}
			return true;
		default:
			return true;
		}
	}

	/** First tap puts the card away, a second one lets go of the key entirely. */
	private void onBlankTap() {
		if (this.editor.getVisibility() == VISIBLE) {
			hideEditor();
		}
		else if (this.selectedKey != null) {
			deselectKey();
		}
	}

	/** Redraws the button that wears this binding, after something other than the card changed it. */
	private void syncKeyView(final RtsKeyBinding binding) {
		final RtsKeyView view = viewOf(binding);
		if (view != null) {
			view.invalidate();
		}
	}

	/** Puts the editor away without leaving layout mode, so another key can be picked. */
	void deselectKey() {
		for (final RtsKeyView other : this.keyViews) {
			other.setChosen(false);
		}
		this.selectedKey = null;
		this.toolbar.setSelection(false);
		if (this.editor != null) {
			this.editor.unbind();
			this.toolbar.setPanelOpen(false, false);
		}
	}

	/** A button changed in the editor: it may have a new size, so it has to be placed again. */
	private void applyEditorChange() {
		final RtsKeyBinding key = this.editor.boundKey();
		if (key == null) {
			return;
		}
		for (final RtsKeyView view : this.keyViews) {
			if (view.binding() == key) {
				positionKey(view);
				view.invalidate();
			}
		}
		saveLayout();
	}

	private void deleteKey(final RtsKeyBinding key) {
		activeLayout().remove(key);
		deselectKey();
		syncKeys();
		saveLayout();
	}

	private void duplicateKey(final RtsKeyBinding key) {
		final RtsKeyBinding copy = activeLayout().duplicate(key);
		syncKeys();
		final RtsKeyView view = viewOf(copy);
		if (view != null) {
			selectKey(view);
			this.editor.bind(copy);
		}
		saveLayout();
	}

	private RtsKeyView viewOf(final RtsKeyBinding binding) {
		for (final RtsKeyView view : this.keyViews) {
			if (view.binding() == binding) {
				return view;
			}
		}
		return null;
	}

	/** Keeps the bar's two lit buttons in step with the card, wherever the card changed. */
	private void syncToolbarState() {
		final boolean card = this.editor.getVisibility() == VISIBLE;
		this.toolbar.setPanelOpen(card, card && this.editor.showsIcons());
	}

	private void positionEditor() {
		syncToolbarState();
		if (this.editor.getVisibility() != VISIBLE) {
			return;
		}
		final int width = Math.min(px(300), Math.round(screenWidth() * 0.46f));
		final int cap = Math.max(px(180), Math.round(screenHeight() * 0.84f));
		this.editor.setMaxHeight(cap);
		this.editor.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
				MeasureSpec.makeMeasureSpec(cap, MeasureSpec.AT_MOST));
		final int height = Math.min(cap, Math.max(px(120), this.editor.getMeasuredHeight()));

		// The card goes beside the key it edits, on whichever side has room: the default layer keeps its keys at the
		// edges, so the side facing the middle of the screen is the empty one.
		final RtsKeyView chosen = this.selectedKey;
		final float keyX = (chosen == null) ? (screenWidth() / 2f) : (chosen.binding().x * screenWidth());
		final float keyY = (chosen == null) ? (screenHeight() / 2f) : (chosen.binding().y * screenHeight());
		final float half = (chosen == null) ? 0 : (chosen.sizePx(this.density) / 2f);
		final int gap = px(12);
		final int margin = px(8);
		final int toolbarBottom = px(8) + Math.max(px(40), this.toolbar.getHeight()) + px(6);
		final int top = Math.round(Math.max(toolbarBottom,
				Math.min(screenHeight() - height - margin, keyY - (height / 2f))));

		// Four places are considered: hard against either edge, and just beside the key on either side. The one that
		// covers the fewest other keys wins, which keeps a card from hiding the very buttons being arranged.
		final int[] candidates = { margin, Math.round(screenWidth() - width - margin),
				Math.round(keyX + half + gap), Math.round(keyX - half - gap - width) };
		int bestLeft = margin;
		int bestScore = Integer.MAX_VALUE;
		for (final int candidate : candidates) {
			final int left = Math.round(Math.max(margin,
					Math.min(screenWidth() - width - margin, candidate)));
			final int covered = keysUnder(left, top, width, height);
			final int distance = Math.round(Math.abs(left - (keyX - (width / 2f))) / px(60));
			final int score = (covered * 100) + distance;
			if (score < bestScore) {
				bestScore = score;
				bestLeft = left;
			}
		}

		final LayoutParams params = (LayoutParams) this.editor.getLayoutParams();
		params.width = width;
		params.height = height;
		params.gravity = Gravity.TOP | Gravity.START;
		params.leftMargin = bestLeft;
		params.topMargin = top;
		this.editor.setLayoutParams(params);
	}

	/** How many keys the card would sit on top of, counted by their own boxes rather than their centres. */
	private int keysUnder(final int left, final int top, final int width, final int height) {
		int count = 0;
		for (final RtsKeyView view : this.keyViews) {
			if (view == this.selectedKey) {
				continue;
			}
			final float half = view.sizePx(this.density) / 2f;
			final float cx = view.binding().x * screenWidth();
			final float cy = view.binding().y * screenHeight();
			final boolean overlaps = (cx + half > (left - px(6))) && ((cx - half) < (left + width + px(6)))
					&& ((cy + half) > (top - px(6))) && ((cy - half) < (top + height + px(6)));
			if (overlaps) {
				count++;
			}
		}
		return count;
	}

	private void addKey() {
		final RtsKeyLayout layout = activeLayout();
		final RtsKeyBinding key = new RtsKeyBinding("key-" + System.nanoTime(), "Q", RtsKeyBinding.KEY_PREFIX + "Q",
				0.5f, 0.5f, 46, false);
		layout.add(key);
		syncKeys();
		final RtsKeyView view = viewOf(key);
		if (view != null) {
			selectKey(view);
			this.editor.bind(key);
			positionEditor();
		}
		saveLayout();
	}

	void dragKey(final RtsKeyView view, final float rawX, final float rawY) {
		// The layer fills the window, so a pointer's raw place is its place in the layer; the game runs full screen.
		view.binding().x = rawX / screenWidth();
		view.binding().y = rawY / screenHeight();
		RtsKeyLayout.clamp(view.binding());
		positionKey(view);
	}

	/**
	 * Resizes a key by dragging one of its corners. The key stays centred where it is and grows both ways, which is what
	 * a corner handle promises; the size is kept to whole dp so the same layout looks the same on another screen.
	 */
	void resizeKey(final RtsKeyView view, final float rawX, final float rawY) {
		final float centerX = view.binding().x * screenWidth();
		final float centerY = view.binding().y * screenHeight();
		final float side = 2f * Math.max(Math.abs(rawX - centerX), Math.abs(rawY - centerY));
		// The same range the card's size slider offers, and no bigger than the nearest edge allows: a button that hangs
		// off the screen cannot be tapped, so growing into the edge stops rather than clips.
		final float toEdge = Math.min(Math.min(centerX, screenWidth() - centerX),
				Math.min(centerY, screenHeight() - centerY));
		final int ceiling = (int) Math.min(MAX_SIZE_DP, (toEdge * 2f) / this.density);
		final int wanted = Math.max(MIN_SIZE_DP, Math.min(ceiling, Math.round(side / this.density)));
		if (wanted == Math.round(view.binding().sizeDp)) {
			return;
		}
		view.binding().sizeDp = wanted;
		positionKey(view);
		if (this.editor.boundKey() == view.binding()) {
			this.editor.syncSize();
		}
		positionEditor();
	}

	/** The card's size slider runs from 55% to 220% of a 46dp key, so a corner drag stops where the slider does. */
	private static final int MIN_SIZE_DP = 25;
	private static final int MAX_SIZE_DP = 101;

	private void enterEditMode() {
		this.editing = true;
		this.selectedKey = null;
		closePanel();
		syncBallRing();
		// The ball would sit on the grid and cover keys; the bar carries the way out, so it is hidden here.
		this.ball.setVisibility(GONE);
		this.grid.setVisibility(VISIBLE);
		this.keyLayer.setVisibility(VISIBLE);
		this.toolbar.setVisibility(VISIBLE);
		this.toolbar.setSelection(false);
		this.toolbar.setPlanName(activeLayoutName());
		this.toolbar.setHistory(!this.undoHistory.isEmpty(), !this.redoHistory.isEmpty());
		this.keyViews.forEach(view -> view.setEditing(true));
		positionToolbar();
		refreshLocks();
	}

	private void leaveEditMode() {
		if (!this.editing) {
			return;
		}
		this.editing = false;
		this.toolbar.setVisibility(GONE);
		this.grid.setVisibility(GONE);
		this.ball.setVisibility(VISIBLE);
		syncBallRing();
		this.editor.unbind();
		for (final RtsKeyView view : this.keyViews) {
			view.setEditing(false);
		}
		if (this.selectedKey != null) {
			this.selectedKey.setChosen(false);
			this.selectedKey = null;
		}
		saveLayout();
		updateKeyLayerVisibility();
		positionBall();
	}


	// -------------------------------------------------------------------- ball

	/**
	 * The ball, drawn by hand rather than from a platform theme because it has to read over any part of any map: a
	 * dark disc that holds its own against snow and ash alike, a ring that says what state the overlay is in, and a
	 * mark that says which scheme is running without asking the player to remember a letter.
	 */
	private final class BallView extends View {
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Paint shadow = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final BlurMaskFilter blur;
		private final RectF oval = new RectF();

		BallView(final Context context) {
			super(context);
			setClickable(true);
			// A blurred shadow only comes out of a software canvas.
			setLayerType(LAYER_TYPE_SOFTWARE, null);
			this.blur = new BlurMaskFilter(px(4.5f), BlurMaskFilter.Blur.NORMAL);
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float cx = getWidth() / 2f;
			final float cy = getHeight() / 2f;
			final float radius = (px(BALL_DP) / 2f) - px(1.5f);
			final boolean held = isPressed();
			// Badges go on the side of the ball that faces into the screen, where they are not cut off by the edge.
			final float inward = RtsOverlay.this.ballX < 0.5f ? 1f : -1f;

			this.shadow.setMaskFilter(this.blur);
			this.shadow.setColor(held ? 0x99000000 : 0x5C000000);
			canvas.drawCircle(cx, cy + (radius * 0.12f), radius * 0.95f, this.shadow);
			this.shadow.setMaskFilter(null);

			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(0xF21D2629);
			canvas.drawCircle(cx, cy, radius, this.paint);

			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeCap(Paint.Cap.ROUND);
			// A thin light along the top edge, so the disc reads as raised rather than as a flat dot of colour.
			this.paint.setStrokeWidth(Math.max(1f, px(1)));
			this.paint.setColor(0x3DFFFFFF);
			final float light = radius - px(0.7f);
			this.oval.set(cx - light, cy - light, cx + light, cy + light);
			canvas.drawArc(this.oval, 200, 140, false, this.paint);

			final float stroke = radius * (held ? 0.17f : 0.085f);
			this.paint.setStrokeWidth(stroke);
			this.paint.setColor(RtsOverlay.this.ballRing);
			canvas.drawCircle(cx, cy, radius - (stroke / 2f) - px(0.75f), this.paint);

			// The mark and the bars cross over as the ball tucks. The alpha travels in the colour rather than on the
			// paint, because the icon drawing sets the colour itself and would put the alpha straight back.
			final float tuck = RtsOverlay.this.ballTuck;
			RtsIcons.glyph(canvas, this.paint, markName(), cx, cy, radius * 1.05f, withAlpha(TEXT, 1f - tuck));
			if (tuck > 0f) {
				// Tucked, the mark is mostly off the edge: two short bars stand in its place and say "pull me".
				final float grip = cx + (inward * radius * 0.42f);
				this.paint.setStrokeWidth(Math.max(2f, px(2)));
				this.paint.setColor(withAlpha(TEXT, tuck));
				for (int i = -1; i <= 1; i += 2) {
					final float x = grip + (i * radius * 0.17f);
					canvas.drawLine(x, cy - (radius * 0.42f), x, cy + (radius * 0.42f), this.paint);
				}
			}

			if (RtsOverlay.this.scheme == ControlScheme.RTS) {
				// Which mouse button a tap sends: the mouse is drawn with that button filled in, so the badge says
				// what it means without a colour having to be learned.
				final boolean right = RtsOverlay.this.state.rightButton();
				final float bx = cx + (inward * radius * 0.72f);
				final float by = cy - (radius * 0.72f);
				final float br = radius * 0.28f;
				final int color = right ? WARN : ACCENT;
				this.paint.setStyle(Paint.Style.FILL);
				this.paint.setColor(0xFF10191C);
				canvas.drawCircle(bx, by, br, this.paint);
				this.paint.setStyle(Paint.Style.STROKE);
				this.paint.setStrokeWidth(Math.max(1f, px(1)));
				this.paint.setColor(color);
				canvas.drawCircle(bx, by, br - (this.paint.getStrokeWidth() / 2f), this.paint);
				RtsIcons.draw(canvas, this.paint, right ? "mouseRight" : "mouseLeft", bx, by, br * 1.3f, color);
			}

			final int heldKeys = RtsOverlay.this.latchedKeys.size();
			if (heldKeys > 0) {
				// A key is still held: say so even with the panel closed, so a locked Shift is never a mystery.
				final float height = radius * 0.5f;
				final String count = String.valueOf(heldKeys);
				final float width = (height * 1.3f) + ((heldKeys > 1) ? (count.length() * height * 0.6f) : 0f);
				final float anchor = cx + (inward * radius * 0.98f);
				final float left = (inward > 0) ? (anchor - width) : anchor;
				final float top = cy + (radius * 0.44f);
				this.oval.set(left, top, left + width, top + height);
				this.paint.setStyle(Paint.Style.FILL);
				this.paint.setColor(WARN);
				canvas.drawRoundRect(this.oval, height / 2f, height / 2f, this.paint);
				RtsIcons.glyph(canvas, this.paint, "lock", left + (height * 0.62f), top + (height / 2f), height * 0.62f,
						0xFF10191C);
				if (heldKeys > 1) {
					this.paint.setStyle(Paint.Style.FILL);
					this.paint.setTextAlign(Paint.Align.CENTER);
					this.paint.setTypeface(Typeface.DEFAULT_BOLD);
					this.paint.setTextSize(height * 0.62f);
					this.paint.setColor(0xFF10191C);
					final float textX = left + (height * 1.3f) + ((width - (height * 1.3f)) / 2f);
					canvas.drawText(count, textX, top + (height / 2f) - ((this.paint.descent() + this.paint.ascent()) / 2f),
							this.paint);
					this.paint.setTypeface(Typeface.DEFAULT);
				}
			}
		}

		/** The mark in the middle, which names the scheme running. */
		private String markName() {
			switch (RtsOverlay.this.scheme) {
			case AUTO_LR:
				return "auto";
			case RPG:
			case CUSTOM:
				return "rpg";
			case RTS:
				return "swords";
			case TOUCH:
				return "tap";
			default:
				return "mouse";
			}
		}
	}

	/** Moves the ring to the colour of the state the overlay is in, over a moment rather than between two frames. */
	private void syncBallRing() {
		final int target = (this.panelOpen || this.editing) ? WARN : ACCENT;
		if (target == this.ballRing) {
			return;
		}
		if (this.ballRingAnimator != null) {
			this.ballRingAnimator.cancel();
		}
		final ValueAnimator animator = ValueAnimator.ofArgb(this.ballRing, target);
		animator.setDuration(BALL_MOVE_MS);
		animator.addUpdateListener(animation -> {
			this.ballRing = (int) animation.getAnimatedValue();
			this.ball.invalidate();
		});
		this.ballRingAnimator = animator;
		animator.start();
	}

	private void handleBallTouch(final MotionEvent event) {
		switch (event.getActionMasked()) {
		case MotionEvent.ACTION_DOWN:
			this.ballDownRawX = event.getRawX();
			this.ballDownRawY = event.getRawY();
			this.ballStartX = this.ballX;
			this.ballStartY = this.ballY;
			this.ballMoved = false;
			this.draggingBall = false;
			removeCallbacks(this.collapseRunnable);
			// The ball answers the finger before anything has been decided about the gesture.
			scaleBall(0.92f, 70, new DecelerateInterpolator());
			break;
		case MotionEvent.ACTION_MOVE: {
			final float dx = event.getRawX() - this.ballDownRawX;
			final float dy = event.getRawY() - this.ballDownRawY;
			if (!this.draggingBall && ((Math.abs(dx) + Math.abs(dy)) > px(10))) {
				this.draggingBall = true;
				this.ballMoved = true;
				this.ball.setPressed(true);
				closePanel();
				if (this.collapsed) {
					// A half hidden ball would jump when grabbed; bring it out first and start the drag from there.
					setTucked(false, true);
					this.ballStartX = this.ballX;
					this.ballStartY = this.ballY;
					this.ballDownRawX = event.getRawX();
					this.ballDownRawY = event.getRawY();
				}
				// Carried, the ball stands a little larger than it rests, and its ring thickens with it.
				scaleBall(1.08f, 140, new OvershootInterpolator(1.4f));
				this.ball.invalidate();
			}
			if (this.draggingBall) {
				this.ballX = clamp01(((this.ballStartX * screenWidth()) + dx) / screenWidth());
				this.ballY = clamp01(((this.ballStartY * screenHeight()) + dy) / screenHeight());
				positionBall();
			}
			break;
		}
		case MotionEvent.ACTION_UP:
			this.ball.setPressed(false);
			scaleBall(1f, 180, new OvershootInterpolator(1.2f));
			this.ball.invalidate();
			if (this.draggingBall) {
				snapBall();
			}
			else if (this.collapsed) {
				expand();
			}
			else if (this.panelOpen) {
				closePanel();
			}
			else {
				openPanel();
			}
			this.draggingBall = false;
			break;
		case MotionEvent.ACTION_CANCEL:
			this.draggingBall = false;
			this.ball.setPressed(false);
			scaleBall(1f, 180, new OvershootInterpolator(1.2f));
			this.ball.invalidate();
			break;
		default:
			break;
		}
	}

	private void scaleBall(final float to, final long ms, final Interpolator curve) {
		this.ball.animate().scaleX(to).scaleY(to).setDuration(ms).setInterpolator(curve).start();
	}

	private static float clamp01(final float value) {
		return Math.max(0, Math.min(1, value));
	}

	/** The same colour at another opacity, on a scale from clear to solid. */
	private static int withAlpha(final int color, final float alpha) {
		return (color & 0x00FFFFFF) | (Math.round(Math.max(0f, Math.min(1f, alpha)) * 255) << 24);
	}

	private void snapBall() {
		final float target = this.ballX < 0.5f ? 0.06f : 0.94f;
		final ValueAnimator animator = ValueAnimator.ofFloat(this.ballX, target);
		animator.setDuration(160);
		animator.addUpdateListener(animation -> {
			this.ballX = (float) animation.getAnimatedValue();
			positionBall();
		});
		animator.start();
		this.settings.setBall(target, this.ballY);
		scheduleCollapse();
	}

	private void scheduleCollapse() {
		removeCallbacks(this.collapseRunnable);
		if (!this.panelOpen && !this.editing) {
			postDelayed(this.collapseRunnable, COLLAPSE_DELAY_MS);
		}
	}

	private void collapse() {
		if (this.panelOpen || this.editing || this.draggingBall) {
			return;
		}
		setTucked(true, false);
	}

	private void expand() {
		setTucked(false, false);
	}

	/**
	 * Tucks the ball against the edge or brings it out.
	 *
	 * @param atOnce to land there in this frame, which is what a grab needs: a ball still sliding out from under the
	 *            finger would start the drag from the wrong place
	 */
	private void setTucked(final boolean tucked, final boolean atOnce) {
		this.collapsed = tucked;
		this.settings.setCollapsed(tucked);
		if (this.ballTuckAnimator != null) {
			this.ballTuckAnimator.cancel();
			this.ballTuckAnimator = null;
		}
		final float target = tucked ? 1f : 0f;
		if (atOnce || (target == this.ballTuck)) {
			this.ballTuck = target;
			positionBall();
			return;
		}
		final ValueAnimator animator = ValueAnimator.ofFloat(this.ballTuck, target);
		animator.setDuration(BALL_MOVE_MS);
		animator.addUpdateListener(animation -> {
			this.ballTuck = (float) animation.getAnimatedValue();
			positionBall();
		});
		this.ballTuckAnimator = animator;
		animator.start();
	}

	private void openPanel() {
		if (this.panelOpen || this.editing) {
			return;
		}
		this.panelOpen = true;
		expand();
		this.panelHolder.setVisibility(VISIBLE);
		this.panelHolder.setAlpha(0f);
		openPanelLayout();
		this.panelHolder.animate().alpha(1f).setDuration(PANEL_OPEN_MS)
				.setInterpolator(new DecelerateInterpolator()).start();
		syncBallRing();
		removeCallbacks(this.collapseRunnable);
	}

	private void closePanel() {
		if (!this.panelOpen) {
			return;
		}
		this.panelOpen = false;
		this.panelHolder.setVisibility(GONE);
		syncBallRing();
		scheduleCollapse();
	}

	// ------------------------------------------------------------ touch split

	/**
	 * Decides which pointer belongs to which layer and dispatches each part with a stream of its own. A mouse is left
	 * to the view hierarchy, as it was before.
	 *
	 * @return true when the event was handled here and must not go on to the activity's usual path
	 */
	boolean handleEvent(final MotionEvent event, final GameSink sink) {
		if (event.getToolType(0) != MotionEvent.TOOL_TYPE_FINGER) {
			return false;
		}
		final int action = event.getActionMasked();
		if ((action == MotionEvent.ACTION_DOWN) || (action == MotionEvent.ACTION_POINTER_DOWN)) {
			final int index = event.getActionIndex();
			final int id = event.getPointerId(index);
			if (hitTest(event.getX(index), event.getY(index))) {
				this.overlayPointers.put(id, true);
			}
			else {
				this.overlayPointers.delete(id);
			}
		}
		if (this.overlayPointers.size() == 0) {
			return (sink != null) && sink.dispatch(event);
		}
		final int count = event.getPointerCount();
		final int[] overlay = new int[count];
		final int[] game = new int[count];
		int overlayCount = 0;
		int gameCount = 0;
		for (int i = 0; i < count; i++) {
			if (this.overlayPointers.get(event.getPointerId(i), false)) {
				overlay[overlayCount++] = i;
			}
			else {
				game[gameCount++] = i;
			}
		}
		boolean handled = false;
		if (gameCount == 0) {
			// Pass the original event untouched when all pointers belong to the overlay so ScrollView's
			// VelocityTracker keeps every batched MotionEvent history sample for smooth, fast flings.
			handled = super.dispatchTouchEvent(event);
		}
		else {
			final MotionEvent overlayEvent = subset(event, overlay, overlayCount);
			if (overlayEvent != null) {
				handled = super.dispatchTouchEvent(overlayEvent) || handled;
				overlayEvent.recycle();
			}
			final MotionEvent gameEvent = subset(event, game, gameCount);
			if (gameEvent != null) {
				handled = ((sink != null) && sink.dispatch(gameEvent)) || handled;
				gameEvent.recycle();
			}
		}
		if ((action == MotionEvent.ACTION_UP) || (action == MotionEvent.ACTION_CANCEL)) {
			this.overlayPointers.clear();
		}
		else if (action == MotionEvent.ACTION_POINTER_UP) {
			this.overlayPointers.delete(event.getPointerId(event.getActionIndex()));
		}
		return handled || (overlayCount > 0);
	}

	private boolean hitTest(final float x, final float y) {
		if (this.editing || (this.rpgLayoutEditor != null)) {
			// While the layout is being arranged the game takes no touches at all, so dragging a key never orders a unit.
			return true;
		}
		final float size = px(BALL_DP + (BALL_MARGIN_DP * 2));
		final float ballLeft = ballCenterX() - (size / 2f);
		final float ballTop = (this.ballY * screenHeight()) - (size / 2f);
		if ((x >= (ballLeft - px(6))) && (x <= (ballLeft + size + px(6))) && (y >= (ballTop - px(6)))
				&& (y <= (ballTop + size + px(6)))) {
			return true;
		}
		if (this.toolbar.getVisibility() == VISIBLE) {
			if ((x >= this.toolbar.getLeft()) && (x <= this.toolbar.getRight()) && (y >= this.toolbar.getTop())
					&& (y <= this.toolbar.getBottom())) {
				return true;
			}
		}
		if (this.panelOpen) {
			final View holder = this.panelHolder;
			if ((x >= holder.getLeft()) && (x <= (holder.getLeft() + holder.getWidth()))
					&& (y >= holder.getTop()) && (y <= (holder.getTop() + holder.getHeight()))) {
				return true;
			}
		}
		if (this.editor.getVisibility() == VISIBLE) {
			if ((x >= this.editor.getLeft()) && (x <= this.editor.getRight()) && (y >= this.editor.getTop())
					&& (y <= this.editor.getBottom())) {
				return true;
			}
		}
		if (this.keyLayer.getVisibility() == VISIBLE) {
			for (final RtsKeyView view : this.keyViews) {
				final float half = (view.sizePx(this.density) / 2f) + px(4);
				final float cx = view.binding().x * screenWidth();
				final float cy = view.binding().y * screenHeight();
				if ((x >= (cx - half)) && (x <= (cx + half)) && (y >= (cy - half)) && (y <= (cy + half))) {
					return true;
				}
			}
		}
		return false;
	}

	/** Builds an event holding only the given pointer indices, with the action turned into the right kind. */
	private static MotionEvent subset(final MotionEvent event, final int[] indices, final int count) {
		if (count == 0) {
			return null;
		}
		final int action = event.getActionMasked();
		final int actionIndex = event.getActionIndex();
		int newAction;
		int newIndex = -1;
		for (int i = 0; i < count; i++) {
			if (indices[i] == actionIndex) {
				newIndex = i;
			}
		}
		switch (action) {
		case MotionEvent.ACTION_DOWN:
			newAction = MotionEvent.ACTION_DOWN;
			break;
		case MotionEvent.ACTION_UP:
			newAction = MotionEvent.ACTION_UP;
			break;
		case MotionEvent.ACTION_MOVE:
			newAction = MotionEvent.ACTION_MOVE;
			break;
		case MotionEvent.ACTION_CANCEL:
			newAction = MotionEvent.ACTION_CANCEL;
			break;
		case MotionEvent.ACTION_POINTER_DOWN:
		case MotionEvent.ACTION_POINTER_UP:
			if (newIndex >= 0) {
				newAction = action;
			}
			else {
				// The pointer that changed is not in this part: the rest merely moved.
				newAction = MotionEvent.ACTION_MOVE;
				newIndex = 0;
			}
			break;
		default:
			return null;
		}
		if (count == 1) {
			// A stream of one pointer starts and ends with DOWN and UP; a view would wait forever for them otherwise.
			if (newAction == MotionEvent.ACTION_POINTER_DOWN) {
				newAction = MotionEvent.ACTION_DOWN;
			}
			else if (newAction == MotionEvent.ACTION_POINTER_UP) {
				newAction = MotionEvent.ACTION_UP;
			}
			newIndex = -1;
		}
		if ((newAction == MotionEvent.ACTION_POINTER_DOWN) || (newAction == MotionEvent.ACTION_POINTER_UP)) {
			newAction |= newIndex << MotionEvent.ACTION_POINTER_INDEX_SHIFT;
		}
		final MotionEvent.PointerProperties[] properties = new MotionEvent.PointerProperties[count];
		final MotionEvent.PointerCoords[] coords = new MotionEvent.PointerCoords[count];
		for (int i = 0; i < count; i++) {
			final int source = indices[i];
			properties[i] = new MotionEvent.PointerProperties();
			event.getPointerProperties(source, properties[i]);
			coords[i] = new MotionEvent.PointerCoords();
			event.getPointerCoords(source, coords[i]);
		}
		return MotionEvent.obtain(event.getDownTime(), event.getEventTime(), newAction, count, properties, coords,
				event.getMetaState(), event.getButtonState(), event.getXPrecision(), event.getYPrecision(),
				event.getDeviceId(), event.getEdgeFlags(), event.getSource(), event.getFlags());
	}

	// ------------------------------------------------------------------- panel

	private void buildPanel() {
		this.lockBox = null;
		this.lockNames = null;
		this.mouseBar = null;
		this.panel.removeAllViews();

		buildUnifiedTabbedPanel();
		refreshMouseRow();
		refreshLocks();
		updatePanelFades();
	}

	/** The keys that stay down, with one button to let all of them go: a lock must never be hard to undo. */
	private LinearLayout buildLockBox() {
		final LinearLayout box = new LinearLayout(getContext());
		box.setOrientation(LinearLayout.HORIZONTAL);
		box.setGravity(Gravity.CENTER_VERTICAL);
		box.setBackground(rounded(0x1AFF9E5E, 0x47FF9E5E, 12, 1));
		box.setPadding(px(10), px(8), px(10), px(8));
		box.addView(new IconView(getContext(), "lock", WARN, false, 14),
				new LinearLayout.LayoutParams(px(14), px(14)));
		this.lockNames = textView("", WARN, 12);
		this.lockNames.setSingleLine(true);
		this.lockNames.setEllipsize(TextUtils.TruncateAt.END);
		final LinearLayout.LayoutParams names = new LinearLayout.LayoutParams(0,
				ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
		names.leftMargin = px(7);
		box.addView(this.lockNames, names);
		final TextView release = chip("全部解锁", false);
		release.setOnClickListener(v -> releaseAll());
		box.addView(release);
		box.setVisibility(this.latchedKeys.isEmpty() ? GONE : VISIBLE);
		return box;
	}

	private View mouseRow() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setMinimumHeight(px(ROW_DP));
		row.addView(textView("下一次世界单击", TEXT, 13),
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		this.mouseBar = new SegmentedBar(getContext(), new String[] { "左键", "右键" },
				new String[] { "mouseLeft", "mouseRight" }, true, false, index -> {
					if ((index == 1) != this.state.rightButton()) {
						this.state.toggleRightButton();
						refreshKeyLabels();
						refreshMouseRow();
					}
				});
		this.mouseBar.setSelected(this.state.rightButton() ? 1 : 0, false);
		row.addView(this.mouseBar, new LinearLayout.LayoutParams(px(124), px(34)));
		return row;
	}

	private void refreshMouseRow() {
		if (this.mouseBar != null) {
			this.mouseBar.setSelected(this.state.rightButton() ? 1 : 0, true);
		}
	}

	private void buildUnifiedTabbedPanel() {
		final com.etheller.warsmash.viewer5.handlers.w3x.ui.GameOptions options =
				com.etheller.warsmash.viewer5.handlers.w3x.ui.GameOptions.get();
		final String[] tabNames = { "方案", "镜头", "专属", "显示" };
		final LinearLayout tabBar = new LinearLayout(getContext());
		tabBar.setOrientation(LinearLayout.HORIZONTAL);
		tabBar.setPadding(px(3), px(3), px(3), px(3));
		tabBar.setBackground(rounded(0x3D000000, 0x38F5C86A, 12, 1));
		for (int i = 0; i < tabNames.length; i++) {
			final int idx = i;
			final boolean active = (this.rpgPanelTab == idx);
			final TextView tab = chip(tabNames[i], active);
			tab.setGravity(Gravity.CENTER);
			tab.setOnClickListener(v -> {
				if (this.rpgPanelTab != idx) {
					this.rpgPanelTab = idx;
					buildPanel();
					openPanelLayout();
				}
			});
			final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
			if (i > 0) {
				lp.leftMargin = px(4);
			}
			tabBar.addView(tab, lp);
		}
		this.panel.addView(tabBar);

		if (this.rpgPanelTab == 0) {
			addGroup(group("操控方案", "list", false, schemeCardGrid()), false);
			final LinearLayout summary = new LinearLayout(getContext());
			summary.setOrientation(LinearLayout.HORIZONTAL);
			summary.addView(rpgStatTile("当前视距", String.format(Locale.ROOT, "%.2f×", this.state.viewZoom())),
					new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
			final LinearLayout.LayoutParams midLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
			midLp.leftMargin = px(6);
			midLp.rightMargin = px(6);
			summary.addView(rpgStatTile("滑屏速度", String.format(Locale.ROOT, "%.2f×", this.state.panSpeed())), midLp);
			summary.addView(rpgStatTile("当前模式", schemeShortName(this.scheme)),
					new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

			if (this.scheme.isRpgLike()) {
				this.lockBox = buildLockBox();
				addGroup(group(this.scheme == ControlScheme.CUSTOM ? "LOL 快捷控制台" : "RPG 快捷控制台", "rpg", false,
						summary,
						this.lockBox,
						primaryButton(this.scheme == ControlScheme.CUSTOM ? "✎ 编辑LOL 八键布局" : "✎ 编辑 RPG 布局（含键盘钮与视距预设）", v -> enterRpgLayoutEditor()),
						(this.scheme == ControlScheme.CUSTOM ? customSkillKeyRows() : note("RPG 原有控制与键位保持不变。")),
						primaryButton(this.scheme == ControlScheme.CUSTOM ? "✎ 编辑自定义按键层" : "✎ 编辑自定义按键层（RPG 独立）", v -> enterEditMode()),
						(this.scheme == ControlScheme.CUSTOM ? note("原生 RPG 的技能栏、快捷施法和镜头参数不会被自定义方案的键位或布局编辑覆盖。")
							: toggleRow("技能与物品快捷施法", this.state.rpgQuickCast(), value -> {
								this.state.setRpgQuickCast(value);
								scheduleSave();
							})),
						(this.scheme == ControlScheme.CUSTOM ? note("八个技能位始终常驻，不使用翻页键。")
							: toggleRow("隐藏技能栏", this.state.rpgSkillsHidden(), value -> {
								this.state.setRpgSkillsHidden(value);
								scheduleSave();
							})),
						toggleRow("显示锁定目标血条",
								currentRpgLayout().module(com.etheller.warsmash.input.touch.RpgHudLayout.MOD_TARGET_LOCK).visible,
								value -> {
									final com.etheller.warsmash.input.touch.RpgHudLayout curLayout = currentRpgLayout();
									final com.etheller.warsmash.input.touch.RpgHudLayout.ModuleConfig curMod =
											curLayout.module(com.etheller.warsmash.input.touch.RpgHudLayout.MOD_TARGET_LOCK);
									setCurrentRpgLayout(curLayout.withModule(
											com.etheller.warsmash.input.touch.RpgHudLayout.MOD_TARGET_LOCK,
											new com.etheller.warsmash.input.touch.RpgHudLayout.ModuleConfig(
													curMod.dx, curMod.dy, curMod.scale, curMod.alpha, value,
													curMod.widthScale, curMod.heightScale)));
									scheduleSave();
								}),
						(this.scheme == ControlScheme.CUSTOM ? note("使用 RPG 的普攻、锁敌、自动攻击、拾取与双背包；这些按钮和数据读取沿用现有引擎实现。")
							: toggleRow("隐藏多面板（记分板）", this.state.rpgMultiboardHidden(), value -> {
								this.state.setRpgMultiboardHidden(value);
								scheduleSave();
							}))), false);
			}
			else if (this.scheme == ControlScheme.RTS) {
				this.lockBox = buildLockBox();
				addGroup(group("RTS 快捷控制台", "swords", false,
						summary,
						mouseRow(),
						this.lockBox,
						primaryButton("✎ 编辑自定义按键层（RTS 独立）", v -> enterEditMode())), false);
			}
			else if (this.scheme == ControlScheme.AUTO_LR) {
				this.lockBox = buildLockBox();
				addGroup(group("智能自动左右键速览", "auto", false,
						summary,
						this.lockBox,
						primaryButton("✎ 编辑自定义按键层（自动独立）", v -> enterEditMode()),
						note("空地/敌方/资源自动右键；己方与商店自动左键；短停顿后拖动拉框选；小地图长按跨屏行军；双指轻触取消。")), false);
			}
			else {
				addGroup(group(schemeShortName(this.scheme) + "模式", "mouse", false,
						summary,
						note("当前为" + schemeShortName(this.scheme) + "模式，通用镜头缩放与画质设置位于相邻页签。")), false);
			}
		}
		else if (this.rpgPanelTab == 1) {
			if (this.scheme.isRpgLike()) {
				addGroup(group("镜头与轮盘调节（滑块合并）", "settings", false,
						compactSliderRow("视野缩放", RtsOverlayState.MIN_VIEW_ZOOM, RtsOverlayState.MAX_VIEW_ZOOM,
								this.state.viewZoom(), 1f, "%.2f×", value -> {
									this.state.setViewZoom(value);
									scheduleSave();
								}),
						compactSliderRow("滑屏速度", RtsOverlayState.MIN_PAN_SPEED, RtsOverlayState.MAX_PAN_SPEED,
								this.state.panSpeed(), 1f, "%.2f×", value -> {
									this.state.setPanSpeed(value);
									scheduleSave();
								}),
						compactSliderRow("轮盘底座大小", RtsOverlayState.MIN_RPG_JOYSTICK_SCALE, RtsOverlayState.MAX_RPG_JOYSTICK_SCALE,
								this.state.rpgJoystickScale(), RtsOverlayState.DEFAULT_RPG_JOYSTICK_SCALE, "%.2f", value -> {
									this.state.setRpgJoystickScale(value);
									scheduleSave();
								}),
						compactSliderRow("轮盘死区", RtsOverlayState.MIN_RPG_JOYSTICK_DEADZONE, RtsOverlayState.MAX_RPG_JOYSTICK_DEADZONE,
								this.state.rpgJoystickDeadzone(), RtsOverlayState.DEFAULT_RPG_JOYSTICK_DEADZONE, "%.2f",
								value -> {
									this.state.setRpgJoystickDeadzone(value);
									scheduleSave();
								}),
						compactSliderRow("静止跟随保持", RtsOverlayState.MIN_RPG_FOLLOW_HOLD_SEC, RtsOverlayState.MAX_RPG_FOLLOW_HOLD_SEC,
								this.state.rpgFollowHoldSec(), RtsOverlayState.DEFAULT_RPG_FOLLOW_HOLD_SEC, "%.1f 秒", value -> {
									this.state.setRpgFollowHoldSec(value);
									scheduleSave();
								}),
						twoColRow(
								compactToggleTile("开局锁定跟随", this.state.rpgDefaultCameraLocked(), value -> {
									this.state.setRpgDefaultCameraLocked(value);
									scheduleSave();
								}),
								compactToggleTile("反转镜头拖动", options.isInvertScreenDrag(), value ->
										this.router.postCommand(() -> {
											options.setInvertScreenDrag(value);
											options.save();
										})))), false);
			}
			else {
				addGroup(group("视野与滑屏调节（全模式通用）", "settings", false,
						compactSliderRow("视野缩放", RtsOverlayState.MIN_VIEW_ZOOM, RtsOverlayState.MAX_VIEW_ZOOM,
								this.state.viewZoom(), 1f, "%.2f×", value -> {
									this.state.setViewZoom(value);
									scheduleSave();
								}),
						compactSliderRow("滑屏速度", RtsOverlayState.MIN_PAN_SPEED, RtsOverlayState.MAX_PAN_SPEED,
								this.state.panSpeed(), 1f, "%.2f×", value -> {
									this.state.setPanSpeed(value);
									scheduleSave();
								}),
						this.scheme.usesMobileControls() ? null
								: compactSliderRow("框选长按", RtsOverlayState.MIN_BOX_HOLD_MS, RtsOverlayState.MAX_BOX_HOLD_MS,
										this.state.boxHoldMs(), 260f, "%d ms", value -> {
											this.state.setBoxHoldMs(Math.round(value));
											scheduleSave();
										}),
						note("视野缩放 0.35×~5.00×；滑屏速度 0.20×~4.00×")), false);
			}
		}
		else if (this.rpgPanelTab == 2) {
			if (this.scheme == ControlScheme.RPG) {
				final String[] priorities = { "距离最近", "残血比例", "血量最低" };
				addGroup(group("战斗与索敌", "rpg", false,
						compactSegmentChoicesRow("攻击优先级", priorities, options.getTargetPriority(), choice ->
								this.router.postCommand(() -> {
									options.setTargetPriority(choice);
									options.save();
								})),
						twoColRow(
								compactToggleTile("精准攻击", this.state.rpgPreciseAttack(), value -> {
									this.state.setRpgPreciseAttack(value);
									scheduleSave();
								}),
								compactToggleTile("自动普攻", this.state.rpgAutoAttack(), value -> {
									this.state.setRpgAutoAttack(value);
									scheduleSave();
								})),
						twoColRow(
								compactToggleTile("自动追击", this.state.rpgAutoChase(), value -> {
									this.state.setRpgAutoChase(value);
									scheduleSave();
								}),
								compactToggleTile("快捷施法", this.state.rpgQuickCast(), value -> {
									this.state.setRpgQuickCast(value);
									scheduleSave();
								})),
						twoColRow(
								compactToggleTile("范围指示圈", this.state.rpgRangeIndicators(), value -> {
									this.state.setRpgRangeIndicators(value);
									scheduleSave();
								}),
								compactToggleTile("按键震动", options.isMobileHaptics(), value ->
										this.router.postCommand(() -> {
											options.setMobileHaptics(value);
											options.save();
										})))), false);

				addGroup(group("RPG 专属信息与布局", "image", false,
						twoColRow(
								compactToggleTile("小地图敌人", this.state.rpgMinimapEnemies(), value -> {
									this.state.setRpgMinimapEnemies(value);
									scheduleSave();
									this.router.postCommand(() -> {
										options.setMinimapCreeps(value);
										options.save();
									});
								}),
								compactToggleTile("隐藏多面板", this.state.rpgMultiboardHidden(), value -> {
									this.state.setRpgMultiboardHidden(value);
									scheduleSave();
								})),
						twoColRow(
								compactToggleTile("隐藏技能栏", this.state.rpgSkillsHidden(), value -> {
									this.state.setRpgSkillsHidden(value);
									scheduleSave();
								}),
								compactActionTile("✎ 编辑布局与键位", v -> enterRpgLayoutEditor())),
						note("血条与伤害飘字设置已移至「显示」页签（三模式独立）。")), false);
				addCustomKeyGroups(false);
			}
			else if (this.scheme == ControlScheme.CUSTOM) {
				addGroup(group("LOL 战斗与索敌", "rpg", false,
						primaryButton("✎ 调整 LOL 八键布局", v -> enterRpgLayoutEditor()),
						note("固定读取命令面板第二排 G C F D、第三排 Q W E R；同格多段技能和形态变化不换位置。八键常驻，无额外翻页；六格背包按真实物品槽显示。")), false);
				addCustomKeyGroups(false);
			}
			else if (this.scheme == ControlScheme.AUTO_LR) {
				addCustomKeyGroups(false);
				addNativeSimplifyGroup();
				addGroup(group("智能自动左右键规则", "auto", true,
						note("单指轻点自动识别左右键：空地纯右键移动/设集结点，敌方/资源/物品/可交互目标右键下令，己方单位与商店左键选中。\n"
								+ "单指滑动移屏；原地短停顿后拖动拉框选，停顿直接松手触发强制左键查看。\n"
								+ "小地图短按切视角、长按跨屏右键行军；双指轻触取消指令或兜底右键。")), false);
			}
			else if (this.scheme == ControlScheme.RTS) {
				addCustomKeyGroups(true);
				addNativeSimplifyGroup();
			}
			else {
				addGroup(group(schemeShortName(this.scheme) + "辅助选项", "keyboard", false,
						toggleRow("显示辅助按键层", this.state.keyLayerVisible(this.scheme), value -> {
							this.state.setKeyLayerVisible(this.scheme, value);
							updateKeyLayerVisibility();
							scheduleSave();
						}),
						toggleRow("隐藏原生编队条", !this.state.groupBarVisible(this.scheme), hidden -> {
							this.state.setGroupBarVisible(this.scheme, !hidden);
							this.listener.onStateChanged();
							scheduleSave();
						}),
						toggleRow("隐藏原生 Shift 键", !this.state.shiftVisible(this.scheme), hidden -> {
							this.state.setShiftVisible(this.scheme, !hidden);
							this.listener.onStateChanged();
							scheduleSave();
						})), false);
			}
		}
		else {
			if (supportsEnhancedOverlay()) {
				final ControlScheme current = this.scheme;
				addGroup(group("血条板块（" + schemeShortName(current) + " 独立）", "image", false,
						toggleRow("全部单位血条", this.state.healthBars(current), value -> {
							this.state.setHealthBars(current, value);
							scheduleSave();
						}),
						toggleRow("伤害飘字", this.state.damageFloatText(current), value -> {
							this.state.setDamageFloatText(current, value);
							scheduleSave();
						}),
						primaryButton("血条颜色设置 · 实时预览", v -> showRpgHealthBarColors())), false);
			}
			addGroup(group("画面与震动（全模式通用）", "image", false,
					choicesRow("画面比例", RtsOverlayState.ASPECT_NAMES,
							this.state.aspect(), choice -> {
								this.state.setAspect(choice);
								scheduleSave();
							}),
					choicesRow("悬浮球震动", new String[] { "关", "轻", "中", "强" },
							this.state.hapticLevel(), choice -> {
								this.state.setHapticLevel(choice);
								this.haptics.tap(choice);
								scheduleSave();
							}),
					primaryButton("↺ 恢复默认视野与滑屏手感", v -> resetTuning())), false);
		}
	}

	private void addCustomKeyGroups(final boolean includeMouseRow) {
		final ControlScheme current = this.scheme;
		this.lockBox = buildLockBox();
		addGroup(group(schemeShortName(current) + " 自定义按键层（独立）", "keyboard", false,
				includeMouseRow ? mouseRow() : null,
				this.lockBox,
				toggleRow("显示按键层", this.state.keyLayerVisible(current), value -> {
					this.state.setKeyLayerVisible(current, value);
					updateKeyLayerVisibility();
					scheduleSave();
				}),
				layoutRow(),
				primaryButton("✎ 编辑按键布局", v -> enterEditMode())), false);
		addGroup(group("方案导入导出（" + schemeShortName(current) + " 独立）", "up", true, exportRow(),
				note("导出的文件在 Download/Warsmash/rts，也会复制到剪贴板")), false);
	}

	private void addNativeSimplifyGroup() {
		final ControlScheme current = this.scheme;
		addGroup(group("原生界面精简（" + schemeShortName(current) + " 独立）", "shield", false,
				toggleRow("隐藏原生编队条", !this.state.groupBarVisible(current), hidden -> {
					this.state.setGroupBarVisible(current, !hidden);
					this.listener.onStateChanged();
					scheduleSave();
				}),
				toggleRow("隐藏原生 Shift 键", !this.state.shiftVisible(current), hidden -> {
					this.state.setShiftVisible(current, !hidden);
					this.listener.onStateChanged();
					scheduleSave();
				})), false);
	}

	private View schemeCardGrid() {
		final ControlScheme[] all = ControlScheme.values();
		final String[] subs = { "外接设备", "原生触控", "拉屏框选", "摇杆+双背包", "智能左右键", "QWER + GCFD" };
		final LinearLayout grid = new LinearLayout(getContext());
		grid.setOrientation(LinearLayout.VERTICAL);
		for (int rowIdx = 0; rowIdx * 3 < all.length; rowIdx++) {
			final LinearLayout row = new LinearLayout(getContext());
			row.setOrientation(LinearLayout.HORIZONTAL);
			if (rowIdx > 0) {
				final LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
						ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
				rlp.topMargin = px(6);
				grid.addView(row, rlp);
			}
			else {
				grid.addView(row);
			}
			for (int col = 0; col < 3; col++) {
				final int i = (rowIdx * 3) + col;
				if (i >= all.length) {
					break;
				}
				final ControlScheme sc = all[i];
				final boolean active = (sc == this.scheme);
				final LinearLayout card = new LinearLayout(getContext());
				card.setOrientation(LinearLayout.VERTICAL);
				card.setPadding(px(8), px(7), px(8), px(7));
				card.setBackground(rounded(active ? 0x3DF5B841 : 0x26000000, active ? 0xCCF5C86A : 0x2EFFFFFF, 10, 1));
				final String name = sc == ControlScheme.AUTO_LR ? "智能自动" : schemeShortName(sc);
				final TextView title = textView(name + (active ? " ✓" : ""), active ? 0xFFFDE68A : TEXT, 12);
				title.setSingleLine(true);
				final TextView sub = textView(subs[i], active ? 0xFFE6D4A8 : 0xFF8EA4AA, 9);
				sub.setSingleLine(true);
				sub.setEllipsize(TextUtils.TruncateAt.END);
				card.addView(title);
				card.addView(sub);
				card.setOnClickListener(v -> chooseScheme(sc));
				final LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
				if (col > 0) {
					clp.leftMargin = px(5);
				}
				row.addView(card, clp);
			}
		}
		return grid;
	}

	private static String schemeShortName(final ControlScheme sc) {
		if (sc == null) {
			return "";
		}
		switch (sc) {
		case MOUSE_KEYBOARD:
			return "键鼠";
		case TOUCH:
			return "触控";
		case RTS:
			return "RTS";
		case RPG:
			return "RPG";
		case CUSTOM:
			return "LOL";
		case AUTO_LR:
			return "自动";
		default:
			return sc.name();
		}
	}

	private View rpgStatTile(final String title, final String value) {
		final LinearLayout tile = new LinearLayout(getContext());
		tile.setOrientation(LinearLayout.VERTICAL);
		tile.setGravity(Gravity.CENTER);
		tile.setPadding(px(6), px(6), px(6), px(6));
		tile.setBackground(rounded(0x28000000, 0x33FFFFFF, 10, 1));
		tile.addView(textView(title, 0xFF9FB4BA, 10));
		tile.addView(textView(value, 0xFFF5D07A, 13));
		return tile;
	}

	private View rpgQuickFloatRow(final float[] stops, final float current,
			final java.util.function.Consumer<Float> onPick) {
		final int cols = (stops.length > 4) ? 3 : stops.length;
		final LinearLayout grid = new LinearLayout(getContext());
		grid.setOrientation(LinearLayout.VERTICAL);
		grid.setPadding(0, px(2), 0, px(4));
		LinearLayout row = null;
		for (int i = 0; i < stops.length; i++) {
			final int col = i % cols;
			if (col == 0) {
				row = new LinearLayout(getContext());
				row.setOrientation(LinearLayout.HORIZONTAL);
				final LinearLayout.LayoutParams rlp = new LinearLayout.LayoutParams(
						ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
				if (i > 0) {
					rlp.topMargin = px(5);
				}
				grid.addView(row, rlp);
			}
			final float v = stops[i];
			final boolean active = Math.abs(current - v) < 0.06f;
			final String text = (Math.abs((v * 10f) - Math.round(v * 10f)) < 0.01f)
					? String.format(Locale.ROOT, "%.1f×", v) : String.format(Locale.ROOT, "%.2f×", v);
			final TextView c = chip(text, active);
			c.setSingleLine(true);
			c.setTextSize(11);
			c.setPadding(px(4), px(5), px(4), px(5));
			c.setGravity(Gravity.CENTER);
			c.setOnClickListener(btn -> onPick.accept(v));
			final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
			if (col > 0) {
				lp.leftMargin = px(5);
			}
			row.addView(c, lp);
		}
		return grid;
	}


	private com.etheller.warsmash.input.touch.RpgHudLayout currentRpgLayout() {
		return this.scheme == ControlScheme.CUSTOM ? this.state.customRpgLayout() : this.state.rpgLayout();
	}

	private void setCurrentRpgLayout(final com.etheller.warsmash.input.touch.RpgHudLayout layout) {
		if (this.scheme == ControlScheme.CUSTOM) this.state.setCustomRpgLayout(layout);
		else this.state.setRpgLayout(layout);
	}

	private View customSkillKeyRows() {
		final LinearLayout rows = new LinearLayout(getContext());
		rows.setOrientation(LinearLayout.VERTICAL);
		rows.addView(note("LOL 固定格映射：第一排保持原样；第二排 G / C / F / D；第三排 Q / W / E / R。"));
		rows.addView(note("按键跟随固定格子的当前命令，同格的二段、三段技能和形态变化自动更新图标。地图原热键不改变这八个位置。"));
		return rows;
	}

	private void enterRpgLayoutEditor() {
		if (this.rpgLayoutEditor != null) {
			return;
		}
		closePanel();
		this.ball.setVisibility(GONE);
		this.rpgLayoutEditor = new RpgLayoutEditorView(getContext(), currentRpgLayout(), this.scheme == ControlScheme.CUSTOM,
				new RpgLayoutEditorView.Callback() {
					@Override
					public void onLayoutChanged(final com.etheller.warsmash.input.touch.RpgHudLayout layout) {
						RtsOverlay.this.setCurrentRpgLayout(layout);
						scheduleSave();
					}

					@Override
					public void onEditorClosed(final com.etheller.warsmash.input.touch.RpgHudLayout layout) {
						RtsOverlay.this.setCurrentRpgLayout(layout);
						scheduleSave();
						closeRpgLayoutEditor();
						hint(RtsOverlay.this.scheme == ControlScheme.CUSTOM ? "LOL 布局已保存" : "RPG 布局与指令已保存");
					}
				});
		addView(this.rpgLayoutEditor, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
	}

	private void closeRpgLayoutEditor() {
		if (this.rpgLayoutEditor != null) {
			removeView(this.rpgLayoutEditor);
			this.rpgLayoutEditor = null;
			this.ball.setVisibility(VISIBLE);
			scheduleCollapse();
		}
	}

	private void chooseScheme(final ControlScheme target) {
		if (target == this.scheme) {
			return;
		}
		releaseAll();
		this.scheme = target;
		this.settings.setScheme(target);
		this.listener.onSchemeChanged(target);
		applyScheme(target);
		closePanel();
		final String name = target == ControlScheme.AUTO_LR ? "智能自动模式"
				: target == ControlScheme.CUSTOM ? "LOL 八键模式"
				: target == ControlScheme.RPG ? "RPG 模式"
				: target == ControlScheme.RTS ? "RTS 模式"
				: target == ControlScheme.TOUCH ? "原生触控" : "原生键鼠";
		hint("已切换 " + name);
	}

	private void resetTuning() {
		this.state.setPanSpeed(1f);
		this.state.setBoxHoldMs(260);
		this.state.setViewZoom(1f);
		scheduleSave();
		buildPanel();
		openPanelLayout();
	}

	private View layoutRow() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setMinimumHeight(px(ROW_DP));
		row.addView(new IconView(getContext(), "keyboard", TEXT_DIM, false, 15),
				new LinearLayout.LayoutParams(px(15), px(15)));
		final TextView name = textView("当前布局", TEXT, 13);
		name.setPadding(px(7), 0, 0, 0);
		row.addView(name, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		row.addView(textView(activeLayoutName(), ACCENT, 13));
		final LinearLayout.LayoutParams chevron = new LinearLayout.LayoutParams(px(13), px(13));
		chevron.leftMargin = px(3);
		row.addView(new IconView(getContext(), "right", TEXT_DIM, true, 13), chevron);
		row.setOnClickListener(v -> showLayoutDialog());
		return row;
	}

	private LinearLayout.LayoutParams weight(final float value) {
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0,
				ViewGroup.LayoutParams.WRAP_CONTENT, value);
		params.rightMargin = px(3);
		return params;
	}

	/**
	 * A label and every choice it offers, laid out so that all of them are in view at once: a row that scrolls
	 * sideways hides the choices at the far end, and a player cannot pick what they cannot see. Tapping one restyles
	 * that row alone rather than rebuilding the panel, so the scroll position and the animation survive the answer.
	 */
	private LinearLayout choicesRow(final String label, final String[] names, final int selected,
			final IntSink sink) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.VERTICAL);
		row.setPadding(0, px(7), 0, px(3));
		row.addView(textView(label, TEXT, 13));
		final FlowLayout flow = new FlowLayout(getContext());
		for (int i = 0; i < names.length; i++) {
			final int choice = i;
			final TextView chip = new TextView(getContext());
			chip.setText(names[i]);
			chip.setTextSize(12);
			chip.setPadding(px(10), px(6), px(10), px(6));
			styleChoiceChip(chip, i == selected);
			chip.setOnClickListener(v -> {
				for (int j = 0; j < flow.getChildCount(); j++) {
					styleChoiceChip((TextView) flow.getChildAt(j), j == choice);
				}
				sink.accept(choice);
			});
			flow.addView(chip);
		}
		row.addView(flow);
		return row;
	}

	private interface IntSink {
		void accept(int choice);
	}

	private void rebuildPanel() {
		buildPanel();
		if (this.panelOpen) {
			openPanelLayout();
		}
	}

	// ----------------------------------------------------------- transfer

	/** Writes the layout in force, or every layout, to Download/Warsmash/rts and offers to send it. */
	private void exportLayouts(final boolean all) {
		final String json = activeBook().toJson(all);
		final String name = all ? "全部方案" : activeLayoutName();
		final String fileName = RtsLayoutTransfer.fileName(name, all ? "all" : "one");
		try {
			final RtsLayoutTransfer.Export export = RtsLayoutTransfer.write(getContext(), json, fileName);
			RtsLayoutTransfer.copyToClipboard(getContext(), json);
			RtsLayoutTransfer.share(getContext(), export);
			hint("已导出 " + export.location);
		}
		catch (final java.io.IOException e) {
			hint("导出失败：" + e.getMessage());
		}
	}

	/** Asks where the file is: the picker, the clipboard, or nothing. */
	private void showImportDialog() {
		RtsDialog.create(getContext()).title("导入按键方案").message("方案会作为新的一套加入，不会覆盖已有的。")
				.action("从文件选择", true, this::pickImportFile)
				.action("从剪贴板粘贴", false,
						() -> importText(RtsLayoutTransfer.fromClipboard(getContext()), "剪贴板"))
				.action("取消", false, null)
				.show();
	}

	private void pickImportFile() {
		final Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
		pick.addCategory(Intent.CATEGORY_OPENABLE);
		pick.setType("*/*");
		pick.putExtra(Intent.EXTRA_MIME_TYPES, RtsLayoutTransfer.MIME_FILTER);
		if (!(getContext() instanceof Activity)) {
			hint("这个界面不能打开文件选择器");
			return;
		}
		try {
			((Activity) getContext()).startActivityForResult(pick, RtsOverlay.REQUEST_IMPORT_FILE);
		}
		catch (final RuntimeException e) {
			hint("没有可用的文件选择器");
		}
	}

	/** Adds every layout in the text, keeping the ones already here. */
	void importText(final String text, final String source) {
		if ((text == null) || text.trim().isEmpty()) {
			hint("没有可导入的内容（" + source + "）");
			return;
		}
		final int added = activeBook().importText(text);
		if (added <= 0) {
			hint("这段内容里没有可用的方案（" + source + "）");
			return;
		}
		this.settings.saveBook(this.scheme, activeBook());
		syncKeys();
		refreshPlanChip();
		rebuildPanel();
		hint("已导入 " + added + " 个方案（" + source + "）");
	}

	/** Called when the player returns from the file picker or the gallery. */
	void onActivityResultFromHost(final int requestCode, final Intent data) {
		if (requestCode == REQUEST_IMPORT_FILE) {
			final Uri uri = (data == null) ? null : data.getData();
			if (uri == null) {
				return;
			}
			try {
				importText(RtsLayoutTransfer.read(getContext(), uri), "文件");
			}
			catch (final java.io.IOException e) {
				hint("读取失败：" + e.getMessage());
			}
			return;
		}
		if (requestCode == REQUEST_PICK_IMAGE) {
			importImages(imagesOf(data));
		}
	}

	/** Every picture the gallery answered with, whether one was picked or several. */
	private static java.util.List<Uri> imagesOf(final Intent data) {
		final java.util.List<Uri> uris = new java.util.ArrayList<>();
		if (data == null) {
			return uris;
		}
		final android.content.ClipData clip = data.getClipData();
		if (clip != null) {
			for (int i = 0; i < clip.getItemCount(); i++) {
				final Uri uri = clip.getItemAt(i).getUri();
				if (uri != null) {
					uris.add(uri);
				}
			}
		}
		else if (data.getData() != null) {
			uris.add(data.getData());
		}
		return uris;
	}

	/**
	 * Copies the pictures into the app's own folder and puts the first one on the key. The rest only join the library:
	 * a key has one picture per state, so a handful chosen at once is a handful saved for the next keys.
	 */
	private void importImages(final java.util.List<Uri> uris) {
		final RtsKeyBinding key = this.pendingIconKey;
		final int slot = this.pendingIconSlot;
		this.pendingIconKey = null;
		if (uris.isEmpty()) {
			return;
		}
		String assigned = null;
		for (int i = 0; i < uris.size(); i++) {
			final String icon = storeImage(uris.get(i));
			if ((i == 0) && (icon != null)) {
				assigned = icon;
			}
		}
		if (assigned == null) {
			return;
		}
		if (key != null) {
			if ((slot == 1) && key.swapsMouseButtons()) {
				key.iconAlt = assigned;
			}
			else {
				key.icon = assigned;
			}
			key.textMode = RtsKeyBinding.TextMode.ICON;
			if (this.editor.boundKey() == key) {
				// The page was open when the gallery was, so it is still open when the player comes back.
				this.editor.refreshIcons();
			}
			applyEditorChange();
		}
		hint(uris.size() > 1 ? ("已导入 " + uris.size() + " 张，第一张已换上") : "已换上自定义图片");
	}

	/** Copies one picture into the app's own folder, so the layout keeps working after the gallery changes. */
	private String storeImage(final Uri uri) {
		final String name = "img-" + System.nanoTime() + ".png";
		final java.io.File target = new java.io.File(RtsIcons.folder(getContext()), name);
		try (java.io.InputStream in = getContext().getContentResolver().openInputStream(uri);
				java.io.OutputStream out = new java.io.FileOutputStream(target)) {
			if (in == null) {
				throw new java.io.IOException("打不开这张图片");
			}
			final byte[] buffer = new byte[8192];
			int read;
			while ((read = in.read(buffer)) > 0) {
				out.write(buffer, 0, read);
			}
		}
		catch (final java.io.IOException | RuntimeException e) {
			hint("图片没有保存：" + e.getMessage());
			return null;
		}
		RtsIcons.forget(target.getAbsolutePath());
		return "file:" + name;
	}

	private void pickImage() {
		final Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
		pick.addCategory(Intent.CATEGORY_OPENABLE);
		pick.setType("image/*");
		// Several at once, so a player filling a dozen keys does not visit the gallery a dozen times.
		pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
		if (!(getContext() instanceof Activity)) {
			hint("这个界面不能打开相册");
			return;
		}
		try {
			((Activity) getContext()).startActivityForResult(pick, RtsOverlay.REQUEST_PICK_IMAGE);
		}
		catch (final RuntimeException e) {
			hint("没有可用的相册");
		}
	}

	// -------------------------------------------------------------- icons

	/** Removes one of the player's pictures and takes it off every key that wore it. */
	private void deleteIcon(final String icon) {
		if (!RtsIcons.delete(getContext(), icon)) {
			hint("这个图标已经不在了");
			return;
		}
		for (final RtsKeyBinding key : activeLayout().keys()) {
			boolean touched = false;
			if (icon.equals(key.icon)) {
				key.icon = "";
				touched = true;
			}
			if (icon.equals(key.iconAlt)) {
				key.iconAlt = "";
				touched = true;
			}
			if (touched) {
				syncKeyView(key);
			}
		}
		if (this.editor.bound()) {
			this.editor.refreshIcons();
		}
		// Saved directly: the card may be put away, in which case nothing is bound and the usual path would skip it.
		saveLayout();
		hint("图标已删除");
	}

	/** Called by the editor after it opens or closes its appearance rows, so the panel is measured again. */
	void editorGrew() {
		positionEditor();
	}

	// ------------------------------------------------------------ layout schemes

	/** The dialogs that choose, save, rename, copy and delete the layout schemes. */
	private final RtsLayoutDialogs.Host layoutHost = new RtsLayoutDialogs.Host() {
		@Override
		public RtsLayoutBook book() {
			return RtsOverlay.this.activeBook();
		}

		@Override
		public void selectLayout(final String id) {
			RtsOverlay.this.selectLayout(id);
		}

		@Override
		public void layoutChanged() {
			RtsOverlay.this.settings.saveBook(RtsOverlay.this.scheme, RtsOverlay.this.activeBook());
			RtsOverlay.this.refreshPlanChip();
			RtsOverlay.this.buildPanel();
			if (RtsOverlay.this.panelOpen) {
				RtsOverlay.this.openPanelLayout();
			}
		}

		@Override
		public void say(final String text) {
			RtsOverlay.this.hint(text);
		}
	};

	void showLayoutDialog() {
		RtsLayoutDialogs.showList(getContext(), this.layoutHost);
	}

	/** Switches the layout in force, letting go of every key first so nothing stays held across the change. */
	private void selectLayout(final String id) {
		if (id.equals(activeBook().activeId())) {
			deselectKey();
			return;
		}
		releaseAll();
		deselectKey();
		if (!this.state.selectLayout(this.scheme, id)) {
			return;
		}
		syncKeys();
		forgetHistory();
		this.settings.saveBook(this.scheme, activeBook());
		refreshPlanChip();
		buildPanel();
		if (this.panelOpen) {
			openPanelLayout();
		}
		hint("已切换布局：" + activeLayoutName());
	}

	private void refreshPlanChip() {
		if (this.toolbar != null) {
			this.toolbar.setPlanName(activeLayoutName());
		}
	}

	private LinearLayout toggleRow(final String label, final boolean on, final BoolSink sink) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setMinimumHeight(px(ROW_DP));
		row.addView(textView(label, TEXT, 13),
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		// The switch is drawn smaller than the box it answers in, so a thumb does not have to land on the track.
		row.addView(new SwitchView(getContext(), on, sink), new LinearLayout.LayoutParams(px(56), px(38)));
		return row;
	}

	private LinearLayout compactSliderRow(final String label, final float min, final float max, final float value,
			final float defValue, final String format, final FloatSink sink) {
		final LinearLayout group = new LinearLayout(getContext());
		group.setOrientation(LinearLayout.VERTICAL);
		group.setPadding(0, px(3), 0, px(1));

		final LinearLayout top = new LinearLayout(getContext());
		top.setOrientation(LinearLayout.HORIZONTAL);
		top.setGravity(Gravity.CENTER_VERTICAL);
		top.setMinimumHeight(px(20));
		top.addView(textView(label, TEXT, 12),
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final TextView readout = textView(formatValue(value, format), ACCENT, 12);
		readout.setTypeface(Typeface.DEFAULT_BOLD);
		top.addView(readout);
		group.addView(top);

		final SliderView bar = new SliderView(getContext(), min, max, value, defValue,
				formatValue(defValue, format), next -> {
					readout.setText(formatValue(next, format));
					sink.accept(next);
				}, () -> removeCallbacks(this.saveSettings), this::scheduleSave);
		group.addView(bar, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, px(26)));
		return group;
	}

	private LinearLayout twoColRow(final View left, final View right) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setPadding(0, px(5), 0, 0);
		final LinearLayout.LayoutParams lpL = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
		final LinearLayout.LayoutParams lpR = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
		lpR.leftMargin = px(6);
		row.addView(left, lpL);
		if (right != null) {
			row.addView(right, lpR);
		}
		return row;
	}

	private LinearLayout compactToggleTile(final String label, final boolean on, final BoolSink sink) {
		final LinearLayout tile = new LinearLayout(getContext());
		tile.setOrientation(LinearLayout.HORIZONTAL);
		tile.setGravity(Gravity.CENTER_VERTICAL);
		tile.setPadding(px(8), px(6), px(6), px(6));
		tile.setBackground(rounded(on ? 0x1A2FD8CB : 0x0AFFFFFF, on ? 0x592FD8CB : LINE, 10, 1));
		final TextView tv = textView(label, on ? TEXT : TEXT_DIM, 11);
		tv.setSingleLine(true);
		tv.setEllipsize(TextUtils.TruncateAt.END);
		tile.addView(tv, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final SwitchView sw = new SwitchView(getContext(), on, next -> {
			tile.setBackground(rounded(next ? 0x1A2FD8CB : 0x0AFFFFFF, next ? 0x592FD8CB : LINE, 10, 1));
			tv.setTextColor(next ? TEXT : TEXT_DIM);
			sink.accept(next);
		});
		tile.addView(sw, new LinearLayout.LayoutParams(px(42), px(26)));
		tile.setOnClickListener(v -> sw.toggle());
		return tile;
	}

	private TextView compactActionTile(final String label, final OnClickListener click) {
		final TextView btn = textView(label, 0xFF06181A, 11);
		btn.setTypeface(Typeface.DEFAULT_BOLD);
		btn.setGravity(Gravity.CENTER);
		btn.setSingleLine(true);
		btn.setPadding(px(8), px(9), px(8), px(9));
		btn.setBackground(rounded(ACCENT, 0, 10, 1));
		btn.setOnClickListener(click);
		return btn;
	}

	private void showRpgHealthBarColors() {
		new RpgHealthBarEditor(getContext(), this.state, this.scheme, RpgHealthBarPalette.OWN, this::scheduleSave).show();
	}
	private LinearLayout compactSegmentChoicesRow(final String label, final String[] names, final int selected,
			final IntSink sink) {
		final LinearLayout wrap = new LinearLayout(getContext());
		wrap.setOrientation(LinearLayout.VERTICAL);
		wrap.setPadding(0, px(5), 0, px(2));
		wrap.addView(textView(label, TEXT, 12));
		final LinearLayout bar = new LinearLayout(getContext());
		bar.setOrientation(LinearLayout.HORIZONTAL);
		bar.setPadding(px(2), px(2), px(2), px(2));
		bar.setBackground(rounded(0x33000000, LINE, 9, 1));
		final LinearLayout.LayoutParams barLp = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT);
		barLp.topMargin = px(4);
		for (int i = 0; i < names.length; i++) {
			final int choice = i;
			final TextView chip = new TextView(getContext());
			chip.setText(names[i]);
			chip.setTextSize(11);
			chip.setSingleLine(true);
			chip.setGravity(Gravity.CENTER);
			chip.setPadding(px(4), px(6), px(4), px(6));
			styleChoiceChip(chip, i == selected);
			chip.setOnClickListener(v -> {
				for (int j = 0; j < bar.getChildCount(); j++) {
					styleChoiceChip((TextView) bar.getChildAt(j), j == choice);
				}
				sink.accept(choice);
			});
			final LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
			if (i > 0) {
				lp.leftMargin = px(3);
			}
			bar.addView(chip, lp);
		}
		wrap.addView(bar, barLp);
		return wrap;
	}

	/**
	 * A slider with the value it was shipped with marked on the track, so the player can see how far they have moved
	 * from it without having to remember what the default was.
	 */
	private LinearLayout sliderRow(final String label, final float min, final float max, final float value,
			final float defValue, final String format, final FloatSink sink) {
		final LinearLayout group = new LinearLayout(getContext());
		group.setOrientation(LinearLayout.VERTICAL);
		group.setPadding(0, px(7), 0, px(2));

		final LinearLayout top = new LinearLayout(getContext());
		top.setOrientation(LinearLayout.HORIZONTAL);
		top.setGravity(Gravity.CENTER_VERTICAL);
		top.setMinimumHeight(px(26));
		top.addView(textView(label, TEXT, 13),
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final TextView readout = textView(formatValue(value, format), ACCENT, 13);
		readout.setTypeface(Typeface.DEFAULT_BOLD);
		top.addView(readout);
		group.addView(top);

		final SliderView bar = new SliderView(getContext(), min, max, value, defValue,
				formatValue(defValue, format), next -> {
					readout.setText(formatValue(next, format));
					sink.accept(next);
				}, () -> removeCallbacks(this.saveSettings), this::scheduleSave);
		group.addView(bar, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, px(32)));
		return group;
	}

	private static String formatValue(final float value, final String format) {
		if ("%d ms".equals(format)) {
			return String.format(Locale.ROOT, format, Math.round(value));
		}
		return String.format(Locale.ROOT, format, value);
	}

	/** Adds one card to the panel; the first one sits flush against the top, the rest are told apart by a gap. */
	private void addGroup(final View view, final boolean first) {
		final LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT,
				ViewGroup.LayoutParams.WRAP_CONTENT);
		params.topMargin = first ? 0 : px(9);
		this.panel.addView(view, params);
	}

	/** A card holding one subject of the panel: a titled box the rows of that subject sit inside. */
	private LinearLayout group(final String title, final String icon, final boolean pathIcon,
			final View... children) {
		final LinearLayout box = new LinearLayout(getContext());
		box.setOrientation(LinearLayout.VERTICAL);
		box.setBackground(rounded(CARD_2, LINE, 12, 1));
		box.setPadding(px(11), px(9), px(11), px(10));
		final LinearLayout head = new LinearLayout(getContext());
		head.setOrientation(LinearLayout.HORIZONTAL);
		head.setGravity(Gravity.CENTER_VERTICAL);
		head.addView(new IconView(getContext(), icon, TEXT_DIM, pathIcon, 13),
				new LinearLayout.LayoutParams(px(13), px(13)));
		final TextView name = textView(title, TEXT_DIM, 11);
		name.setPadding(px(6), 0, 0, 0);
		head.addView(name);
		box.addView(head);
		for (final View child : children) {
			if (child != null) {
				box.addView(child, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT,
						ViewGroup.LayoutParams.WRAP_CONTENT));
			}
		}
		return box;
	}

	private View exportRow() {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setMinimumHeight(px(ROW_DP));
		final TextView one = chip("导出当前", false);
		one.setGravity(Gravity.CENTER);
		one.setOnClickListener(v -> exportLayouts(false));
		final TextView all = chip("导出全部", false);
		all.setGravity(Gravity.CENTER);
		all.setOnClickListener(v -> exportLayouts(true));
		final TextView importOne = chip("导入", true);
		importOne.setGravity(Gravity.CENTER);
		importOne.setOnClickListener(v -> showImportDialog());
		row.addView(one, weight(1f));
		row.addView(all, weight(1f));
		row.addView(importOne, weight(1f));
		return row;
	}

	private View primaryButton(final String label, final OnClickListener click) {
		final TextView button = textView(label, 0xFF06181A, 13);
		button.setTypeface(Typeface.DEFAULT_BOLD);
		button.setGravity(Gravity.CENTER);
		button.setBackground(rounded(ACCENT, 0, 11, 1));
		button.setOnClickListener(click);
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.VERTICAL);
		row.setPadding(0, px(8), 0, 0);
		row.addView(button, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, px(ROW_DP)));
		return row;
	}

	/** A remark that belongs to the row above it, set off by a bar so it is not read as a heading. */
	private View note(final String text) {
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setPadding(0, px(5), 0, px(2));
		final View bar = new View(getContext());
		bar.setBackgroundColor(0x33FFFFFF);
		row.addView(bar, new LinearLayout.LayoutParams(px(2), ViewGroup.LayoutParams.MATCH_PARENT));
		final TextView view = textView(text, TEXT_DIM, 10);
		view.setPadding(px(8), 0, 0, 0);
		row.addView(view, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		return row;
	}

	private TextView textView(final String text, final int color, final float size) {
		final TextView view = new TextView(getContext());
		view.setText(text);
		view.setTextColor(color);
		view.setTextSize(size);
		return view;
	}

	private View divider() {
		final View line = new View(getContext());
		line.setBackgroundColor(LINE);
		line.setLayoutParams(new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, Math.max(1, px(1))));
		return line;
	}

	private View fade(final boolean top) {
		final View view = new View(getContext());
		view.setBackground(new GradientDrawable(
				top ? GradientDrawable.Orientation.TOP_BOTTOM : GradientDrawable.Orientation.BOTTOM_TOP,
				new int[] { 0xFF141C1F, 0x00141C1F }));
		view.setAlpha(0f);
		return view;
	}

	/** The panel's title bar, which stays put while the content scrolls, and carries a way out of the panel. */
	private View buildPanelHeader() {
		final LinearLayout header = new LinearLayout(getContext());
		header.setOrientation(LinearLayout.VERTICAL);
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setPadding(px(16), px(13), px(12), px(11));
		final LinearLayout titles = new LinearLayout(getContext());
		titles.setOrientation(LinearLayout.VERTICAL);
		final TextView title = textView("操作控制台", TEXT, 16);
		title.setTypeface(Typeface.DEFAULT_BOLD);
		titles.addView(title);
		titles.addView(textView("对局内随时切换，无需重开", TEXT_DIM, 11));
		row.addView(titles, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final IconView close = new IconView(getContext(), "close", TEXT_DIM, false, 14);
		close.setBackground(rounded(0x12FFFFFF, 0, 8, 0));
		close.setOnClickListener(v -> closePanel());
		row.addView(close, new LinearLayout.LayoutParams(px(28), px(28)));
		header.addView(row);
		header.addView(divider());
		return header;
	}

	private View buildPanelFooter() {
		final LinearLayout footer = new LinearLayout(getContext());
		footer.setOrientation(LinearLayout.VERTICAL);
		footer.addView(divider());
		final LinearLayout row = new LinearLayout(getContext());
		row.setOrientation(LinearLayout.HORIZONTAL);
		row.setGravity(Gravity.CENTER_VERTICAL);
		row.setPadding(px(16), px(9), px(12), px(10));
		row.addView(textView("拖动悬浮球可移动 · 3 秒自动贴边", TEXT_DIM, 10),
				new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
		final TextView reset = textView("恢复默认", TEXT, 12);
		reset.setGravity(Gravity.CENTER);
		reset.setPadding(px(12), px(6), px(12), px(6));
		reset.setBackground(rounded(0x12FFFFFF, LINE, 9, 1));
		reset.setOnClickListener(v -> resetTuning());
		row.addView(reset);
		footer.addView(row);
		return footer;
	}

	/** Fades the top and the bottom of the content, so a panel that goes on past the fold says so. */
	private void updatePanelFades() {
		final View content = this.panelScroll.getChildAt(0);
		if (content == null) {
			return;
		}
		final int top = this.panelScroll.getScrollY();
		final int range = content.getHeight() - this.panelScroll.getHeight();
		this.panelFadeTop.setAlpha(Math.min(1f, top / (float) px(12)));
		this.panelFadeBottom.setAlpha(range > 0 ? Math.min(1f, (range - top) / (float) px(12)) : 0f);
	}

	private TextView chip(final String text, final boolean selected) {
		final TextView view = new TextView(getContext());
		view.setText(text);
		view.setTextSize(13);
		view.setPadding(px(12), px(7), px(12), px(7));
		styleChip(view, selected);
		return view;
	}

	private void styleChip(final TextView view, final boolean selected) {
		view.setTextColor(selected ? 0xFF06181A : TEXT);
		view.setBackground(rounded(selected ? ACCENT : 0x22FFFFFF, selected ? 0 : 0x33FFFFFF, 10, 1));
	}

	/** A choice among several: tinted rather than filled, so it does not read as the panel's main button. */
	private void styleChoiceChip(final TextView view, final boolean selected) {
		view.setTextColor(selected ? ACCENT : TEXT);
		view.setTypeface(selected ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
		view.setBackground(rounded(selected ? 0x292FD8CB : 0x0DFFFFFF, selected ? 0x8C2FD8CB : LINE, 9, 1));
	}

	/** A line of feedback in the layer's own colours, in place of the system toast that would pop up white. */
	void hint(final String text) {
		if (!isAttachedToWindow()) {
			return;
		}
		if (this.hintView != null) {
			removeView(this.hintView);
		}
		final TextView view = new TextView(getContext());
		view.setText(text);
		view.setTextColor(ACCENT);
		view.setTextSize(12);
		view.setPadding(px(14), px(8), px(14), px(8));
		view.setBackground(rounded(0xE6141C1F, 0x772FD8CB, 14, 1));
		final LayoutParams params = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
		params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
		params.topMargin = px(26);
		addView(view, params);
		view.animate().alpha(0f).setStartDelay(1200).setDuration(420).withEndAction(() -> removeView(view)).start();
		this.hintView = view;
	}

	private GradientDrawable rounded(final int fill, final int stroke, final int radiusDp, final int strokeDp) {
		final GradientDrawable drawable = new GradientDrawable();
		drawable.setColor(fill);
		drawable.setCornerRadius(px(radiusDp));
		if (stroke != 0) {
			drawable.setStroke(Math.max(1, px(strokeDp)), stroke);
		}
		return drawable;
	}

	/**
	 * A switch the panel draws itself: the theme's own switch would look foreign on the game surface, and a chip that
	 * says 开 or 关 reads as a button rather than as a state.
	 */
	private final class SwitchView extends View {
		private final BoolSink sink;
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final int touchSlop;
		private boolean value;
		private float pos;
		private float downX;
		private float downY;
		private boolean moved;
		private ValueAnimator animator;

		SwitchView(final Context context, final boolean value, final BoolSink sink) {
			super(context);
			this.value = value;
			this.pos = value ? 1f : 0f;
			this.sink = sink;
			this.touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
			setClickable(true);
		}

		void toggle() {
			this.value = !this.value;
			animateTo(this.value ? 1f : 0f);
			this.sink.accept(this.value);
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float w = Math.min(px(36), Math.max(px(28), getWidth() - px(4)));
			final float h = Math.min(px(20), Math.max(px(16), getHeight() - px(4)));
			final float left = (getWidth() - w) / 2f;
			final float top = (getHeight() - h) / 2f;
			final float radius = h / 2f;
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(this.value ? ACCENT : 0x1FFFFFFF);
			canvas.drawRoundRect(new RectF(left, top, left + w, top + h), radius, radius, this.paint);
			final float cx = left + radius + ((w - (2f * radius)) * this.pos);
			this.paint.setColor(this.value ? 0xFF06181A : 0xFF8B9CA1);
			canvas.drawCircle(cx, top + radius, radius - px(2), this.paint);
		}

		@Override
		public boolean onTouchEvent(final MotionEvent event) {
			switch (event.getActionMasked()) {
			case MotionEvent.ACTION_DOWN:
				this.downX = event.getX();
				this.downY = event.getY();
				this.moved = false;
				return true;
			case MotionEvent.ACTION_MOVE:
				if (Math.hypot(event.getX() - this.downX, event.getY() - this.downY) > this.touchSlop) {
					this.moved = true;
				}
				return true;
			case MotionEvent.ACTION_UP:
				if (!this.moved) {
					toggle();
				}
				return true;
			case MotionEvent.ACTION_CANCEL:
				this.moved = true;
				return true;
			default:
				return super.onTouchEvent(event);
			}
		}

		private void animateTo(final float target) {
			if (this.animator != null) {
				this.animator.cancel();
			}
			final ValueAnimator animator = ValueAnimator.ofFloat(this.pos, target);
			animator.setDuration(CONTROL_MS);
			animator.setInterpolator(new DecelerateInterpolator());
			animator.addUpdateListener(animation -> {
				this.pos = (float) animation.getAnimatedValue();
				invalidate();
			});
			this.animator = animator;
			animator.start();
		}
	}

	/**
	 * The slider, drawn by hand so that it speaks the same language as the rest of the panel, and so that the value it
	 * shipped with can be marked on the track.
	 */
	private final class SliderView extends View {
		private final float min;
		private final float max;
		private final float defFraction;
		private final String defLabel;
		private final FloatSink sink;
		private final Runnable onStart;
		private final Runnable onStop;
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final RectF box = new RectF();
		private float fraction;

		SliderView(final Context context, final float min, final float max, final float value, final float defValue,
				final String defLabel, final FloatSink sink, final Runnable onStart, final Runnable onStop) {
			super(context);
			this.min = min;
			this.max = max;
			this.fraction = share(value, min, max);
			this.defFraction = share(defValue, min, max);
			this.defLabel = defLabel;
			this.sink = sink;
			this.onStart = onStart;
			this.onStop = onStop;
			setClickable(true);
		}

		private float share(final float value, final float min, final float max) {
			if (max <= min) {
				return 0f;
			}
			return Math.max(0f, Math.min(1f, (value - min) / (max - min)));
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float pad = px(8);
			final float left = pad;
			final float right = Math.max(left + 1f, getWidth() - pad);
			final float y = px(10);
			final float track = px(4);
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(0x21FFFFFF);
			this.box.set(left, y - (track / 2f), right, y + (track / 2f));
			canvas.drawRoundRect(this.box, track / 2f, track / 2f, this.paint);

			final float thumbX = left + ((right - left) * this.fraction);
			this.paint.setColor(ACCENT);
			this.box.set(left, y - (track / 2f), Math.max(left + track, thumbX), y + (track / 2f));
			canvas.drawRoundRect(this.box, track / 2f, track / 2f, this.paint);

			final float defX = left + ((right - left) * this.defFraction);
			this.paint.setColor(0xB38FA3A8);
			canvas.drawRect(defX - px(1), y - px(7), defX + px(1), y + px(7), this.paint);
			this.paint.setTextSize(px(9));
			this.paint.setTextAlign(Paint.Align.CENTER);
			this.paint.setColor(TEXT_DIM);
			canvas.drawText(this.defLabel, defX, y + px(19), this.paint);

			this.paint.setColor(0x66000000);
			canvas.drawCircle(thumbX, y + px(1), px(7), this.paint);
			this.paint.setColor(0xFFFFFFFF);
			canvas.drawCircle(thumbX, y, px(7), this.paint);
		}

		@Override
		public boolean onTouchEvent(final MotionEvent event) {
			switch (event.getActionMasked()) {
			case MotionEvent.ACTION_DOWN:
				this.onStart.run();
				getParent().requestDisallowInterceptTouchEvent(true);
				apply(event.getX());
				break;
			case MotionEvent.ACTION_MOVE:
				apply(event.getX());
				break;
			case MotionEvent.ACTION_UP:
				apply(event.getX());
				getParent().requestDisallowInterceptTouchEvent(false);
				this.onStop.run();
				break;
			case MotionEvent.ACTION_CANCEL:
				getParent().requestDisallowInterceptTouchEvent(false);
				this.onStop.run();
				break;
			}
			return true;
		}

		private void apply(final float x) {
			final float pad = px(8);
			final float left = pad;
			final float right = Math.max(left + 1f, getWidth() - pad);
			final float next = Math.max(0f, Math.min(1f, (x - left) / (right - left)));
			if (next == this.fraction) {
				return;
			}
			this.fraction = next;
			invalidate();
			this.sink.accept(this.min + ((this.max - this.min) * next));
		}
	}

	/**
	 * A row of choices under one slider: an icon and a name for each, the choice in force filled in, and the fill
	 * travelling to a new choice rather than snapping to it.
	 */
	private final class SegmentedBar extends View {
		private final String[] names;
		private final String[] icons;
		private final boolean pathIcons;
		private final boolean iconAbove;
		private final IntSink sink;
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final RectF box = new RectF();
		private int selected;
		private float slider;
		private ValueAnimator animator;

		SegmentedBar(final Context context, final String[] names, final String[] icons, final boolean pathIcons,
				final boolean iconAbove, final IntSink sink) {
			super(context);
			this.names = names;
			this.icons = icons;
			this.pathIcons = pathIcons;
			this.iconAbove = iconAbove;
			this.sink = sink;
			setClickable(true);
		}

		@Override
		protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
			final int wanted = px(this.iconAbove ? 46 : 34);
			setMeasuredDimension(resolveSize(px(200), widthMeasureSpec),
					resolveSize(wanted, heightMeasureSpec));
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float inset = px(3);
			final float radius = px(this.iconAbove ? 12 : 10);
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(0x4D000000);
			this.box.set(0, 0, getWidth(), getHeight());
			canvas.drawRoundRect(this.box, radius, radius, this.paint);
			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeWidth(Math.max(1f, px(1)));
			this.paint.setColor(LINE);
			canvas.drawRoundRect(this.box, radius, radius, this.paint);

			final int count = this.names.length;
			final float cell = getWidth() / (float) count;
			final float sx = (this.slider * cell) + inset;
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(ACCENT);
			this.box.set(sx, inset, sx + (cell - (inset * 2f)), getHeight() - inset);
			canvas.drawRoundRect(this.box, radius - inset, radius - inset, this.paint);

			for (int i = 0; i < count; i++) {
				final boolean on = (i == this.selected);
				final int color = on ? 0xFF06181A : TEXT_DIM;
				final float cx = (i * cell) + (cell / 2f);
				if (this.iconAbove) {
					drawIcon(canvas, i, cx, px(17), px(17), color);
					this.paint.setColor(color);
					this.paint.setTypeface(on ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
					this.paint.setTextSize(px(11));
					this.paint.setTextAlign(Paint.Align.CENTER);
					canvas.drawText(this.names[i], cx, px(38), this.paint);
				}
				else {
					this.paint.setTypeface(on ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
					this.paint.setTextSize(px(12));
					final float textWidth = this.paint.measureText(this.names[i]);
					final float iconSize = px(15);
					final float gap = px(5);
					final float start = cx - ((iconSize + gap + textWidth) / 2f);
					drawIcon(canvas, i, start + (iconSize / 2f), getHeight() / 2f, iconSize, color);
					this.paint.setColor(color);
					this.paint.setTextAlign(Paint.Align.LEFT);
					canvas.drawText(this.names[i], start + iconSize + gap,
							(getHeight() / 2f) + (px(12) * 0.36f), this.paint);
				}
			}
			this.paint.setTypeface(Typeface.DEFAULT);
			this.paint.setTextAlign(Paint.Align.LEFT);
		}

		private void drawIcon(final Canvas canvas, final int index, final float cx, final float cy, final float size,
				final int color) {
			if (this.pathIcons) {
				RtsIcons.draw(canvas, this.paint, this.icons[index], cx, cy, size, color);
			}
			else {
				RtsIcons.glyph(canvas, this.paint, this.icons[index], cx, cy, size, color);
			}
		}

		@Override
		public boolean onTouchEvent(final MotionEvent event) {
			if (event.getActionMasked() == MotionEvent.ACTION_UP) {
				final float cell = getWidth() / (float) this.names.length;
				final int index = Math.max(0, Math.min(this.names.length - 1, (int) (event.getX() / cell)));
				if (index != this.selected) {
					setSelected(index, true);
					this.sink.accept(index);
				}
			}
			return true;
		}

		void setSelected(final int index, final boolean animate) {
			this.selected = index;
			if (!animate) {
				this.slider = index;
				invalidate();
				return;
			}
			if (this.animator != null) {
				this.animator.cancel();
			}
			final ValueAnimator animator = ValueAnimator.ofFloat(this.slider, index);
			animator.setDuration(CONTROL_MS);
			animator.setInterpolator(new DecelerateInterpolator());
			animator.addUpdateListener(animation -> {
				this.slider = (float) animation.getAnimatedValue();
				invalidate();
			});
			this.animator = animator;
			animator.start();
		}
	}

	/** One of the layer's own line icons, at the size the row it sits in asks for. */
	private final class IconView extends View {
		private final String name;
		private final int color;
		private final boolean path;
		private final float sizeDp;
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

		IconView(final Context context, final String name, final int color, final boolean path, final float sizeDp) {
			super(context);
			this.name = name;
			this.color = color;
			this.path = path;
			this.sizeDp = sizeDp;
		}

		@Override
		protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
			final int side = px(this.sizeDp);
			setMeasuredDimension(resolveSize(side, widthMeasureSpec), resolveSize(side, heightMeasureSpec));
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float cx = getWidth() / 2f;
			final float cy = getHeight() / 2f;
			final float size = Math.min(getWidth(), getHeight());
			if (this.path) {
				RtsIcons.draw(canvas, this.paint, this.name, cx, cy, size, this.color);
			}
			else {
				RtsIcons.glyph(canvas, this.paint, this.name, cx, cy, size, this.color);
			}
		}
	}

	/** The panel's pointer towards the ball, so it reads as belonging to it rather than as a card that appeared. */
	private final class ArrowView extends View {
		private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
		private final Path fill = new Path();
		private final Path edge = new Path();
		private boolean right = true;

		ArrowView(final Context context) {
			super(context);
		}

		void setRight(final boolean right) {
			this.right = right;
			invalidate();
		}

		@Override
		protected void onDraw(final Canvas canvas) {
			final float w = getWidth();
			final float h = getHeight();
			this.fill.reset();
			this.edge.reset();
			if (this.right) {
				this.fill.moveTo(0, 0);
				this.fill.lineTo(w, h / 2f);
				this.fill.lineTo(0, h);
				this.edge.moveTo(0, 0);
				this.edge.lineTo(w, h / 2f);
				this.edge.lineTo(0, h);
			}
			else {
				this.fill.moveTo(w, 0);
				this.fill.lineTo(0, h / 2f);
				this.fill.lineTo(w, h);
				this.edge.moveTo(w, 0);
				this.edge.lineTo(0, h / 2f);
				this.edge.lineTo(w, h);
			}
			this.fill.close();
			this.paint.setStyle(Paint.Style.FILL);
			this.paint.setColor(CARD);
			canvas.drawPath(this.fill, this.paint);
			this.paint.setStyle(Paint.Style.STROKE);
			this.paint.setStrokeWidth(Math.max(1f, px(1)));
			this.paint.setColor(0x3D2FD8CB);
			canvas.drawPath(this.edge, this.paint);
		}
	}

	/** Lays its children out left to right and wraps to the next line when one more would not fit. */
	private static final class FlowLayout extends ViewGroup {
		FlowLayout(final Context context) {
			super(context);
		}

		private int gap() {
			return Math.round(5 * getResources().getDisplayMetrics().density);
		}

		@Override
		protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
			final int width = MeasureSpec.getSize(widthMeasureSpec);
			final int gap = gap();
			int x = 0;
			int y = 0;
			int rowHeight = 0;
			for (int i = 0; i < getChildCount(); i++) {
				final View child = getChildAt(i);
				child.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST),
						MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED));
				final int childWidth = child.getMeasuredWidth();
				if ((x > 0) && ((x + childWidth) > width)) {
					x = 0;
					y += rowHeight + gap;
					rowHeight = 0;
				}
				x += childWidth + gap;
				rowHeight = Math.max(rowHeight, child.getMeasuredHeight());
			}
			setMeasuredDimension(width, y + rowHeight);
		}

		@Override
		protected void onLayout(final boolean changed, final int l, final int t, final int r, final int b) {
			final int width = r - l;
			final int gap = gap();
			int x = 0;
			int y = 0;
			int rowHeight = 0;
			for (int i = 0; i < getChildCount(); i++) {
				final View child = getChildAt(i);
				final int childWidth = child.getMeasuredWidth();
				final int childHeight = child.getMeasuredHeight();
				if ((x > 0) && ((x + childWidth) > width)) {
					x = 0;
					y += rowHeight + gap;
					rowHeight = 0;
				}
				child.layout(x, y, x + childWidth, y + childHeight);
				x += childWidth + gap;
				rowHeight = Math.max(rowHeight, childHeight);
			}
		}
	}

	private static final class MaxHeightScrollView extends ScrollView {
		private static final float FLING_BOOST = 1.45f;
		private int maxHeight;
		private Runnable onScroll;

		MaxHeightScrollView(final Context context) {
			super(context);
		}

		@Override
		public void fling(final int velocityY) {
			super.fling(Math.round(velocityY * FLING_BOOST));
		}

		void setMaxHeight(final int maxHeight) {
			this.maxHeight = maxHeight;
		}

		void setOnScroll(final Runnable onScroll) {
			this.onScroll = onScroll;
		}

		@Override
		protected void onScrollChanged(final int l, final int t, final int oldl, final int oldt) {
			super.onScrollChanged(l, t, oldl, oldt);
			if (this.onScroll != null) {
				this.onScroll.run();
			}
		}

		@Override
		protected void onMeasure(final int widthMeasureSpec, final int heightMeasureSpec) {
			final int capped = this.maxHeight > 0
					? MeasureSpec.makeMeasureSpec(this.maxHeight, MeasureSpec.AT_MOST)
					: heightMeasureSpec;
			super.onMeasure(widthMeasureSpec, capped);
		}
	}
}
