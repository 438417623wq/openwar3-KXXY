package com.etheller.warsmash.input.touch;

/**
 * What the RTS scheme and its floating layer keep in common: the feel of the gestures, which native controls stay on
 * screen, and the custom key layout. The engine reads it from its rendering and input code, the Android overlay writes
 * it, so both always agree without either owning the other.
 */
public final class RtsOverlayState {
	public static final float MIN_PAN_SPEED = 0.2f;
	public static final float MAX_PAN_SPEED = 4.0f;
	public static final long MIN_BOX_HOLD_MS = 120;
	public static final long MAX_BOX_HOLD_MS = 500;
	/** The camera's eye moves this far from the map's own distance: above 1 pulls back to show more, below 1 zooms in. */
	public static final float MIN_VIEW_ZOOM = 0.35f;
	public static final float MAX_VIEW_ZOOM = 5.0f;
	/** How many steps of the vibration motor a press may ask for; 0 turns the vibration off. */
	public static final int MAX_HAPTIC_LEVEL = 3;
	/**
	 * The widths over heights the world may be drawn at: 0 keeps the screen's own shape and fills it, the rest leave
	 * black bars so a phone shows the same framing as a desktop. Index into this with {@link #aspect()}.
	 */
	public static final float[] ASPECTS = { 0f, 16f / 9f, 16f / 10f, 4f / 3f };
	public static final String[] ASPECT_NAMES = { "铺满", "16:9", "16:10", "4:3" };
	/** The render scales offered for the world, in percent; 100 draws at the screen's own resolution. */
	public static final int[] RENDER_SCALES = { 100, 85, 75, 60, 50 };

	/** RPG joystick base scale (2.63 default, matching the mobile RPG control preset). */
	public static final float MIN_RPG_JOYSTICK_SCALE = 1.20f;
	public static final float MAX_RPG_JOYSTICK_SCALE = 3.60f;
	public static final float DEFAULT_RPG_JOYSTICK_SCALE = 2.63f;
	/** RPG joystick deadzone fraction (0.02 default for responsive micro-stepping). */
	public static final float MIN_RPG_JOYSTICK_DEADZONE = 0.00f;
	public static final float MAX_RPG_JOYSTICK_DEADZONE = 0.25f;
	public static final float DEFAULT_RPG_JOYSTICK_DEADZONE = 0.02f;
	/** Seconds camera continues following controlled unit after releasing the RPG joystick. */
	public static final float MIN_RPG_FOLLOW_HOLD_SEC = 0.0f;
	public static final float MAX_RPG_FOLLOW_HOLD_SEC = 10.0f;
	public static final float DEFAULT_RPG_FOLLOW_HOLD_SEC = 3.0f;
	public static final String DEFAULT_RPG_CUSTOM_COMMANDS = "hg,qb,cx,++,--,-clear,zisha,hc";
	public static final float[] DEFAULT_RPG_ZOOM_PRESETS = { 0.65f, 1.00f, 1.65f, 2.20f, 3.00f };

	private static final RtsOverlayState INSTANCE = new RtsOverlayState();

	/** Per-mode independent overlay configuration (RTS, RPG, AUTO_LR never share layouts, health bars, or damage text). */
	private static final class ModeProfile {
		volatile boolean groupBarVisible = true;
		volatile boolean shiftVisible = true;
		volatile boolean keyLayerVisible;
		volatile RtsLayoutBook book = RtsLayoutBook.fresh();
		volatile boolean damageFloatText = true;
		volatile boolean healthBars = true;
		final int[][] healthBarColors = copyRpgHealthBarDefaults();

		ModeProfile(final boolean defaultKeyLayerVisible) {
			this.keyLayerVisible = defaultKeyLayerVisible;
		}
	}

	public static boolean supportsEnhancedOverlay(final ControlScheme scheme) {
		return (scheme == ControlScheme.RTS) || (scheme == ControlScheme.RPG) || (scheme == ControlScheme.AUTO_LR) || (scheme == ControlScheme.CUSTOM);
	}

	public static RtsOverlayState get() {
		return INSTANCE;
	}

	/** OpenWar3 adapter: an isolated state for the launcher/browser snapshot, never the live game's. */
	public static RtsOverlayState forSnapshot() {
		return new RtsOverlayState();
	}

	private final ModeProfile rtsProfile = new ModeProfile(true);
	private final ModeProfile rpgProfile = new ModeProfile(false);
	private final ModeProfile customProfile = new ModeProfile(false);
	private final ModeProfile autoLrProfile = new ModeProfile(true);

	private ModeProfile profileFor(final ControlScheme scheme) {
		if (scheme == ControlScheme.RPG) {
			return this.rpgProfile;
		}
		if (scheme == ControlScheme.CUSTOM) {
			return this.customProfile;
		}
		if (scheme == ControlScheme.AUTO_LR) {
			return this.autoLrProfile;
		}
		return this.rtsProfile;
	}

	private volatile float panSpeed = 1f;
	private volatile long boxHoldMs = 260;
	private volatile float viewZoom = 1f;
	private volatile int aspect;
	private volatile int renderScalePercent = 100;
	private volatile int hapticLevel = 2;
	private volatile boolean rightButton;
	private volatile Runnable feedback;
	private volatile float rpgJoystickScale = DEFAULT_RPG_JOYSTICK_SCALE;
	private volatile float rpgJoystickDeadzone = DEFAULT_RPG_JOYSTICK_DEADZONE;
	private volatile float rpgFollowHoldSec = DEFAULT_RPG_FOLLOW_HOLD_SEC;
	private volatile boolean rpgAutoAttack = true;
	private volatile boolean rpgAutoChase = true;
	private volatile boolean rpgRangeIndicators = true;
	private volatile boolean rpgQuickCast = true;
	private volatile boolean rpgCompactStats = false;
	private volatile boolean rpgMultiboardHidden = false;
	private volatile boolean rpgInventoryCollapsed = false;
	private volatile boolean rpgSkillsHidden = false;
	private volatile boolean rpgDefaultCameraLocked = true;
	private volatile boolean rpgMinimapEnemies = true;
	private volatile boolean rpgPreciseAttack = true;
	private volatile float[] rpgZoomPresets = DEFAULT_RPG_ZOOM_PRESETS.clone();
	private volatile String rpgCustomCommands = DEFAULT_RPG_CUSTOM_COMMANDS;
	private volatile RpgHudLayout rpgLayout = RpgHudLayout.defaultLayout();
	private volatile RpgHudLayout customRpgLayout = RpgHudLayout.lolDefaultLayout();
	private volatile int[] customSkillKeys = { com.badlogic.gdx.Input.Keys.Q, com.badlogic.gdx.Input.Keys.W,
			com.badlogic.gdx.Input.Keys.E, com.badlogic.gdx.Input.Keys.R, com.badlogic.gdx.Input.Keys.G,
			com.badlogic.gdx.Input.Keys.C, com.badlogic.gdx.Input.Keys.F, com.badlogic.gdx.Input.Keys.D };

	private RtsOverlayState() {
	}

	public float panSpeed() {
		return this.panSpeed;
	}

	public void setPanSpeed(final float panSpeed) {
		this.panSpeed = clamp(panSpeed, MIN_PAN_SPEED, MAX_PAN_SPEED);
	}

	public long boxHoldMs() {
		return this.boxHoldMs;
	}

	public void setBoxHoldMs(final long boxHoldMs) {
		this.boxHoldMs = Math.max(MIN_BOX_HOLD_MS, Math.min(MAX_BOX_HOLD_MS, boxHoldMs));
	}

	/**
	 * @return how far the camera's eye sits from where the map put it; 1 is the map's own view, below it the eye is
	 *         pulled back so more of the map is on screen, above it the eye moves in
	 */
	public float viewZoom() {
		return this.viewZoom;
	}

	public void setViewZoom(final float viewZoom) {
		this.viewZoom = clamp(viewZoom, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
	}

	/** Multiplies the eye distance by this, used by a pinch: the camera follows while the fingers move. */
	public void zoomBy(final float factor) {
		setViewZoom(this.viewZoom * factor);
	}

	/** Index into {@link #ASPECTS}: 0 fills the screen, the rest ask for black bars around a fixed shape. */
	public int aspect() {
		return this.aspect;
	}

	public void setAspect(final int aspect) {
		this.aspect = Math.max(0, Math.min(ASPECTS.length - 1, aspect));
	}

	/** The width over height the world should be drawn at, or 0 to fill the screen. */
	public float aspectRatio() {
		return ASPECTS[this.aspect];
	}

	/** The percentage of the screen's pixels the world is drawn at; the interface always stays at full size. */
	public int renderScalePercent() {
		return this.renderScalePercent;
	}

	public void setRenderScalePercent(final int percent) {
		this.renderScalePercent = Math.max(50, Math.min(100, percent));
	}

	/** 0 turns the press vibration off, 1 to 3 make it stronger. */
	public int hapticLevel() {
		return this.hapticLevel;
	}

	public void setHapticLevel(final int level) {
		this.hapticLevel = Math.max(0, Math.min(MAX_HAPTIC_LEVEL, level));
	}

	public boolean rightButton() {
		return this.rightButton;
	}

	public void setRightButton(final boolean rightButton) {
		this.rightButton = rightButton;
	}

	public void toggleRightButton() {
		this.rightButton = !this.rightButton;
		feedback();
	}

	public boolean groupBarVisible() {
		return groupBarVisible(ControlScheme.RTS);
	}

	public void setGroupBarVisible(final boolean visible) {
		setGroupBarVisible(ControlScheme.RTS, visible);
	}

	public boolean groupBarVisible(final ControlScheme scheme) {
		return profileFor(scheme).groupBarVisible;
	}

	public void setGroupBarVisible(final ControlScheme scheme, final boolean visible) {
		profileFor(scheme).groupBarVisible = visible;
	}

	public boolean shiftVisible() {
		return shiftVisible(ControlScheme.RTS);
	}

	public void setShiftVisible(final boolean visible) {
		setShiftVisible(ControlScheme.RTS, visible);
	}

	public boolean shiftVisible(final ControlScheme scheme) {
		return profileFor(scheme).shiftVisible;
	}

	public void setShiftVisible(final ControlScheme scheme, final boolean visible) {
		profileFor(scheme).shiftVisible = visible;
	}

	public boolean keyLayerVisible() {
		return keyLayerVisible(ControlScheme.RTS);
	}

	public void setKeyLayerVisible(final boolean visible) {
		setKeyLayerVisible(ControlScheme.RTS, visible);
	}

	public boolean keyLayerVisible(final ControlScheme scheme) {
		return profileFor(scheme).keyLayerVisible;
	}

	public void setKeyLayerVisible(final ControlScheme scheme, final boolean visible) {
		profileFor(scheme).keyLayerVisible = visible;
	}

	public RtsKeyLayout layout() {
		return layout(ControlScheme.RTS);
	}

	public RtsKeyLayout layout(final ControlScheme scheme) {
		return profileFor(scheme).book.activeLayout();
	}

	/** Replaces what the active layout holds, keeping the other layouts of the book untouched. */
	public void setLayout(final RtsKeyLayout layout) {
		setLayout(ControlScheme.RTS, layout);
	}

	public void setLayout(final ControlScheme scheme, final RtsKeyLayout layout) {
		profileFor(scheme).book.active().setLayout((layout == null) ? RtsKeyLayout.defaultLayout() : layout);
	}

	public RtsLayoutBook book() {
		return book(ControlScheme.RTS);
	}

	public RtsLayoutBook book(final ControlScheme scheme) {
		return profileFor(scheme).book;
	}

	public void setBook(final RtsLayoutBook book) {
		setBook(ControlScheme.RTS, book);
	}

	public void setBook(final ControlScheme scheme, final RtsLayoutBook book) {
		profileFor(scheme).book = (book == null) ? RtsLayoutBook.fresh() : book;
	}

	/** @return whether the book knew that layout; the active one then changes at once */
	public boolean selectLayout(final String id) {
		return selectLayout(ControlScheme.RTS, id);
	}

	public boolean selectLayout(final ControlScheme scheme, final String id) {
		return profileFor(scheme).book.select(id);
	}

	public String activeLayoutName() {
		return activeLayoutName(ControlScheme.RTS);
	}

	public String activeLayoutName(final ControlScheme scheme) {
		return profileFor(scheme).book.active().name();
	}

	/** A short shake the platform may give when a gesture changes state; harmless when the platform sets none. */
	public void feedback() {
		final Runnable runnable = this.feedback;
		if (runnable != null) {
			runnable.run();
		}
	}

	public void setFeedback(final Runnable feedback) {
		this.feedback = feedback;
	}

	public float rpgJoystickScale() {
		return this.rpgJoystickScale;
	}

	public void setRpgJoystickScale(final float scale) {
		this.rpgJoystickScale = clamp(scale, MIN_RPG_JOYSTICK_SCALE, MAX_RPG_JOYSTICK_SCALE);
	}

	public float rpgJoystickDeadzone() {
		return this.rpgJoystickDeadzone;
	}

	public void setRpgJoystickDeadzone(final float deadzone) {
		this.rpgJoystickDeadzone = clamp(deadzone, MIN_RPG_JOYSTICK_DEADZONE, MAX_RPG_JOYSTICK_DEADZONE);
	}

	public float rpgFollowHoldSec() {
		return this.rpgFollowHoldSec;
	}

	public void setRpgFollowHoldSec(final float seconds) {
		this.rpgFollowHoldSec = clamp(seconds, MIN_RPG_FOLLOW_HOLD_SEC, MAX_RPG_FOLLOW_HOLD_SEC);
	}

	public boolean rpgAutoAttack() {
		return this.rpgAutoAttack;
	}

	public void setRpgAutoAttack(final boolean enabled) {
		this.rpgAutoAttack = enabled;
	}

	/** Whether the passive attack walks to an enemy that stands outside the weapon's reach. */
	public boolean rpgAutoChase() {
		return this.rpgAutoChase;
	}

	public void setRpgAutoChase(final boolean enabled) {
		this.rpgAutoChase = enabled;
	}

	public boolean rpgRangeIndicators() {
		return this.rpgRangeIndicators;
	}

	public void setRpgRangeIndicators(final boolean visible) {
		this.rpgRangeIndicators = visible;
	}

	public boolean rpgQuickCast() {
		return this.rpgQuickCast;
	}

	public void setRpgQuickCast(final boolean quickCast) {
		this.rpgQuickCast = quickCast;
	}

	public boolean rpgCompactStats() {
		return this.rpgCompactStats;
	}

	public void setRpgCompactStats(final boolean compact) {
		this.rpgCompactStats = compact;
	}

	public boolean rpgMultiboardHidden() {
		return this.rpgMultiboardHidden;
	}

	public void setRpgMultiboardHidden(final boolean hidden) {
		this.rpgMultiboardHidden = hidden;
	}

	public boolean rpgInventoryCollapsed() {
		return this.rpgInventoryCollapsed;
	}

	public void setRpgInventoryCollapsed(final boolean collapsed) {
		this.rpgInventoryCollapsed = collapsed;
	}

	public boolean rpgSkillsHidden() {
		return this.rpgSkillsHidden;
	}

	public void setRpgSkillsHidden(final boolean hidden) {
		this.rpgSkillsHidden = hidden;
	}

	public boolean rpgDefaultCameraLocked() {
		return this.rpgDefaultCameraLocked;
	}

	public void setRpgDefaultCameraLocked(final boolean locked) {
		this.rpgDefaultCameraLocked = locked;
	}

	public boolean rpgDamageFloatText() {
		return damageFloatText(ControlScheme.RPG);
	}

	public void setRpgDamageFloatText(final boolean enabled) {
		setDamageFloatText(ControlScheme.RPG, enabled);
	}

	public boolean damageFloatText(final ControlScheme scheme) {
		return profileFor(scheme).damageFloatText;
	}

	public void setDamageFloatText(final ControlScheme scheme, final boolean enabled) {
		profileFor(scheme).damageFloatText = enabled;
	}

	public boolean rpgHealthBars() {
		return healthBars(ControlScheme.RPG);
	}

	public void setRpgHealthBars(final boolean enabled) {
		setHealthBars(ControlScheme.RPG, enabled);
	}

	public boolean healthBars(final ControlScheme scheme) {
		return profileFor(scheme).healthBars;
	}

	public void setHealthBars(final ControlScheme scheme, final boolean enabled) {
		profileFor(scheme).healthBars = enabled;
	}

	public int rpgHealthBarColor(final int group, final int stop) {
		return healthBarColor(ControlScheme.RPG, group, stop);
	}

	public synchronized void setRpgHealthBarColor(final int group, final int stop, final int color) {
		setHealthBarColor(ControlScheme.RPG, group, stop, color);
	}

	public int healthBarColor(final ControlScheme scheme, final int group, final int stop) {
		if ((group < 0) || (group >= RpgHealthBarPalette.GROUP_COUNT) || (stop < 0)
				|| (stop >= RpgHealthBarPalette.STOP_COUNT)) {
			return 0xFFFFFFFF;
		}
		return profileFor(scheme).healthBarColors[group][stop];
	}

	public synchronized void setHealthBarColor(final ControlScheme scheme, final int group, final int stop,
			final int color) {
		if ((group >= 0) && (group < RpgHealthBarPalette.GROUP_COUNT) && (stop >= 0)
				&& (stop < RpgHealthBarPalette.STOP_COUNT)) {
			profileFor(scheme).healthBarColors[group][stop] = color | 0xFF000000;
		}
	}

	private static int[][] copyRpgHealthBarDefaults() {
		final int[][] copy = new int[RpgHealthBarPalette.GROUP_COUNT][RpgHealthBarPalette.STOP_COUNT];
		for (int group = 0; group < copy.length; group++) {
			System.arraycopy(RpgHealthBarPalette.DEFAULTS[group], 0, copy[group], 0, copy[group].length);
		}
		return copy;
	}

	public boolean rpgMinimapEnemies() {
		return this.rpgMinimapEnemies;
	}

	public void setRpgMinimapEnemies(final boolean enabled) {
		this.rpgMinimapEnemies = enabled;
	}

	public boolean rpgPreciseAttack() {
		return this.rpgPreciseAttack;
	}

	public void setRpgPreciseAttack(final boolean enabled) {
		this.rpgPreciseAttack = enabled;
	}

	public float[] rpgZoomPresets() {
		return this.rpgZoomPresets.clone();
	}

	public String rpgZoomPresetsCsv() {
		final float[] arr = this.rpgZoomPresets;
		final StringBuilder sb = new StringBuilder();
		for (int i = 0; i < arr.length; i++) {
			if (i > 0) {
				sb.append(',');
			}
			sb.append(String.format(java.util.Locale.ROOT, "%.2f", arr[i]));
		}
		return sb.toString();
	}

	public void setRpgZoomPresets(final float[] presets) {
		if ((presets == null) || (presets.length == 0)) {
			this.rpgZoomPresets = DEFAULT_RPG_ZOOM_PRESETS.clone();
			return;
		}
		final java.util.List<Float> valid = new java.util.ArrayList<>();
		for (final float v : presets) {
			if (!Float.isNaN(v) && !Float.isInfinite(v)) {
				final float clamped = clamp(v, MIN_VIEW_ZOOM, MAX_VIEW_ZOOM);
				boolean dup = false;
				for (final float existing : valid) {
					if (Math.abs(existing - clamped) < 0.02f) {
						dup = true;
						break;
					}
				}
				if (!dup) {
					valid.add(clamped);
				}
			}
		}
		if (valid.isEmpty()) {
			this.rpgZoomPresets = DEFAULT_RPG_ZOOM_PRESETS.clone();
			return;
		}
		java.util.Collections.sort(valid);
		final float[] out = new float[valid.size()];
		for (int i = 0; i < valid.size(); i++) {
			out[i] = valid.get(i);
		}
		this.rpgZoomPresets = out;
	}

	public void setRpgZoomPresetsCsv(final String csv) {
		if ((csv == null) || csv.trim().isEmpty()) {
			this.rpgZoomPresets = DEFAULT_RPG_ZOOM_PRESETS.clone();
			return;
		}
		final String[] parts = csv.split(",");
		final float[] parsed = new float[parts.length];
		int count = 0;
		for (final String p : parts) {
			try {
				parsed[count++] = Float.parseFloat(p.trim());
			}
			catch (final NumberFormatException ignored) {
				// skip malformed token
			}
		}
		if (count == 0) {
			this.rpgZoomPresets = DEFAULT_RPG_ZOOM_PRESETS.clone();
			return;
		}
		final float[] trimmed = new float[count];
		System.arraycopy(parsed, 0, trimmed, 0, count);
		setRpgZoomPresets(trimmed);
	}

	public RpgHudLayout rpgLayout() {
		return this.rpgLayout;
	}

	public void setRpgLayout(final RpgHudLayout layout) {
		this.rpgLayout = (layout == null) ? RpgHudLayout.defaultLayout() : layout;
	}

	public RpgHudLayout customRpgLayout() { return this.customRpgLayout; }

	public void setCustomRpgLayout(final RpgHudLayout layout) {
		this.customRpgLayout = (layout == null) ? RpgHudLayout.lolDefaultLayout() : layout.forLol();
	}

	public int[] customSkillKeys() { return LolCommandGrid.keys(); }

	/** Kept for legacy preferences; LOL cell keys are fixed across maps. */
	public void setCustomSkillKeys(final int[] keys) { this.customSkillKeys = LolCommandGrid.keys(); }

	public String rpgCustomCommands() {
		return this.rpgCustomCommands;
	}

	public void setRpgCustomCommands(final String commands) {
		if ((commands == null) || commands.trim().isEmpty()) {
			this.rpgCustomCommands = DEFAULT_RPG_CUSTOM_COMMANDS;
		}
		else {
			this.rpgCustomCommands = commands.trim();
		}
	}

	private static float clamp(final float value, final float min, final float max) {
		return Math.max(min, Math.min(max, value));
	}
}
