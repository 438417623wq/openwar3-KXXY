package com.etheller.warsmash.input.touch;

/**
 * How the player drives the game: with a mouse and keyboard, by the original touch gestures, or with the RTS touch
 * scheme where one finger sweeps the camera and a held finger draws the selection box. The choice decides what
 * fingers and the pen mean on every platform; a real mouse and keyboard keep working the same under every scheme.
 */
public enum ControlScheme {
	// AutoLR is a standalone finger scheme in KXXY 7625b804, not a native Touch sublayout.
	MOUSE_KEYBOARD("Mouse"), TOUCH("Touch"), RTS("RTS"), MOBA("Moba"), RPG("Rpg"), AUTO_LR("AutoLR");

	public final String iniValue;

	ControlScheme(final String iniValue) {
		this.iniValue = iniValue;
	}

	/** Whether fingers drive the game directly, which is true of every scheme but the mouse one. */
	public boolean usesFingers() {
		return this != MOUSE_KEYBOARD;
	}

	/** Whether raw finger events are routed to an on-screen mobile control HUD (MOBA or RPG). */
	public boolean usesMobileControls() {
		return (this == MOBA) || (this == RPG);
	}

	/** Upstream touch layouts are sublayouts of native touch, never of the custom controllers. */
	public boolean usesNativeTouchLayout() {
		return this == TOUCH;
	}

	/** @return the scheme the text names, or the fallback for a missing or unknown value */
	public static ControlScheme parse(final String value, final ControlScheme fallback) {
		if (value != null) {
			for (final ControlScheme scheme : values()) {
				if (scheme.iniValue.equalsIgnoreCase(value.trim())) {
					return scheme;
				}
			}
		}
		return fallback;
	}
}
