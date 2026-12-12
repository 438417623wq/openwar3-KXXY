package com.etheller.warsmash.android;

import android.content.Context;
import android.content.SharedPreferences;

import com.etheller.warsmash.input.touch.ControlScheme;
import com.etheller.warsmash.input.touch.RpgHudLayout;
import com.etheller.warsmash.input.touch.RtsKeyLayout;
import com.etheller.warsmash.input.touch.RtsLayoutBook;
import com.etheller.warsmash.input.touch.RtsOverlayState;

/**
 * Keeps the floating layer where the player left it and remembers the scheme and the feel of the gestures, so the
 * next game starts with the same hands. Only values the player changed are written, and the layout is saved as the
 * versioned JSON of {@link RtsKeyLayout}.
 */
final class RtsOverlaySettings {
	private static final String NAME = "rts_overlay";
	private static final String KEY_SCHEME = "scheme";
	private static final String KEY_BALL_X = "ballX";
	private static final String KEY_BALL_Y = "ballY";
	private static final String KEY_PAN = "panSpeed";
	private static final String KEY_BOX = "boxHoldMs";
	private static final String KEY_VIEW_ZOOM = "viewZoom";
	private static final String KEY_ASPECT = "aspect";
	private static final String KEY_RENDER_SCALE = "renderScale";
	private static final String KEY_HAPTIC = "haptic";
	private static final String KEY_GROUP_BAR = "groupBarVisible";
	private static final String KEY_SHIFT = "shiftVisible";
	private static final String KEY_LAYER = "keyLayerVisible";
	private static final String KEY_BOOK = "layoutBook";
	/** The single layout of a build that predates the layout book; read once and then kept as the first layout. */
	private static final String KEY_LAYOUT = "layout";
	private static final String KEY_COLLAPSED = "ballCollapsed";
	private static final String KEY_RPG_JOY_SCALE = "rpgJoystickScale";
	private static final String KEY_RPG_JOY_DEADZONE = "rpgJoystickDeadzone";
	private static final String KEY_RPG_FOLLOW_HOLD = "rpgFollowHoldSec";
	private static final String KEY_RPG_QUICK_CAST = "rpgQuickCast";
	private static final String KEY_RPG_COMPACT_STATS = "rpgCompactStats";
	private static final String KEY_RPG_HIDE_MULTIBOARD = "rpgMultiboardHidden";
	private static final String KEY_RPG_BAG_COLLAPSED = "rpgBagCollapsed";
	private static final String KEY_RPG_COMMANDS = "rpgCustomCommands";
	private static final String KEY_RPG_LAYOUT = "rpgHudLayout";

	private final SharedPreferences prefs;

	RtsOverlaySettings(final Context context) {
		this.prefs = context.getSharedPreferences(NAME, Context.MODE_PRIVATE);
	}

	ControlScheme scheme(final ControlScheme fallback) {
		return ControlScheme.parse(this.prefs.getString(KEY_SCHEME, ""), fallback);
	}

	void setScheme(final ControlScheme scheme) {
		this.prefs.edit().putString(KEY_SCHEME, scheme.iniValue).apply();
	}

	float ballX(final float fallback) {
		return this.prefs.getFloat(KEY_BALL_X, fallback);
	}

	float ballY(final float fallback) {
		return this.prefs.getFloat(KEY_BALL_Y, fallback);
	}

	void setBall(final float x, final float y) {
		this.prefs.edit().putFloat(KEY_BALL_X, x).putFloat(KEY_BALL_Y, y).apply();
	}

	boolean collapsed() {
		return this.prefs.getBoolean(KEY_COLLAPSED, false);
	}

	void setCollapsed(final boolean collapsed) {
		this.prefs.edit().putBoolean(KEY_COLLAPSED, collapsed).apply();
	}

	/** Reads the saved feel and layout into the state the engine renders from. */
	void loadInto(final RtsOverlayState state) {
		state.setPanSpeed(this.prefs.getFloat(KEY_PAN, state.panSpeed()));
		state.setBoxHoldMs(this.prefs.getLong(KEY_BOX, state.boxHoldMs()));
		state.setViewZoom(this.prefs.getFloat(KEY_VIEW_ZOOM, state.viewZoom()));
		state.setAspect(this.prefs.getInt(KEY_ASPECT, state.aspect()));
		state.setRenderScalePercent(this.prefs.getInt(KEY_RENDER_SCALE, state.renderScalePercent()));
		state.setHapticLevel(this.prefs.getInt(KEY_HAPTIC, state.hapticLevel()));
		state.setGroupBarVisible(this.prefs.getBoolean(KEY_GROUP_BAR, true));
		state.setShiftVisible(this.prefs.getBoolean(KEY_SHIFT, true));
		state.setKeyLayerVisible(this.prefs.getBoolean(KEY_LAYER, true));
		state.setBook(readBook(state));
		state.setRpgJoystickScale(this.prefs.getFloat(KEY_RPG_JOY_SCALE, RtsOverlayState.DEFAULT_RPG_JOYSTICK_SCALE));
		state.setRpgJoystickDeadzone(
				this.prefs.getFloat(KEY_RPG_JOY_DEADZONE, RtsOverlayState.DEFAULT_RPG_JOYSTICK_DEADZONE));
		state.setRpgFollowHoldSec(this.prefs.getFloat(KEY_RPG_FOLLOW_HOLD, RtsOverlayState.DEFAULT_RPG_FOLLOW_HOLD_SEC));
		state.setRpgQuickCast(this.prefs.getBoolean(KEY_RPG_QUICK_CAST, true));
		state.setRpgCompactStats(this.prefs.getBoolean(KEY_RPG_COMPACT_STATS, false));
		state.setRpgMultiboardHidden(this.prefs.getBoolean(KEY_RPG_HIDE_MULTIBOARD, false));
		state.setRpgInventoryCollapsed(this.prefs.getBoolean(KEY_RPG_BAG_COLLAPSED, false));
		state.setRpgCustomCommands(this.prefs.getString(KEY_RPG_COMMANDS, RtsOverlayState.DEFAULT_RPG_CUSTOM_COMMANDS));
		final RpgHudLayout savedRpg = RpgHudLayout.read(this.prefs.getString(KEY_RPG_LAYOUT, ""));
		state.setRpgLayout(savedRpg == null ? RpgHudLayout.defaultLayout() : savedRpg);
	}

	/** The layout book, or one built from the single layout an older build saved. */
	private RtsLayoutBook readBook(final RtsOverlayState state) {
		final RtsLayoutBook saved = RtsLayoutBook.read(this.prefs.getString(KEY_BOOK, ""));
		if (saved != null) {
			return saved;
		}
		final RtsKeyLayout old = RtsKeyLayout.read(this.prefs.getString(KEY_LAYOUT, ""));
		return (old == null) ? state.book() : RtsLayoutBook.of(old);
	}

	void saveFrom(final RtsOverlayState state) {
		this.prefs.edit().putFloat(KEY_PAN, state.panSpeed()).putLong(KEY_BOX, state.boxHoldMs())
				.putFloat(KEY_VIEW_ZOOM, state.viewZoom()).putInt(KEY_ASPECT, state.aspect())
				.putInt(KEY_RENDER_SCALE, state.renderScalePercent()).putInt(KEY_HAPTIC, state.hapticLevel())
				.putBoolean(KEY_GROUP_BAR, state.groupBarVisible())
				.putBoolean(KEY_SHIFT, state.shiftVisible()).putBoolean(KEY_LAYER, state.keyLayerVisible())
				.putString(KEY_BOOK, state.book().toJson())
				.putFloat(KEY_RPG_JOY_SCALE, state.rpgJoystickScale())
				.putFloat(KEY_RPG_JOY_DEADZONE, state.rpgJoystickDeadzone())
				.putFloat(KEY_RPG_FOLLOW_HOLD, state.rpgFollowHoldSec())
				.putBoolean(KEY_RPG_QUICK_CAST, state.rpgQuickCast())
				.putBoolean(KEY_RPG_COMPACT_STATS, state.rpgCompactStats())
				.putBoolean(KEY_RPG_HIDE_MULTIBOARD, state.rpgMultiboardHidden())
				.putBoolean(KEY_RPG_BAG_COLLAPSED, state.rpgInventoryCollapsed())
				.putString(KEY_RPG_COMMANDS, state.rpgCustomCommands())
				.putString(KEY_RPG_LAYOUT, state.rpgLayout().toJson()).apply();
	}

	/** Saves the active layout, which is part of the book, together with the book itself. */
	void saveLayout(final RtsKeyLayout layout) {
		this.prefs.edit().putString(KEY_BOOK, RtsOverlayState.get().book().toJson()).apply();
	}

	void saveBook(final RtsLayoutBook book) {
		this.prefs.edit().putString(KEY_BOOK, book.toJson()).apply();
	}
}
