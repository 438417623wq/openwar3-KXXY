package com.etheller.warsmash.input.touch;

import com.badlogic.gdx.Input;

/** LOL binds keys to the current command-card cells, never to cached ability identities. */
public final class LolCommandGrid {

	public static final int SLOT_COUNT = 8;
	private static final int[] KEYS = { Input.Keys.Q, Input.Keys.W, Input.Keys.E, Input.Keys.R,
			Input.Keys.G, Input.Keys.C, Input.Keys.F, Input.Keys.D };
	private static final char[] LETTERS = { 'Q', 'W', 'E', 'R', 'G', 'C', 'F', 'D' };

	private LolCommandGrid() { }

	public static int slotForKey(final int keycode) {
		for (int i = 0; i < KEYS.length; i++) {
			if (KEYS[i] == keycode) return i;
		}
		return -1;
	}

	public static int row(final int slot) {
		return valid(slot) ? (slot < 4 ? 2 : 1) : -1;
	}

	public static int column(final int slot) {
		return valid(slot) ? slot % 4 : -1;
	}

	public static int keycode(final int slot) {
		return valid(slot) ? KEYS[slot] : Input.Keys.UNKNOWN;
	}

	public static char letter(final int slot) {
		return valid(slot) ? LETTERS[slot] : '\0';
	}

	public static int slotForCell(final int row, final int column) {
		return (column >= 0 && column < 4 && (row == 1 || row == 2))
				? column + (row == 1 ? 4 : 0) : -1;
	}

	/** Returns the live value, so a multi-stage spell or form replacement stays in the same key's cell. */
	public static <T> T current(final T[][] cells, final int slot) {
		final int row = row(slot), column = column(slot);
		return cells == null || row < 0 || row >= cells.length || cells[row] == null
				|| column >= cells[row].length ? null : cells[row][column];
	}

	public static int[] keys() { return KEYS.clone(); }

	private static boolean valid(final int slot) { return slot >= 0 && slot < SLOT_COUNT; }
}
