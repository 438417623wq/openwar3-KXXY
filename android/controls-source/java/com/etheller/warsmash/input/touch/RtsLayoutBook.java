package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import com.badlogic.gdx.utils.JsonReader;
import com.badlogic.gdx.utils.JsonValue;
import com.badlogic.gdx.utils.JsonWriter;

/**
 * The player's set of key layouts: one per way of playing, so a melee army and a caster army can each have their own
 * buttons without rebuilding them before every game. Only one layout is in force at a time, and switching is a plain
 * pointer move, so it takes effect in the middle of a match.
 */
public final class RtsLayoutBook {
	public static final int MAX_LAYOUTS = 16;
	public static final String DEFAULT_ID = "default";
	public static final String DEFAULT_NAME = "默认 RTS";
	private static final int VERSION = 1;

	public static final class Slot {
		private final String id;
		private String name;
		private RtsKeyLayout layout;
		private long updatedAt;

		Slot(final String id, final String name, final RtsKeyLayout layout, final long updatedAt) {
			this.id = id;
			this.name = name;
			this.layout = layout;
			this.updatedAt = updatedAt;
		}

		public String id() {
			return this.id;
		}

		public String name() {
			return this.name;
		}

		public void setName(final String name) {
			this.name = name;
		}

		public RtsKeyLayout layout() {
			return this.layout;
		}

		void setLayout(final RtsKeyLayout layout) {
			this.layout = layout;
		}

		public long updatedAt() {
			return this.updatedAt;
		}

		public int keyCount() {
			return this.layout.keys().size();
		}
	}

	private final List<Slot> slots = new ArrayList<>();
	private String activeId = DEFAULT_ID;

	private RtsLayoutBook() {
	}

	public static RtsLayoutBook fresh() {
		final RtsLayoutBook book = new RtsLayoutBook();
		book.slots.add(new Slot(DEFAULT_ID, DEFAULT_NAME, RtsKeyLayout.defaultLayout(), System.currentTimeMillis()));
		book.activeId = DEFAULT_ID;
		return book;
	}

	/** A book that holds one layout and shows it, used when nothing was saved yet. */
	public static RtsLayoutBook of(final RtsKeyLayout layout) {
		final RtsLayoutBook book = fresh();
		if (layout != null) {
			book.slots.get(0).setLayout(layout);
		}
		return book;
	}

	public List<Slot> slots() {
		return Collections.unmodifiableList(this.slots);
	}

	public int size() {
		return this.slots.size();
	}

	public String activeId() {
		return this.activeId;
	}

	public Slot active() {
		final Slot slot = byId(this.activeId);
		return (slot == null) ? this.slots.get(0) : slot;
	}

	public RtsKeyLayout activeLayout() {
		return active().layout();
	}

	public Slot byId(final String id) {
		for (final Slot slot : this.slots) {
			if (slot.id.equals(id)) {
				return slot;
			}
		}
		return null;
	}

	public boolean select(final String id) {
		if (byId(id) == null) {
			return false;
		}
		this.activeId = id;
		return true;
	}

	/**
	 * @param name   what the new layout is called; an empty name becomes "布局 N"
	 * @param source the layout to copy, or null for one that starts empty
	 * @return the new slot, or null when the book is full
	 */
	public Slot create(final String name, final RtsKeyLayout source) {
		if (this.slots.size() >= MAX_LAYOUTS) {
			return null;
		}
		final RtsKeyLayout layout = new RtsKeyLayout();
		if (source != null) {
			for (final RtsKeyBinding key : source.keys()) {
				layout.add(key.copy());
			}
		}
		final Slot slot = new Slot("layout-" + System.nanoTime(), nameOf(name), layout, System.currentTimeMillis());
		this.slots.add(slot);
		return slot;
	}

	public Slot duplicate(final String id) {
		final Slot source = byId(id);
		if (source == null) {
			return null;
		}
		final Slot copy = create(source.name + " 副本", source.layout);
		if (copy != null) {
			this.activeId = copy.id;
		}
		return copy;
	}

	public boolean rename(final String id, final String name) {
		final Slot slot = byId(id);
		if (slot == null) {
			return false;
		}
		slot.setName(nameOf(name));
		slot.updatedAt = System.currentTimeMillis();
		return true;
	}

	/** Removes a layout; the book always keeps at least one, and the active one falls back to the first. */
	public boolean remove(final String id) {
		if (this.slots.size() <= 1) {
			return false;
		}
		final Slot slot = byId(id);
		if (slot == null) {
			return false;
		}
		this.slots.remove(slot);
		if (this.activeId.equals(id)) {
			this.activeId = this.slots.get(0).id;
		}
		return true;
	}

	private String nameOf(final String name) {
		final String trimmed = (name == null) ? "" : name.trim();
		if (!trimmed.isEmpty()) {
			return trimmed;
		}
		return "布局 " + (this.slots.size() + 1);
	}

	public String toJson() {
		return toJson(true);
	}

	/**
	 * @param all false to write only the layout in force, for handing one scheme to another player
	 */
	public String toJson(final boolean all) {
		final JsonValue root = new JsonValue(JsonValue.ValueType.object);
		root.addChild("version", new JsonValue(VERSION));
		root.addChild("active", new JsonValue(this.activeId));
		final JsonValue array = new JsonValue(JsonValue.ValueType.array);
		for (final Slot slot : (all ? this.slots : java.util.Collections.singletonList(active()))) {
			final JsonValue item = new JsonValue(JsonValue.ValueType.object);
			item.addChild("id", new JsonValue(slot.id));
			item.addChild("name", new JsonValue(slot.name));
			item.addChild("updatedAt", new JsonValue(slot.updatedAt));
			// The layout keeps its own versioned JSON; nesting it as text keeps both formats independent.
			item.addChild("json", new JsonValue(slot.layout.toJson()));
			array.addChild(item);
		}
		root.addChild("layouts", array);
		return root.toJson(JsonWriter.OutputType.json);
	}

	/**
	 * Adds every layout in the text to this book, renaming one whose name is taken so nothing is overwritten.
	 *
	 * @return how many layouts were added; 0 when the text holds no layout this build understands
	 */
	public int importText(final String text) {
		final RtsLayoutBook parsed = read(text);
		if (parsed != null) {
			int added = 0;
			for (final Slot slot : parsed.slots) {
				if (this.slots.size() >= MAX_LAYOUTS) {
					break;
				}
				create(uniqueName(slot.name), slot.layout);
				added++;
			}
			return added;
		}
		// A file that holds one layout on its own, which is what a build before the layout book exported.
		final RtsKeyLayout single = RtsKeyLayout.read(text);
		if ((single == null) || single.isEmpty() || (this.slots.size() >= MAX_LAYOUTS)) {
			return 0;
		}
		create(uniqueName("导入的布局"), single);
		return 1;
	}

	/** A name no other layout uses, by adding a number in brackets, so an import never hides an existing scheme. */
	private String uniqueName(final String wanted) {
		String name = (wanted == null || wanted.trim().isEmpty()) ? "导入的布局" : wanted.trim();
		if (byName(name) == null) {
			return name;
		}
		for (int i = 2; i < 100; i++) {
			final String candidate = name + " (" + i + ")";
			if (byName(candidate) == null) {
				return candidate;
			}
		}
		return name + " (" + System.nanoTime() + ")";
	}

	private Slot byName(final String name) {
		for (final Slot slot : this.slots) {
			if (slot.name.equals(name)) {
				return slot;
			}
		}
		return null;
	}

	/** @return the saved book, or the fallback when the text is missing or unreadable */
	public static RtsLayoutBook fromJson(final String text, final RtsLayoutBook fallback) {
		final RtsLayoutBook book = read(text);
		return (book == null) ? fallback : book;
	}

	/** @return the book in the text, or null when the text holds no usable layout */
	public static RtsLayoutBook read(final String text) {
		if ((text == null) || text.trim().isEmpty()) {
			return null;
		}
		try {
			final JsonValue root = new JsonReader().parse(text);
			final JsonValue array = root.get("layouts");
			if ((array == null) || !array.isArray()) {
				return null;
			}
			final RtsLayoutBook book = new RtsLayoutBook();
			for (JsonValue item = array.child; item != null; item = item.next) {
				final RtsKeyLayout layout = RtsKeyLayout.read(item.getString("json", ""));
				if (layout == null) {
					continue;
				}
				final String id = item.getString("id", "layout-" + book.slots.size());
				book.slots.add(new Slot(id, item.getString("name", "布局 " + (book.slots.size() + 1)), layout,
						item.getLong("updatedAt", 0L)));
			}
			if (book.slots.isEmpty()) {
				return null;
			}
			final String active = root.getString("active", book.slots.get(0).id);
			book.activeId = (book.byId(active) != null) ? active : book.slots.get(0).id;
			return book;
		}
		catch (final RuntimeException e) {
			return null;
		}
	}
}
