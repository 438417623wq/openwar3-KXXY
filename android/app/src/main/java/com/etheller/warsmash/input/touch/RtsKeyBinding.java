package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import com.badlogic.gdx.Input;

/**
 * One button of the RTS key layer: where it sits, how big it is and what pressing it does. Positions are fractions of
 * the screen, so a layout made on a phone still lands in the same place on a tablet; the size is kept in dp and turned
 * into pixels by the platform, which also keeps the layout independent of the screen density.
 *
 * <p>
 * A button can carry modifiers, so one tap sends Ctrl+1 or Shift+Q, and it can say how a resting finger behaves: a tap
 * fires at once, a hold keeps the key down, and a long press waits before firing so a brush past the key does nothing.
 * </p>
 */
public final class RtsKeyBinding {
	public static final String SHIFT = "SHIFT";
	public static final String CTRL = "CTRL";
	public static final String ALT = "ALT";
	public static final String MOUSE_LEFT = "MOUSE_LEFT";
	public static final String MOUSE_RIGHT = "MOUSE_RIGHT";
	public static final String MOUSE_MIDDLE = "MOUSE_MIDDLE";
	public static final String TOGGLE_LR = "TOGGLE_LR";
	public static final String KEY_PREFIX = "KEY:";
	public static final String GROUP_PREFIX = "GROUP:";
	/** How long a finger rests before a long press button fires, unless the button says otherwise. */
	public static final int DEFAULT_HOLD_MS = 400;
	public static final int MIN_HOLD_MS = 150;
	public static final int MAX_HOLD_MS = 600;
	/** How much one press of the plus or minus step in the editor moves the hold time. */
	public static final int HOLD_STEP_MS = 50;

	/** What a finger resting on the button means. */
	public enum Trigger {
		/** Fires at once, whether the finger stays or not. */
		TAP("tap"),
		/**
		 * A tap locks the key down and a second tap lets it go, so Shift stays held while the player selects, the way a
		 * locked key on a keyboard does. The identifier stays "hold" so layouts made before the change keep loading.
		 */
		LATCH("hold"),
		/** Fires only after the finger has rested for {@link RtsKeyBinding#holdMs}. */
		LONG_PRESS("long");

		public final String id;

		Trigger(final String id) {
			this.id = id;
		}

		public static Trigger parse(final String id, final Trigger fallback) {
			if (id != null) {
				for (final Trigger trigger : values()) {
					if (trigger.id.equalsIgnoreCase(id)) {
						return trigger;
					}
				}
			}
			return fallback;
		}
	}

	/** What a button shows: its text, an icon, or both. */
	public enum TextMode {
		TEXT("text"), ICON("icon"), BOTH("both");

		public final String id;

		TextMode(final String id) {
			this.id = id;
		}

		public static TextMode parse(final String id, final TextMode fallback) {
			if (id != null) {
				for (final TextMode mode : values()) {
					if (mode.id.equalsIgnoreCase(id)) {
						return mode;
					}
				}
			}
			return fallback;
		}
	}

	public String id;
	public String label;
	public String action;
	/**
	 * The icon drawn on the button: an id of the built-in set, "file:name" for a picture the player picked, or empty to
	 * let the catalogue pick one from the action.
	 */
	public String icon = "";
	/**
	 * The second picture, worn while a key that swaps between the two mouse buttons is in its right-hand state. It is
	 * only read for {@link #TOGGLE_LR}; empty means the built-in right button, which is also what an older layout gets.
	 */
	public String iconAlt = "";
	public TextMode textMode = TextMode.TEXT;
	/** Outline and colours of this button; a layout carries its own look so it reads the same on another device. */
	public RtsKeySkin skin = new RtsKeySkin();
	/** Modifiers sent before the action; any mix of {@link #SHIFT}, {@link #CTRL} and {@link #ALT}. */
	public final List<String> mods = new ArrayList<>();
	public Trigger trigger = Trigger.TAP;
	public int holdMs = DEFAULT_HOLD_MS;
	/** Centre of the button, 0..1 from the left and from the top of the screen. */
	public float x;
	public float y;
	public float sizeDp;
	/** Kept in step with {@link #trigger}, so a build that predates the trigger field reads the layout as it expects. */
	public boolean hold;

	public RtsKeyBinding() {
	}

	public RtsKeyBinding(final String id, final String label, final String action, final float x, final float y,
			final float sizeDp, final boolean hold) {
		this(id, label, action, Collections.<String>emptyList(), hold ? Trigger.LATCH : Trigger.TAP, DEFAULT_HOLD_MS, x,
				y, sizeDp);
	}

	public RtsKeyBinding(final String id, final String label, final String action, final List<String> mods,
			final Trigger trigger, final int holdMs, final float x, final float y, final float sizeDp) {
		this.id = id;
		this.label = label;
		this.action = action;
		if (mods != null) {
			for (final String mod : mods) {
				if (isModifier(mod) && !this.mods.contains(mod)) {
					this.mods.add(mod);
				}
			}
		}
		setTrigger(trigger);
		this.holdMs = clampHoldMs(holdMs);
		this.x = x;
		this.y = y;
		this.sizeDp = sizeDp;
	}

	public void setTrigger(final Trigger trigger) {
		this.trigger = (trigger == null) ? Trigger.TAP : trigger;
		this.hold = this.trigger == Trigger.LATCH;
	}

	public void setMods(final List<String> mods) {
		this.mods.clear();
		if (mods != null) {
			for (final String mod : mods) {
				if (isModifier(mod) && !this.mods.contains(mod)) {
					this.mods.add(mod);
				}
			}
		}
	}

	public boolean hasModifiers() {
		return !this.mods.isEmpty();
	}

	public boolean hasModifier(final String modifier) {
		return this.mods.contains(modifier);
	}

	public static int clampHoldMs(final int holdMs) {
		return Math.max(MIN_HOLD_MS, Math.min(MAX_HOLD_MS, holdMs));
	}

	public static boolean isModifier(final String action) {
		return SHIFT.equals(action) || CTRL.equals(action) || ALT.equals(action);
	}

	/** Whether a button of this trigger can stay down after the finger lifts. */
	public boolean canLock(final String action) {
		return (this.trigger == Trigger.LATCH) && isLockable(action);
	}

	/** A mouse button or the left/right switch happens at once, so there is nothing for a lock to hold. */
	public static boolean isInstant(final String action) {
		return MOUSE_LEFT.equals(action) || MOUSE_RIGHT.equals(action) || MOUSE_MIDDLE.equals(action)
				|| TOGGLE_LR.equals(action);
	}

	/** A control group button presses its digit once; holding the digit down does nothing a second time. */
	public static boolean isGroupAction(final String action) {
		return (action != null) && action.startsWith(GROUP_PREFIX);
	}

	/** Whether a key of this action can be held down at all: a click is over at once, and a digit has nothing to hold. */
	public static boolean isLockable(final String action) {
		return !isInstant(action) && !isGroupAction(action);
	}

	/**
	 * Whether a trigger means anything for an action. A key that is nothing but a modifier has to stay down to be of
	 * any use — pressed and lifted in the same moment it is invisible to the game — so only the latch is offered for
	 * it, and a digit that fires once cannot be latched.
	 */
	public static boolean triggerAllowed(final String action, final Trigger trigger) {
		if (trigger == null) {
			return false;
		}
		switch (trigger) {
		case LATCH:
			return isLockable(action);
		default:
			return !isModifier(action);
		}
	}

	/** The trigger an action falls back to: a modifier is held, everything else fires on the tap. */
	public static Trigger defaultTrigger(final String action) {
		return isModifier(action) ? Trigger.LATCH : Trigger.TAP;
	}

	/** The trigger that will actually be used, so a layout written by an older build still acts as it should. */
	public Trigger effectiveTrigger() {
		return triggerAllowed(this.action, this.trigger) ? this.trigger : defaultTrigger(this.action);
	}

	/** The four direction keys and the camera's other pan keys, which need to stay down long enough to be seen. */
	public static boolean isPanKey(final int keycode) {
		return (keycode == Input.Keys.UP) || (keycode == Input.Keys.DOWN) || (keycode == Input.Keys.LEFT)
				|| (keycode == Input.Keys.RIGHT) || (keycode == Input.Keys.INSERT)
				|| (keycode == Input.Keys.FORWARD_DEL);
	}

	/** The libGDX key a modifier stands for, or 0 when the text is not a modifier. */
	public static int modifierCode(final String modifier) {
		if (SHIFT.equals(modifier)) {
			return Input.Keys.SHIFT_LEFT;
		}
		if (CTRL.equals(modifier)) {
			return Input.Keys.CONTROL_LEFT;
		}
		if (ALT.equals(modifier)) {
			return Input.Keys.ALT_LEFT;
		}
		return 0;
	}

	/** The modifiers this button presses before its action, in the order they go down. */
	public List<Integer> modifierCodes() {
		if (this.mods.isEmpty()) {
			return Collections.emptyList();
		}
		final List<Integer> codes = new ArrayList<>(this.mods.size());
		for (final String mod : this.mods) {
			final int code = modifierCode(mod);
			if (code != 0) {
				codes.add(code);
			}
		}
		return codes;
	}

	/** The key the action itself presses, or 0 when it presses none. */
	public int mainKeyCode() {
		return keyCode(this.action);
	}

	/** What the button shows: the left/right state, or its label with a short modifier prefix such as "C1". */
	public String displayLabel(final boolean rightButtonMode) {
		if (TOGGLE_LR.equals(this.action)) {
			return rightButtonMode ? "R" : "L";
		}
		final String base = ((this.label == null) || this.label.isEmpty()) ? "?" : this.label;
		if (this.mods.isEmpty()) {
			return base;
		}
		final StringBuilder prefix = new StringBuilder(this.mods.size());
		for (final String mod : this.mods) {
			if (SHIFT.equals(mod)) {
				prefix.append('S');
			}
			else if (CTRL.equals(mod)) {
				prefix.append('C');
			}
			else if (ALT.equals(mod)) {
				prefix.append('A');
			}
		}
		return prefix.append(base).toString();
	}

	/** What the button shows while it does something other than its label, or null to keep the label. */
	public String currentLabel(final boolean rightButtonMode) {
		return displayLabel(rightButtonMode);
	}

	/**
	 * @return the libGDX key the action presses, or 0 when it presses none
	 */
	public static int keyCode(final String action) {
		if (action == null) {
			return 0;
		}
		if (action.startsWith(GROUP_PREFIX)) {
			final String group = action.substring(GROUP_PREFIX.length()).trim();
			return groupNumber(group);
		}
		if (action.startsWith(KEY_PREFIX)) {
			return RtsKeyCatalog.codeFor(action.substring(KEY_PREFIX.length()).trim());
		}
		return modifierCode(action);
	}

	private static int groupNumber(final String group) {
		if (group.isEmpty()) {
			return 0;
		}
		final char digit = group.charAt(0);
		if ((digit >= '1') && (digit <= '9')) {
			return Input.Keys.NUM_1 + (digit - '1');
		}
		if (digit == '0') {
			return Input.Keys.NUM_0;
		}
		return 0;
	}

	RtsKeyBinding copy() {
		final RtsKeyBinding copy = new RtsKeyBinding(this.id, this.label, this.action, this.mods, this.trigger,
				this.holdMs, this.x, this.y, this.sizeDp);
		copy.icon = this.icon;
		copy.iconAlt = this.iconAlt;
		copy.textMode = this.textMode;
		copy.skin = this.skin.copy();
		return copy;
	}

	/** Whether the button draws an icon at all, which depends on the mode and on an icon being known. */
	public boolean showsIcon() {
		return (this.textMode != TextMode.TEXT) && !this.icon.isEmpty();
	}

	/** Whether this key swaps between the two mouse buttons, which is the one action that carries two pictures. */
	public boolean swapsMouseButtons() {
		return TOGGLE_LR.equals(this.action);
	}

	/** Whether the button draws its text at all. */
	public boolean showsText() {
		return this.textMode != TextMode.ICON;
	}
}
