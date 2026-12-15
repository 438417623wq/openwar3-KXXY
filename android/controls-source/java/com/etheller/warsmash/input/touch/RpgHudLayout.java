package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.badlogic.gdx.Input;
import com.badlogic.gdx.utils.JsonReader;
import com.badlogic.gdx.utils.JsonValue;

/**
 * Resolution-independent layout and custom text command buttons for {@link ControlScheme#RPG}. Each built-in HUD
 * module keeps an offset from its V3 ergonomic default along with scale, opacity and visibility; custom text command
 * buttons (such as {@code hg}, {@code qb}, {@code ESC} or {@code -suiji}) carry their own screen coordinates and
 * payload so the player can add, drag, resize and delete them inside the visual layout editor.
 */
public final class RpgHudLayout {
	public static final String MOD_MINIMAP = "minimap";
	public static final String MOD_UNITS = "units";
	public static final String MOD_TOP_ACTIONS = "topActions";
	public static final String MOD_TOP_RESOURCES = "topResources";
	public static final String MOD_TOP_MENU = "topMenu";
	public static final String MOD_INVENTORY = "inventory";
	public static final String MOD_PICKUP = "pickup";
	public static final String MOD_LOOT_DRAWER = "lootDrawer";
	public static final int LOOT_ROW_COUNT = 6;
	public static final String MOD_STOP = "stop";
	public static final String MOD_HOLD = "hold";
	public static final String MOD_NPC = "npc";
	public static final String MOD_SHOP = "shop";
	public static final String MOD_TARGET_LOCK = "targetLock";
	public static final String MOD_JOYSTICK = "joystick";
	public static final String MOD_CLASSIC_STATS = "classicStats";
	public static final String MOD_RECALL = "recall";
	public static final String MOD_COMBAT = "combat";
	public static final String MOD_LEARN_BUTTON = "learnButton";
	public static final String MOD_LEARN_BAR = "learnBar";
	public static final String MOD_LEARN_BADGE = "learnBadge";
	public static final String MOD_PASSIVE_BAR = "passiveBar";
	public static final String MOD_ITEM_SKILLS = "itemSkills";
	public static final int ITEM_SKILL_SLOT_COUNT = 6;

	public static final class LearningConfig {
		/** Skills per row (or per column when opening upwards). Kept as pageSize in saved layouts. */
		public final int pageSize;
		/** 0 = left, 1 = right, 2 = up. */
		public final int direction;
		public final float spacing;
		public final boolean autoOpen;

		public LearningConfig(final int pageSize, final int direction, final float spacing, final boolean autoOpen) {
			this.pageSize = Math.max(2, Math.min(8, pageSize));
			this.direction = Math.max(0, Math.min(2, direction));
			this.spacing = clamp(spacing, 0f, 0.5f);
			this.autoOpen = autoOpen;
		}
	}
	public static final String MOD_SKILL_1 = "skill1";
	public static final String MOD_SKILL_2 = "skill2";
	public static final String MOD_SKILL_3 = "skill3";
	public static final String MOD_SKILL_4 = "skill4";
	public static final String MOD_SKILL_G = "skillG";
	public static final String MOD_SKILL_C = "skillC";
	public static final String MOD_SKILL_F = "skillF";
	public static final String MOD_SKILL_D = "skillD";
	public static final int SKILL_SLOT_COUNT = 4;
	public static final int EXTRA_SKILL_SLOT_COUNT = 3;
	public static final int TOTAL_ACTIVE_SLOTS = SKILL_SLOT_COUNT + EXTRA_SKILL_SLOT_COUNT;
	public static final int CUSTOM_ACTIVE_SLOTS = 8;
	private static final String[] SKILL_MODULES = { MOD_SKILL_1, MOD_SKILL_2, MOD_SKILL_3, MOD_SKILL_4 };
	private static final String[] LOL_UTILITY_MODULES = { MOD_SKILL_G, MOD_SKILL_C, MOD_SKILL_F, MOD_SKILL_D };
	private static final float[] SKILL_ANGLES = { 186f, 154f, 122f, 88f };
	private static final float[] EXTRA_SKILL_ANGLES = { 170f, 138f, 106f };

	public static final String CMD_ESCAPE = "__ESC__";
	public static final String KEY_PREFIX = "__KEY__:";
	public static final float MIN_SCALE = 0.65f;
	public static final float MAX_SCALE = 1.45f;
	public static final float MIN_DIMENSION_SCALE = 0.50f;
	public static final float MAX_DIMENSION_SCALE = 2.00f;
	public static final float MIN_ALPHA = 0.25f;
	public static final float MAX_ALPHA = 1.00f;

	public static final class ModuleConfig {
		public final float dx;
		public final float dy;
		public final float scale;
		public final float widthScale;
		public final float heightScale;
		public final float alpha;
		public final boolean visible;

		public ModuleConfig(final float dx, final float dy, final float scale, final float alpha,
				final boolean visible) {
			this(dx, dy, scale, alpha, visible, 1f, 1f);
		}

		public ModuleConfig(final float dx, final float dy, final float scale, final float alpha,
				final boolean visible, final float widthScale, final float heightScale) {
			this.dx = clamp(dx, -0.85f, 0.85f);
			this.dy = clamp(dy, -0.85f, 0.85f);
			this.scale = clamp(scale, MIN_SCALE, MAX_SCALE);
			this.alpha = clamp(alpha, MIN_ALPHA, MAX_ALPHA);
			this.visible = visible;
			this.widthScale = clamp(widthScale, MIN_DIMENSION_SCALE, MAX_DIMENSION_SCALE);
			this.heightScale = clamp(heightScale, MIN_DIMENSION_SCALE, MAX_DIMENSION_SCALE);
		}

		public static ModuleConfig defaults() {
			return new ModuleConfig(0f, 0f, 1f, 1f, true);
		}
	}

	public static final class CommandButton {
		public final String id;
		public final String label;
		public final String command;
		/** Screen center X as fraction of width [0.03..0.97]. */
		public final float xFrac;
		/** Screen center Y as fraction of height from bottom [0.04..0.96] (y-up). */
		public final float yFrac;
		public final float scale;
		public final float alpha;
		public final boolean visible;

		public CommandButton(final String id, final String label, final String command, final float xFrac,
				final float yFrac, final float scale, final float alpha, final boolean visible) {
			this.id = (id == null || id.trim().isEmpty()) ? ("cmd_" + System.nanoTime()) : id.trim();
			this.label = (label == null || label.trim().isEmpty()) ? "指令" : label.trim();
			this.command = (command == null) ? "" : command.trim();
			this.xFrac = clamp(xFrac, 0.03f, 0.97f);
			this.yFrac = clamp(yFrac, 0.04f, 0.96f);
			this.scale = clamp(scale, MIN_SCALE, MAX_SCALE);
			this.alpha = clamp(alpha, MIN_ALPHA, MAX_ALPHA);
			this.visible = visible;
		}
	}

	private final Map<String, ModuleConfig> modules;
	private final List<CommandButton> commands;
	private final LearningConfig learning;

	public RpgHudLayout(final Map<String, ModuleConfig> modules, final List<CommandButton> commands) {
		this(modules, commands, new LearningConfig(4, 0, 0.12f, true));
	}

	private RpgHudLayout(final Map<String, ModuleConfig> modules, final List<CommandButton> commands,
			final LearningConfig learning) {
		this.learning = learning;
		final Map<String, ModuleConfig> copy = new LinkedHashMap<>();
		for (final String id : allModuleIds()) {
			ModuleConfig cfg = (modules == null) ? null : modules.get(id);
			if ((cfg == null) && (modules != null) && (isSkillModule(id) || isLolUtilityModule(id))) {
				// Existing layouts kept the skills inside combat. Split them without moving the player's buttons.
				cfg = modules.get(MOD_COMBAT);
			}
			copy.put(id, (cfg == null) ? ModuleConfig.defaults() : cfg);
		}
		this.modules = Collections.unmodifiableMap(copy);
		this.commands = Collections
				.unmodifiableList(commands == null ? new ArrayList<>() : new ArrayList<>(commands));
	}

	public static List<String> allModuleIds() {
		final List<String> ids = new ArrayList<>(17);
		ids.add(MOD_MINIMAP);
		ids.add(MOD_UNITS);
		ids.add(MOD_TOP_ACTIONS);
		ids.add(MOD_TOP_RESOURCES);
		ids.add(MOD_TOP_MENU);
		ids.add(MOD_INVENTORY);
		ids.add(MOD_PICKUP);
		ids.add(MOD_LOOT_DRAWER);
		ids.add(MOD_STOP);
		ids.add(MOD_HOLD);
		ids.add(MOD_NPC);
		ids.add(MOD_SHOP);
		ids.add(MOD_TARGET_LOCK);
		ids.add(MOD_JOYSTICK);
		ids.add(MOD_CLASSIC_STATS);
		ids.add(MOD_RECALL);
		ids.add(MOD_COMBAT);
		ids.add(MOD_LEARN_BUTTON);
		ids.add(MOD_LEARN_BAR);
		ids.add(MOD_LEARN_BADGE);
		ids.add(MOD_PASSIVE_BAR);
		ids.add(MOD_ITEM_SKILLS);
		Collections.addAll(ids, SKILL_MODULES);
		Collections.addAll(ids, LOL_UTILITY_MODULES);
		return ids;
	}

	public static String skillModuleId(final int slot) {
		return SKILL_MODULES[slot];
	}

	public static String lolSkillModuleId(final int slot) {
		if (slot < 0 || slot >= CUSTOM_ACTIVE_SLOTS) throw new IllegalArgumentException("LOL skill slot");
		return slot < SKILL_SLOT_COUNT ? skillModuleId(slot) : LOL_UTILITY_MODULES[slot - SKILL_SLOT_COUNT];
	}

	public static boolean isLolUtilityModule(final String id) {
		for (final String module : LOL_UTILITY_MODULES) if (module.equals(id)) return true;
		return false;
	}

	public LearningConfig learning() {
		return this.learning;
	}

	public RpgHudLayout withLearning(final LearningConfig config) {
		return new RpgHudLayout(this.modules, this.commands, config);
	}

	/** Bottom-left bounds shared by rendering, touch input and the editor. */
	public void learningGeometry(final String id, final float width, final float height, final float[] out) {
		learningGeometry(id, this.learning.pageSize, width, height, out);
	}

	public void learningGeometry(final String id, final int skillCount, final float width, final float height,
			final float[] out) {
		final float s = Math.min(width, height);
		final ModuleConfig button = module(MOD_LEARN_BUTTON);
		final float buttonSize = s * 0.09f * button.scale;
		final float bx = clamp(width - s * 0.22f + button.dx * width, 0, width - buttonSize);
		final float by = clamp(s * 0.47f + button.dy * height, 0, height - buttonSize);
		final ModuleConfig cfg = module(id);
		float x = bx, y = by, w = buttonSize, h = buttonSize;
		if (MOD_LEARN_BAR.equals(id)) {
			final int count = Math.max(1, skillCount);
			final int primary = Math.min(count, this.learning.pageSize);
			final int secondary = (count - 1) / this.learning.pageSize + 1;
			final float size = learningCellSize(count, width, height);
			final float length = size * (primary + (primary - 1) * this.learning.spacing);
			final float depth = size * (secondary + (secondary - 1) * this.learning.spacing);
			w = this.learning.direction == 2 ? depth : length;
			h = this.learning.direction == 2 ? length : depth;
			x = this.learning.direction == 0 ? bx - w - s * 0.016f
					: this.learning.direction == 1 ? bx + buttonSize + s * 0.016f : bx + (buttonSize - w) / 2f;
			y = this.learning.direction == 2 ? by + buttonSize + s * 0.016f : by;
			x += cfg.dx * width;
			y += cfg.dy * height;
		}
		else if (MOD_LEARN_BADGE.equals(id)) {
			w = h = s * 0.035f * cfg.scale;
			x = bx + buttonSize - w * 0.65f;
			y = by + buttonSize - h * 0.65f;
		}
		out[0] = clamp(x, 0, Math.max(0, width - w));
		out[1] = clamp(y, 0, Math.max(0, height - h));
		out[2] = w;
		out[3] = h;
	}

	private float learningCellSize(final int count, final float width, final float height) {
		final int primary = Math.min(count, this.learning.pageSize);
		final int secondary = (count - 1) / this.learning.pageSize + 1;
		final float columns = this.learning.direction == 2 ? secondary : primary;
		final float rows = this.learning.direction == 2 ? primary : secondary;
		return Math.min(Math.min(width, height) * 0.105f * module(MOD_LEARN_BAR).scale,
				Math.min(width / (columns + (columns - 1) * this.learning.spacing),
						height / (rows + (rows - 1) * this.learning.spacing)));
	}

	/** All skills remain visible, wrapping into additional rows or columns. */
	public void learningCellGeometry(final int slot, final int skillCount, final float width, final float height,
			final float[] out) {
		learningGeometry(MOD_LEARN_BAR, skillCount, width, height, out);
		final float size = learningCellSize(Math.max(1, skillCount), width, height);
		final float offset = (slot % this.learning.pageSize) * size * (1f + this.learning.spacing);
		final float wrap = (slot / this.learning.pageSize) * size * (1f + this.learning.spacing);
		if (this.learning.direction == 0) {
			out[0] += out[2] - offset - size;
			out[1] += wrap;
		}
		else if (this.learning.direction == 1) {
			out[0] += offset;
			out[1] += wrap;
		}
		else {
			out[0] += wrap;
			out[1] += offset;
		}
		out[2] = size;
		out[3] = size;
	}

	/**
	 * Single-row horizontal learning bar that pops ALL hero skills out in one clean row to the left of the learning orb,
	 * automatically scaling cell size for any skill count (e.g., 5, 8, 10+ skills) so nothing wraps or clips offscreen.
	 */
	public void learningSingleRowCellGeometry(final int slot, final int skillCount, final float width,
			final float height, final float[] out) {
		final int count = Math.max(1, skillCount);
		final float s = Math.min(width, height);
		final float[] btn = new float[4];
		learningGeometry(MOD_LEARN_BUTTON, width, height, btn);
		final ModuleConfig barCfg = module(MOD_LEARN_BAR);
		final float gapRatio = 0.11f;
		final float leftMargin = s * 0.03f;
		final float orbGap = s * 0.018f;
		final float rightEdge = Math.max(leftMargin + s * 0.08f, btn[0] - orbGap + (barCfg.dx * width));
		final float availW = Math.max(s * 0.12f, rightEdge - leftMargin);
		final float preferredSize = s * 0.098f * barCfg.scale;
		final float maxFitSize = availW / (count + ((count - 1) * gapRatio));
		final float size = Math.max(s * 0.044f, Math.min(preferredSize, maxFitSize));
		final float step = size * (1f + gapRatio);
		final float totalW = (count * size) + ((count - 1) * size * gapRatio);
		final float startX = clamp(rightEdge - totalW, leftMargin, Math.max(leftMargin, width - totalW));
		final float y = clamp(btn[1] + ((btn[3] - size) * 0.5f) + (barCfg.dy * height), 0f,
				Math.max(0f, height - size));
		out[0] = startX + (slot * step);
		out[1] = y;
		out[2] = size;
		out[3] = size;
	}

	/** Center X, center Y (y-up) and radius for the 3 outer-arc extra active skill slots (slots 4..6). */
	public void extraSkillGeometry(final int extraIndex, final float width, final float height, final float[] out) {
		final ModuleConfig combat = module(MOD_COMBAT);
		final float s = Math.min(width, height) * combat.scale;
		final float atkCx = (width - (s * 0.195f)) + (combat.dx * width);
		final float atkCy = (s * 0.182f) + (combat.dy * height);
		final double angle = Math.toRadians(EXTRA_SKILL_ANGLES[Math.max(0, Math.min(EXTRA_SKILL_SLOT_COUNT - 1, extraIndex))]);
		final float ringR = s * 0.435f;
		final float radius = s * 0.047f;
		final float margin = radius * 1.15f;
		out[0] = clamp(atkCx + ((float) Math.cos(angle) * ringR), margin, Math.max(margin, width - margin));
		out[1] = clamp(atkCy + ((float) Math.sin(angle) * ringR), margin, Math.max(margin, height - margin));
		out[2] = radius;
	}

	/** Eight fixed LOL cells: QWER on the inner arc and GCFD in a separate upper row. */
	public void lolSkillGeometry(final int slot, final float width, final float height, final float[] out) {
		if (slot < 0 || slot >= CUSTOM_ACTIVE_SLOTS) throw new IllegalArgumentException("LOL skill slot");
		if (slot < SKILL_SLOT_COUNT) { skillGeometry(slot, width, height, out); return; }
		final ModuleConfig cfg = module(lolSkillModuleId(slot));
		final float s = Math.min(width, height) * cfg.scale;
		final float radius = s * 0.043f;
		final float right = width - s * 0.10f + cfg.dx * width;
		final float x = right - (3 - (slot - 4)) * s * 0.115f;
		final float y = s * 0.62f + cfg.dy * height;
		out[0] = clamp(x, radius * 1.15f, Math.max(radius * 1.15f, width - radius * 1.15f));
		out[1] = clamp(y, radius * 1.15f, Math.max(radius * 1.15f, height - radius * 1.15f));
		out[2] = radius;
	}

	/** Pickup orb, list toggle and drawer use the same geometry in the editor and the game (Y up). */
	public void pickupGeometry(final float width, final float height, final float[] out) {
		final float s = Math.min(width, height);
		final ModuleConfig combat = module(MOD_COMBAT), pick = module(MOD_PICKUP);
		final float radius = s * 0.054f * pick.scale;
		final float margin = radius * 1.2f;
		out[0] = clamp(width - s * combat.scale * (0.195f + 0.44f * 0.9945219f)
				+ (combat.dx + pick.dx) * width, margin, Math.max(margin, width - margin));
		out[1] = clamp(s * combat.scale * (0.182f - 0.44f * 0.1045285f)
				+ (combat.dy + pick.dy) * height, radius + s * 0.055f * pick.scale,
				Math.max(radius + s * 0.055f * pick.scale, height - margin));
		out[2] = radius;
	}

	public void lootToggleGeometry(final float width, final float height, final float[] out) {
		pickupGeometry(width, height, out);
		final float s = Math.min(width, height) * module(MOD_PICKUP).scale;
		final float cx = out[0], cy = out[1], radius = out[2];
		out[2] = s * 0.134f;
		out[3] = s * 0.044f;
		out[0] = clamp(cx - out[2] * 0.5f, 0, Math.max(0, width - out[2]));
		out[1] = Math.max(s * 0.008f, cy - radius - s * 0.050f);
	}

	/** Fixed top anchor and fixed row height prevent rows jumping as individual items disappear. */
	public void lootDrawerGeometry(final int count, final float width, final float height, final float[] out) {
		final float s = Math.min(width, height), margin = s * 0.018f;
		final ModuleConfig cfg = module(MOD_LOOT_DRAWER);
		final float sc = cfg.scale;
		final float w = Math.min(width - margin * 2, s * 0.40f * sc);
		final int rows = Math.max(0, Math.min(LOOT_ROW_COUNT, count));
		final float h = s * sc * (0.073f + (rows == 0 ? 0.078f : rows * 0.066f));
		final float x = width - s * 1.125f + cfg.dx * width;
		final float maxHeight = s * sc * (0.073f + LOOT_ROW_COUNT * 0.066f);
		final float top = clamp(s * 0.50f + cfg.dy * height, maxHeight + margin, height - margin);
		out[0] = clamp(x, margin, Math.max(margin, width - w - margin));
		out[1] = top - h;
		out[2] = w;
		out[3] = h;
	}

	public void lootRowGeometry(final int index, final int count, final float width, final float height, final float[] out) {
		lootDrawerGeometry(count, width, height, out);
		final float s = Math.min(width, height) * module(MOD_LOOT_DRAWER).scale;
		final float top = out[1] + out[3];
		out[0] += s * 0.012f;
		out[1] = top - s * (0.065f + (index + 1) * 0.066f);
		out[2] -= s * 0.024f;
		out[3] = s * 0.066f;
	}

	/** Bottom-left bounds [x, y, w, h] of the 3x2 active item skill orb cluster, shared by game and editor. */
	public void itemSkillBarGeometry(final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(MOD_ITEM_SKILLS);
		final float s = Math.min(width, height);
		final float orbR = s * 0.036f * cfg.scale;
		final float gap = orbR * 0.34f;
		final float w = (3f * (orbR * 2f)) + (2f * gap);
		final float h = (2f * (orbR * 2f)) + gap;
		final float baseX = width - w - (s * 0.21f);
		final float baseY = (s * 0.45f) - (h * 0.5f);
		out[2] = Math.min(width, w);
		out[3] = Math.min(height, h);
		out[0] = clamp(baseX + (cfg.dx * width), 0f, Math.max(0f, width - out[2]));
		out[1] = clamp(baseY + (cfg.dy * height), 0f, Math.max(0f, height - out[3]));
	}

	/** Center X, center Y (y-up) and radius for one active item skill orb (index 0..5) in the 3x2 cluster. */
	public void itemSkillCellGeometry(final int index, final float width, final float height, final float[] out) {
		final float[] bar = new float[4];
		itemSkillBarGeometry(width, height, bar);
		final int slot = Math.max(0, Math.min(ITEM_SKILL_SLOT_COUNT - 1, index));
		final int col = slot % 3;
		final int row = slot / 3;
		final float orbR = bar[2] / (6f + (2f * 0.34f));
		final float step = (orbR * 2f) + (orbR * 0.34f);
		out[0] = bar[0] + orbR + (col * step);
		out[1] = (bar[1] + bar[3]) - orbR - (row * step);
		out[2] = orbR;
	}

	/** Bottom-left bounds of the dedicated passive skill bar sitting above the bottom-center hero stats bar. */
	public void passiveBarGeometry(final int count, final float width, final float height, final float[] out) {
		final int n = Math.max(1, count);
		final float s = Math.min(width, height);
		final ModuleConfig cfg = module(MOD_PASSIVE_BAR);
		final float maxBarW = Math.min(width * 0.44f, s * 0.62f * cfg.scale);
		final float gapRatio = 0.14f;
		final float preferredCell = s * 0.062f * cfg.scale;
		final float padX = s * 0.016f;
		final float padY = s * 0.010f;
		final float cell = Math.max(s * 0.036f,
				Math.min(preferredCell, (maxBarW - (padX * 2f)) / (n + ((n - 1) * gapRatio))));
		final float w = (n * cell) + ((n - 1) * cell * gapRatio) + (padX * 2f);
		final float h = cell + (padY * 2f);
		final float cx = (width * 0.43f) + (cfg.dx * width);
		final float y = (s * 0.148f) + (cfg.dy * height);
		out[0] = clamp(cx - (w * 0.5f), s * 0.02f, Math.max(s * 0.02f, width - w - (s * 0.02f)));
		out[1] = clamp(y, s * 0.02f, Math.max(s * 0.02f, height - h - (s * 0.02f)));
		out[2] = w;
		out[3] = h;
	}

	/** Bottom-left bounds of a single passive badge cell inside the passive skill bar. */
	public void passiveCellGeometry(final int index, final int count, final float width, final float height,
			final float[] out) {
		final int n = Math.max(1, count);
		final float[] bar = new float[4];
		passiveBarGeometry(n, width, height, bar);
		final float s = Math.min(width, height);
		final float padX = s * 0.016f;
		final float padY = s * 0.010f;
		final float gapRatio = 0.14f;
		final float cell = bar[3] - (padY * 2f);
		final float step = cell * (1f + gapRatio);
		out[0] = bar[0] + padX + (index * step);
		out[1] = bar[1] + padY;
		out[2] = cell;
		out[3] = cell;
	}

	/** Bottom-left X/Y, width/height, shared by the game and layout editor. */
	public void npcGeometry(final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(MOD_NPC);
		final float s = Math.min(width, height);
		out[2] = Math.min(width, s * 0.21f * cfg.scale);
		out[3] = Math.min(height, s * 0.064f * cfg.scale);
		out[0] = clamp(width * (0.605f + cfg.dx), 0, width - out[2]);
		out[1] = clamp(height * (0.545f + cfg.dy), 0, height - out[3]);
	}

	public void shopGeometry(final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(MOD_SHOP);
		final float s = Math.min(width, height), x = width * 0.178f;
		final float baseW = Math.min(width - x - s * 0.025f,
				Math.max(s * 0.90f, Math.min(width * 0.51f, width - x - s * 0.69f)));
		final float baseH = height * 0.65f;
		final float scale = Math.min(cfg.scale, Math.min(width / baseW, height / baseH));
		out[2] = baseW * scale;
		out[3] = baseH * scale;
		out[0] = clamp(x + cfg.dx * width, 0, Math.max(0, width - out[2]));
		out[1] = clamp(height * (0.225f + cfg.dy), 0, Math.max(0, height - out[3]));
	}

	/** Bottom-left X/Y, width/height for the RPG target card; shared by the game and layout editor. */
	public void targetLockGeometry(final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(MOD_TARGET_LOCK);
		final float unit = Math.min(width, height);
		out[2] = Math.min(width, unit * 0.68f * cfg.scale * cfg.widthScale);
		out[3] = Math.min(height, unit * 0.115f * cfg.scale * cfg.heightScale);
		out[0] = clamp((width * 0.5f - out[2] * 0.5f) + cfg.dx * width, 0f,
				Math.max(0f, width - out[2]));
		out[1] = clamp((height - unit * 0.165f) + cfg.dy * height, 0f,
				Math.max(0f, height - out[3]));
	}

	/** Position by center, with Android-style Y measured from the top. */
	public RpgHudLayout withShopCenter(final String id, final float width, final float height,
			final float centerX, final float centerY) {
		if (!MOD_NPC.equals(id) && !MOD_SHOP.equals(id)) return this;
		final float[] bounds = new float[4];
		if (MOD_NPC.equals(id)) npcGeometry(width, height, bounds); else shopGeometry(width, height, bounds);
		final ModuleConfig cfg = module(id);
		final float baseX = MOD_NPC.equals(id) ? 0.605f : 0.178f;
		final float baseY = MOD_NPC.equals(id) ? 0.545f : 0.225f;
		final float x = clamp(centerX * width - bounds[2] * 0.5f, 0, width - bounds[2]);
		final float y = clamp((1f - centerY) * height - bounds[3] * 0.5f, 0, height - bounds[3]);
		return withModule(id, new ModuleConfig(x / width - baseX, y / height - baseY,
				cfg.scale, cfg.alpha, cfg.visible, cfg.widthScale, cfg.heightScale));
	}

	public static boolean isSkillModule(final String id) {
		for (final String skillId : SKILL_MODULES) {
			if (skillId.equals(id)) {
				return true;
			}
		}
		return false;
	}

	/** Center X, center Y (y-up) and radius, shared by the game and Android layout editor. */
	public void skillGeometry(final int slot, final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(skillModuleId(slot));
		final float s = Math.min(width, height) * cfg.scale;
		final double angle = Math.toRadians(SKILL_ANGLES[slot]);
		final float radius = s * (slot == 3 ? 0.065f : 0.058f);
		final float margin = radius * 1.15f;
		out[0] = clamp(width - (s * 0.195f) + ((float) Math.cos(angle) * s * 0.302f) + (cfg.dx * width),
				margin, Math.max(margin, width - margin));
		out[1] = clamp((s * 0.182f) + ((float) Math.sin(angle) * s * 0.302f) + (cfg.dy * height),
				margin, Math.max(margin, height - margin));
		out[2] = radius;
	}

	/** Center X, center Y and radius for the eighth, custom-only skill button. */
	public void customSkillGeometry(final float width, final float height, final float[] out) {
		extraSkillGeometry(2, width, height, out);
		final float s = Math.min(width, height) * module(MOD_COMBAT).scale;
		out[0] = clamp(out[0] + (s * 0.098f), out[2] * 1.2f, width - out[2] * 1.2f);
		out[1] = clamp(out[1] - (s * 0.105f), out[2] * 1.2f, height - out[2] * 1.2f);
	}

	public static boolean isKeyCommand(final String command) {
		return CMD_ESCAPE.equals(command) || ((command != null) && command.startsWith(KEY_PREFIX)
				&& (command.length() > KEY_PREFIX.length()));
	}

	public static String keyCommand(final String keyName) {
		if ((keyName == null) || keyName.trim().isEmpty()) {
			return CMD_ESCAPE;
		}
		final String upper = keyName.trim().toUpperCase(java.util.Locale.ROOT);
		return "ESCAPE".equals(upper) ? CMD_ESCAPE : (KEY_PREFIX + upper);
	}

	public static String keyName(final String command) {
		if (CMD_ESCAPE.equals(command)) {
			return "ESCAPE";
		}
		if ((command != null) && command.startsWith(KEY_PREFIX)) {
			return command.substring(KEY_PREFIX.length()).trim().toUpperCase(java.util.Locale.ROOT);
		}
		return "";
	}

	public static int parseKeyCode(final String command) {
		final String name = keyName(command);
		if (name.isEmpty()) {
			return -1;
		}
		switch (name) {
		case "ESCAPE":
		case "ESC":
			return Input.Keys.ESCAPE;
		case "F1":
			return Input.Keys.F1;
		case "F2":
			return Input.Keys.F2;
		case "F3":
			return Input.Keys.F3;
		case "F4":
			return Input.Keys.F4;
		case "F5":
			return Input.Keys.F5;
		case "F6":
			return Input.Keys.F6;
		case "F7":
			return Input.Keys.F7;
		case "F8":
			return Input.Keys.F8;
		case "TAB":
			return Input.Keys.TAB;
		case "SPACE":
			return Input.Keys.SPACE;
		case "ENTER":
			return Input.Keys.ENTER;
		case "BACKSPACE":
			return Input.Keys.BACKSPACE;
		case "ALT":
		case "ALT_LEFT":
			return Input.Keys.ALT_LEFT;
		case "CTRL":
		case "CONTROL_LEFT":
			return Input.Keys.CONTROL_LEFT;
		case "SHIFT":
		case "SHIFT_LEFT":
			return Input.Keys.SHIFT_LEFT;
		case "UP":
			return Input.Keys.UP;
		case "DOWN":
			return Input.Keys.DOWN;
		case "LEFT":
			return Input.Keys.LEFT;
		case "RIGHT":
			return Input.Keys.RIGHT;
		case "NUMPAD_0":
			return Input.Keys.NUMPAD_0;
		case "NUMPAD_1":
			return Input.Keys.NUMPAD_1;
		case "NUMPAD_2":
			return Input.Keys.NUMPAD_2;
		case "NUMPAD_3":
			return Input.Keys.NUMPAD_3;
		case "NUMPAD_4":
			return Input.Keys.NUMPAD_4;
		case "NUMPAD_5":
			return Input.Keys.NUMPAD_5;
		case "NUMPAD_6":
			return Input.Keys.NUMPAD_6;
		case "NUMPAD_7":
			return Input.Keys.NUMPAD_7;
		case "NUMPAD_8":
			return Input.Keys.NUMPAD_8;
		case "NUMPAD_9":
			return Input.Keys.NUMPAD_9;
		default:
			if (name.length() == 1) {
				final char ch = name.charAt(0);
				if ((ch >= 'A') && (ch <= 'Z')) {
					return Input.Keys.A + (ch - 'A');
				}
				if ((ch >= '0') && (ch <= '9')) {
					return Input.Keys.NUM_0 + (ch - '0');
				}
			}
			return -1;
		}
	}

	public static String keyDisplayName(final String command) {
		final String name = keyName(command);
		if (name.isEmpty()) {
			return "";
		}
		switch (name) {
		case "ESCAPE":
			return "ESC";
		case "SPACE":
			return "空格";
		case "ENTER":
			return "回车";
		case "BACKSPACE":
			return "退格";
		case "TAB":
			return "Tab";
		case "ALT":
		case "ALT_LEFT":
			return "Alt";
		case "CTRL":
		case "CONTROL_LEFT":
			return "Ctrl";
		case "SHIFT":
		case "SHIFT_LEFT":
			return "Shift";
		case "UP":
			return "↑";
		case "DOWN":
			return "↓";
		case "LEFT":
			return "←";
		case "RIGHT":
			return "→";
		default:
			if (name.startsWith("NUMPAD_") && (name.length() == 8)) {
				return "小" + name.charAt(7);
			}
			return name;
		}
	}

	public static String moduleDisplayName(final String id) {
		if (MOD_LOOT_DRAWER.equals(id)) return "附近掉落面板";
		for (int i = 0; i < LOL_UTILITY_MODULES.length; i++) {
			if (LOL_UTILITY_MODULES[i].equals(id)) return "技能 " + "GCFD".charAt(i);
		}
		if (MOD_RECALL.equals(id)) return "一键回城（长按设置）";
		if (MOD_LEARN_BUTTON.equals(id)) return "学习技能按钮";
		if (MOD_LEARN_BAR.equals(id)) return "展开学习条";
		if (MOD_LEARN_BADGE.equals(id)) return "技能加点角标";
		if (MOD_PASSIVE_BAR.equals(id)) return "被动技能常显带";
		if (MOD_MINIMAP.equals(id)) {
			return "小地图";
		}
		if (MOD_UNITS.equals(id)) {
			return "英雄/仓库与传物";
		}
		if (MOD_TOP_ACTIONS.equals(id)) {
			return "顶栏功能块(任务/盟友/聊天)";
		}
		if (MOD_TOP_RESOURCES.equals(id)) {
			return "顶栏资源块(金/木/人)";
		}
		if (MOD_TOP_MENU.equals(id)) {
			return "藏面板与菜单";
		}
		if (MOD_INVENTORY.equals(id)) {
			return "可折叠英雄包与切包";
		}
		if (MOD_PICKUP.equals(id)) {
			return "物品拾取按钮";
		}
		if (MOD_STOP.equals(id)) {
			return "停止 S";
		}
		if (MOD_HOLD.equals(id)) {
			return "守住 H";
		}
		if (MOD_NPC.equals(id)) {
			return "商店／NPC 交互按钮";
		}
		if (MOD_SHOP.equals(id)) return "商店面板";
		if (MOD_TARGET_LOCK.equals(id)) {
			return "锁定目标血条";
		}
		if (MOD_JOYSTICK.equals(id)) {
			return "移动轮盘";
		}
		if (MOD_CLASSIC_STATS.equals(id)) {
			return "老版本底部属性栏";
		}
		if (MOD_COMBAT.equals(id)) {
			return "攻击与翻页按钮";
		}
		if (MOD_ITEM_SKILLS.equals(id)) {
			return "物品技能圈";
		}
		for (int i = 0; i < SKILL_SLOT_COUNT; i++) {
			if (skillModuleId(i).equals(id)) {
				return "技能 " + (i + 1);
			}
		}
		return id == null ? "" : id;
	}

	public static RpgHudLayout defaultLayout() {
		return new RpgHudLayout(null, Collections.emptyList());
	}

	private static List<CommandButton> legacyCommands() {
		final List<CommandButton> defaults = new ArrayList<>();
		defaults.add(new CommandButton("cmd_hg", "hg", "hg", 0.578f, 0.088f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_qb", "qb", "qb", 0.632f, 0.088f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_esc", "ESC", CMD_ESCAPE, 0.578f, 0.172f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_cx", "cx", "cx", 0.632f, 0.172f, 1f, 1f, true));
		return defaults;
	}

	/** Bounds shared by input, rendering and the Android editor; Y is measured from the bottom. */
	public void recallGeometry(final float width, final float height, final float[] out) {
		final ModuleConfig cfg = module(MOD_RECALL);
		final float s = Math.min(width, height);
		out[2] = s * 0.075f * cfg.scale * cfg.widthScale;
		out[3] = s * 0.095f * cfg.scale * cfg.heightScale;
		out[0] = clamp(width * 0.375f + Math.min(width * 0.30f, s * 0.66f) * 0.5f
				+ s * 0.012f + cfg.dx * width, 0f, Math.max(0f, width - out[2]));
		out[1] = clamp(s * 0.035f + cfg.dy * height, 0f, Math.max(0f, height - out[3]));
	}

	private static boolean untouchedLegacyCommand(final CommandButton command) {
		for (final CommandButton old : legacyCommands()) {
			if (old.id.equals(command.id) && old.label.equals(command.label) && old.command.equals(command.command)
					&& old.xFrac == command.xFrac && old.yFrac == command.yFrac && old.scale == command.scale
					&& old.alpha == command.alpha && old.visible == command.visible) return true;
		}
		return false;
	}

	public ModuleConfig module(final String id) {
		final ModuleConfig cfg = this.modules.get(id);
		return (cfg == null) ? ModuleConfig.defaults() : cfg;
	}

	public Map<String, ModuleConfig> modules() {
		return this.modules;
	}

	public List<CommandButton> commands() {
		return this.commands;
	}

	public static RpgHudLayout lolDefaultLayout() {
		RpgHudLayout layout = defaultLayout();
		for (final String id : new String[] { MOD_STOP, MOD_HOLD, MOD_ITEM_SKILLS, MOD_PASSIVE_BAR }) {
			layout = layout.withModule(id, new ModuleConfig(0f, 0f, 1f, 1f, false));
		}
		return layout;
	}

	/** Old hidden RPG modules cannot hide LOL's permanent combat and inventory cells. */
	public RpgHudLayout forLol() {
		RpgHudLayout result = this;
		for (final String id : new String[] { MOD_COMBAT, MOD_INVENTORY, MOD_SKILL_1, MOD_SKILL_2, MOD_SKILL_3, MOD_SKILL_4,
				MOD_SKILL_G, MOD_SKILL_C, MOD_SKILL_F, MOD_SKILL_D }) {
			final ModuleConfig c = result.module(id);
			if (!c.visible) result = result.withModule(id, new ModuleConfig(c.dx, c.dy, c.scale, c.alpha,
					true, c.widthScale, c.heightScale));
		}
		return result;
	}

	public RpgHudLayout withModule(final String id, final ModuleConfig cfg) {
		final Map<String, ModuleConfig> next = new LinkedHashMap<>(this.modules);
		next.put(id, cfg == null ? ModuleConfig.defaults() : cfg);
		return new RpgHudLayout(next, this.commands, this.learning);
	}

	public RpgHudLayout withCommands(final List<CommandButton> nextCommands) {
		return new RpgHudLayout(this.modules, nextCommands, this.learning);
	}

	public String toJson() {
		final StringBuilder sb = new StringBuilder(512);
		sb.append("{\"v\":2,\"modules\":{");
		boolean first = true;
		for (final Map.Entry<String, ModuleConfig> entry : this.modules.entrySet()) {
			if (!first) {
				sb.append(',');
			}
			first = false;
			final ModuleConfig m = entry.getValue();
			sb.append('"').append(escape(entry.getKey())).append("\":{")
					.append("\"dx\":").append(m.dx)
					.append(",\"dy\":").append(m.dy)
					.append(",\"s\":").append(m.scale)
					.append(",\"w\":").append(m.widthScale)
					.append(",\"h\":").append(m.heightScale)
					.append(",\"a\":").append(m.alpha)
					.append(",\"v\":").append(m.visible).append('}');
		}
		sb.append("},\"commands\":[");
		for (int i = 0; i < this.commands.size(); i++) {
			if (i > 0) {
				sb.append(',');
			}
			final CommandButton c = this.commands.get(i);
			sb.append("{\"id\":\"").append(escape(c.id))
					.append("\",\"l\":\"").append(escape(c.label))
					.append("\",\"c\":\"").append(escape(c.command))
					.append("\",\"x\":").append(c.xFrac)
					.append(",\"y\":").append(c.yFrac)
					.append(",\"s\":").append(c.scale)
					.append(",\"a\":").append(c.alpha)
					.append(",\"v\":").append(c.visible).append('}');
		}
		sb.append("],\"learning\":{\"pageSize\":").append(this.learning.pageSize)
				.append(",\"direction\":").append(this.learning.direction)
				.append(",\"spacing\":").append(this.learning.spacing)
				.append(",\"autoOpen\":").append(this.learning.autoOpen).append("}}");
		return sb.toString();
	}

	public static RpgHudLayout read(final String json) {
		if ((json == null) || json.trim().isEmpty()) {
			return null;
		}
		try {
			final JsonValue root = new JsonReader().parse(json);
			if ((root == null) || !root.isObject()) {
				return null;
			}
			final Map<String, ModuleConfig> mods = new LinkedHashMap<>();
			final JsonValue modsObj = root.get("modules");
			if (modsObj != null) {
				for (JsonValue child = modsObj.child; child != null; child = child.next) {
					mods.put(child.name, new ModuleConfig(
							child.getFloat("dx", 0f),
							child.getFloat("dy", 0f),
							child.getFloat("s", 1f),
							child.getFloat("a", 1f),
							child.getBoolean("v", true),
							child.getFloat("w", 1f),
							child.getFloat("h", 1f)));
				}
			}
			final List<CommandButton> cmds = new ArrayList<>();
			final JsonValue cmdsArr = root.get("commands");
			if (cmdsArr != null) {
				for (JsonValue item = cmdsArr.child; item != null; item = item.next) {
					cmds.add(new CommandButton(
							item.getString("id", ""),
							item.getString("l", "指令"),
							item.getString("c", ""),
							item.getFloat("x", 0.58f),
							item.getFloat("y", 0.12f),
							item.getFloat("s", 1f),
							item.getFloat("a", 1f),
							item.getBoolean("v", true)));
				}
			}
			final JsonValue learning = root.get("learning");
			if (root.getInt("v", 1) < 2) cmds.removeIf(RpgHudLayout::untouchedLegacyCommand);
			return new RpgHudLayout(mods, cmds, learning == null ? new LearningConfig(4, 0, 0.12f, true)
					: new LearningConfig(learning.getInt("pageSize", 4), learning.getInt("direction", 0),
							learning.getFloat("spacing", 0.12f), learning.getBoolean("autoOpen", true)));
		}
		catch (final RuntimeException exc) {
			return null;
		}
	}

	private static String escape(final String text) {
		if (text == null) {
			return "";
		}
		final StringBuilder out = new StringBuilder(text.length());
		for (int i = 0; i < text.length(); i++) {
			final char ch = text.charAt(i);
			if ((ch == '\\') || (ch == '"')) {
				out.append('\\').append(ch);
			}
			else if (ch == '\n') {
				out.append("\\n");
			}
			else if (ch == '\r') {
				out.append("\\r");
			}
			else {
				out.append(ch);
			}
		}
		return out.toString();
	}

	private static float clamp(final float v, final float min, final float max) {
		return Math.max(min, Math.min(max, v));
	}
}
