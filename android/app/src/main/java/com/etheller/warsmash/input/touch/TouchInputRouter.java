package com.etheller.warsmash.input.touch;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import com.badlogic.gdx.Input;
import java.util.HashMap;
import java.util.Map;

/** OpenWar3 transport for the KXXY 07a8f7c9 overlay. Keeps its session-bound
 * callbacks and minimum key durations (90ms / camera 180ms) across the WebView. */
public final class TouchInputRouter {
    public interface Sink { void key(int key, boolean down); void mouse(int button); void changed(); }
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<Integer, Long> held = new HashMap<>();
    private final Sink sink;
    private int generation;
    private ControlScheme scheme = ControlScheme.RTS;
    public TouchInputRouter(Sink sink) { this.sink = sink; }
    public ControlScheme scheme() { return scheme; }
    public void setScheme(ControlScheme next) { releaseAll(); scheme = next; sink.changed(); }
    public Runnable bindToCurrentMode(Runnable action) {
        final int session = generation;
        return () -> { if (session == generation) action.run(); };
    }
    public void postCommand(Runnable action) { handler.post(bindToCurrentMode(() -> { action.run(); sink.changed(); })); }
    public void pressKey(int key) {
        if (held.containsKey(key)) return;
        held.put(key, SystemClock.uptimeMillis());
        VirtualModifiers.setHeld(key, true);
        sink.key(key, true);
    }
    public void releaseKey(int key) {
        Long start = held.get(key);
        if (start == null) return;
        long min = key >= Input.Keys.DPAD_UP && key <= Input.Keys.DPAD_RIGHT ? 180 : 90;
        handler.postDelayed(bindToCurrentMode(() -> {
            if (!start.equals(held.get(key))) return;
            held.remove(key); VirtualModifiers.setHeld(key, false); sink.key(key, false);
        }), Math.max(0, min - (SystemClock.uptimeMillis() - start)));
    }
    public void clickMouse(int button) { sink.mouse(button); }
    public void releaseAll() {
        generation++; handler.removeCallbacksAndMessages(null);
        for (int key : held.keySet()) { VirtualModifiers.setHeld(key, false); sink.key(key, false); }
        held.clear(); VirtualModifiers.restore(0);
    }
}
