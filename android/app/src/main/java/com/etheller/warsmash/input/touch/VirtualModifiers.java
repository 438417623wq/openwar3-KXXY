package com.etheller.warsmash.input.touch;

import com.badlogic.gdx.Input;

/**
 * The modifiers the layer and the pen hold for the player, since the game reads them from libGDX's own keyboard state,
 * which a touch never changes.
 * <p>
 * Three sources add up: the on-screen Shift of the native interface (down while a finger rests on it), the buttons of
 * the custom key layer (down while their key is pressed, which a locking button keeps pressed), and the pen's side
 * button. Each reports what it holds, and the game asks whether the modifier is down at all.
 * </p>
 */
public final class VirtualModifiers {
	public enum ShiftState {
		OFF, HELD
	}

	private static volatile boolean fingerShift;
	private static volatile boolean keyShift;
	private static volatile boolean keyCtrl;
	private static volatile boolean keyAlt;
	private static volatile boolean penButtonShift;
	private static volatile boolean penButtonCtrl;

	private VirtualModifiers() {
	}

	public static boolean isShiftDown() {
		return fingerShift || keyShift || penButtonShift;
	}

	public static ShiftState getShiftState() {
		return isShiftDown() ? ShiftState.HELD : ShiftState.OFF;
	}

	public static boolean isControlDown() {
		return keyCtrl || penButtonCtrl;
	}

	public static boolean isAltDown() {
		return keyAlt;
	}

	/** Whether the given modifier key is held, by any of the sources above. */
	public static boolean isDown(final int keycode) {
		switch (keycode) {
		case Input.Keys.SHIFT_LEFT:
		case Input.Keys.SHIFT_RIGHT:
			return isShiftDown();
		case Input.Keys.CONTROL_LEFT:
		case Input.Keys.CONTROL_RIGHT:
			return isControlDown();
		case Input.Keys.ALT_LEFT:
		case Input.Keys.ALT_RIGHT:
			return isAltDown();
		default:
			return false;
		}
	}

	/** The pen's side button acts as Shift or Ctrl while it is held, as the player chose; as drag it is no key. */
	static void setPenButtonHeld(final boolean held, final PenButton mode) {
		penButtonShift = held && (mode == PenButton.SHIFT);
		penButtonCtrl = held && (mode == PenButton.CTRL);
	}

	/** What is held now, to give a click later the way it was meant when it was made. */
	static int snapshot() {
		return (fingerShift ? 1 : 0) | (penButtonShift ? 2 : 0) | (penButtonCtrl ? 4 : 0) | (keyShift ? 8 : 0)
				| (keyCtrl ? 16 : 0) | (keyAlt ? 32 : 0);
	}

	static void restore(final int held) {
		fingerShift = (held & 1) != 0;
		penButtonShift = (held & 2) != 0;
		penButtonCtrl = (held & 4) != 0;
		keyShift = (held & 8) != 0;
		keyCtrl = (held & 16) != 0;
		keyAlt = (held & 32) != 0;
	}

	/** The on-screen Shift of the native interface holds the key while a finger rests on it. */
	public static void setShiftHeld(final boolean held) {
		fingerShift = held;
	}

	/**
	 * A custom key holds or lets go of a modifier. A key that is pressed and never released keeps the modifier down,
	 * which is what a locking button does.
	 */
	public static void setHeld(final int keycode, final boolean held) {
		switch (keycode) {
		case Input.Keys.SHIFT_LEFT:
		case Input.Keys.SHIFT_RIGHT:
			keyShift = held;
			break;
		case Input.Keys.CONTROL_LEFT:
		case Input.Keys.CONTROL_RIGHT:
			keyCtrl = held;
			break;
		case Input.Keys.ALT_LEFT:
		case Input.Keys.ALT_RIGHT:
			keyAlt = held;
			break;
		default:
			break;
		}
	}
}
