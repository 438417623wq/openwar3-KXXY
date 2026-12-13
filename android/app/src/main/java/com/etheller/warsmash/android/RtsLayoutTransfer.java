package com.etheller.warsmash.android;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;

/**
 * Carries a key layout out of the app and back in again: as a JSON file in Download/Warsmash/rts, as something to send
 * to a friend, or as text on the clipboard. Importing reads a file the player picks or the clipboard, and never trusts
 * what it finds: the layout reader on the other side decides what is usable.
 */
final class RtsLayoutTransfer {
	/** Where the file lands, as a file manager shows it. */
	static final String FOLDER = "Warsmash/rts";
	/** What kind of file is shared, so a chat app does not treat a layout as an unknown binary. */
	private static final String MIME = "application/json";
	/** What the file a player picks has to be before it is read. */
	static final String[] MIME_FILTER = { MIME, "text/plain", "application/octet-stream" };

	private RtsLayoutTransfer() {
	}

	/** What an export produced: the file as the player finds it, and the URI a share sheet can hand out. */
	static final class Export {
		final Uri uri;
		final String location;

		Export(final Uri uri, final String location) {
			this.uri = uri;
			this.location = location;
		}
	}

	/** A file name that says which layout it is, without the characters a file manager refuses. */
	static String fileName(final String layoutName, final String suffix) {
		final StringBuilder name = new StringBuilder();
		final String base = (layoutName == null) ? "" : layoutName.trim();
		for (int i = 0; (i < base.length()) && (name.length() < 40); i++) {
			final char c = base.charAt(i);
			name.append(Character.isLetterOrDigit(c) || (c == '-') || (c == '_') ? c : '_');
		}
		if (name.length() == 0) {
			name.append("rts-layout");
		}
		name.append('-').append(suffix).append('-')
				.append(new SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(new Date()));
		name.append(".json");
		return name.toString();
	}

	/**
	 * Writes the JSON where the player can find it and hands back a URI that other apps may read.
	 *
	 * @throws IOException when there is nowhere to write, which the caller reports in the panel
	 */
	static Export write(final Context context, final String json, final String fileName) throws IOException {
		final byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
		if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
			return writeToDownloads(context, bytes, fileName);
		}
		return writeToFolder(context, bytes, fileName);
	}

	@SuppressWarnings("deprecation")
	private static Export writeToFolder(final Context context, final byte[] bytes, final String fileName)
			throws IOException {
		final java.io.File folder = new java.io.File(
				Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), FOLDER);
		if (!folder.isDirectory() && !folder.mkdirs()) {
			throw new IOException("没有可写的 Download 目录");
		}
		final java.io.File file = new java.io.File(folder, fileName);
		try (OutputStream out = new java.io.FileOutputStream(file)) {
			out.write(bytes);
		}
		return new Export(Uri.fromFile(file), "Download/" + FOLDER + "/" + fileName);
	}

	@android.annotation.TargetApi(29)
	private static Export writeToDownloads(final Context context, final byte[] bytes, final String fileName)
			throws IOException {
		final ContentResolver resolver = context.getContentResolver();
		final Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
		final ContentValues values = new ContentValues();
		values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
		values.put(MediaStore.MediaColumns.MIME_TYPE, MIME);
		values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
		values.put(MediaStore.MediaColumns.IS_PENDING, 1);
		final Uri uri = resolver.insert(collection, values);
		if (uri == null) {
			throw new IOException("系统没有给出可写的文件");
		}
		try (OutputStream out = resolver.openOutputStream(uri)) {
			if (out == null) {
				throw new IOException("系统打开了空文件");
			}
			out.write(bytes);
		}
		catch (final IOException | RuntimeException e) {
			resolver.delete(uri, null, null);
			throw e;
		}
		final ContentValues done = new ContentValues();
		done.put(MediaStore.MediaColumns.IS_PENDING, 0);
		resolver.update(uri, done, null, null);
		return new Export(uri, "Download/" + FOLDER + "/" + fileName);
	}

	/** Opens the share sheet for a file that was just written. */
	static void share(final Context context, final Export export) {
		final Intent send = new Intent(Intent.ACTION_SEND);
		send.setType(MIME);
		send.putExtra(Intent.EXTRA_STREAM, export.uri);
		send.putExtra(Intent.EXTRA_SUBJECT, "Warsmash RTS 按键方案");
		send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
		final Intent chooser = Intent.createChooser(send, "发送按键方案");
		chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
		try {
			context.startActivity(chooser);
		}
		catch (final RuntimeException e) {
			// A device without a share sheet still has the file in Download.
		}
	}

	static void copyToClipboard(final Context context, final String text) {
		final ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
		if (clipboard != null) {
			clipboard.setPrimaryClip(ClipData.newPlainText("Warsmash RTS 按键方案", text));
		}
	}

	/** @return what the clipboard holds, or null when it holds nothing usable */
	static String fromClipboard(final Context context) {
		final ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
		if ((clipboard == null) || !clipboard.hasPrimaryClip()) {
			return null;
		}
		final ClipData clip = clipboard.getPrimaryClip();
		if ((clip == null) || (clip.getItemCount() == 0)) {
			return null;
		}
		final CharSequence text = clip.getItemAt(0).coerceToText(context);
		return (text == null) ? null : text.toString();
	}

	/** Reads a whole picked file; the layouts are small, so the whole text is the simplest thing that works. */
	static String read(final Context context, final Uri uri) throws IOException {
		if (uri == null) {
			throw new IOException("没有选中文件");
		}
		try (InputStream in = context.getContentResolver().openInputStream(uri)) {
			if (in == null) {
				throw new IOException("打不开这个文件");
			}
			final ByteArrayOutputStream out = new ByteArrayOutputStream();
			final byte[] buffer = new byte[8192];
			int read;
			while ((read = in.read(buffer)) > 0) {
				out.write(buffer, 0, read);
			}
			return new String(out.toByteArray(), StandardCharsets.UTF_8);
		}
	}
}
