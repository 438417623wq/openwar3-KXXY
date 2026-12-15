package com.etheller.warsmash.input.touch;

import com.badlogic.gdx.utils.JsonValue;

/**
 * How one button of the key layer looks: its outline, its colours and which of them change while it is held. A skin is
 * kept with the key rather than in the view, so a layout carries its look to another device and the editor can show a
 * button before the platform makes one.
 *
 * <p>
 * A theme is only a starting point: picking one copies its colours into the key, and every colour can then be changed
 * on its own. That keeps the layout file flat (no theme registry to keep in step) while still letting a player start
 * from something that looks right.
 * </p>
 */
public final class RtsKeySkin {
	/** The outline a button is drawn with. A diamond would need a rotated hit test for no gain, so it is not offered. */
	public enum Shape {
		CIRCLE("circle"), ROUNDED("rounded"), CAPSULE("capsule"), SQUARE("square");

		public final String id;

		Shape(final String id) {
			this.id = id;
		}

		public static Shape parse(final String id, final Shape fallback) {
			if (id != null) {
				for (final Shape shape : values()) {
					if (shape.id.equalsIgnoreCase(id)) {
						return shape;
					}
				}
			}
			return fallback;
		}
	}

	/** A named starting point for the colours below. */
	public static final class Theme {
		public final String id;
		public final String label;
		public final int background;
		public final int border;
		public final int text;
		public final int pressed;
		public final int pressedText;

		Theme(final String id, final String label, final int background, final int border, final int text,
				final int pressed, final int pressedText) {
			this.id = id;
			this.label = label;
			this.background = background;
			this.border = border;
			this.text = text;
			this.pressed = pressed;
			this.pressedText = pressedText;
		}
	}

	public static final String THEME_DARK = "dark";
	public static final String THEME_AMBER = "amber";
	public static final String THEME_VIOLET = "violet";
	public static final String THEME_GREEN = "green";
	public static final String THEME_GLASS = "glass";

	public static final Theme[] THEMES = { new Theme(THEME_DARK, "暗青", 0xC8121A1D, 0x662FD8CB, 0xFFE8F1F2,
			0xF22FD8CB, 0xFF06181A), new Theme(THEME_AMBER, "琥珀", 0xD2201710, 0x80FFB74D, 0xFFFFE9D0, 0xF5FFB74D,
			0xFF2A1A05), new Theme(THEME_VIOLET, "紫罗兰", 0xD21B1426, 0x80B98CFF, 0xFFF1E9FF, 0xF5B98CFF, 0xFF1A0E2E),
			new Theme(THEME_GREEN, "苔绿", 0xD2121F18, 0x8073D68C, 0xFFE7F7EC, 0xF573D68C, 0xFF07230F),
			new Theme(THEME_GLASS, "玻璃", 0x66101819, 0x99FFFFFF, 0xFFFFFFFF, 0xCCFFFFFF, 0xFF101819) };

	public String theme = THEME_DARK;
	public Shape shape = Shape.ROUNDED;
	/** How round a {@link Shape#ROUNDED} button is, as a percentage of half its shorter side. */
	public int radiusPercent = 32;
	/**
	 * How solid the button is drawn, as a percentage. A player who wants to see the map through their keys turns this
	 * down; the colours keep their own transparency, and this scales it.
	 */
	public int opacityPercent = 100;
	public int background = THEMES[0].background;
	public int border = THEMES[0].border;
	public int text = THEMES[0].text;
	public int pressed = THEMES[0].pressed;
	public int pressedText = THEMES[0].pressedText;

	public RtsKeySkin() {
	}

	public static Theme themeFor(final String id) {
		for (final Theme theme : THEMES) {
			if (theme.id.equals(id)) {
				return theme;
			}
		}
		return THEMES[0];
	}

	public boolean isDefault() {
		final Theme base = THEMES[0];
		return THEME_DARK.equals(this.theme) && (this.shape == Shape.ROUNDED) && (this.radiusPercent == 32)
				&& (this.opacityPercent == 100) && (this.background == base.background)
				&& (this.border == base.border) && (this.text == base.text) && (this.pressed == base.pressed)
				&& (this.pressedText == base.pressedText);
	}

	/** Copies a theme's colours into this skin; the shape stays as it was, since it is not a colour. */
	public void applyTheme(final String id) {
		final Theme chosen = themeFor(id);
		this.theme = chosen.id;
		this.background = chosen.background;
		this.border = chosen.border;
		this.text = chosen.text;
		this.pressed = chosen.pressed;
		this.pressedText = chosen.pressedText;
	}

	public void setBackground(final int color) {
		this.background = color;
		this.theme = "";
	}

	public void setBorder(final int color) {
		this.border = color;
		this.theme = "";
	}

	public void setText(final int color) {
		this.text = color;
		this.theme = "";
	}

	public void setPressed(final int color) {
		this.pressed = color;
		this.theme = "";
	}

	public void setPressedText(final int color) {
		this.pressedText = color;
		this.theme = "";
	}

	/** The corner radius in pixels of the current shape for a button of this size. */
	public float radiusPx(final float width, final float height) {
		final float shorter = Math.min(width, height);
		switch (this.shape) {
		case CIRCLE:
			return shorter / 2f;
		case CAPSULE:
			return shorter / 2f;
		case SQUARE:
			return Math.max(1f, shorter * 0.04f);
		default:
			return shorter * (Math.max(0, Math.min(50, this.radiusPercent)) / 100f);
		}
	}

	/** Whether a point inside the button's box is inside the drawn outline, so a corner of a circle is not a hit. */
	public boolean contains(final float localX, final float localY, final float width, final float height) {
		if ((localX < 0) || (localY < 0) || (localX > width) || (localY > height)) {
			return false;
		}
		final float radius = radiusPx(width, height);
		final float cx = width / 2f;
		final float cy = height / 2f;
		if (this.shape == Shape.CIRCLE) {
			final float dx = localX - cx;
			final float dy = localY - cy;
			return ((dx * dx) + (dy * dy)) <= ((cx * cx) + 1);
		}
		if ((radius <= 0) || (this.shape == Shape.SQUARE)) {
			return true;
		}
		// A rounded box: the corners are the only places a click can sit outside the outline.
		final float innerX = Math.max(radius, Math.min(width - radius, localX));
		final float innerY = Math.max(radius, Math.min(height - radius, localY));
		final float dx = localX - innerX;
		final float dy = localY - innerY;
		return ((dx * dx) + (dy * dy)) <= ((radius * radius) + 1);
	}

	public RtsKeySkin copy() {
		final RtsKeySkin copy = new RtsKeySkin();
		copy.theme = this.theme;
		copy.shape = this.shape;
		copy.radiusPercent = this.radiusPercent;
		copy.opacityPercent = this.opacityPercent;
		copy.background = this.background;
		copy.border = this.border;
		copy.text = this.text;
		copy.pressed = this.pressed;
		copy.pressedText = this.pressedText;
		return copy;
	}

	public void write(final JsonValue item) {
		item.addChild("skinTheme", new JsonValue(this.theme));
		item.addChild("shape", new JsonValue(this.shape.id));
		item.addChild("radius", new JsonValue(this.radiusPercent));
		item.addChild("opacity", new JsonValue(this.opacityPercent));
		item.addChild("bg", new JsonValue(this.background));
		item.addChild("border", new JsonValue(this.border));
		item.addChild("fg", new JsonValue(this.text));
		item.addChild("down", new JsonValue(this.pressed));
		item.addChild("downFg", new JsonValue(this.pressedText));
	}

	/** Reads a skin that was written by {@link #write}; anything missing keeps the default. */
	public static RtsKeySkin read(final JsonValue item, final RtsKeySkin fallback) {
		if (item == null) {
			return fallback;
		}
		final RtsKeySkin skin = new RtsKeySkin();
		skin.theme = item.getString("skinTheme", skin.theme);
		skin.shape = Shape.parse(item.getString("shape", null), skin.shape);
		skin.radiusPercent = Math.max(0, Math.min(50, item.getInt("radius", skin.radiusPercent)));
		skin.opacityPercent = Math.max(20, Math.min(100, item.getInt("opacity", skin.opacityPercent)));
		skin.background = item.getInt("bg", skin.background);
		skin.border = item.getInt("border", skin.border);
		skin.text = item.getInt("fg", skin.text);
		skin.pressed = item.getInt("down", skin.pressed);
		skin.pressedText = item.getInt("downFg", skin.pressedText);
		return skin;
	}
}
