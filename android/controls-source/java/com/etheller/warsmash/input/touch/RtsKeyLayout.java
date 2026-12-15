package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import com.badlogic.gdx.utils.JsonReader;
import com.badlogic.gdx.utils.JsonValue;
import com.badlogic.gdx.utils.JsonWriter;

/**
 * A set of RTS keys with their places on the screen. It is saved as JSON with a version, so a layout made by an older
 * build still loads and a layout the player moved around survives restarts.
 *
 * <p>
 * Version 2 adds the modifier list and the trigger of each button. A version 1 layout still loads: its buttons become
 * taps, or holds when the old {@code hold} flag said so.
 * </p>
 */
public final class RtsKeyLayout {
	/**
	 * Bumped when a saved layout needs a nudge to look right in the new build: version 3 gave the default layer its
	 * pictures, so a layer saved before that is read with pictures on rather than left bare.
	 */
	private static final int VERSION = 3;
	/** Buttons keep this far from the screen edge, so one can always be grabbed again. */
	private static final float EDGE_MARGIN = 0.02f;

	private final List<RtsKeyBinding> keys = new ArrayList<>();

	public static RtsKeyLayout defaultLayout() {
		final RtsKeyLayout layout = new RtsKeyLayout();
		final float size = 44;
		final float left = 0.945f;
		final float right = 0.858f;
		// Kept in the upper half: the editor panel covers the bottom of the screen while a layout is arranged.
		float y = 0.56f;
		final float step = 0.09f;
		layout.add(key("lr", "L/R", RtsKeyBinding.TOGGLE_LR, null, RtsKeyBinding.Trigger.TAP, 54, left, y));
		layout.add(key("shift", "Shift", RtsKeyBinding.SHIFT, null, RtsKeyBinding.Trigger.LATCH, 46, left, y - step));
		layout.add(key("ctrl", "Ctrl", RtsKeyBinding.CTRL, null, RtsKeyBinding.Trigger.LATCH, 46, left, y - (step * 2)));
		layout.add(key("q", "Q", RtsKeyBinding.KEY_PREFIX + "Q", null, RtsKeyBinding.Trigger.TAP, size, left,
				y - (step * 3)));
		layout.add(key("w", "W", RtsKeyBinding.KEY_PREFIX + "W", null, RtsKeyBinding.Trigger.TAP, size, left,
				y - (step * 4)));
		layout.add(key("e", "E", RtsKeyBinding.KEY_PREFIX + "E", null, RtsKeyBinding.Trigger.TAP, size, left,
				y - (step * 5)));
		layout.add(key("esc", "Esc", RtsKeyBinding.KEY_PREFIX + "ESC", null, RtsKeyBinding.Trigger.TAP, 42, right, y));
		layout.add(key("tab", "Tab", RtsKeyBinding.KEY_PREFIX + "TAB", null, RtsKeyBinding.Trigger.TAP, 42, right,
				y - step));
		layout.add(key("g1", "1", RtsKeyBinding.GROUP_PREFIX + "1", null, RtsKeyBinding.Trigger.TAP, 42, right,
				y - (step * 2)));
		layout.add(key("g1c", "1", RtsKeyBinding.GROUP_PREFIX + "1", singleton(RtsKeyBinding.CTRL),
				RtsKeyBinding.Trigger.TAP, 42, right, y - (step * 3)));
		layout.add(key("g1s", "1", RtsKeyBinding.GROUP_PREFIX + "1", singleton(RtsKeyBinding.SHIFT),
				RtsKeyBinding.Trigger.TAP, 42, right, y - (step * 4)));
		layout.add(key("a", "A", RtsKeyBinding.KEY_PREFIX + "A", null, RtsKeyBinding.Trigger.TAP, 42, right,
				y - (step * 5)));
		return layout;
	}

	private static RtsKeyBinding key(final String id, final String label, final String action,
			final List<String> mods, final RtsKeyBinding.Trigger trigger, final float sizeDp, final float x,
			final float y) {
		final RtsKeyBinding binding = new RtsKeyBinding(id, label, action, mods, trigger,
				RtsKeyBinding.DEFAULT_HOLD_MS, x, y, sizeDp);
		// The default layer shows its pictures: a new player should not have to find the icon setting to see one, and
		// a key whose action suggests no picture still falls back to its own text.
		binding.textMode = RtsKeyBinding.TextMode.BOTH;
		return binding;
	}

	private static List<String> singleton(final String value) {
		final List<String> list = new ArrayList<>(1);
		list.add(value);
		return list;
	}

	public List<RtsKeyBinding> keys() {
		return Collections.unmodifiableList(this.keys);
	}

	public List<RtsKeyBinding> editableKeys() {
		return this.keys;
	}

	public boolean isEmpty() {
		return this.keys.isEmpty();
	}

	public RtsKeyBinding byId(final String id) {
		for (final RtsKeyBinding key : this.keys) {
			if (key.id.equals(id)) {
				return key;
			}
		}
		return null;
	}

	public void add(final RtsKeyBinding key) {
		this.keys.add(key);
	}

	public void remove(final RtsKeyBinding key) {
		this.keys.remove(key);
	}

	public void clear() {
		this.keys.clear();
	}

	public RtsKeyBinding duplicate(final RtsKeyBinding key) {
		final RtsKeyBinding copy = key.copy();
		copy.id = key.id + "-" + System.nanoTime();
		copy.x = Math.min(1 - EDGE_MARGIN, key.x + 0.06f);
		copy.y = Math.min(1 - EDGE_MARGIN, key.y + 0.06f);
		this.keys.add(copy);
		return copy;
	}

	/** @return the key under the point, or null; the topmost key wins when two overlap */
	public RtsKeyBinding at(final float screenX, final float screenY, final int screenWidth, final int screenHeight,
			final float density) {
		for (int i = this.keys.size() - 1; i >= 0; i--) {
			final RtsKeyBinding key = this.keys.get(i);
			final float half = (key.sizeDp * density) / 2;
			final float centreX = key.x * screenWidth;
			final float centreY = key.y * screenHeight;
			if ((screenX >= (centreX - half)) && (screenX <= (centreX + half)) && (screenY >= (centreY - half))
					&& (screenY <= (centreY + half))) {
				return key;
			}
		}
		return null;
	}

	/** Keeps a key whole on the screen after a drag, whatever the screen shape. */
	public static void clamp(final RtsKeyBinding key) {
		key.x = Math.max(EDGE_MARGIN, Math.min(1 - EDGE_MARGIN, key.x));
		key.y = Math.max(EDGE_MARGIN, Math.min(1 - EDGE_MARGIN, key.y));
	}

	public String toJson() {
		final JsonValue root = new JsonValue(JsonValue.ValueType.object);
		root.addChild("version", new JsonValue(VERSION));
		final JsonValue array = new JsonValue(JsonValue.ValueType.array);
		for (final RtsKeyBinding key : this.keys) {
			final JsonValue item = new JsonValue(JsonValue.ValueType.object);
			item.addChild("id", new JsonValue(key.id));
			item.addChild("label", new JsonValue(key.label));
			item.addChild("action", new JsonValue(key.action));
			item.addChild("x", new JsonValue(key.x));
			item.addChild("y", new JsonValue(key.y));
			item.addChild("size", new JsonValue(key.sizeDp));
			item.addChild("hold", new JsonValue(key.hold));
			item.addChild("trigger", new JsonValue(key.trigger.id));
			item.addChild("holdMs", new JsonValue(key.holdMs));
			if (!key.icon.isEmpty()) {
				item.addChild("icon", new JsonValue(key.icon));
			}
			if (!key.iconAlt.isEmpty()) {
				item.addChild("iconAlt", new JsonValue(key.iconAlt));
			}
			if (key.textMode != RtsKeyBinding.TextMode.TEXT) {
				item.addChild("textMode", new JsonValue(key.textMode.id));
			}
			if (!key.skin.isDefault()) {
				key.skin.write(item);
			}
			if (!key.mods.isEmpty()) {
				final JsonValue mods = new JsonValue(JsonValue.ValueType.array);
				for (final String mod : key.mods) {
					mods.addChild(new JsonValue(mod));
				}
				item.addChild("mods", mods);
			}
			array.addChild(item);
		}
		root.addChild("keys", array);
		return root.toJson(JsonWriter.OutputType.json);
	}

	/** @return the saved layout, or the fallback when the text is missing or unreadable */
	public static RtsKeyLayout fromJson(final String text, final RtsKeyLayout fallback) {
		final RtsKeyLayout layout = read(text);
		if (layout == null) {
			return fallback;
		}
		return layout.isEmpty() ? fallback : layout;
	}

	/** @return the layout in the text, or null when the text holds no layout at all */
	public static RtsKeyLayout read(final String text) {
		if ((text == null) || text.trim().isEmpty()) {
			return null;
		}
		try {
			final JsonValue root = new JsonReader().parse(text);
			final JsonValue array = root.get("keys");
			if (array == null) {
				return null;
			}
			final RtsKeyLayout layout = new RtsKeyLayout();
			final int version = root.getInt("version", 1);
			for (JsonValue item = array.child; item != null; item = item.next) {
				final boolean oldHold = item.getBoolean("hold", false);
				final RtsKeyBinding.Trigger trigger = RtsKeyBinding.Trigger.parse(item.getString("trigger", null),
						oldHold ? RtsKeyBinding.Trigger.LATCH : RtsKeyBinding.Trigger.TAP);
				final RtsKeyBinding key = new RtsKeyBinding(item.getString("id", "key-" + layout.keys.size()),
						item.getString("label", "?"), item.getString("action", RtsKeyBinding.KEY_PREFIX + "Q"),
						readMods(item), trigger, item.getInt("holdMs", RtsKeyBinding.DEFAULT_HOLD_MS),
						item.getFloat("x", 0.9f), item.getFloat("y", 0.5f), item.getFloat("size", 46));
				clamp(key);
				key.icon = item.getString("icon", "");
				key.iconAlt = item.getString("iconAlt", "");
				key.textMode = RtsKeyBinding.TextMode.parse(item.getString("textMode", null),
						RtsKeyBinding.TextMode.TEXT);
				if ((version < 3) && key.icon.isEmpty()) {
					// A layer saved before keys had pictures shows them now; the player can still set a key back to
					// text alone, and from this version on that choice is what gets saved.
					key.textMode = RtsKeyBinding.TextMode.BOTH;
				}
				key.skin = RtsKeySkin.read(item, key.skin);
				layout.add(key);
			}
			return layout;
		}
		catch (final RuntimeException e) {
			return null;
		}
	}

	private static List<String> readMods(final JsonValue item) {
		final JsonValue mods = item.get("mods");
		if ((mods == null) || !mods.isArray()) {
			return Collections.emptyList();
		}
		final List<String> list = new ArrayList<>();
		for (JsonValue mod = mods.child; mod != null; mod = mod.next) {
			list.add(mod.asString());
		}
		return list;
	}
}
