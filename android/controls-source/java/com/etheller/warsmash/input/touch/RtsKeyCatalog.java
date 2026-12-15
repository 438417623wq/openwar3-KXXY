package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import com.badlogic.gdx.Input;

/**
 * Every key a custom RTS button can send, grouped the way a keyboard is laid out rather than as one long list. The
 * editor builds its grid from here, and {@link RtsKeyBinding#keyCode(String)} turns a stored name back into a libGDX
 * code, so a layout saved on one build keeps working on the next.
 */
public final class RtsKeyCatalog {
	public static final String COMMON = "common";
	public static final String LETTER = "letter";
	public static final String DIGIT = "digit";
	public static final String FUNCTION = "function";
	public static final String DIRECTION = "direction";
	public static final String SYMBOL = "symbol";
	public static final String NUMPAD = "numpad";
	public static final String MOUSE = "mouse";
	public static final String GROUP = "group";

	public static final class Entry {
		public final String group;
		public final String label;
		public final String action;
		/** The name stored after {@code KEY:}, or null for an action that is not a plain key. */
		public final String keyName;

		Entry(final String group, final String label, final String action, final String keyName) {
			this.group = group;
			this.label = label;
			this.action = action;
			this.keyName = keyName;
		}

		public boolean isKey() {
			return this.keyName != null;
		}
	}

	private static final List<Entry> ENTRIES = new ArrayList<>();
	private static final Map<String, Entry> BY_ACTION = new LinkedHashMap<>();
	private static final Map<String, Integer> CODES = new LinkedHashMap<>();
	private static final Map<String, String> GROUP_LABELS = new LinkedHashMap<>();
	private static final Map<Integer, String> KEY_LABELS = new LinkedHashMap<>();

	static {
		GROUP_LABELS.put(COMMON, "常用");
		GROUP_LABELS.put(LETTER, "字母");
		GROUP_LABELS.put(DIGIT, "数字");
		GROUP_LABELS.put(FUNCTION, "功能");
		GROUP_LABELS.put(DIRECTION, "方向");
		GROUP_LABELS.put(SYMBOL, "符号");
		GROUP_LABELS.put(NUMPAD, "小键盘");
		GROUP_LABELS.put(MOUSE, "鼠标");
		GROUP_LABELS.put(GROUP, "编队");

		key(COMMON, "Q", "Q", Input.Keys.Q);
		key(COMMON, "W", "W", Input.Keys.W);
		key(COMMON, "E", "E", Input.Keys.E);
		key(COMMON, "R", "R", Input.Keys.R);
		key(COMMON, "T", "T", Input.Keys.T);
		key(COMMON, "Tab", "TAB", Input.Keys.TAB);
		key(COMMON, "Esc", "ESC", Input.Keys.ESCAPE);
		key(COMMON, "Space", "SPACE", Input.Keys.SPACE);
		key(COMMON, "Enter", "ENTER", Input.Keys.ENTER);
		modifier(COMMON, "Shift", RtsKeyBinding.SHIFT);
		modifier(COMMON, "Ctrl", RtsKeyBinding.CTRL);
		modifier(COMMON, "Alt", RtsKeyBinding.ALT);

		for (char c = 'A'; c <= 'Z'; c++) {
			key(LETTER, String.valueOf(c), String.valueOf(c), Input.Keys.A + (c - 'A'));
		}

		for (int i = 0; i <= 9; i++) {
			final int code = (i == 0) ? Input.Keys.NUM_0 : (Input.Keys.NUM_1 + (i - 1));
			key(DIGIT, String.valueOf(i), String.valueOf(i), code);
		}

		for (int i = 1; i <= 12; i++) {
			key(FUNCTION, "F" + i, "F" + i, Input.Keys.F1 + (i - 1));
		}
		key(FUNCTION, "Insert", "INSERT", Input.Keys.INSERT);
		key(FUNCTION, "Delete", "DELETE", Input.Keys.FORWARD_DEL);
		key(FUNCTION, "Home", "HOME", Input.Keys.HOME);
		key(FUNCTION, "End", "END", Input.Keys.END);
		key(FUNCTION, "PgUp", "PAGE_UP", Input.Keys.PAGE_UP);
		key(FUNCTION, "PgDn", "PAGE_DOWN", Input.Keys.PAGE_DOWN);

		key(DIRECTION, "↑", "UP", Input.Keys.UP);
		key(DIRECTION, "↓", "DOWN", Input.Keys.DOWN);
		key(DIRECTION, "←", "LEFT", Input.Keys.LEFT);
		key(DIRECTION, "→", "RIGHT", Input.Keys.RIGHT);

		key(SYMBOL, "-", "MINUS", Input.Keys.MINUS);
		key(SYMBOL, "=", "EQUALS", Input.Keys.EQUALS);
		key(SYMBOL, "[", "LEFT_BRACKET", Input.Keys.LEFT_BRACKET);
		key(SYMBOL, "]", "RIGHT_BRACKET", Input.Keys.RIGHT_BRACKET);
		key(SYMBOL, "\\", "BACKSLASH", Input.Keys.BACKSLASH);
		key(SYMBOL, ";", "SEMICOLON", Input.Keys.SEMICOLON);
		key(SYMBOL, "'", "APOSTROPHE", Input.Keys.APOSTROPHE);
		key(SYMBOL, ",", "COMMA", Input.Keys.COMMA);
		key(SYMBOL, ".", "PERIOD", Input.Keys.PERIOD);
		key(SYMBOL, "/", "SLASH", Input.Keys.SLASH);
		key(SYMBOL, "`", "GRAVE", Input.Keys.GRAVE);

		for (int i = 0; i <= 9; i++) {
			key(NUMPAD, "Num" + i, "NUMPAD_" + i, Input.Keys.NUMPAD_0 + i);
		}
		key(NUMPAD, "Num+", "NUMPAD_ADD", Input.Keys.NUMPAD_ADD);
		key(NUMPAD, "Num-", "NUMPAD_SUBTRACT", Input.Keys.NUMPAD_SUBTRACT);
		key(NUMPAD, "Num*", "NUMPAD_MULTIPLY", Input.Keys.NUMPAD_MULTIPLY);
		key(NUMPAD, "Num/", "NUMPAD_DIVIDE", Input.Keys.NUMPAD_DIVIDE);
		key(NUMPAD, "Num.", "NUMPAD_DOT", Input.Keys.NUMPAD_DOT);
		key(NUMPAD, "NumEnter", "NUMPAD_ENTER", Input.Keys.NUMPAD_ENTER);

		actionOnly(MOUSE, "左键", RtsKeyBinding.MOUSE_LEFT);
		actionOnly(MOUSE, "右键", RtsKeyBinding.MOUSE_RIGHT);
		actionOnly(MOUSE, "中键", RtsKeyBinding.MOUSE_MIDDLE);
		actionOnly(MOUSE, "L/R", RtsKeyBinding.TOGGLE_LR);

		for (int i = 1; i <= 9; i++) {
			actionOnly(GROUP, String.valueOf(i), RtsKeyBinding.GROUP_PREFIX + i);
		}
		actionOnly(GROUP, "0", RtsKeyBinding.GROUP_PREFIX + "0");

		registerByAction();
	}

	private RtsKeyCatalog() {
	}

	private static void key(final String group, final String label, final String name, final int code) {
		final Entry entry = new Entry(group, label, RtsKeyBinding.KEY_PREFIX + name, name);
		ENTRIES.add(entry);
		CODES.put(name, code);
		KEY_LABELS.put(code, label);
	}

	private static void modifier(final String group, final String label, final String action) {
		final Entry entry = new Entry(group, label, action, null);
		ENTRIES.add(entry);
	}

	private static void actionOnly(final String group, final String label, final String action) {
		ENTRIES.add(new Entry(group, label, action, null));
	}

	/** The groups in the order the editor shows them. */
	public static List<String> groups() {
		return Collections.unmodifiableList(new ArrayList<>(GROUP_LABELS.keySet()));
	}

	public static String groupLabel(final String group) {
		final String label = GROUP_LABELS.get(group);
		return (label == null) ? group : label;
	}

	public static List<Entry> of(final String group) {
		final List<Entry> result = new ArrayList<>();
		for (final Entry entry : ENTRIES) {
			if (entry.group.equals(group)) {
				result.add(entry);
			}
		}
		return result;
	}

	/** @return every entry whose label contains the text, ignoring case; used by the search box */
	public static List<Entry> search(final String text) {
		final String needle = (text == null) ? "" : text.trim().toLowerCase(Locale.ROOT);
		if (needle.isEmpty()) {
			return Collections.emptyList();
		}
		final List<Entry> result = new ArrayList<>();
		for (final Entry entry : ENTRIES) {
			if (entry.label.toLowerCase(Locale.ROOT).contains(needle)
					|| ((entry.keyName != null) && entry.keyName.toLowerCase(Locale.ROOT).contains(needle))) {
				result.add(entry);
			}
		}
		return result;
	}

	public static Entry byAction(final String action) {
		return BY_ACTION.get(action);
	}

	/** @return the libGDX key a stored name stands for, or 0 when the name is unknown */
	public static int codeFor(final String name) {
		if ((name == null) || name.isEmpty()) {
			return 0;
		}
		final Integer code = CODES.get(name.trim().toUpperCase(Locale.ROOT));
		return (code == null) ? 0 : code.intValue();
	}

	/** @return how a stored name is shown on a button, falling back to the name itself */
	public static String labelFor(final String name) {
		final int code = codeFor(name);
		final String label = KEY_LABELS.get(Integer.valueOf(code));
		return (label == null) ? name : label;
	}

	/** @return the name for a physical key the player just pressed, or null when the key is not offered */
	public static String nameForCode(final int code) {
		for (final Map.Entry<String, Integer> entry : CODES.entrySet()) {
			if (entry.getValue().intValue() == code) {
				return entry.getKey();
			}
		}
		return null;
	}

	/** @return how a whole action reads in the editor, for example "Ctrl + 1" or "左键" */
	public static String describe(final String action) {
		if (action == null) {
			return "无";
		}
		if (action.startsWith(RtsKeyBinding.KEY_PREFIX)) {
			return labelFor(action.substring(RtsKeyBinding.KEY_PREFIX.length()));
		}
		if (action.startsWith(RtsKeyBinding.GROUP_PREFIX)) {
			return "编队 " + action.substring(RtsKeyBinding.GROUP_PREFIX.length());
		}
		if (RtsKeyBinding.MOUSE_LEFT.equals(action)) {
			return "左键";
		}
		if (RtsKeyBinding.MOUSE_RIGHT.equals(action)) {
			return "右键";
		}
		if (RtsKeyBinding.MOUSE_MIDDLE.equals(action)) {
			return "中键";
		}
		if (RtsKeyBinding.TOGGLE_LR.equals(action)) {
			return "L/R 切换";
		}
		if (RtsKeyBinding.SHIFT.equals(action)) {
			return "Shift";
		}
		if (RtsKeyBinding.CTRL.equals(action)) {
			return "Ctrl";
		}
		if (RtsKeyBinding.ALT.equals(action)) {
			return "Alt";
		}
		return action;
	}

	private static void registerByAction() {
		for (final Entry entry : ENTRIES) {
			BY_ACTION.put(entry.action, entry);
		}
	}
}
