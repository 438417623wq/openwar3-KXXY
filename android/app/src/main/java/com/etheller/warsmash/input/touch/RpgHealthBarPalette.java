package com.etheller.warsmash.input.touch;

/** Colors and interpolation for native health bars in RPG control mode. */
public final class RpgHealthBarPalette {
	public static final int OWN = 0;
	public static final int ENEMY = 1;
	public static final int NEUTRAL = 2;
	public static final int TARGET_PANEL = 3;
	public static final int LOW = 0;
	public static final int MID = 1;
	public static final int HIGH = 2;
	public static final int GROUP_COUNT = 4;
	public static final int STOP_COUNT = 3;
	public static final int[][] DEFAULTS = {
			{ 0xFFE34D43, 0xFFFFD34D, 0xFF43D17A },
			{ 0xFFB92F3A, 0xFFFFC247, 0xFFFF5964 },
			{ 0xFFB94731, 0xFFFFBD4A, 0xFFFF982E },
			{ 0xFFB81E24, 0xFFD92B38, 0xFFEE4A54 } };

	private RpgHealthBarPalette() {
	}

	/** The driven unit is ours; other units are hostile only when Warcraft's relations say they can attack us. */
	public static int groupForOwner(final int owner, final int localPlayer, final boolean controlled,
			final boolean neutralPlayer, final boolean neutralAggressive, final boolean passiveAlly) {
		if (controlled) {
			return OWN;
		}
		if (neutralAggressive || (!neutralPlayer && (owner != localPlayer) && !passiveAlly)) {
			return ENEMY;
		}
		return NEUTRAL;
	}

	public static int colorAt(final int low, final int middle, final int high, final float healthFraction) {
		final float value = Math.max(0f, Math.min(1f, healthFraction));
		return value <= 0.5f ? mix(low, middle, value * 2f) : mix(middle, high, (value - 0.5f) * 2f);
	}

	private static int mix(final int from, final int to, final float amount) {
		final int a = channel(from >>> 24, to >>> 24, amount);
		final int r = channel((from >>> 16) & 0xFF, (to >>> 16) & 0xFF, amount);
		final int g = channel((from >>> 8) & 0xFF, (to >>> 8) & 0xFF, amount);
		final int b = channel(from & 0xFF, to & 0xFF, amount);
		return (a << 24) | (r << 16) | (g << 8) | b;
	}

	private static int channel(final int from, final int to, final float amount) {
		return Math.max(0, Math.min(255, Math.round(from + ((to - from) * amount))));
	}
}
