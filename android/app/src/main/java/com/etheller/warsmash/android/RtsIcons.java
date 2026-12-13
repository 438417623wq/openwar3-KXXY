package com.etheller.warsmash.android;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Typeface;

import com.etheller.warsmash.input.touch.RtsKeyBinding;

/**
 * The pictures a key can wear. Everything is drawn from paths in a 24 by 24 box, so the set needs no image files, stays
 * sharp at any button size and can be recoloured with the key. A player can also put a picture of their own on a key;
 * that one is copied into the app's own storage and referenced as {@code file:name}.
 */
final class RtsIcons {
	/** One entry of the built-in set: the id stored in the layout and the name the editor shows. */
	static final class Icon {
		final String id;
		final String label;

		Icon(final String id, final String label) {
			this.id = id;
			this.label = label;
		}
	}

	static final List<Icon> ALL = new ArrayList<>();
	/** Pictures the player picked, kept in the app's own folder and named here so a layout can point at them. */
	private static final String PREFIX = "file:";
	private static final String FOLDER = "rts-icons";
	private static final String[] IDS = { "attack", "move", "stop", "hold", "patrol", "ability", "item", "hero",
			"shop", "town", "worker", "build", "repair", "upgrade", "group", "camera", "zoom", "mouseLeft",
			"mouseRight", "mouseMiddle", "lr", "up", "down", "left", "right", "esc", "tab", "enter", "space",
			"backspace", "shift", "ctrl", "alt", "question", "star", "shield" };
	private static final String[] LABELS = { "攻击", "移动", "停止", "保持", "巡逻", "技能", "物品", "英雄", "商店", "基地",
			"农民", "建造", "修理", "升级", "编队", "镜头", "缩放", "左键", "右键", "中键", "左右切换", "上", "下", "左",
			"右", "Esc", "Tab", "回车", "空格", "退格", "Shift", "Ctrl", "Alt", "未知", "星", "盾" };

	static {
		for (int i = 0; i < IDS.length; i++) {
			ALL.add(new Icon(IDS[i], LABELS[i]));
		}
	}

	private RtsIcons() {
	}

	/** @return the icon a key shows, which is the one it names or the one its action implies */
	static String iconOf(final RtsKeyBinding binding) {
		if ((binding.icon != null) && !binding.icon.isEmpty()) {
			return binding.icon;
		}
		return impliedBy(binding.action);
	}

	/**
	 * The picture a key wears in one of its two states. Only a key that swaps mouse buttons has two; for every other
	 * key this is the same answer as {@link #iconOf(RtsKeyBinding)}.
	 *
	 * <p>
	 * The two states are independent: setting a picture on one leaves the other wearing the button it sends, because a
	 * key that shows the left mouse button while sending the right one is a trap.
	 * </p>
	 */
	static String iconOf(final RtsKeyBinding binding, final boolean rightMode) {
		if ((binding == null) || !binding.swapsMouseButtons()) {
			return iconOf(binding);
		}
		if (rightMode) {
			final boolean rightSet = (binding.iconAlt != null) && !binding.iconAlt.isEmpty();
			return rightSet ? binding.iconAlt : "mouseRight";
		}
		final boolean leftSet = (binding.icon != null) && !binding.icon.isEmpty();
		return leftSet ? binding.icon : "mouseLeft";
	}

	/** Whether both states of a swap key still wear the pair the built-in set draws, rather than pictures of the player's. */
	static boolean hasDefaultPair(final RtsKeyBinding binding) {
		return (binding != null) && binding.swapsMouseButtons() && ((binding.icon == null) || binding.icon.isEmpty())
				&& ((binding.iconAlt == null) || binding.iconAlt.isEmpty());
	}

	/** The icon an action suggests when the player has not picked one: a group key, a mouse button, a modifier. */
	static String impliedBy(final String action) {
		if (action == null) {
			return "question";
		}
		if (RtsKeyBinding.TOGGLE_LR.equals(action)) {
			return "lr";
		}
		if (RtsKeyBinding.MOUSE_LEFT.equals(action)) {
			return "mouseLeft";
		}
		if (RtsKeyBinding.MOUSE_RIGHT.equals(action)) {
			return "mouseRight";
		}
		if (RtsKeyBinding.MOUSE_MIDDLE.equals(action)) {
			return "mouseMiddle";
		}
		if (RtsKeyBinding.SHIFT.equals(action)) {
			return "shift";
		}
		if (RtsKeyBinding.CTRL.equals(action)) {
			return "ctrl";
		}
		if (RtsKeyBinding.ALT.equals(action)) {
			return "alt";
		}
		if (action.startsWith(RtsKeyBinding.GROUP_PREFIX)) {
			return "group";
		}
		if (action.startsWith(RtsKeyBinding.KEY_PREFIX)) {
			final String key = action.substring(RtsKeyBinding.KEY_PREFIX.length());
			if ("ESC".equalsIgnoreCase(key)) {
				return "esc";
			}
			if ("TAB".equalsIgnoreCase(key)) {
				return "tab";
			}
			if ("ENTER".equalsIgnoreCase(key)) {
				return "enter";
			}
			if ("SPACE".equalsIgnoreCase(key)) {
				return "space";
			}
			if ("BACKSPACE".equalsIgnoreCase(key)) {
				return "backspace";
			}
			if ("UP".equalsIgnoreCase(key)) {
				return "up";
			}
			if ("DOWN".equalsIgnoreCase(key)) {
				return "down";
			}
			if ("LEFT".equalsIgnoreCase(key)) {
				return "left";
			}
			if ("RIGHT".equalsIgnoreCase(key)) {
				return "right";
			}
		}
		// A letter or a function key has no picture that would say more than the letter itself, so it keeps its text.
		// A question mark on top of every "Q" would be noise, and the key would read worse than before icons existed.
		return "";
	}

	static boolean isCustom(final String icon) {
		return (icon != null) && icon.startsWith(PREFIX);
	}

	/** The folder a picture of the player's own is copied into; it lives with the app, so no permission is needed. */
	static File folder(final Context context) {
		final File folder = new File(context.getFilesDir(), FOLDER);
		if (!folder.isDirectory() && !folder.mkdirs()) {
			android.util.Log.w("WarsmashRts", "Could not make the icon folder " + folder);
		}
		return folder;
	}

	/** The file behind a {@code file:} icon, or null. */
	static File fileFor(final Context context, final String icon) {
		if (!isCustom(icon)) {
			return null;
		}
		final String name = icon.substring(PREFIX.length());
		if (name.isEmpty() || name.contains("/") || name.contains("..")) {
			return null;
		}
		return new File(folder(context), name);
	}

	/** Everything the player has imported, newest first, as the ids a layout stores. */
	static List<String> customIds(final Context context) {
		final File[] files = folder(context).listFiles();
		final List<File> images = new ArrayList<>();
		if (files != null) {
			for (final File file : files) {
				if (file.isFile() && isImage(file.getName())) {
					images.add(file);
				}
			}
		}
		images.sort((left, right) -> Long.compare(right.lastModified(), left.lastModified()));
		final List<String> ids = new ArrayList<>(images.size());
		for (final File file : images) {
			ids.add(PREFIX + file.getName());
		}
		return ids;
	}

	private static boolean isImage(final String name) {
		final String lower = name.toLowerCase(java.util.Locale.ROOT);
		return lower.endsWith(".png") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp")
				|| lower.endsWith(".bmp");
	}

	/** Removes one of the player's own pictures; every key that wore it falls back to the icon its action suggests. */
	static boolean delete(final Context context, final String icon) {
		final File file = fileFor(context, icon);
		if (file == null) {
			return false;
		}
		forget(file.getAbsolutePath());
		return file.delete();
	}

	/** How a stored id reads under its picture in the library: the built-in name, or "我的图片" for an imported one. */
	static String labelOf(final String icon) {
		if (isCustom(icon)) {
			return "我的图片";
		}
		for (final Icon entry : ALL) {
			if (entry.id.equals(icon)) {
				return entry.label;
			}
		}
		return "图标";
	}

	/**
	 * The left/right switch is one button doing two jobs, so it wears both pictures and lights the one in force. Only
	 * the picture the action itself picked is doubled: a picture the player chose is theirs to keep as it is.
	 */
	private static final java.util.Map<String, Bitmap> CACHE = new java.util.HashMap<>();
	/** Scaled-down copies of the player's pictures, keyed by path, used by the library grid. */
	private static final java.util.Map<String, Bitmap> THUMBS = new java.util.HashMap<>();

	/** A picture of the player's own, decoded once; null when it is gone, which falls back to a built-in icon. */
	static Bitmap custom(final Context context, final String icon) {
		final File file = fileFor(context, icon);
		if ((file == null) || !file.isFile()) {
			return null;
		}
		final String path = file.getAbsolutePath();
		Bitmap cached = CACHE.get(path);
		if (cached == null && !CACHE.containsKey(path)) {
			try {
				cached = BitmapFactory.decodeFile(path);
			}
			catch (final RuntimeException e) {
				cached = null;
			}
			CACHE.put(path, cached);
		}
		return cached;
	}

	/** Forgets a decoded picture, after the player replaced or removed it. */
	static void forget(final String path) {
		CACHE.remove(path);
		THUMBS.remove(path);
	}

	/**
	 * A small copy of one of the player's pictures, for the library grid. The full picture can be a photo straight off
	 * the camera, and decoding a dozen of those at full size to draw them at forty pixels is how a list starts to stutter.
	 */
	static Bitmap thumb(final Context context, final String icon) {
		final File file = fileFor(context, icon);
		if ((file == null) || !file.isFile()) {
			return null;
		}
		final String path = file.getAbsolutePath();
		Bitmap cached = THUMBS.get(path);
		if ((cached == null) && !THUMBS.containsKey(path)) {
			try {
				final BitmapFactory.Options bounds = new BitmapFactory.Options();
				bounds.inJustDecodeBounds = true;
				BitmapFactory.decodeFile(path, bounds);
				int sample = 1;
				final int longest = Math.max(bounds.outWidth, bounds.outHeight);
				while ((longest / (sample * 2)) >= 256) {
					sample *= 2;
				}
				final BitmapFactory.Options options = new BitmapFactory.Options();
				options.inSampleSize = sample;
				cached = BitmapFactory.decodeFile(path, options);
			}
			catch (final RuntimeException e) {
				cached = null;
			}
			THUMBS.put(path, cached);
		}
		return cached;
	}

	/**
	 * Draws an icon centred on a point.
	 *
	 * @param size the side of the box the icon may fill, in pixels
	 */
	static void draw(final Canvas canvas, final Paint paint, final String icon, final float cx, final float cy,
			final float size, final int color) {
		if (isCustom(icon)) {
			// A missing picture is handled by the caller, which knows the context.
			return;
		}
		final int restore = canvas.save();
		canvas.translate(cx - (size / 2f), cy - (size / 2f));
		canvas.scale(size / 24f, size / 24f);
		paint.setStyle(Paint.Style.STROKE);
		paint.setStrokeCap(Paint.Cap.ROUND);
		paint.setStrokeJoin(Paint.Join.ROUND);
		paint.setStrokeWidth(2.1f);
		paint.setColor(color);
		drawPath(canvas, paint, icon == null ? "question" : icon, color);
		canvas.restoreToCount(restore);
		paint.setStyle(Paint.Style.FILL);
	}

	/**
	 * Draws one of the editor's own line icons — the plus, the bin, the gear — from the same 24 by 24 box the key
	 * pictures use. They are kept apart from {@link #ALL} because that list is what the icon library offers for keys;
	 * a trash can is not something a button should send.
	 */
	static void glyph(final Canvas canvas, final Paint paint, final String name, final float cx, final float cy,
			final float size, final int color) {
		final int restore = canvas.save();
		canvas.translate(cx - (size / 2f), cy - (size / 2f));
		canvas.scale(size / 24f, size / 24f);
		paint.setStyle(Paint.Style.STROKE);
		paint.setStrokeCap(Paint.Cap.ROUND);
		paint.setStrokeJoin(Paint.Join.ROUND);
		paint.setStrokeWidth(2f);
		paint.setColor(color);
		drawGlyph(canvas, paint, name == null ? "question" : name);
		canvas.restoreToCount(restore);
		paint.setStyle(Paint.Style.FILL);
	}

	private static void drawGlyph(final Canvas canvas, final Paint paint, final String name) {
		final Path path = new Path();
		switch (name) {
		case "add":
			path.moveTo(12, 5);
			path.lineTo(12, 19);
			path.moveTo(5, 12);
			path.lineTo(19, 12);
			canvas.drawPath(path, paint);
			break;
		case "remove":
			path.moveTo(5, 12);
			path.lineTo(19, 12);
			canvas.drawPath(path, paint);
			break;
		case "settings": {
			// Three sliders rather than a cog: a cog at this size reads as a sun, and a slider bank says "settings"
			// without needing to be drawn at forty pixels across.
			for (int i = 0; i < 3; i++) {
				final float y = 6 + (i * 6);
				path.moveTo(4, y);
				path.lineTo(20, y);
			}
			canvas.drawPath(path, paint);
			path.reset();
			path.addCircle(8, 6, 2.4f, Path.Direction.CW);
			path.addCircle(15, 12, 2.4f, Path.Direction.CW);
			path.addCircle(10, 18, 2.4f, Path.Direction.CW);
			canvas.drawPath(path, paint);
			break;
		}
		case "trash":
			path.moveTo(4, 7);
			path.lineTo(20, 7);
			path.moveTo(9.5f, 7);
			path.lineTo(9.5f, 4.5f);
			path.lineTo(14.5f, 4.5f);
			path.lineTo(14.5f, 7);
			path.moveTo(6, 7);
			path.lineTo(7.2f, 20);
			path.lineTo(16.8f, 20);
			path.lineTo(18, 7);
			path.moveTo(10.5f, 10.5f);
			path.lineTo(10.5f, 16.5f);
			path.moveTo(13.5f, 10.5f);
			path.lineTo(13.5f, 16.5f);
			canvas.drawPath(path, paint);
			break;
		case "list":
			for (int i = 0; i < 3; i++) {
				final float y = 6 + (i * 6);
				path.moveTo(4, y);
				path.lineTo(20, y);
			}
			canvas.drawPath(path, paint);
			break;
		case "menu":
			for (int i = 0; i < 3; i++) {
				final float y = 6 + (i * 6);
				path.moveTo(4, y);
				path.lineTo(20, y);
			}
			path.reset();
			path.addRect(3, 3, 21, 21, Path.Direction.CW);
			canvas.drawPath(path, paint);
			break;
		case "undo":
			path.moveTo(9, 6);
			path.lineTo(4, 11);
			path.lineTo(9, 16);
			path.moveTo(4, 11);
			path.lineTo(14, 11);
			path.quadTo(20, 11, 20, 16);
			path.quadTo(20, 20, 14, 20);
			path.lineTo(9, 20);
			canvas.drawPath(path, paint);
			break;
		case "redo":
			path.moveTo(15, 6);
			path.lineTo(20, 11);
			path.lineTo(15, 16);
			path.moveTo(20, 11);
			path.lineTo(10, 11);
			path.quadTo(4, 11, 4, 16);
			path.quadTo(4, 20, 10, 20);
			path.lineTo(15, 20);
			canvas.drawPath(path, paint);
			break;
		case "check":
			path.moveTo(5, 12);
			path.lineTo(9, 16);
			path.lineTo(19, 6);
			canvas.drawPath(path, paint);
			break;
		case "close":
			path.moveTo(6, 6);
			path.lineTo(18, 18);
			path.moveTo(18, 6);
			path.lineTo(6, 18);
			canvas.drawPath(path, paint);
			break;
		case "move":
			path.moveTo(12, 3);
			path.lineTo(12, 21);
			path.moveTo(3, 12);
			path.lineTo(21, 12);
			path.moveTo(9, 6);
			path.lineTo(12, 3);
			path.lineTo(15, 6);
			path.moveTo(9, 18);
			path.lineTo(12, 21);
			path.lineTo(15, 18);
			path.moveTo(6, 9);
			path.lineTo(3, 12);
			path.lineTo(6, 15);
			path.moveTo(18, 9);
			path.lineTo(21, 12);
			path.lineTo(18, 15);
			canvas.drawPath(path, paint);
			break;
		case "image":
			strokeRect(canvas, paint, 3, 5, 18, 14);
			path.addCircle(8.5f, 10, 1.6f, Path.Direction.CW);
			canvas.drawPath(path, paint);
			path.reset();
			path.moveTo(5, 17);
			path.lineTo(10, 12);
			path.lineTo(14, 16);
			path.lineTo(16.5f, 13.5f);
			path.lineTo(20, 17);
			canvas.drawPath(path, paint);
			break;
		case "keyboard":
			strokeRect(canvas, paint, 2.5f, 6, 19, 12);
			path.moveTo(6, 10);
			path.lineTo(18, 10);
			path.moveTo(6, 14);
			path.lineTo(14, 14);
			canvas.drawPath(path, paint);
			break;
		case "moba":
			canvas.drawCircle(12, 12, 6.5f, paint);
			canvas.drawCircle(12, 12, 2.5f, paint);
			canvas.drawLine(12, 2, 12, 6, paint);
			canvas.drawLine(12, 18, 12, 22, paint);
			canvas.drawLine(2, 12, 6, 12, paint);
			canvas.drawLine(18, 12, 22, 12, paint);
			break;
		case "rpg":
			// Heraldic shield with a central sword blade for the RPG scheme.
			path.moveTo(12, 2.5f);
			path.lineTo(19.5f, 5.5f);
			path.lineTo(19.5f, 12.2f);
			path.quadTo(19.5f, 17.8f, 12, 21.5f);
			path.quadTo(4.5f, 17.8f, 4.5f, 12.2f);
			path.lineTo(4.5f, 5.5f);
			path.close();
			canvas.drawPath(path, paint);
			canvas.drawLine(12, 6.5f, 12, 16.5f, paint);
			canvas.drawLine(9, 13, 15, 13, paint);
			break;
		case "auto":
			// KXXY 7625b804 RtsIcons: four-point smart spark for Auto L/R (not a key-library icon).
			path.moveTo(12, 2.5f);
			path.quadTo(12.6f, 11.4f, 21.5f, 12);
			path.quadTo(12.6f, 12.6f, 12, 21.5f);
			path.quadTo(11.4f, 12.6f, 2.5f, 12);
			path.quadTo(11.4f, 11.4f, 12, 2.5f);
			path.close();
			canvas.drawPath(path, paint);
			canvas.drawCircle(12, 12, 1.8f, paint);
			break;
		case "swords":
			// Two blades crossing, each ending in a cross-guard: the mark of the RTS scheme on the floating ball.
			path.moveTo(5, 5);
			path.lineTo(19, 19);
			path.moveTo(19, 5);
			path.lineTo(5, 19);
			canvas.drawPath(path, paint);
			path.reset();
			path.moveTo(14.5f, 20);
			path.lineTo(20, 14.5f);
			path.moveTo(4, 14.5f);
			path.lineTo(9.5f, 20);
			canvas.drawPath(path, paint);
			break;
		case "tap":
			// A fingertip with the ripple it makes, for the touch scheme.
			path.addRoundRect(new RectF(9.5f, 9, 14.5f, 21), 2.5f, 2.5f, Path.Direction.CW);
			path.addCircle(12, 8.5f, 2.5f, Path.Direction.CW);
			canvas.drawPath(path, paint);
			path.reset();
			path.addArc(new RectF(4.5f, 2.5f, 19.5f, 17.5f), 200, 50);
			path.addArc(new RectF(4.5f, 2.5f, 19.5f, 17.5f), 290, 50);
			canvas.drawPath(path, paint);
			break;
		case "mouse":
			mouse(canvas, paint, false, false);
			break;
		case "lock":
			// The body is closed so it stays solid at the size of a badge; the shackle is an open arc above it.
			path.addRoundRect(new RectF(6, 11, 18, 20), 2, 2, Path.Direction.CW);
			canvas.drawPath(path, paint);
			path.reset();
			path.addArc(new RectF(8.5f, 4, 15.5f, 14), 180, 180);
			canvas.drawPath(path, paint);
			break;
		default:
			drawWord(canvas, paint, word(name), paint.getColor());
			break;
		}
	}

	/**
	 * Draws a player's own picture into the button's box, cropped to a square and, for a round button, masked to the
	 * circle, so a photo never spills over the outline.
	 */
	static void drawCustom(final Canvas canvas, final Paint paint, final Bitmap bitmap, final RectF box,
			final boolean circle) {
		if (bitmap == null) {
			return;
		}
		final int restore = canvas.save();
		if (circle) {
			final Path clip = new Path();
			clip.addOval(box, Path.Direction.CW);
			canvas.clipPath(clip);
		}
		else {
			canvas.clipRect(box);
		}
		final float side = Math.min(bitmap.getWidth(), bitmap.getHeight());
		final int sx = Math.round((bitmap.getWidth() - side) / 2f);
		final int sy = Math.round((bitmap.getHeight() - side) / 2f);
		canvas.drawBitmap(bitmap, new android.graphics.Rect(sx, sy, sx + Math.round(side), sy + Math.round(side)),
				box, paint);
		canvas.restoreToCount(restore);
	}

	private static void drawPath(final Canvas canvas, final Paint paint, final String icon, final int color) {
		final Path path = new Path();
		switch (icon) {
		case "attack":
			path.moveTo(4, 20);
			path.lineTo(18, 6);
			path.moveTo(14, 4);
			path.lineTo(20, 10);
			path.moveTo(5, 13);
			path.lineTo(11, 19);
			canvas.drawPath(path, paint);
			break;
		case "move":
			path.moveTo(3, 12);
			path.lineTo(19, 12);
			path.moveTo(13, 6);
			path.lineTo(19, 12);
			path.lineTo(13, 18);
			canvas.drawPath(path, paint);
			break;
		case "stop":
			strokeRect(canvas, paint, 6, 6, 12, 12);
			break;
		case "hold":
			path.moveTo(12, 3);
			path.lineTo(20, 6);
			path.lineTo(20, 12);
			path.lineTo(12, 21);
			path.lineTo(4, 12);
			path.lineTo(4, 6);
			path.close();
			canvas.drawPath(path, paint);
			break;
		case "patrol":
			path.moveTo(4, 16);
			path.lineTo(4, 6);
			path.lineTo(14, 6);
			path.moveTo(10, 3);
			path.lineTo(14, 6);
			path.lineTo(10, 9);
			canvas.drawPath(path, paint);
			path.reset();
			path.moveTo(20, 8);
			path.lineTo(20, 18);
			path.lineTo(10, 18);
			path.moveTo(14, 15);
			path.lineTo(10, 18);
			path.lineTo(14, 21);
			canvas.drawPath(path, paint);
			break;
		case "ability":
			star(path, 12, 12, 9, 4);
			canvas.drawPath(path, paint);
			break;
		case "item":
			path.moveTo(12, 3);
			path.lineTo(19, 12);
			path.lineTo(12, 21);
			path.lineTo(5, 12);
			path.close();
			canvas.drawPath(path, paint);
			break;
		case "hero":
			path.addCircle(12, 7.5f, 3.4f, Path.Direction.CW);
			canvas.drawPath(path, paint);
			path.reset();
			path.moveTo(5, 20);
			path.quadTo(12, 11, 19, 20);
			canvas.drawPath(path, paint);
			break;
		case "shop":
			path.moveTo(4, 10);
			path.lineTo(12, 4);
			path.lineTo(20, 10);
			path.moveTo(6, 10);
			path.lineTo(6, 20);
			path.lineTo(18, 20);
			path.lineTo(18, 10);
			canvas.drawPath(path, paint);
			break;
		case "town":
			path.moveTo(5, 20);
			path.lineTo(5, 9);
			path.lineTo(9, 9);
			path.lineTo(9, 20);
			path.moveTo(10, 20);
			path.lineTo(10, 5);
			path.lineTo(14, 5);
			path.lineTo(14, 20);
			path.moveTo(15, 20);
			path.lineTo(15, 11);
			path.lineTo(19, 11);
			path.lineTo(19, 20);
			canvas.drawPath(path, paint);
			break;
		case "worker":
			path.moveTo(6, 18);
			path.lineTo(18, 6);
			path.moveTo(14, 4);
			path.lineTo(20, 10);
			canvas.drawPath(path, paint);
			path.reset();
			path.addCircle(6, 18, 2.2f, Path.Direction.CW);
			canvas.drawPath(path, paint);
			break;
		case "build":
			path.moveTo(5, 19);
			path.lineTo(13, 11);
			path.moveTo(11, 7);
			path.lineTo(17, 13);
			path.moveTo(14, 4);
			path.lineTo(20, 10);
			canvas.drawPath(path, paint);
			break;
		case "repair":
			path.moveTo(15, 4);
			path.lineTo(20, 9);
			path.lineTo(12, 17);
			path.lineTo(7, 12);
			path.close();
			canvas.drawPath(path, paint);
			path.reset();
			path.moveTo(7, 12);
			path.lineTo(4, 20);
			canvas.drawPath(path, paint);
			break;
		case "upgrade":
			path.moveTo(12, 4);
			path.lineTo(12, 20);
			path.moveTo(6, 10);
			path.lineTo(12, 4);
			path.lineTo(18, 10);
			canvas.drawPath(path, paint);
			break;
		case "group":
			strokeRect(canvas, paint, 4, 4, 6, 6);
			strokeRect(canvas, paint, 14, 4, 6, 6);
			strokeRect(canvas, paint, 4, 14, 6, 6);
			strokeRect(canvas, paint, 14, 14, 6, 6);
			break;
		case "camera":
			strokeRect(canvas, paint, 3, 7, 13, 10);
			path.moveTo(16, 10);
			path.lineTo(21, 7);
			path.lineTo(21, 17);
			path.lineTo(16, 14);
			canvas.drawPath(path, paint);
			break;
		case "zoom":
			path.addCircle(10.5f, 10.5f, 6.5f, Path.Direction.CW);
			path.moveTo(15.5f, 15.5f);
			path.lineTo(21, 21);
			canvas.drawPath(path, paint);
			break;
		case "mouseLeft":
			mouse(canvas, paint, true, false);
			break;
		case "mouseRight":
			mouse(canvas, paint, false, true);
			break;
		case "mouseMiddle":
			mouse(canvas, paint, false, false);
			break;
		case "lr":
			path.moveTo(4, 9);
			path.lineTo(9, 4);
			path.moveTo(9, 4);
			path.lineTo(9, 9);
			path.lineTo(4, 9);
			path.moveTo(20, 15);
			path.lineTo(15, 20);
			path.moveTo(15, 20);
			path.lineTo(15, 15);
			path.lineTo(20, 15);
			canvas.drawPath(path, paint);
			break;
		case "up":
			chevron(canvas, paint, 0);
			break;
		case "down":
			chevron(canvas, paint, 180);
			break;
		case "left":
			chevron(canvas, paint, 270);
			break;
		case "right":
			chevron(canvas, paint, 90);
			break;
		case "enter":
			path.moveTo(20, 6);
			path.lineTo(20, 12);
			path.lineTo(6, 12);
			path.moveTo(10, 8);
			path.lineTo(6, 12);
			path.lineTo(10, 16);
			canvas.drawPath(path, paint);
			break;
		case "space":
			path.moveTo(4, 9);
			path.lineTo(4, 15);
			path.lineTo(20, 15);
			path.lineTo(20, 9);
			canvas.drawPath(path, paint);
			break;
		case "backspace":
			path.moveTo(9, 5);
			path.lineTo(20, 5);
			path.lineTo(20, 19);
			path.lineTo(9, 19);
			path.lineTo(3, 12);
			path.close();
			canvas.drawPath(path, paint);
			break;
		case "star":
			star(path, 12, 13, 8.5f, 3.8f);
			canvas.drawPath(path, paint);
			break;
		case "shield":
			path.moveTo(12, 3);
			path.lineTo(19, 6);
			path.lineTo(18, 15);
			path.lineTo(12, 21);
			path.lineTo(6, 15);
			path.lineTo(5, 6);
			path.close();
			canvas.drawPath(path, paint);
			break;
		case "esc":
		case "tab":
		case "shift":
		case "ctrl":
		case "alt":
		case "question":
		default:
			// Letters read better than a picture for keys that have no obvious one.
			drawWord(canvas, paint, word(icon), color);
			break;
		}
	}

	private static String word(final String icon) {
		switch (icon) {
		case "esc":
			return "ESC";
		case "tab":
			return "TAB";
		case "shift":
			return "SFT";
		case "ctrl":
			return "CTL";
		case "alt":
			return "ALT";
		default:
			return "?";
		}
	}

	private static void drawWord(final Canvas canvas, final Paint paint, final String word, final int color) {
		final int restore = canvas.save();
		paint.setStyle(Paint.Style.FILL);
		paint.setColor(color);
		paint.setTextAlign(Paint.Align.CENTER);
		paint.setFakeBoldText(true);
		paint.setTextSize(word.length() >= 3 ? 7.4f : 9.5f);
		paint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
		final float baseline = 12f - ((paint.descent() + paint.ascent()) / 2f);
		canvas.drawText(word, 12f, baseline, paint);
		paint.setTypeface(Typeface.DEFAULT);
		paint.setFakeBoldText(false);
		canvas.restoreToCount(restore);
	}

	private static void strokeRect(final Canvas canvas, final Paint paint, final float x, final float y,
			final float width, final float height) {
		final Path path = new Path();
		path.addRect(x, y, x + width, y + height, Path.Direction.CW);
		canvas.drawPath(path, paint);
	}

	private static void chevron(final Canvas canvas, final Paint paint, final float rotation) {
		final Path path = new Path();
		path.moveTo(5, 15);
		path.lineTo(12, 8);
		path.lineTo(19, 15);
		final android.graphics.Matrix matrix = new android.graphics.Matrix();
		matrix.setRotate(rotation, 12, 12);
		path.transform(matrix);
		canvas.drawPath(path, paint);
	}

	private static void mouse(final Canvas canvas, final Paint paint, final boolean left, final boolean right) {
		// Wide enough to read at the size a small key gives it: a narrow body turned into an unreadable pill.
		final RectF body = new RectF(5, 3, 19, 21);
		final Path outline = new Path();
		outline.addRoundRect(body, 5f, 5f, Path.Direction.CW);
		canvas.drawPath(outline, paint);
		if (left || right) {
			final Path fill = new Path();
			if (left) {
				fill.addRect(5, 3, 12, 11, Path.Direction.CW);
			}
			else {
				fill.addRect(12, 3, 19, 11, Path.Direction.CW);
			}
			final Paint.Style style = paint.getStyle();
			paint.setStyle(Paint.Style.FILL);
			final int restore = canvas.save();
			canvas.clipPath(outline);
			canvas.drawPath(fill, paint);
			canvas.restoreToCount(restore);
			paint.setStyle(style);
		}
		else {
			final Path middle = new Path();
			middle.addRect(11, 6, 13, 12, Path.Direction.CW);
			final Paint.Style style = paint.getStyle();
			paint.setStyle(Paint.Style.FILL);
			canvas.drawPath(middle, paint);
			paint.setStyle(style);
		}
	}

	private static void star(final Path path, final float cx, final float cy, final float outer, final float inner) {
		for (int i = 0; i < 10; i++) {
			final double angle = -Math.PI / 2 + (i * Math.PI / 5);
			final float radius = ((i % 2) == 0) ? outer : inner;
			final float x = cx + (float) (Math.cos(angle) * radius);
			final float y = cy + (float) (Math.sin(angle) * radius);
			if (i == 0) {
				path.moveTo(x, y);
			}
			else {
				path.lineTo(x, y);
			}
		}
		path.close();
	}

}
