package com.etheller.warsmash.viewer5.handlers.w3x.ui;

import android.content.Context;
import android.content.SharedPreferences;

/** OpenWar3 persistence adapter for the options the original KXXY overlay consumes. */
public final class GameOptions {
    private static final GameOptions INSTANCE = new GameOptions();
    private SharedPreferences prefs;
    private int target, creep;
    private boolean haptics = true, invert, minimapCreeps = true;
    public static GameOptions get() { return INSTANCE; }
    public void load(Context context) {
        prefs = context.getSharedPreferences("kxxy_mobile_options", Context.MODE_PRIVATE);
        target = prefs.getInt("target", 0); creep = prefs.getInt("creep", 0);
        haptics = prefs.getBoolean("haptics", true); invert = prefs.getBoolean("invert", false);
        minimapCreeps = prefs.getBoolean("minimapCreeps", true);
    }
    public int getTargetPriority() { return target; }
    public int getCreepPriority() { return creep; }
    public boolean isMobileHaptics() { return haptics; }
    public boolean isInvertScreenDrag() { return invert; }
    public boolean isMinimapCreeps() { return minimapCreeps; }
    public void setTargetPriority(int value) { target = value; }
    public void setCreepPriority(int value) { creep = value; }
    public void setMobileHaptics(boolean value) { haptics = value; }
    public void setInvertScreenDrag(boolean value) { invert = value; }
    public void setMinimapCreeps(boolean value) { minimapCreeps = value; }
    public void save() { prefs.edit().putInt("target", target).putInt("creep", creep)
        .putBoolean("haptics", haptics).putBoolean("invert", invert)
        .putBoolean("minimapCreeps", minimapCreeps).apply(); }
}
