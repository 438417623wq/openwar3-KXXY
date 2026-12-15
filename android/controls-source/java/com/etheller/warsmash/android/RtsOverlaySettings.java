package com.etheller.warsmash.android;

import android.content.Context;
import android.content.SharedPreferences;

import com.etheller.warsmash.input.touch.ControlScheme;
import com.etheller.warsmash.input.touch.RpgHudLayout;
import com.etheller.warsmash.input.touch.RpgHealthBarPalette;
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
	private static final String KEY_RTS_HEALTH_BARS = "rts_healthBars";
	private static final String KEY_RTS_DAMAGE_FLOAT = "rts_damageFloatText";
	private static final String KEY_RTS_HEALTH_BAR_COLOR_PREFIX = "rts_healthBarColor";
	private static final String KEY_RPG_LAYER = "rpg_keyLayerVisible";
	private static final String KEY_RPG_BOOK = "rpg_layoutBook";
	private static final String KEY_RPG_GROUP_BAR = "rpg_groupBarVisible";
	private static final String KEY_CUSTOM_GROUP_BAR = "custom_groupBarVisible";
	private static final String KEY_CUSTOM_SHIFT = "custom_shiftVisible";
	private static final String KEY_CUSTOM_LAYER = "custom_keyLayerVisible";
	private static final String KEY_CUSTOM_BOOK = "custom_layoutBook";
	private static final String KEY_CUSTOM_HEALTH_BARS = "custom_healthBars";
	private static final String KEY_CUSTOM_DAMAGE_FLOAT = "custom_damageFloatText";
	private static final String KEY_RPG_SHIFT = "rpg_shiftVisible";
	private static final String KEY_AUTOLR_LAYER = "autolr_keyLayerVisible";
	private static final String KEY_AUTOLR_BOOK = "autolr_layoutBook";
	private static final String KEY_AUTOLR_GROUP_BAR = "autolr_groupBarVisible";
	private static final String KEY_AUTOLR_SHIFT = "autolr_shiftVisible";
	private static final String KEY_AUTOLR_HEALTH_BARS = "autolr_healthBars";
	private static final String KEY_AUTOLR_DAMAGE_FLOAT = "autolr_damageFloatText";
	private static final String KEY_AUTOLR_HEALTH_BAR_COLOR_PREFIX = "autolr_healthBarColor";
	private static final String KEY_COLLAPSED = "ballCollapsed";
	private static final String KEY_RPG_JOY_SCALE = "rpgJoystickScale";
	private static final String KEY_RPG_JOY_DEADZONE = "rpgJoystickDeadzone";
	private static final String KEY_RPG_FOLLOW_HOLD = "rpgFollowHoldSec";
	private static final String KEY_RPG_AUTO_ATTACK = "rpgAutoAttack";
	private static final String KEY_RPG_AUTO_CHASE = "rpgAutoChase";
	private static final String KEY_RPG_RANGE_INDICATORS = "rpgRangeIndicators";
	private static final String KEY_RPG_QUICK_CAST = "rpgQuickCast";
	private static final String KEY_RPG_COMPACT_STATS = "rpgCompactStats";
	private static final String KEY_RPG_HIDE_MULTIBOARD = "rpgMultiboardHidden";
	private static final String KEY_RPG_BAG_COLLAPSED = "rpgBagCollapsed";
	private static final String KEY_RPG_HIDE_SKILLS = "rpgSkillsHidden";
	private static final String KEY_RPG_DEFAULT_CAM_LOCK = "rpgDefaultCamLock";
	private static final String KEY_RPG_DAMAGE_FLOAT = "rpgDamageFloatText";
	private static final String KEY_RPG_HEALTH_BARS = "rpgHealthBars";
	private static final String KEY_RPG_HEALTH_BAR_COLOR_PREFIX = "rpgHealthBarColor";
	private static final String KEY_RPG_MINIMAP_ENEMIES = "rpgMinimapEnemies";
	private static final String KEY_RPG_PRECISE_ATTACK = "rpgPreciseAttack";
	private static final String KEY_RPG_ZOOM_PRESETS = "rpgZoomPresets";
	private static final String KEY_RPG_COMMANDS = "rpgCustomCommands";
	private static final String KEY_RPG_LAYOUT = "rpgHudLayout";
	private static final String KEY_CUSTOM_LAYOUT = "customHudLayout";
	private static final String KEY_CUSTOM_KEYS = "customSkillKeys";

	private final SharedPreferences prefs;

	RtsOverlaySettings(final Context context) {
		this.prefs = context.getSharedPreferences(NAME, Context.MODE_PRIVATE);
	}

	ControlScheme scheme(final ControlScheme fallback) {
		final String stored = this.prefs.getString(KEY_SCHEME, "");
		final ControlScheme scheme = ControlScheme.parse(stored, fallback);
		if (ControlScheme.isLegacyMoba(stored)) {
			setScheme(scheme);
		}
		return scheme;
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
		state.setGroupBarVisible(ControlScheme.RTS, this.prefs.getBoolean(KEY_GROUP_BAR, true));
		state.setShiftVisible(ControlScheme.RTS, this.prefs.getBoolean(KEY_SHIFT, true));
		state.setKeyLayerVisible(ControlScheme.RTS, this.prefs.getBoolean(KEY_LAYER, true));
		state.setBook(ControlScheme.RTS, readBook(ControlScheme.RTS, state));
		state.setHealthBars(ControlScheme.RTS, this.prefs.getBoolean(KEY_RTS_HEALTH_BARS, true));
		state.setDamageFloatText(ControlScheme.RTS, this.prefs.getBoolean(KEY_RTS_DAMAGE_FLOAT, true));
		loadHealthBarColors(state, ControlScheme.RTS, KEY_RTS_HEALTH_BAR_COLOR_PREFIX);

		state.setGroupBarVisible(ControlScheme.RPG, this.prefs.getBoolean(KEY_RPG_GROUP_BAR, true));
		state.setShiftVisible(ControlScheme.RPG, this.prefs.getBoolean(KEY_RPG_SHIFT, true));
		state.setKeyLayerVisible(ControlScheme.RPG, this.prefs.getBoolean(KEY_RPG_LAYER, false));
		state.setBook(ControlScheme.RPG, readBook(ControlScheme.RPG, state));
		state.setGroupBarVisible(ControlScheme.CUSTOM, this.prefs.getBoolean(KEY_CUSTOM_GROUP_BAR, true));
		state.setShiftVisible(ControlScheme.CUSTOM, this.prefs.getBoolean(KEY_CUSTOM_SHIFT, true));
		state.setKeyLayerVisible(ControlScheme.CUSTOM, this.prefs.getBoolean(KEY_CUSTOM_LAYER, false));
		state.setBook(ControlScheme.CUSTOM, readBook(ControlScheme.CUSTOM, state));
		state.setHealthBars(ControlScheme.CUSTOM, this.prefs.getBoolean(KEY_CUSTOM_HEALTH_BARS, true));
		state.setDamageFloatText(ControlScheme.CUSTOM, this.prefs.getBoolean(KEY_CUSTOM_DAMAGE_FLOAT, true));
		loadHealthBarColors(state, ControlScheme.CUSTOM, "customHealthBarColor");

		state.setGroupBarVisible(ControlScheme.AUTO_LR, this.prefs.getBoolean(KEY_AUTOLR_GROUP_BAR, true));
		state.setShiftVisible(ControlScheme.AUTO_LR, this.prefs.getBoolean(KEY_AUTOLR_SHIFT, true));
		state.setKeyLayerVisible(ControlScheme.AUTO_LR, this.prefs.getBoolean(KEY_AUTOLR_LAYER, true));
		state.setBook(ControlScheme.AUTO_LR, readBook(ControlScheme.AUTO_LR, state));
		state.setHealthBars(ControlScheme.AUTO_LR, this.prefs.getBoolean(KEY_AUTOLR_HEALTH_BARS, true));
		state.setDamageFloatText(ControlScheme.AUTO_LR, this.prefs.getBoolean(KEY_AUTOLR_DAMAGE_FLOAT, true));
		loadHealthBarColors(state, ControlScheme.AUTO_LR, KEY_AUTOLR_HEALTH_BAR_COLOR_PREFIX);

		state.setRpgJoystickScale(this.prefs.getFloat(KEY_RPG_JOY_SCALE, RtsOverlayState.DEFAULT_RPG_JOYSTICK_SCALE));
		state.setRpgJoystickDeadzone(
				this.prefs.getFloat(KEY_RPG_JOY_DEADZONE, RtsOverlayState.DEFAULT_RPG_JOYSTICK_DEADZONE));
		state.setRpgFollowHoldSec(this.prefs.getFloat(KEY_RPG_FOLLOW_HOLD, RtsOverlayState.DEFAULT_RPG_FOLLOW_HOLD_SEC));
		state.setRpgAutoAttack(this.prefs.getBoolean(KEY_RPG_AUTO_ATTACK, true));
		state.setRpgAutoChase(this.prefs.getBoolean(KEY_RPG_AUTO_CHASE, true));
		state.setRpgRangeIndicators(this.prefs.getBoolean(KEY_RPG_RANGE_INDICATORS, true));
		state.setRpgQuickCast(this.prefs.getBoolean(KEY_RPG_QUICK_CAST, true));
		state.setRpgCompactStats(this.prefs.getBoolean(KEY_RPG_COMPACT_STATS, false));
		state.setRpgMultiboardHidden(this.prefs.getBoolean(KEY_RPG_HIDE_MULTIBOARD, false));
		state.setRpgInventoryCollapsed(this.prefs.getBoolean(KEY_RPG_BAG_COLLAPSED, false));
		state.setRpgSkillsHidden(this.prefs.getBoolean(KEY_RPG_HIDE_SKILLS, false));
		state.setRpgDefaultCameraLocked(this.prefs.getBoolean(KEY_RPG_DEFAULT_CAM_LOCK, true));
		state.setDamageFloatText(ControlScheme.RPG, this.prefs.getBoolean(KEY_RPG_DAMAGE_FLOAT, true));
		state.setHealthBars(ControlScheme.RPG, this.prefs.getBoolean(KEY_RPG_HEALTH_BARS, true));
		loadHealthBarColors(state, ControlScheme.RPG, KEY_RPG_HEALTH_BAR_COLOR_PREFIX);
		state.setRpgMinimapEnemies(this.prefs.getBoolean(KEY_RPG_MINIMAP_ENEMIES, true));
		state.setRpgPreciseAttack(this.prefs.getBoolean(KEY_RPG_PRECISE_ATTACK, true));
		state.setRpgZoomPresetsCsv(this.prefs.getString(KEY_RPG_ZOOM_PRESETS, ""));
		state.setRpgCustomCommands(this.prefs.getString(KEY_RPG_COMMANDS, RtsOverlayState.DEFAULT_RPG_CUSTOM_COMMANDS));
		final RpgHudLayout savedRpg = RpgHudLayout.read(this.prefs.getString(KEY_RPG_LAYOUT, ""));
		state.setRpgLayout(savedRpg == null ? RpgHudLayout.defaultLayout() : savedRpg);
		final RpgHudLayout savedCustom = RpgHudLayout.read(this.prefs.getString(KEY_CUSTOM_LAYOUT, ""));
		state.setCustomRpgLayout(savedCustom == null ? RpgHudLayout.lolDefaultLayout() : savedCustom);
		state.setCustomSkillKeys(readCustomKeys(this.prefs.getString(KEY_CUSTOM_KEYS, ""), state.customSkillKeys()));
	}


	private static int[] readCustomKeys(final String value, final int[] fallback) {
		if (value == null || value.isEmpty()) return fallback;
		final String[] parts = value.split(",");
		if (parts.length != 8) return fallback;
		final int[] result = new int[8];
		try { for (int i = 0; i < 8; i++) result[i] = Integer.parseInt(parts[i]); }
		catch (final NumberFormatException e) { return fallback; }
		return result;
	}

	private static String encodeCustomKeys(final int[] keys) {
		final StringBuilder out = new StringBuilder();
		for (int i = 0; i < keys.length; i++) { if (i > 0) out.append(','); out.append(keys[i]); }
		return out.toString();
	}

	private void loadHealthBarColors(final RtsOverlayState state, final ControlScheme scheme, final String prefix) {
		for (int group = 0; group < RpgHealthBarPalette.GROUP_COUNT; group++) {
			for (int stop = 0; stop < RpgHealthBarPalette.STOP_COUNT; stop++) {
				final String key = prefix + group + "_" + stop;
				state.setHealthBarColor(scheme, group, stop, this.prefs.getInt(key,
						RpgHealthBarPalette.DEFAULTS[group][stop]));
			}
		}
	}

	private static String bookKey(final ControlScheme scheme) {
		if (scheme == ControlScheme.RPG) {
			return KEY_RPG_BOOK;
		}
		if (scheme == ControlScheme.AUTO_LR) {
			return KEY_AUTOLR_BOOK;
		}
		return KEY_BOOK;
	}

	/** The layout book for a given scheme, falling back to legacy single-layout storage for RTS only. */
	private RtsLayoutBook readBook(final ControlScheme scheme, final RtsOverlayState state) {
		final RtsLayoutBook saved = RtsLayoutBook.read(this.prefs.getString(bookKey(scheme), ""));
		if (saved != null) {
			return saved;
		}
		if (scheme == ControlScheme.RTS) {
			final RtsKeyLayout old = RtsKeyLayout.read(this.prefs.getString(KEY_LAYOUT, ""));
			if (old != null) {
				return RtsLayoutBook.of(old);
			}
		}
		return state.book(scheme);
	}

	void saveFrom(final RtsOverlayState state) {
		final SharedPreferences.Editor edit = this.prefs.edit().putFloat(KEY_PAN, state.panSpeed()).putLong(KEY_BOX, state.boxHoldMs())
				.putFloat(KEY_VIEW_ZOOM, state.viewZoom()).putInt(KEY_ASPECT, state.aspect())
				.putInt(KEY_RENDER_SCALE, state.renderScalePercent()).putInt(KEY_HAPTIC, state.hapticLevel())
				.putBoolean(KEY_GROUP_BAR, state.groupBarVisible(ControlScheme.RTS))
				.putBoolean(KEY_SHIFT, state.shiftVisible(ControlScheme.RTS))
				.putBoolean(KEY_LAYER, state.keyLayerVisible(ControlScheme.RTS))
				.putString(KEY_BOOK, state.book(ControlScheme.RTS).toJson())
				.putBoolean(KEY_RTS_HEALTH_BARS, state.healthBars(ControlScheme.RTS))
				.putBoolean(KEY_RTS_DAMAGE_FLOAT, state.damageFloatText(ControlScheme.RTS))
				.putBoolean(KEY_RPG_GROUP_BAR, state.groupBarVisible(ControlScheme.RPG))
				.putBoolean(KEY_RPG_SHIFT, state.shiftVisible(ControlScheme.RPG))
				.putBoolean(KEY_RPG_LAYER, state.keyLayerVisible(ControlScheme.RPG))
				.putString(KEY_RPG_BOOK, state.book(ControlScheme.RPG).toJson())
				.putBoolean(KEY_CUSTOM_GROUP_BAR, state.groupBarVisible(ControlScheme.CUSTOM))
				.putBoolean(KEY_CUSTOM_SHIFT, state.shiftVisible(ControlScheme.CUSTOM))
				.putBoolean(KEY_CUSTOM_LAYER, state.keyLayerVisible(ControlScheme.CUSTOM))
				.putString(KEY_CUSTOM_BOOK, state.book(ControlScheme.CUSTOM).toJson())
				.putBoolean(KEY_CUSTOM_HEALTH_BARS, state.healthBars(ControlScheme.CUSTOM))
				.putBoolean(KEY_CUSTOM_DAMAGE_FLOAT, state.damageFloatText(ControlScheme.CUSTOM))
				.putBoolean(KEY_AUTOLR_GROUP_BAR, state.groupBarVisible(ControlScheme.AUTO_LR))
				.putBoolean(KEY_AUTOLR_SHIFT, state.shiftVisible(ControlScheme.AUTO_LR))
				.putBoolean(KEY_AUTOLR_LAYER, state.keyLayerVisible(ControlScheme.AUTO_LR))
				.putString(KEY_AUTOLR_BOOK, state.book(ControlScheme.AUTO_LR).toJson())
				.putBoolean(KEY_AUTOLR_HEALTH_BARS, state.healthBars(ControlScheme.AUTO_LR))
				.putBoolean(KEY_AUTOLR_DAMAGE_FLOAT, state.damageFloatText(ControlScheme.AUTO_LR))
				.putFloat(KEY_RPG_JOY_SCALE, state.rpgJoystickScale())
				.putFloat(KEY_RPG_JOY_DEADZONE, state.rpgJoystickDeadzone())
				.putFloat(KEY_RPG_FOLLOW_HOLD, state.rpgFollowHoldSec())
				.putBoolean(KEY_RPG_AUTO_ATTACK, state.rpgAutoAttack())
				.putBoolean(KEY_RPG_AUTO_CHASE, state.rpgAutoChase())
				.putBoolean(KEY_RPG_RANGE_INDICATORS, state.rpgRangeIndicators())
				.putBoolean(KEY_RPG_QUICK_CAST, state.rpgQuickCast())
				.putBoolean(KEY_RPG_COMPACT_STATS, state.rpgCompactStats())
				.putBoolean(KEY_RPG_HIDE_MULTIBOARD, state.rpgMultiboardHidden())
				.putBoolean(KEY_RPG_BAG_COLLAPSED, state.rpgInventoryCollapsed())
				.putBoolean(KEY_RPG_HIDE_SKILLS, state.rpgSkillsHidden())
				.putBoolean(KEY_RPG_DEFAULT_CAM_LOCK, state.rpgDefaultCameraLocked())
				.putBoolean(KEY_RPG_DAMAGE_FLOAT, state.damageFloatText(ControlScheme.RPG))
				.putBoolean(KEY_RPG_HEALTH_BARS, state.healthBars(ControlScheme.RPG))
				.putBoolean(KEY_RPG_MINIMAP_ENEMIES, state.rpgMinimapEnemies())
				.putBoolean(KEY_RPG_PRECISE_ATTACK, state.rpgPreciseAttack())
				.putString(KEY_RPG_ZOOM_PRESETS, state.rpgZoomPresetsCsv())
				.putString(KEY_RPG_COMMANDS, state.rpgCustomCommands())
				.putString(KEY_RPG_LAYOUT, state.rpgLayout().toJson())
				.putString(KEY_CUSTOM_LAYOUT, state.customRpgLayout().toJson())
				.putString(KEY_CUSTOM_KEYS, encodeCustomKeys(state.customSkillKeys()));
		saveHealthBarColors(edit, state, ControlScheme.RTS, KEY_RTS_HEALTH_BAR_COLOR_PREFIX);
		saveHealthBarColors(edit, state, ControlScheme.RPG, KEY_RPG_HEALTH_BAR_COLOR_PREFIX);
		saveHealthBarColors(edit, state, ControlScheme.CUSTOM, "customHealthBarColor");
		saveHealthBarColors(edit, state, ControlScheme.AUTO_LR, KEY_AUTOLR_HEALTH_BAR_COLOR_PREFIX);
		edit.apply();
	}

	private static void saveHealthBarColors(final SharedPreferences.Editor edit, final RtsOverlayState state,
			final ControlScheme scheme, final String prefix) {
		for (int group = 0; group < RpgHealthBarPalette.GROUP_COUNT; group++) {
			for (int stop = 0; stop < RpgHealthBarPalette.STOP_COUNT; stop++) {
				edit.putInt(prefix + group + "_" + stop, state.healthBarColor(scheme, group, stop));
			}
		}
	}

	/** Saves the active layout, which is part of the book, together with the book itself for the given scheme. */
	void saveLayout(final ControlScheme scheme, final RtsKeyLayout layout) {
		this.prefs.edit().putString(bookKey(scheme), RtsOverlayState.get().book(scheme).toJson()).apply();
	}

	void saveBook(final ControlScheme scheme, final RtsLayoutBook book) {
		this.prefs.edit().putString(bookKey(scheme), book.toJson()).apply();
	}
}
