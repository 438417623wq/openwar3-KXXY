package com.etheller.warsmash.android;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;

/**
 * The tap a key gives back when it is pressed. It is stronger than the platform's own key feedback, which many phones
 * play so lightly that a thumb over a button cannot feel it, and its strength is the player's choice: a locked Shift
 * gives a longer tap than a plain one, so a latch can be told apart from a press by feel alone.
 */
final class RtsHaptics {
	/** How long each kind of press lasts, in milliseconds. */
	private static final int TAP_MS = 12;
	private static final int LATCH_ON_MS = 20;
	private static final int LATCH_OFF_MS = 9;
	/** The motor strengths the three levels ask for; the max is the one the device reports. */
	private static final int[] LEVEL_AMPLITUDE = { 0, 70, 150, 255 };

	private final Vibrator vibrator;

	RtsHaptics(final Context context) {
		Vibrator found = null;
		try {
			found = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
		}
		catch (final RuntimeException e) {
			found = null;
		}
		this.vibrator = found;
	}

	boolean available() {
		return (this.vibrator != null) && this.vibrator.hasVibrator();
	}

	/** @param level 0 turns it off, 1 to 3 make it stronger */
	void tap(final int level) {
		play(level, TAP_MS);
	}

	void latchOn(final int level) {
		play(level, LATCH_ON_MS);
	}

	void latchOff(final int level) {
		play(level, LATCH_OFF_MS);
	}

	private void play(final int level, final int milliseconds) {
		if ((this.vibrator == null) || (level <= 0) || (milliseconds <= 0) || !this.vibrator.hasVibrator()) {
			return;
		}
		final int amplitude = LEVEL_AMPLITUDE[Math.min(RtsLevel(level), LEVEL_AMPLITUDE.length - 1)];
		try {
			if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
				if (this.vibrator.hasAmplitudeControl()) {
					this.vibrator.vibrate(VibrationEffect.createOneShot(milliseconds,
							Math.max(1, Math.min(255, amplitude))));
				}
				else {
					this.vibrator.vibrate(VibrationEffect.createOneShot(milliseconds,
							VibrationEffect.DEFAULT_AMPLITUDE));
				}
			}
			else {
				this.vibrator.vibrate(milliseconds);
			}
		}
		catch (final RuntimeException e) {
			// A device that refuses the call has no usable motor; pressing a key must never fail because of it.
		}
	}

	private static int RtsLevel(final int level) {
		return Math.max(0, Math.min(3, level));
	}
}
