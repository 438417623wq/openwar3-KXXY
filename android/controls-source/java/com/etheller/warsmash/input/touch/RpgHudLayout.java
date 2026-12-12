package com.etheller.warsmash.input.touch;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
	public static final String MOD_STOP = "stop";
	public static final String MOD_HOLD = "hold";
	public static final String MOD_NPC = "npc";
	public static final String MOD_JOYSTICK = "joystick";
	public static final String MOD_CLASSIC_STATS = "classicStats";
	public static final String MOD_COMBAT = "combat";
	public static final String MOD_SKILL_1 = "skill1";
	public static final String MOD_SKILL_2 = "skill2";
	public static final String MOD_SKILL_3 = "skill3";
	public static final String MOD_SKILL_4 = "skill4";
	public static final int SKILL_SLOT_COUNT = 4;
	private static final String[] SKILL_MODULES = { MOD_SKILL_1, MOD_SKILL_2, MOD_SKILL_3, MOD_SKILL_4 };
	private static final float[] SKILL_ANGLES = { 186f, 154f, 122f, 88f };

	public static final String CMD_ESCAPE = "__ESC__";
	public static final float MIN_SCALE = 0.65f;
	public static final float MAX_SCALE = 1.45f;
	public static final float MIN_ALPHA = 0.25f;
	public static final float MAX_ALPHA = 1.00f;

	public static final class ModuleConfig {
		public final float dx;
		public final float dy;
		public final float scale;
		public final float alpha;
		public final boolean visible;

		public ModuleConfig(final float dx, final float dy, final float scale, final float alpha,
				final boolean visible) {
			this.dx = clamp(dx, -0.85f, 0.85f);
			this.dy = clamp(dy, -0.85f, 0.85f);
			this.scale = clamp(scale, MIN_SCALE, MAX_SCALE);
			this.alpha = clamp(alpha, MIN_ALPHA, MAX_ALPHA);
			this.visible = visible;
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

	public RpgHudLayout(final Map<String, ModuleConfig> modules, final List<CommandButton> commands) {
		final Map<String, ModuleConfig> copy = new LinkedHashMap<>();
		for (final String id : allModuleIds()) {
			ModuleConfig cfg = (modules == null) ? null : modules.get(id);
			if ((cfg == null) && (modules != null) && isSkillModule(id)) {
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
		ids.add(MOD_STOP);
		ids.add(MOD_HOLD);
		ids.add(MOD_NPC);
		ids.add(MOD_JOYSTICK);
		ids.add(MOD_CLASSIC_STATS);
		ids.add(MOD_COMBAT);
		Collections.addAll(ids, SKILL_MODULES);
		return ids;
	}

	public static String skillModuleId(final int slot) {
		return SKILL_MODULES[slot];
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

	public static String moduleDisplayName(final String id) {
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
			return "附近NPC交互钮";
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
		for (int i = 0; i < SKILL_SLOT_COUNT; i++) {
			if (skillModuleId(i).equals(id)) {
				return "技能 " + (i + 1);
			}
		}
		return id == null ? "" : id;
	}

	public static RpgHudLayout defaultLayout() {
		final List<CommandButton> defaults = new ArrayList<>();
		defaults.add(new CommandButton("cmd_hg", "hg", "hg", 0.578f, 0.088f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_qb", "qb", "qb", 0.632f, 0.088f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_esc", "ESC", CMD_ESCAPE, 0.578f, 0.172f, 1f, 1f, true));
		defaults.add(new CommandButton("cmd_cx", "cx", "cx", 0.632f, 0.172f, 1f, 1f, true));
		return new RpgHudLayout(null, defaults);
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

	public RpgHudLayout withModule(final String id, final ModuleConfig cfg) {
		final Map<String, ModuleConfig> next = new LinkedHashMap<>(this.modules);
		next.put(id, cfg == null ? ModuleConfig.defaults() : cfg);
		return new RpgHudLayout(next, this.commands);
	}

	public RpgHudLayout withCommands(final List<CommandButton> nextCommands) {
		return new RpgHudLayout(this.modules, nextCommands);
	}

	public String toJson() {
		final StringBuilder sb = new StringBuilder(512);
		sb.append("{\"v\":1,\"modules\":{");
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
		sb.append("]}");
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
							child.getBoolean("v", true)));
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
			return new RpgHudLayout(mods, cmds);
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
