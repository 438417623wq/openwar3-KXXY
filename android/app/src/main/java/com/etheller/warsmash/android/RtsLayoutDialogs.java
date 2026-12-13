package com.etheller.warsmash.android;

import android.content.Context;
import com.etheller.warsmash.input.touch.RtsLayoutBook;

import java.util.List;

/**
 * The dialogs behind the layout schemes: choose one, save the buttons on screen as a new one, rename, copy or delete it.
 *
 * <p>
 * They are kept apart from the overlay so the same code runs both in a match and in the debug preview, which is the
 * only way to look at them without a map to play. The overlay does the part that needs the game: letting go of the keys
 * on screen and drawing the new ones.
 * </p>
 */
final class RtsLayoutDialogs {
	/** What the overlay does once a scheme is picked or changed. */
	interface Host {
		RtsLayoutBook book();

		/** Puts a scheme on screen; the keys in force are released first, so nothing stays held across the change. */
		void selectLayout(String id);

		/** The name of the current scheme changed and the caller should save it and redraw. */
		void layoutChanged();

		/** A line of feedback, drawn by the caller so it matches the layer rather than the system. */
		void say(String text);
	}

	private RtsLayoutDialogs() {
	}

	/** Lists the saved schemes; picking one puts it on screen at once. */
	static void showList(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		final List<RtsLayoutBook.Slot> slots = book.slots();
		final RtsDialog dialog = RtsDialog.create(context).title("布局方案");
		for (final RtsLayoutBook.Slot slot : slots) {
			dialog.choice(slot.name(), slot.keyCount() + " 键", slot.id().equals(book.activeId()),
					() -> host.selectLayout(slot.id()));
		}
		dialog.spacer().action("管理", false, () -> showManage(context, host))
				.action("保存为新方案", true, () -> create(context, host)).show();
	}

	/** Rename, copy or delete the scheme in force. */
	static void showManage(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		RtsDialog.create(context).title("管理「" + book.active().name() + "」")
				.actionRow("重命名", RtsDialog.TEXT, () -> rename(context, host))
				.actionRow("复制一份", RtsDialog.TEXT, () -> duplicate(context, host))
				.actionRow("删除", RtsDialog.DANGER, () -> delete(context, host)).spacer()
				.action("返回", false, () -> showList(context, host)).show();
	}

	/** Saves the buttons on screen under a new name, so a scheme can be kept without emptying the one in use. */
	static void create(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		askName(context, "保存为新方案", "布局 " + (book.size() + 1), name -> {
			final RtsLayoutBook.Slot slot = book.create(name, book.activeLayout());
			if (slot == null) {
				host.say("最多 " + RtsLayoutBook.MAX_LAYOUTS + " 套布局");
				return;
			}
			host.selectLayout(slot.id());
		});
	}

	static void rename(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		askName(context, "重命名布局", book.active().name(), name -> {
			if (book.rename(book.activeId(), name)) {
				host.layoutChanged();
			}
		});
	}

	static void duplicate(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		final RtsLayoutBook.Slot copy = book.duplicate(book.activeId());
		if (copy == null) {
			host.say("最多 " + RtsLayoutBook.MAX_LAYOUTS + " 套布局");
			return;
		}
		host.selectLayout(copy.id());
		host.say("已复制为「" + copy.name() + "」");
	}

	static void delete(final Context context, final Host host) {
		final RtsLayoutBook book = host.book();
		if (book.size() <= 1) {
			host.say("至少保留一套布局");
			return;
		}
		final String name = book.active().name();
		final String id = book.activeId();
		RtsDialog.create(context).title("删除布局").message("「" + name + "」上的按键会一并删除，此操作不能撤销。")
				.spacer().action("取消", false, null).danger("删除", () -> {
					if (book.remove(id)) {
						host.selectLayout(book.activeId());
					}
				}).show();
	}

	/** Asks for a name in the same card, used when a scheme is created or renamed. */
	private static void askName(final Context context, final String title, final String initial,
			final NameSink sink) {
		final RtsDialog dialog = RtsDialog.create(context).title(title).input(initial);
		dialog.spacer().action("取消", false, null)
				.action("确定", true, () -> sink.accept(dialog.text().trim())).show();
	}

	interface NameSink {
		void accept(String name);
	}
}
